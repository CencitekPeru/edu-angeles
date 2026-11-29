import express from 'express'
import { getPool } from './db.js'
import { requireAdmin, requireAuth } from './campus.js'
import { nowLima } from './attendance.js'
import { discard, removeFile, sendPdf, withFile } from './documents.js'
import { AREAS, MP_DIRECTION_STATUS, MP_DOC_TYPES, MP_SENDER_TYPES, MP_STATUS_PROGRESS } from '../src/lib/documents.js'

/**
 * Mesa de Partes (Gestión Documental): physical documents received at the school are registered here with a
 * correlative expediente number (MP-AAAA-00001), sent to Dirección, and followed until they are attended or archived.
 * Every step is kept in `mp_movements`, which is the expediente's route.
 */

const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)
const text = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))
const bad = (res, error, status = 400) => res.status(status).json({ ok: false, error })
const HREF = '/admin/documentos/expedientes'
const ORIGINS = ['mesa', 'direccion']

/** MP-2026-00001 for documents received at Mesa de Partes, DIR-2026-00001 for those issued by Dirección. */
export const expedienteCode = (origin, year, seq) => `${origin === 'direccion' ? 'DIR' : 'MP'}-${year}-${String(seq).padStart(5, '0')}`

/** Form fields arrive as a JSON string named `data` (multipart, next to the PDF). */
function bodyOf(req) {
  if (typeof req.body?.data !== 'string') return req.body || {}
  try { return JSON.parse(req.body.data) } catch { return {} }
}

function expedienteInput(body, today) {
  const input = {
    docType: MP_DOC_TYPES.includes(body.docType) ? body.docType : '',
    docNumber: text(body.docNumber, 80),
    subject: text(body.subject, 250),
    receivedDate: isDate(body.receivedDate) ? body.receivedDate : '',
    senderName: text(body.senderName, 160),
    senderDni: String(body.senderDni || '').replace(/\D/g, ''),
    senderPhone: String(body.senderPhone || '').replace(/[^\d+\s-]/g, '').trim().slice(0, 30),
    senderEmail: text(body.senderEmail, 120).toLowerCase(),
    senderType: MP_SENDER_TYPES.includes(body.senderType) ? body.senderType : '',
    description: text(body.description, 500),
  }
  if (!input.docType) return { error: 'Selecciona el tipo de documento.' }
  if (!input.receivedDate) return { error: 'Indica la fecha de recepción.' }
  if (input.receivedDate > today) return { error: 'La fecha de recepción no puede ser posterior a hoy.' }
  if (input.subject.length < 5) return { error: 'Escribe el asunto del documento.' }
  if (input.senderName.length < 3) return { error: 'Escribe el nombre del remitente.' }
  if (!/^(\d{8}|\d{11})$/.test(input.senderDni)) return { error: 'El DNI debe tener 8 dígitos (o 11 si es el RUC de una entidad).' }
  if (!input.senderType) return { error: 'Selecciona el tipo de remitente.' }
  if (input.senderEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.senderEmail)) return { error: 'El correo no es válido.' }
  return input
}

const SELECT = `SELECT e.*, DATE_FORMAT(e.received_date, '%Y-%m-%d') AS received_day, DATE_FORMAT(e.deadline, '%Y-%m-%d') AS deadline_day,
    DATE_FORMAT(e.created_at, '%Y-%m-%d %H:%i') AS created, u.name AS created_by_name
  FROM mp_expedientes e LEFT JOIN users u ON u.id = e.created_by`

function mapExpediente(row) {
  return {
    id: row.id,
    code: expedienteCode(row.origin, row.year, row.seq),
    origin: row.origin,
    year: row.year,
    description: row.description || '',
    recipient: row.recipient || '',
    deadline: row.deadline_day || '',
    progress: row.progress === null || row.progress === undefined ? MP_STATUS_PROGRESS[row.status] ?? 0 : Number(row.progress),
    docType: row.doc_type,
    docNumber: row.doc_number || '',
    subject: row.subject,
    receivedDate: row.received_day,
    senderName: row.sender_name,
    senderDni: row.sender_dni,
    senderPhone: row.sender_phone || '',
    senderEmail: row.sender_email || '',
    senderType: row.sender_type,
    status: row.status,
    area: row.area || '',
    sentAt: row.sent_at ? String(row.sent_at).slice(0, 16) : '',
    closedAt: row.closed_at ? String(row.closed_at).slice(0, 16) : '',
    createdAt: row.created,
    createdBy: row.created_by_name || '',
    file: row.file_path ? { name: row.file_name || 'documento.pdf', size: Number(row.file_size || 0) } : null,
  }
}

