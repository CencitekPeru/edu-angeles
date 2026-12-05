import express from 'express'
import { getPool } from './db.js'
import { requireAdmin, requireAuth } from './campus.js'
import { nowLima } from './attendance.js'

/**
 * Préstamos de bienes (Gestión Tecnológica): a teacher asks the CIST in person for equipment or material;
 * the CIST registers the loan (items, series, condition, accessories, schedule) and the items become «En préstamo».
 * On return, the CIST checks each item and accessory, records the return condition and time, and the items are
 * available again. Availability is derived from the open loans, so it can never get out of step.
 */

const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)
const text = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const bad = (res, error, status = 400) => res.status(status).json({ ok: false, error })
/** «2026-12-04T10:15» or «2026-12-04 10:15» → «2026-12-04 10:15», or '' when invalid. */
const dateTime = (value) => {
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(String(value || ''))
  return match ? `${match[1]} ${match[2]}` : ''
}
const limaNow = () => { const { date, time } = nowLima(); return `${date} ${time}` }
const loanCode = (year, seq) => `PR-${year}-${String(seq).padStart(3, '0')}`
export const ITEM_STATES = ['Bueno', 'Regular', 'Malo']
const parseList = (value) => { try { const list = JSON.parse(value || '[]'); return Array.isArray(list) ? list : [] } catch { return [] } }

/** Units of each item that are out on loan now (equipment: 0 or 1; materials: a quantity). */
export async function lentUnits(db, kind, ids, ignoreLoanId = 0) {
  if (!ids.length) return new Map()
  const [rows] = await db.query(
    `SELECT i.ref_id, SUM(i.quantity) AS lent FROM asset_loan_items i JOIN asset_loans l ON l.id = i.loan_id
      WHERE l.status = 'Activo' AND i.kind = ? AND i.ref_id IN (?) AND l.id <> ? GROUP BY i.ref_id`,
    [kind, ids, ignoreLoanId],
  )
  return new Map(rows.map((row) => [row.ref_id, Number(row.lent)]))
}

const SELECT = `SELECT l.*, DATE_FORMAT(l.delivered_at, '%Y-%m-%d %H:%i') AS delivered, DATE_FORMAT(l.due_at, '%Y-%m-%d %H:%i') AS due,
    DATE_FORMAT(l.returned_at, '%Y-%m-%d %H:%i') AS returned, du.name AS delivered_by_name, ru.name AS received_by_name, t.subject AS teacher_subject
  FROM asset_loans l LEFT JOIN users du ON du.id = l.delivered_by LEFT JOIN users ru ON ru.id = l.received_by LEFT JOIN users t ON t.id = l.teacher_id`

function mapLoan(row, items) {
  return {
    id: row.id,
    code: loanCode(row.year, row.seq),
    teacherId: row.teacher_id,
    teacherName: row.teacher_name,
    teacherSubject: row.teacher_subject || '',
    deliveredAt: row.delivered,
    dueAt: row.due,
    returnedAt: row.returned || '',
    status: row.status,
    notes: row.notes || '',
    returnNotes: row.return_notes || '',
    deliveredBy: row.delivered_by_name || '',
    receivedBy: row.received_by_name || '',
    items: items.map((item) => ({
      id: item.id, kind: item.kind, refId: item.ref_id, code: item.code, serial: item.serial || '', name: item.name, type: item.item_type, quantity: Number(item.quantity),
      deliveryState: item.delivery_state, deliveryNotes: item.delivery_notes || '', accessories: parseList(item.accessories),
      returnState: item.return_state || '', returnNotes: item.return_notes || '', accessoriesReturned: parseList(item.accessories_returned),
    })),
  }
}

async function loadLoans(db) {
  const [rows] = await db.query(`${SELECT} ORDER BY l.year DESC, l.seq DESC`)
  if (!rows.length) return []
  const [items] = await db.query('SELECT * FROM asset_loan_items WHERE loan_id IN (?) ORDER BY id', [rows.map((row) => row.id)])
  return rows.map((row) => mapLoan(row, items.filter((item) => item.loan_id === row.id)))
}

