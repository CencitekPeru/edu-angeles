import express from 'express'
import { getPool } from './db.js'
import { requireAdmin, requireAuth } from './campus.js'
import { nowLima } from './attendance.js'
import { lentUnits } from './loans.js'

/**
 * Traslados y movimientos (Gestión Tecnológica): moving equipment (inventory) and furniture/materials
 * between rooms of one sede (interno) or between sedes of the school (entre sedes).
 * Route: Borrador (optional, still being filled) → Pendiente (registered, waiting for approval) → En proceso (approved) → Completado, or Rechazado.
 * Only completing a transfer changes where the items are in the inventory.
 */

const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)
const text = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))
const bad = (res, error, status = 400) => res.status(status).json({ ok: false, error })

export const TRANSFER_TYPES = ['interno', 'sedes']
/** Conformity recorded when the items are received at the destination. */
export const RECEPTION = ['Conforme', 'Con observaciones']
export const TRANSFER_STATUS = ['Borrador', 'Pendiente', 'En proceso', 'Completado', 'Rechazado']
const OPEN = ['Pendiente', 'En proceso']
const transferCode = (year, seq) => `TR-${year}-${String(seq).padStart(3, '0')}`

function mapTransfer(row, items) {
  return {
    id: row.id,
    code: transferCode(row.year, row.seq),
    type: row.type,
    originSede: row.origin_sede,
    originPlaceId: row.origin_place_id,
    originPlace: row.origin_place,
    destSede: row.dest_sede,
    destPlaceId: row.dest_place_id,
    destPlace: row.dest_place,
    reason: row.reason,
    date: String(row.transfer_date).slice(0, 10),
    responsible: row.responsible || '',
    notes: row.notes || '',
    status: row.status,
    decisionNote: row.decision_note || '',
    createdAt: row.created_on,
    createdBy: row.created_by_name || '',
    approvedAt: row.approved_on || '',
    approvedBy: row.approved_by_name || '',
    completedAt: row.completed_on || '',
    completedBy: row.completed_by_name || '',
    receivedName: row.received_name || '',
    receivedRole: row.received_role || '',
    conformity: row.reception_conformity || '',
    receptionNote: row.reception_note || '',
    items: items.map((item) => ({ id: item.id, kind: item.kind, refId: item.ref_id, code: item.code, patrimonial: item.patrimonial || '', name: item.name, type: item.item_type, quantity: Number(item.quantity) })),
  }
}

const SELECT = `SELECT t.*, DATE_FORMAT(t.created_at, '%Y-%m-%d %H:%i') AS created_on, DATE_FORMAT(t.approved_at, '%Y-%m-%d %H:%i') AS approved_on,
    DATE_FORMAT(t.completed_at, '%Y-%m-%d %H:%i') AS completed_on, cu.name AS created_by_name, au.name AS approved_by_name, ku.name AS completed_by_name
  FROM asset_transfers t
  LEFT JOIN users cu ON cu.id = t.created_by LEFT JOIN users au ON au.id = t.approved_by LEFT JOIN users ku ON ku.id = t.completed_by`

async function loadTransfers(db, where = '', params = []) {
  const [rows] = await db.query(`${SELECT} ${where} ORDER BY t.year DESC, t.seq DESC`, params)
  if (!rows.length) return []
  const [items] = await db.query('SELECT * FROM asset_transfer_items WHERE transfer_id IN (?) ORDER BY id', [rows.map((row) => row.id)])
  return rows.map((row) => mapTransfer(row, items.filter((item) => item.transfer_id === row.id)))
}

/**
 * Checks the items against the inventory: equipment must be in the origin room and not already in another
 * open transfer; furniture/materials must be in the origin room with enough quantity.
 */