async function movement(db, expedienteId, { stage, status, note, userId }) {
  await db.query('INSERT INTO mp_movements (expediente_id, stage, status, note, created_by) VALUES (?, ?, ?, ?, ?)', [expedienteId, stage, status, note, userId])
}

/** Notifies Dirección (directors and coordination) that an expediente is waiting for them. */
async function notifyDirection(db, expediente) {
  const [rows] = await db.query(`SELECT id FROM users WHERE active = 1 AND role IN ('director', 'admin')`)
  if (!rows.length) return
  await db.query('INSERT INTO notifications (user_id, title, body, href) VALUES ?', [rows.map((row) => [
    row.id, 'Expediente remitido a Dirección', `${expedienteCode(expediente.origin, expediente.year, expediente.seq)} · ${expediente.doc_type}: ${String(expediente.subject).slice(0, 200)}`, `${HREF}?tab=recibidos`,
  ])])
}

export function mesaPartesRouter() {
  const router = express.Router()

  router.get('/api/docs/mesa', requireAuth, wrap(async (_req, res) => {
    const [rows] = await getPool().query(`${SELECT} ORDER BY e.year DESC, e.seq DESC`)
    res.json({ ok: true, today: nowLima().date, expedientes: rows.map(mapExpediente) })
  }))

  /** Number the next expediente will get (shown in the form; the real one is assigned when saving). */
  router.get('/api/docs/mesa/next-code', requireAuth, wrap(async (req, res) => {
    const year = Number(String(req.query.date || nowLima().date).slice(0, 4))
    const origin = ORIGINS.includes(req.query.origin) ? req.query.origin : 'mesa'
    const [[row]] = await getPool().query('SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM mp_expedientes WHERE origin = ? AND year = ?', [origin, year])
    res.json({ ok: true, code: expedienteCode(origin, year, row.next) })
  }))

  router.post('/api/docs/mesa', requireAuth, requireAdmin, withFile, wrap(async (req, res) => {
    const input = expedienteInput(bodyOf(req), nowLima().date)
    if (input.error) { discard(req); return bad(res, input.error) }
    const year = Number(input.receivedDate.slice(0, 4))
    const connection = await getPool().getConnection()
    try {
      await connection.beginTransaction()
      // The correlative is per year; locking the year's rows keeps two registrations from taking the same number.
      const [[row]] = await connection.query(`SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM mp_expedientes WHERE origin = 'mesa' AND year = ? FOR UPDATE`, [year])
      const [created] = await connection.query(
        `INSERT INTO mp_expedientes (origin, year, seq, doc_type, doc_number, subject, description, received_date, sender_name, sender_dni, sender_phone, sender_email, sender_type,
           status, progress, file_path, file_name, file_size, created_by)
         VALUES ('mesa', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Registrado', 0, ?, ?, ?, ?)`,
        [year, row.next, input.docType, input.docNumber, input.subject, input.description, input.receivedDate, input.senderName, input.senderDni, input.senderPhone, input.senderEmail, input.senderType,
          req.file?.filename || null, req.file ? text(req.file.originalname, 255) : null, req.file?.size || null, req.user.id],
      )
      await movement(connection, created.insertId, { stage: 'Mesa de Partes', status: 'Registrado', note: 'Documento recibido y registrado en Mesa de Partes.', userId: req.user.id })
      await connection.commit()
      res.status(201).json({ ok: true, id: created.insertId, code: expedienteCode('mesa', year, row.next) })
    } catch (error) {
      await connection.rollback()
      discard(req)
      throw error
    } finally {
      connection.release()
    }
  }))

  /** Corrects the data of an expediente that has not been sent to Dirección yet. */
  router.patch('/api/docs/mesa/:id', requireAuth, requireAdmin, withFile, wrap(async (req, res) => {
    const db = getPool()
    const [[current]] = await db.query('SELECT * FROM mp_expedientes WHERE id = ?', [req.params.id])
    if (!current) { discard(req); return bad(res, 'El expediente ya no existe.', 404) }
    if (current.status !== 'Registrado') { discard(req); return bad(res, 'Solo se pueden editar expedientes que aún no se remitieron a Dirección.') }
    const body = bodyOf(req)
    const input = expedienteInput(body, nowLima().date)
    if (input.error) { discard(req); return bad(res, input.error) }
    // The number belongs to the year it was registered in; the reception date cannot move it to another year.
    if (Number(input.receivedDate.slice(0, 4)) !== current.year) { discard(req); return bad(res, `La fecha de recepción debe ser del año ${current.year}, como el número del expediente.`) }
    const replace = Boolean(req.file) || body.removeFile === true
    await db.query(
      `UPDATE mp_expedientes SET doc_type = ?, doc_number = ?, subject = ?, description = ?, received_date = ?, sender_name = ?, sender_dni = ?, sender_phone = ?, sender_email = ?, sender_type = ?,
         file_path = IF(?, ?, file_path), file_name = IF(?, ?, file_name), file_size = IF(?, ?, file_size) WHERE id = ?`,
      [input.docType, input.docNumber, input.subject, input.description, input.receivedDate, input.senderName, input.senderDni, input.senderPhone, input.senderEmail, input.senderType,
        replace, req.file?.filename || null, replace, req.file ? text(req.file.originalname, 255) : null, replace, req.file?.size || null, req.params.id],
    )
    if (replace) removeFile(current.file_path)
    res.json({ ok: true })
  }))

  router.delete('/api/docs/mesa/:id', requireAuth, requireAdmin, wrap(async (req, res) => {
    const db = getPool()
    const [[current]] = await db.query('SELECT status, file_path FROM mp_expedientes WHERE id = ?', [req.params.id])
    if (!current) return bad(res, 'El expediente ya no existe.', 404)
    if (current.status !== 'Registrado') return bad(res, 'Un expediente remitido a Dirección no se puede eliminar; puedes archivarlo.')
    await db.query('DELETE FROM mp_movements WHERE expediente_id = ?', [req.params.id])
    await db.query('DELETE FROM mp_expedientes WHERE id = ?', [req.params.id])
    removeFile(current.file_path)
    res.json({ ok: true })
  }))

  router.get('/api/docs/mesa/:id/file', requireAuth, wrap(async (req, res) => {
    const [[row]] = await getPool().query('SELECT file_path, file_name FROM mp_expedientes WHERE id = ?', [req.params.id])
    if (!row) return bad(res, 'El expediente ya no existe.', 404)
    sendPdf(res, row, req.query.inline === '1')
  }))

  /** Sends a registered expediente to Dirección. */
  router.post('/api/docs/mesa/:id/remit', requireAuth, requireAdmin, wrap(async (req, res) => {
    const db = getPool()
    const [[current]] = await db.query('SELECT * FROM mp_expedientes WHERE id = ?', [req.params.id])
    if (!current) return bad(res, 'El expediente ya no existe.', 404)
    if (current.status !== 'Registrado') return bad(res, 'Este expediente ya fue remitido a Dirección.')
    const note = text(req.body.note, 500)
    await db.query(`UPDATE mp_expedientes SET status = 'Remitido a Dirección', progress = ?, sent_at = NOW() WHERE id = ?`, [MP_STATUS_PROGRESS['Remitido a Dirección'], current.id])
    await movement(db, current.id, { stage: 'Dirección', status: 'Remitido a Dirección', note: note || 'Expediente remitido a Dirección.', userId: req.user.id })
    await notifyDirection(db, current)
    res.json({ ok: true })
  }))

  /**
   * Dirección's actions on an expediente:
   * - «En revisión»: Dirección takes it.
   * - «En trámite» (derivar): sends it to an area, with an optional deadline.
   * - «En seguimiento» / «Atendido» (registrar atención): records progress; 100 % means attended.
   * - «Archivado»: closes it without further action.
   */
  router.post('/api/docs/mesa/:id/movements', requireAuth, requireAdmin, wrap(async (req, res) => {
    const db = getPool()
    const [[current]] = await db.query('SELECT * FROM mp_expedientes WHERE id = ?', [req.params.id])
    if (!current) return bad(res, 'El expediente ya no existe.', 404)
    if (current.status === 'Registrado') return bad(res, 'Primero Mesa de Partes debe remitir el expediente a Dirección.')
    if (['Atendido', 'Archivado'].includes(current.status)) return bad(res, `El expediente ya está ${current.status.toLowerCase()}.`)
    let status = MP_DIRECTION_STATUS.includes(req.body.status) ? req.body.status : ''
    if (!status) return bad(res, 'Selecciona la acción.')
    const note = text(req.body.note, 500)
    if (note.length < 3) return bad(res, 'Describe la acción realizada.')
    const today = nowLima().date

    let area = current.area || ''
    let deadline = current.deadline ? String(current.deadline).slice(0, 10) : null
    let progress = current.progress ?? MP_STATUS_PROGRESS[current.status] ?? 0
    if (status === 'En trámite') {
      area = AREAS.includes(req.body.area) ? req.body.area : ''
      if (!area) return bad(res, 'Selecciona el área a la que se deriva el expediente.')
      if (req.body.deadline) {
        if (!isDate(req.body.deadline)) return bad(res, 'La fecha de plazo no es válida.')
        if (req.body.deadline < today) return bad(res, 'El plazo no puede ser anterior a hoy.')
        deadline = req.body.deadline
      }
      progress = Math.max(progress, MP_STATUS_PROGRESS['En trámite'])
    } else if (status === 'En seguimiento' || status === 'Atendido') {
      const value = status === 'Atendido' ? 100 : Number(req.body.progress)
      if (!Number.isInteger(value) || value < 0 || value > 100) return bad(res, 'El avance debe ser un número entre 0 y 100.')
      progress = value
      // Recording 100 % of progress is the same as attending it.
      status = progress === 100 ? 'Atendido' : 'En seguimiento'
    } else if (status === 'En revisión') {
      progress = Math.max(progress, MP_STATUS_PROGRESS['En revisión'])
    }
    const stage = status === 'En revisión' ? 'Dirección' : status === 'Archivado' ? 'Archivo' : area || 'Dirección'
    await db.query(
      `UPDATE mp_expedientes SET status = ?, area = ?, deadline = ?, progress = ?, closed_at = IF(? IN ('Atendido', 'Archivado'), NOW(), NULL) WHERE id = ?`,
      [status, area, deadline, progress, status, current.id],
    )
    const detail = status === 'En trámite' ? `Derivado a ${area}${deadline ? ` (plazo ${deadline.split('-').reverse().join('/')})` : ''}. ` : status === 'En seguimiento' ? `Avance ${progress} %. ` : ''
    await movement(db, current.id, { stage, status, note: `${detail}${note}`, userId: req.user.id })
    res.status(201).json({ ok: true, status, progress })
  }))

  /** Expediente issued by Dirección itself (oficio, memorándum, resolución…), assigned to an area for its attention. */
  router.post('/api/docs/mesa/emitted', requireAuth, requireAdmin, withFile, wrap(async (req, res) => {
    const body = bodyOf(req)
    const today = nowLima().date
    const input = {
      docType: MP_DOC_TYPES.includes(body.docType) ? body.docType : '',
      docNumber: text(body.docNumber, 80),
      subject: text(body.subject, 250),
      description: text(body.description, 500),
      recipient: text(body.recipient, 160),
      area: AREAS.includes(body.area) ? body.area : '',
      deadline: isDate(body.deadline) ? body.deadline : null,
      date: isDate(body.date) ? body.date : today,
    }
    const fail = !input.docType ? 'Selecciona el tipo de documento.'
      : input.subject.length < 5 ? 'Escribe el asunto del documento.'
        : input.recipient.length < 3 ? 'Indica el destinatario del documento.'
          : !input.area ? 'Selecciona el área responsable.'
            : input.date > today ? 'La fecha de emisión no puede ser posterior a hoy.'
              : input.deadline && input.deadline < input.date ? 'El plazo no puede ser anterior a la fecha de emisión.' : ''
    if (fail) { discard(req); return bad(res, fail) }
    const year = Number(input.date.slice(0, 4))
    const connection = await getPool().getConnection()
    try {
      await connection.beginTransaction()
      const [[row]] = await connection.query(`SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM mp_expedientes WHERE origin = 'direccion' AND year = ? FOR UPDATE`, [year])
      const [created] = await connection.query(
        `INSERT INTO mp_expedientes (origin, year, seq, doc_type, doc_number, subject, description, received_date, sender_name, sender_dni, sender_type, recipient,
           status, area, deadline, progress, sent_at, file_path, file_name, file_size, created_by)
         VALUES ('direccion', ?, ?, ?, ?, ?, ?, ?, 'Dirección', '', 'Dirección', ?, 'En trámite', ?, ?, ?, NOW(), ?, ?, ?, ?)`,
        [year, row.next, input.docType, input.docNumber, input.subject, input.description, input.date, input.recipient, input.area, input.deadline, MP_STATUS_PROGRESS['En trámite'],
          req.file?.filename || null, req.file ? text(req.file.originalname, 255) : null, req.file?.size || null, req.user.id],
      )
      await movement(connection, created.insertId, { stage: 'Dirección', status: 'Registrado', note: `Expediente emitido por Dirección para ${input.recipient}.`, userId: req.user.id })
      await movement(connection, created.insertId, { stage: input.area, status: 'En trámite', note: `Asignado a ${input.area}${input.deadline ? ` (plazo ${input.deadline.split('-').reverse().join('/')})` : ''}.`, userId: req.user.id })
      await connection.commit()
      res.status(201).json({ ok: true, id: created.insertId, code: expedienteCode('direccion', year, row.next) })
    } catch (error) {
      await connection.rollback()
      discard(req)
      throw error
    } finally {
      connection.release()
    }
  }))

  router.get('/api/docs/mesa/:id/movements', requireAuth, wrap(async (req, res) => {
    const [rows] = await getPool().query(
      `SELECT m.id, m.stage, m.status, m.note, DATE_FORMAT(m.created_at, '%Y-%m-%d %H:%i') AS created, u.name AS user_name
         FROM mp_movements m LEFT JOIN users u ON u.id = m.created_by WHERE m.expediente_id = ? ORDER BY m.created_at, m.id`,
      [req.params.id],
    )
    res.json({ ok: true, movements: rows.map((row) => ({ id: row.id, stage: row.stage, status: row.status, note: row.note, createdAt: row.created, user: row.user_name || '' })) })
  }))

  return router
}