/** Checks the requested items: they exist, are available (not lent, not in an open transfer) and have enough stock. */
async function resolveItems(db, list) {
  if (!Array.isArray(list) || !list.length) return { error: 'Agrega al menos un bien al préstamo.' }
  if (list.length > 50) return { error: 'Son demasiados bienes para un solo préstamo.' }
  const items = []
  const seen = new Set()
  for (const raw of list) {
    const kind = raw?.kind === 'material' ? 'material' : 'equipo'
    const refId = Number(raw?.refId)
    if (!refId || seen.has(`${kind}:${refId}`)) continue
    seen.add(`${kind}:${refId}`)
    const state = ITEM_STATES.includes(raw.state) ? raw.state : 'Bueno'
    const notes = text(raw.notes, 300)
    if (kind === 'equipo') {
      const [[equipment]] = await db.query('SELECT id, code, serial, name, type, accessories FROM equipment WHERE id = ?', [refId])
      if (!equipment) return { error: 'Uno de los bienes ya no existe en el inventario.' }
      const lent = await lentUnits(db, 'equipo', [refId])
      if (lent.get(refId)) return { error: `${equipment.code} (${equipment.name}) ya está en préstamo.` }
      const [moving] = await db.query(
        `SELECT t.year, t.seq FROM asset_transfer_items i JOIN asset_transfers t ON t.id = i.transfer_id
          WHERE i.kind = 'equipo' AND i.ref_id = ? AND t.status IN ('Pendiente', 'En proceso') LIMIT 1`, [refId],
      ).catch(() => [[]])
      if (moving.length) return { error: `${equipment.code} está en un traslado en curso y no se puede prestar.` }
      const known = parseList(equipment.accessories).filter((entry) => entry?.included).map((entry) => entry.name)
      const accessories = (Array.isArray(raw.accessories) ? raw.accessories : []).map((name) => text(name, 80)).filter((name) => name && (known.includes(name) || name.length >= 2)).slice(0, 20)
      items.push({ kind, refId, code: equipment.code, serial: text(raw.serial, 80) || equipment.serial || '', name: equipment.name, type: equipment.type || 'Equipo', quantity: 1, state, notes, accessories })
    } else {
      const [[material]] = await db.query('SELECT id, cod_minedu, name, type, category, quantity FROM material_inventory WHERE id = ?', [refId])
      if (!material) return { error: 'Uno de los bienes ya no existe en el inventario.' }
      const quantity = Number(raw.quantity)
      if (!Number.isInteger(quantity) || quantity < 1) return { error: `Indica la cantidad de ${material.name}.` }
      const lent = (await lentUnits(db, 'material', [refId])).get(refId) || 0
      const free = Number(material.quantity) - lent
      if (quantity > free) return { error: `Solo hay ${Math.max(0, free)} unidad(es) disponibles de ${material.name}.` }
      items.push({ kind, refId, code: material.cod_minedu || '', serial: text(raw.serial, 80), name: material.name, type: material.type || material.category || 'Material', quantity, state, notes, accessories: [] })
    }
  }
  if (!items.length) return { error: 'Agrega al menos un bien al préstamo.' }
  return { items }
}