async function resolveItems(db, list, originPlace, ignoreTransferId = 0) {
  if (!Array.isArray(list) || !list.length) return { error: 'Selecciona al menos un bien para trasladar.' }
  if (list.length > 200) return { error: 'Son demasiados bienes para un solo traslado.' }
  const items = []
  const seen = new Set()
  for (const raw of list) {
    const kind = raw?.kind === 'material' ? 'material' : 'equipo'
    const refId = Number(raw?.refId)
    if (!refId || seen.has(`${kind}:${refId}`)) continue
    seen.add(`${kind}:${refId}`)
    if (kind === 'equipo') {
      const [[equipment]] = await db.query('SELECT id, code, patrimonial, name, type, place_id FROM equipment WHERE id = ?', [refId])
      if (!equipment) return { error: 'Uno de los bienes ya no existe en el inventario.' }
      if (Number(equipment.place_id) !== Number(originPlace.id)) return { error: `${equipment.code} (${equipment.name}) no está en ${originPlace.name}.` }
      if ((await lentUnits(db, 'equipo', [refId])).get(refId)) return { error: `${equipment.code} (${equipment.name}) está en préstamo: primero debe devolverse.` }
      items.push({ kind, refId, code: equipment.code, patrimonial: equipment.patrimonial || '', name: equipment.name, type: equipment.type || 'Equipo', quantity: 1 })
    } else {
      const [[material]] = await db.query('SELECT id, cod_minedu, name, type, category, quantity, place FROM material_inventory WHERE id = ?', [refId])
      if (!material) return { error: 'Uno de los bienes ya no existe en el inventario.' }
      if (material.place !== originPlace.name) return { error: `${material.name} no está en ${originPlace.name}.` }
      const quantity = Number(raw.quantity)
      if (!Number.isInteger(quantity) || quantity < 1) return { error: `Indica la cantidad de ${material.name}.` }
      if (quantity > Number(material.quantity)) return { error: `Solo hay ${material.quantity} unidad(es) de ${material.name} en ${originPlace.name}.` }
      items.push({ kind, refId, code: material.cod_minedu || '', patrimonial: material.cod_minedu || '', name: material.name, type: material.type || material.category || 'Mobiliario', quantity })
    }
  }
  if (!items.length) return { error: 'Selecciona al menos un bien para trasladar.' }
  // An item cannot be in two open transfers at the same time.
  const equipmentIds = items.filter((item) => item.kind === 'equipo').map((item) => item.refId)
  if (equipmentIds.length) {
    const [busy] = await db.query(
      `SELECT i.code, t.year, t.seq FROM asset_transfer_items i JOIN asset_transfers t ON t.id = i.transfer_id
        WHERE i.kind = 'equipo' AND i.ref_id IN (?) AND t.status IN (?) AND t.id <> ? LIMIT 1`,
      [equipmentIds, OPEN, ignoreTransferId],
    )
    if (busy.length) return { error: `${busy[0].code} ya está en el traslado ${transferCode(busy[0].year, busy[0].seq)}, que aún no se completa.` }
  }
  return { items }
}

async function placeById(db, id) {
  const [[place]] = await db.query('SELECT id, name FROM places WHERE id = ?', [Number(id) || 0])
  return place || null
}

/**
 * Reads and checks a transfer from the form. A draft only needs its type and origin room (and valid items if
 * there are any); a transfer sent for approval needs everything.
 */
async function transferInput(db, body, draft, ignoreTransferId = 0) {
  const type = TRANSFER_TYPES.includes(body.type) ? body.type : ''
  if (!type) return { error: 'Selecciona el tipo de traslado.' }
  const originSede = text(body.originSede, 80)
  // In an internal transfer the sede does not change (and may be left empty).
  const destSede = type === 'interno' ? originSede : text(body.destSede, 80)
  const originPlace = await placeById(db, body.originPlaceId)
  const destPlace = await placeById(db, body.destPlaceId)
  if (!originPlace) return { error: 'Selecciona el ambiente de origen.' }
  const reason = text(body.reason, 250)
  const date = isDate(body.date) ? body.date : nowLima().date
  if (!draft) {
    if (type === 'sedes' && !originSede) return { error: 'Indica la sede de origen.' }
    if (type === 'sedes' && !destSede) return { error: 'Indica la sede de destino.' }
    if (type === 'sedes' && originSede.toLowerCase() === destSede.toLowerCase()) return { error: 'En un traslado entre sedes, la sede de destino debe ser distinta a la de origen.' }
    if (!destPlace) return { error: 'Selecciona el ambiente de destino.' }
    if (type === 'interno' && originPlace.id === destPlace.id) return { error: 'El ambiente de destino debe ser distinto al de origen.' }
    if (reason.length < 5) return { error: 'Escribe el motivo del traslado.' }
  }
  const list = Array.isArray(body.items) ? body.items : []
  let items = []
  if (list.length || !draft) {
    const resolved = await resolveItems(db, list, originPlace, ignoreTransferId)
    if (resolved.error) return { error: resolved.error }
    items = resolved.items
  }
  return {
    values: {
      type, originSede, originPlace, destSede, destPlace, reason, date,
      responsible: text(body.responsible, 160), notes: text(body.notes, 500),
    },
    items,
  }
}