export async function ensureMesaPartes() {
  const db = getPool()
  await db.query(`CREATE TABLE IF NOT EXISTS mp_expedientes (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    year SMALLINT UNSIGNED NOT NULL,
    seq INT UNSIGNED NOT NULL,
    doc_type VARCHAR(40) NOT NULL,
    doc_number VARCHAR(80) NOT NULL DEFAULT '',
    subject VARCHAR(250) NOT NULL,
    received_date DATE NOT NULL,
    sender_name VARCHAR(160) NOT NULL,
    sender_dni VARCHAR(11) NOT NULL,
    sender_phone VARCHAR(30) NOT NULL DEFAULT '',
    sender_email VARCHAR(120) NOT NULL DEFAULT '',
    sender_type VARCHAR(40) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'Registrado',
    area VARCHAR(80) NOT NULL DEFAULT '',
    sent_at DATETIME NULL,
    closed_at DATETIME NULL,
    file_path VARCHAR(255) NULL,
    file_name VARCHAR(255) NULL,
    file_size INT UNSIGNED NULL,
    created_by INT UNSIGNED NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_mp_code (year, seq),
    INDEX idx_mp_status (status)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)
  await db.query(`CREATE TABLE IF NOT EXISTS mp_movements (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    expediente_id INT UNSIGNED NOT NULL,
    stage VARCHAR(80) NOT NULL,
    status VARCHAR(30) NOT NULL,
    note VARCHAR(500) NOT NULL DEFAULT '',
    created_by INT UNSIGNED NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_mp_movements (expediente_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)
  // Expedientes issued by Dirección share the table (origin «direccion», numbered DIR-AAAA-00001).
  for (const [name, type] of [
    ['origin', "VARCHAR(10) NOT NULL DEFAULT 'mesa' AFTER id"],
    ['description', "VARCHAR(500) NOT NULL DEFAULT '' AFTER subject"],
    ['recipient', "VARCHAR(160) NOT NULL DEFAULT '' AFTER sender_type"],
    ['deadline', 'DATE NULL AFTER area'],
    ['progress', 'TINYINT UNSIGNED NULL AFTER deadline'],
  ]) {
    const [existing] = await db.query('SHOW COLUMNS FROM mp_expedientes LIKE ?', [name])
    if (!existing.length) await db.query(`ALTER TABLE mp_expedientes ADD COLUMN ${name} ${type}`)
  }
  // Each origin has its own correlative per year.
  const [oldKey] = await db.query("SHOW INDEX FROM mp_expedientes WHERE Key_name = 'uq_mp_code'")
  if (oldKey.length) await db.query('ALTER TABLE mp_expedientes DROP INDEX uq_mp_code')
  const [newKey] = await db.query("SHOW INDEX FROM mp_expedientes WHERE Key_name = 'uq_mp_origin_code'")
  if (!newKey.length) await db.query('ALTER TABLE mp_expedientes ADD UNIQUE KEY uq_mp_origin_code (origin, year, seq)')
}