export function loansRouter() {
  const router = express.Router()

  router.get('/api/loans', requireAuth, wrap(async (_req, res) => {
    res.json({ ok: true, now: limaNow(), loans: await loadLoans(getPool()) })
  }))

  /** Equipment and materials with their availability, for the item search of the loan form. */
  router.get('/api/loans/available', requireAuth, wrap(async (_req, res) => {
    const db = getPool()
    const [equipment] = await db.query(
      `SELECT e.id, e.code, e.serial, e.patrimonial, e.name, e.type, e.physical_state, e.accessories, p.name AS place
         FROM equipment e LEFT JOIN places p ON p.id = e.place_id ORDER BY e.name`,
    )
    const [materials] = await db.query('SELECT id, cod_minedu, name, type, category, quantity, place, state FROM material_inventory ORDER BY name')
    const lentEquipment = await lentUnits(db, 'equipo', equipment.map((row) => row.id))
    const lentMaterial = await lentUnits(db, 'material', materials.map((row) => row.id))
    const [moving] = await db.query(
      `SELECT DISTINCT i.ref_id FROM asset_transfer_items i JOIN asset_transfers t ON t.id = i.transfer_id
        WHERE i.kind = 'equipo' AND t.status IN ('Pendiente', 'En proceso')`,
    ).catch(() => [[]])
    const inTransfer = new Set(moving.map((row) => row.ref_id))
    res.json({
      ok: true,
      items: [
        ...equipment.map((row) => ({
          key: `equipo:${row.id}`, kind: 'equipo', refId: row.id, code: row.code, serial: row.serial || '', patrimonial: row.patrimonial || '', name: row.name, type: row.type || 'Equipo',
          place: row.place || '', state: row.physical_state || '', available: lentEquipment.get(row.id) ? 0 : 1,
          availability: lentEquipment.get(row.id) ? 'En préstamo' : inTransfer.has(row.id) ? 'En traslado' : 'Disponible',
          accessories: parseList(row.accessories).filter((entry) => entry?.included).map((entry) => entry.name),
        })),
        ...materials.map((row) => {
          const free = Math.max(0, Number(row.quantity) - (lentMaterial.get(row.id) || 0))
          return {
            key: `material:${row.id}`, kind: 'material', refId: row.id, code: row.cod_minedu || '', serial: '', patrimonial: row.cod_minedu || '', name: row.name, type: row.type || row.category || 'Material',
            place: row.place || '', state: row.state || '', available: free, availability: free ? 'Disponible' : 'En préstamo', accessories: [],
          }
        }),
      ],
    })
  }))

  /** Registers the delivery: the items become «En préstamo». */
  router.post('/api/loans', requireAuth, requireAdmin, wrap(async (req, res) => {
    const db = getPool()
    const body = req.body || {}
    const [[teacher]] = await db.query('SELECT id, name FROM users WHERE id = ? AND active = 1', [Number(body.teacherId) || 0])
    if (!teacher) return bad(res, 'Selecciona al docente que recibe los bienes.')
    const deliveredAt = dateTime(body.deliveredAt) || limaNow()
    const dueAt = dateTime(body.dueAt)
    if (!dueAt) return bad(res, 'Indica la fecha y hora prevista de devolución.')
    if (dueAt <= deliveredAt) return bad(res, 'La devolución prevista debe ser posterior a la entrega.')
    if (deliveredAt > limaNow()) return bad(res, 'La entrega no puede registrarse con una hora futura.')
    const resolved = await resolveItems(db, body.items)
    if (resolved.error) return bad(res, resolved.error)
    const year = Number(deliveredAt.slice(0, 4))
    const connection = await db.getConnection()
    try {
      await connection.beginTransaction()
      const [[row]] = await connection.query('SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM asset_loans WHERE year = ? FOR UPDATE', [year])
      const [created] = await connection.query(
        `INSERT INTO asset_loans (year, seq, teacher_id, teacher_name, delivered_at, due_at, status, notes, delivered_by) VALUES (?, ?, ?, ?, ?, ?, 'Activo', ?, ?)`,
        [year, row.next, teacher.id, teacher.name, deliveredAt, dueAt, text(body.notes, 500), req.user.id],
      )
      await connection.query(
        'INSERT INTO asset_loan_items (loan_id, kind, ref_id, code, serial, name, item_type, quantity, delivery_state, delivery_notes, accessories) VALUES ?',
        [resolved.items.map((item) => [created.insertId, item.kind, item.refId, item.code, item.serial, item.name, item.type, item.quantity, item.state, item.notes, JSON.stringify(item.accessories)])],
      )
      await connection.commit()
      res.status(201).json({ ok: true, id: created.insertId, code: loanCode(year, row.next) })
    } catch (error) {
      await connection.rollback()
      throw error
    } finally {
      connection.release()
    }
  }))

  /** Return: each item is checked (condition, accessories), the loan is closed and the items are available again. */
  router.post('/api/loans/:id/return', requireAuth, requireAdmin, wrap(async (req, res) => {
    const db = getPool()
    const body = req.body || {}
    const connection = await db.getConnection()
    try {
      await connection.beginTransaction()
      const [[loan]] = await connection.query(`SELECT *, DATE_FORMAT(delivered_at, '%Y-%m-%d %H:%i') AS delivered FROM asset_loans WHERE id = ? FOR UPDATE`, [req.params.id])
      if (!loan) { await connection.rollback(); return bad(res, 'El préstamo ya no existe.', 404) }
      if (loan.status !== 'Activo') { await connection.rollback(); return bad(res, 'Este préstamo ya fue devuelto.', 409) }
      const returnedAt = dateTime(body.returnedAt) || limaNow()
      if (returnedAt < loan.delivered) { await connection.rollback(); return bad(res, 'La devolución no puede ser anterior a la entrega.') }
      if (returnedAt > limaNow()) { await connection.rollback(); return bad(res, 'La devolución no puede registrarse con una hora futura.') }
      const [items] = await connection.query('SELECT * FROM asset_loan_items WHERE loan_id = ?', [loan.id])
      const checks = new Map((Array.isArray(body.items) ? body.items : []).map((entry) => [Number(entry?.id), entry]))
      for (const item of items) {
        const check = checks.get(item.id)
        if (!check) { await connection.rollback(); return bad(res, `Verifica el estado de retorno de ${item.name}.`) }
        const state = ITEM_STATES.includes(check.state) ? check.state : ''
        if (!state) { await connection.rollback(); return bad(res, `Indica el estado de retorno de ${item.name}.`) }
        const delivered = parseList(item.accessories)
        const returned = (Array.isArray(check.accessoriesReturned) ? check.accessoriesReturned : []).filter((name) => delivered.includes(name))
        const notes = text(check.notes, 300)
        // A missing accessory or a worse condition must be explained.
        const missing = delivered.filter((name) => !returned.includes(name))
        if ((missing.length || ITEM_STATES.indexOf(state) > ITEM_STATES.indexOf(item.delivery_state)) && notes.length < 3) {
          await connection.rollback()
          return bad(res, `${item.name}: ${missing.length ? `falta ${missing.join(', ')}` : `volvió en estado «${state}»`}. Describe lo ocurrido en sus observaciones.`)
        }
        await connection.query('UPDATE asset_loan_items SET return_state = ?, return_notes = ?, accessories_returned = ? WHERE id = ?', [state, notes, JSON.stringify(returned), item.id])
      }
      await connection.query(`UPDATE asset_loans SET status = 'Devuelto', returned_at = ?, return_notes = ?, received_by = ? WHERE id = ?`,
        [returnedAt, text(body.notes, 500), req.user.id, loan.id])
      await connection.commit()
      res.json({ ok: true })
    } catch (error) {
      await connection.rollback()
      throw error
    } finally {
      connection.release()
    }
  }))

  return router
}