const transferValues = (values) => [
  values.type, values.originSede, values.originPlace.id, values.originPlace.name, values.destSede, values.destPlace?.id || null, values.destPlace?.name || '',
  values.reason, values.date, values.responsible, values.notes,
]

async function saveItems(connection, transferId, items) {
  if (!items.length) return
  await connection.query('INSERT INTO asset_transfer_items (transfer_id, kind, ref_id, code, patrimonial, name, item_type, quantity) VALUES ?',
    [items.map((item) => [transferId, item.kind, item.refId, item.code, item.patrimonial || '', item.name, item.type, item.quantity])])
}

export function transfersRouter() {
  const router = express.Router()

  router.get('/api/transfers', requireAuth, wrap(async (_req, res) => {
    const db = getPool()
    const transfers = await loadTransfers(db)
    // Sedes already used, offered as suggestions.
    const sedes = [...new Set(transfers.flatMap((item) => [item.originSede, item.destSede]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'))
    res.json({ ok: true, transfers, sedes })
  }))

  router.get('/api/transfers/next-code', requireAuth, wrap(async (req, res) => {
    const year = Number(String(req.query.date || nowLima().date).slice(0, 4))
    const [[row]] = await getPool().query('SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM asset_transfers WHERE year = ?', [year])
    res.json({ ok: true, code: transferCode(year, row.next) })
  }))

  /** Creates a transfer: a draft (Borrador) or sent for approval (Pendiente). */
  router.post('/api/transfers', requireAuth, requireAdmin, wrap(async (req, res) => {
    const db = getPool()
    const draft = req.body?.draft === true
    const checked = await transferInput(db, req.body || {}, draft)
    if (checked.error) return bad(res, checked.error)
    const { values, items } = checked
    const year = Number(values.date.slice(0, 4))
    const connection = await db.getConnection()
    try {
      await connection.beginTransaction()
      const [[row]] = await connection.query('SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM asset_transfers WHERE year = ? FOR UPDATE', [year])
      const [created] = await connection.query(
        `INSERT INTO asset_transfers (year, seq, type, origin_sede, origin_place_id, origin_place, dest_sede, dest_place_id, dest_place, reason, transfer_date, responsible, notes, status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [year, row.next, ...transferValues(values), draft ? 'Borrador' : 'Pendiente', req.user.id],
      )
      await saveItems(connection, created.insertId, items)
      await connection.commit()
      res.status(201).json({ ok: true, id: created.insertId, code: transferCode(year, row.next), status: draft ? 'Borrador' : 'Pendiente' })
    } catch (error) {
      await connection.rollback()
      throw error
    } finally {
      connection.release()
    }
  }))

  /** Edits a draft; with `draft: false` it is sent for approval (Pendiente) after the full checks. */
  router.patch('/api/transfers/:id', requireAuth, requireAdmin, wrap(async (req, res) => {
    const db = getPool()
    const [[current]] = await db.query('SELECT id, status, year, seq FROM asset_transfers WHERE id = ?', [req.params.id])
    if (!current) return bad(res, 'El traslado ya no existe.', 404)
    if (current.status !== 'Borrador') return bad(res, 'Solo se puede editar un traslado en borrador.', 409)
    const draft = req.body?.draft === true
    const checked = await transferInput(db, req.body || {}, draft, current.id)
    if (checked.error) return bad(res, checked.error)
    const connection = await db.getConnection()
    try {
      await connection.beginTransaction()
      await connection.query(
        `UPDATE asset_transfers SET type = ?, origin_sede = ?, origin_place_id = ?, origin_place = ?, dest_sede = ?, dest_place_id = ?, dest_place = ?,
           reason = ?, transfer_date = ?, responsible = ?, notes = ?, status = ? WHERE id = ?`,
        [...transferValues(checked.values), draft ? 'Borrador' : 'Pendiente', current.id],
      )
      await connection.query('DELETE FROM asset_transfer_items WHERE transfer_id = ?', [current.id])
      await saveItems(connection, current.id, checked.items)
      await connection.commit()
    } catch (error) {
      await connection.rollback()
      throw error
    } finally {
      connection.release()
    }
    res.json({ ok: true, code: transferCode(current.year, current.seq), status: draft ? 'Borrador' : 'Pendiente' })
  }))

  /** Approve (→ En proceso) or reject a pending transfer. */
  router.post('/api/transfers/:id/decide', requireAuth, requireAdmin, wrap(async (req, res) => {
    const db = getPool()
    const [[current]] = await db.query('SELECT id, status FROM asset_transfers WHERE id = ?', [req.params.id])
    if (!current) return bad(res, 'El traslado ya no existe.', 404)
    if (current.status !== 'Pendiente') return bad(res, 'Este traslado ya fue revisado.', 409)
    const approve = req.body.decision === 'aprobar'
    const note = text(req.body.note, 300)
    if (!approve && note.length < 3) return bad(res, 'Indica el motivo del rechazo.')
    await db.query('UPDATE asset_transfers SET status = ?, decision_note = ?, approved_by = ?, approved_at = NOW() WHERE id = ?',
      [approve ? 'En proceso' : 'Rechazado', note, req.user.id, current.id])
    res.json({ ok: true, status: approve ? 'En proceso' : 'Rechazado' })
  }))

  /** Completes the transfer: the items are moved to the destination room in the inventory. */
  router.post('/api/transfers/:id/complete', requireAuth, requireAdmin, wrap(async (req, res) => {
    // Conformity of reception: who received the items at the destination and how.
    const receivedName = text(req.body?.receivedName, 160) || req.user.name
    const receivedRole = text(req.body?.receivedRole, 120)
    const conformity = RECEPTION.includes(req.body?.conformity) ? req.body.conformity : 'Conforme'
    const receptionNote = text(req.body?.note, 500)
    if (conformity === 'Con observaciones' && receptionNote.length < 3) return bad(res, 'Describe las observaciones de la recepción.')
    const connection = await getPool().getConnection()
    try {
      await connection.beginTransaction()
      const [[current]] = await connection.query('SELECT * FROM asset_transfers WHERE id = ? FOR UPDATE', [req.params.id])
      if (!current) { await connection.rollback(); return bad(res, 'El traslado ya no existe.', 404) }
      if (current.status !== 'En proceso') { await connection.rollback(); return bad(res, current.status === 'Pendiente' ? 'Primero hay que aprobar el traslado.' : `El traslado ya está ${current.status.toLowerCase()}.`, 409) }
      const [items] = await connection.query('SELECT * FROM asset_transfer_items WHERE transfer_id = ?', [current.id])
      const destDetail = current.type === 'sedes' ? `Sede ${current.dest_sede}` : null
      for (const item of items) {
        if (item.kind === 'equipo') {
          const [[equipment]] = await connection.query('SELECT id, place_id FROM equipment WHERE id = ? FOR UPDATE', [item.ref_id])
          if (!equipment) continue
          if (Number(equipment.place_id) !== Number(current.origin_place_id)) {
            await connection.rollback()
            return bad(res, `${item.code} ya no está en ${current.origin_place}: revisa el inventario antes de completar.`, 409)
          }
          await connection.query(`UPDATE equipment SET place_id = ?${destDetail ? ', place_detail = ?' : ''} WHERE id = ?`, destDetail ? [current.dest_place_id, destDetail, item.ref_id] : [current.dest_place_id, item.ref_id])
        } else {
          const [[material]] = await connection.query('SELECT * FROM material_inventory WHERE id = ? FOR UPDATE', [item.ref_id])
          if (!material) continue
          if (material.place !== current.origin_place || Number(material.quantity) < Number(item.quantity)) {
            await connection.rollback()
            return bad(res, `Ya no hay ${item.quantity} unidad(es) de ${item.name} en ${current.origin_place}: revisa el inventario.`, 409)
          }
          if (Number(material.quantity) === Number(item.quantity)) {
            await connection.query('UPDATE material_inventory SET place = ? WHERE id = ?', [current.dest_place, material.id])
          } else {
            // Part of the stock moves: the rest stays, and a copy of the row is created at the destination.
            await connection.query('UPDATE material_inventory SET quantity = quantity - ? WHERE id = ?', [item.quantity, material.id])
            const { id: _id, updated_at: _updated, created_at: _created, ...copy } = material
            const columns = Object.keys(copy)
            await connection.query(`INSERT INTO material_inventory (${columns.join(', ')}) VALUES (?)`,
              [columns.map((column) => (column === 'quantity' ? item.quantity : column === 'place' ? current.dest_place : copy[column]))])
          }
        }
      }
      // The certificate keeps the patrimonial codes even if the inventory changes later.
      for (const item of items) {
        if (item.patrimonial) continue
        const [[source]] = item.kind === 'equipo'
          ? await connection.query('SELECT patrimonial AS code FROM equipment WHERE id = ?', [item.ref_id])
          : await connection.query('SELECT cod_minedu AS code FROM material_inventory WHERE id = ?', [item.ref_id])
        if (source?.code) await connection.query('UPDATE asset_transfer_items SET patrimonial = ? WHERE id = ?', [source.code, item.id])
      }
      await connection.query(
        `UPDATE asset_transfers SET status = 'Completado', completed_by = ?, completed_at = NOW(),
           received_name = ?, received_role = ?, reception_conformity = ?, reception_note = ? WHERE id = ?`,
        [req.user.id, receivedName, receivedRole, conformity, receptionNote, current.id],
      )
      await connection.commit()
      res.json({ ok: true })
    } catch (error) {
      await connection.rollback()
      throw error
    } finally {
      connection.release()
    }
  }))

  /** Only a draft or a transfer still waiting for approval can be deleted. */
  router.delete('/api/transfers/:id', requireAuth, requireAdmin, wrap(async (req, res) => {
    const db = getPool()
    const [[current]] = await db.query('SELECT status FROM asset_transfers WHERE id = ?', [req.params.id])
    if (!current) return bad(res, 'El traslado ya no existe.', 404)
    if (!['Borrador', 'Pendiente'].includes(current.status)) return bad(res, 'Solo se puede eliminar un borrador o un traslado pendiente de aprobación.', 409)
    await db.query('DELETE FROM asset_transfer_items WHERE transfer_id = ?', [req.params.id])
    await db.query('DELETE FROM asset_transfers WHERE id = ?', [req.params.id])
    res.json({ ok: true })
  }))

  return router
}

export async function ensureTransfers() {
  const db = getPool()
  await db.query(`CREATE TABLE IF NOT EXISTS asset_transfers (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    year SMALLINT UNSIGNED NOT NULL,
    seq INT UNSIGNED NOT NULL,
    type VARCHAR(10) NOT NULL,
    origin_sede VARCHAR(80) NOT NULL,
    origin_place_id INT UNSIGNED NULL,
    origin_place VARCHAR(120) NOT NULL,
    dest_sede VARCHAR(80) NOT NULL,
    dest_place_id INT UNSIGNED NULL,
    dest_place VARCHAR(120) NOT NULL,
    reason VARCHAR(250) NOT NULL,
    transfer_date DATE NOT NULL,
    responsible VARCHAR(160) NOT NULL DEFAULT '',
    notes VARCHAR(500) NOT NULL DEFAULT '',
    status VARCHAR(20) NOT NULL DEFAULT 'Pendiente',
    decision_note VARCHAR(300) NOT NULL DEFAULT '',
    created_by INT UNSIGNED NULL,
    approved_by INT UNSIGNED NULL,
    approved_at DATETIME NULL,
    completed_by INT UNSIGNED NULL,
    completed_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_transfer_code (year, seq),
    INDEX idx_transfer_status (status)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)
  await db.query(`CREATE TABLE IF NOT EXISTS asset_transfer_items (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    transfer_id INT UNSIGNED NOT NULL,
    kind VARCHAR(10) NOT NULL,
    ref_id INT UNSIGNED NOT NULL,
    code VARCHAR(80) NOT NULL DEFAULT '',
    name VARCHAR(200) NOT NULL,
    item_type VARCHAR(80) NOT NULL DEFAULT '',
    quantity INT UNSIGNED NOT NULL DEFAULT 1,
    INDEX idx_transfer_items (transfer_id),
    INDEX idx_transfer_items_ref (kind, ref_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)
  // Reception data and patrimonial codes, for the transfer certificate.
  for (const [table, name, type] of [
    ['asset_transfers', 'received_name', "VARCHAR(160) NOT NULL DEFAULT ''"],
    ['asset_transfers', 'received_role', "VARCHAR(120) NOT NULL DEFAULT ''"],
    ['asset_transfers', 'reception_conformity', "VARCHAR(30) NOT NULL DEFAULT ''"],
    ['asset_transfers', 'reception_note', "VARCHAR(500) NOT NULL DEFAULT ''"],
    ['asset_transfer_items', 'patrimonial', "VARCHAR(80) NOT NULL DEFAULT ''"],
  ]) {
    const [existing] = await db.query(`SHOW COLUMNS FROM ${table} LIKE ?`, [name])
    if (!existing.length) await db.query(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`)
  }
}