export async function ensureLoans() {
  const db = getPool()
  await db.query(`CREATE TABLE IF NOT EXISTS asset_loans (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    year SMALLINT UNSIGNED NOT NULL,
    seq INT UNSIGNED NOT NULL,
    teacher_id INT UNSIGNED NULL,
    teacher_name VARCHAR(160) NOT NULL,
    delivered_at DATETIME NOT NULL,
    due_at DATETIME NOT NULL,
    returned_at DATETIME NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'Activo',
    notes VARCHAR(500) NOT NULL DEFAULT '',
    return_notes VARCHAR(500) NOT NULL DEFAULT '',
    delivered_by INT UNSIGNED NULL,
    received_by INT UNSIGNED NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_loan_code (year, seq),
    INDEX idx_loan_status (status)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)
  await db.query(`CREATE TABLE IF NOT EXISTS asset_loan_items (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    loan_id INT UNSIGNED NOT NULL,
    kind VARCHAR(10) NOT NULL,
    ref_id INT UNSIGNED NOT NULL,
    code VARCHAR(80) NOT NULL DEFAULT '',
    serial VARCHAR(80) NOT NULL DEFAULT '',
    name VARCHAR(200) NOT NULL,
    item_type VARCHAR(80) NOT NULL DEFAULT '',
    quantity INT UNSIGNED NOT NULL DEFAULT 1,
    delivery_state VARCHAR(20) NOT NULL DEFAULT 'Bueno',
    delivery_notes VARCHAR(300) NOT NULL DEFAULT '',
    accessories TEXT NULL,
    return_state VARCHAR(20) NOT NULL DEFAULT '',
    return_notes VARCHAR(300) NOT NULL DEFAULT '',
    accessories_returned TEXT NULL,
    INDEX idx_loan_items (loan_id),
    INDEX idx_loan_items_ref (kind, ref_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)
}
