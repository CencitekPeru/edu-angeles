import express from 'express'
import { getPool } from './db.js'
import { requireAdmin, requireAuth } from './campus.js'
import { nowLima } from './attendance.js'
import { discard, removeFile, sendPdf, withFile } from './documents.js'
import { CURRICULUM_GRADES, CURRICULUM_LEVELS, CURRICULUM_SECTIONS, CURRICULUM_STATUS, mallaTitle } from '../src/lib/documents.js'

/**
 * Mallas curriculares.
 * - Dirección registers one malla (PDF) per school year, level, grade and section. Replacing the PDF adds a new
 *   version; earlier versions are kept as history.
 * - Each teacher has assignments (school year, level, grade, section).
 * - A teacher sees, for each of their assignments, the active malla that matches it — or «pending» when there is none.
 *   Nothing is copied: the match is made on every request, so changes of assignment show up at once.
 */

const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)
const text = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const bad = (res, error, status = 400) => res.status(status).json({ ok: false, error })
const schoolYear = (value) => {
  const year = Number(value)
  return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : Number(nowLima().date.slice(0, 4))
}
const validPlace = ({ level, grade, section }) => CURRICULUM_LEVELS.includes(level) && (CURRICULUM_GRADES[level] || []).includes(grade) && CURRICULUM_SECTIONS.includes(section)

/** Body of a multipart form (`data` as JSON next to the PDF) or of a plain JSON request. */
function bodyOf(req) {
  if (typeof req.body?.data !== 'string') return req.body || {}
  try { return JSON.parse(req.body.data) } catch { return {} }
}

const MALLA_SELECT = `SELECT m.*, v.id AS version_id, v.version, v.file_name, v.file_size, DATE_FORMAT(v.created_at, '%Y-%m-%d %H:%i') AS version_at,
    DATE_FORMAT(m.created_at, '%Y-%m-%d') AS created_day, (SELECT COUNT(*) FROM curriculum_malla_versions x WHERE x.malla_id = m.id) AS versions
  FROM curriculum_mallas m
  JOIN curriculum_malla_versions v ON v.id = (SELECT MAX(id) FROM curriculum_malla_versions WHERE malla_id = m.id)`

function mapMalla(row) {
  return {
    id: row.id,
    year: row.school_year,
    level: row.level,
    grade: row.grade,
    section: row.section,
    title: mallaTitle(row),
    status: row.status,
    notes: row.notes || '',
    createdAt: row.created_day,
    version: Number(row.version),
    versions: Number(row.versions),
    versionId: row.version_id,
    updatedAt: row.version_at,
    file: { name: row.file_name || 'malla.pdf', size: Number(row.file_size || 0) },
  }
}

async function addVersion(db, mallaId, file, note, userId) {
  const [[{ next }]] = await db.query('SELECT COALESCE(MAX(version), 0) + 1 AS next FROM curriculum_malla_versions WHERE malla_id = ?', [mallaId])
  await db.query(
    'INSERT INTO curriculum_malla_versions (malla_id, version, file_path, file_name, file_size, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [mallaId, next, file.filename, text(file.originalname, 255) || 'malla.pdf', file.size, note, userId],
  )
  return next
}

/** Assignments of a teacher for a school year, each with the active malla that matches it (or null). */
async function teacherMallas(teacherId, year) {
  const [rows] = await getPool().query(
    `SELECT a.id AS assignment_id, a.level AS a_level, a.grade AS a_grade, a.section AS a_section, x.*
       FROM teacher_assignments a
       LEFT JOIN (${MALLA_SELECT} WHERE m.status = 'Activo') x
         ON x.school_year = a.school_year AND x.level = a.level AND x.grade = a.grade AND x.section = a.section
      WHERE a.teacher_id = ? AND a.school_year = ?
      ORDER BY FIELD(a.level, 'Primaria', 'Secundaria'), a.grade, a.section`,
    [teacherId, year],
  )
  return rows.map((row) => ({
    id: row.assignment_id,
    level: row.a_level,
    grade: row.a_grade,
    section: row.a_section,
    malla: row.id ? mapMalla(row) : null,
  }))
}

export function mallasRouter() {
  const router = express.Router()

  /* ---------------------------------------------------------- Dirección */

  router.get('/api/docs/mallas', requireAuth, wrap(async (_req, res) => {
    const [rows] = await getPool().query(`${MALLA_SELECT} ORDER BY m.school_year DESC, FIELD(m.level, 'Primaria', 'Secundaria'), m.grade, m.section`)
    // How many teachers each malla reaches, to show who will see it.
    const [reach] = await getPool().query(
      `SELECT m.id, COUNT(a.id) AS teachers FROM curriculum_mallas m JOIN teacher_assignments a
         ON a.school_year = m.school_year AND a.level = m.level AND a.grade = m.grade AND a.section = m.section GROUP BY m.id`,
    )
    const teachers = new Map(reach.map((row) => [row.id, Number(row.teachers)]))
    res.json({ ok: true, mallas: rows.map((row) => ({ ...mapMalla(row), teachers: teachers.get(row.id) || 0 })) })
  }))

  router.post('/api/docs/mallas', requireAuth, requireAdmin, withFile, wrap(async (req, res) => {
    const body = bodyOf(req)
    const place = { level: body.level, grade: body.grade, section: body.section }
    if (!validPlace(place)) { discard(req); return bad(res, 'Selecciona un nivel, grado y sección válidos.') }
    if (!req.file) return bad(res, 'Adjunta la malla curricular en PDF.')
    const year = schoolYear(body.year)
    const status = CURRICULUM_STATUS.includes(body.status) ? body.status : 'Activo'
    const db = getPool()
    const [existing] = await db.query('SELECT id FROM curriculum_mallas WHERE school_year = ? AND level = ? AND grade = ? AND section = ?', [year, place.level, place.grade, place.section])
    if (existing.length) {
      discard(req)
      return bad(res, `Ya existe la ${mallaTitle(place)} de ${year}. Edítala para subir una nueva versión.`, 409)
    }
    const [created] = await db.query(
      'INSERT INTO curriculum_mallas (school_year, level, grade, section, status, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [year, place.level, place.grade, place.section, status, text(body.notes, 300), req.user.id],
    )
    await addVersion(db, created.insertId, req.file, 'Versión inicial.', req.user.id)
    res.status(201).json({ ok: true, id: created.insertId })
  }))

  /** Changes the status or notes; a new PDF becomes the next version (the previous ones are kept). */
  router.patch('/api/docs/mallas/:id', requireAuth, requireAdmin, withFile, wrap(async (req, res) => {
    const db = getPool()
    const [[current]] = await db.query('SELECT * FROM curriculum_mallas WHERE id = ?', [req.params.id])
    if (!current) { discard(req); return bad(res, 'La malla curricular ya no existe.', 404) }
    const body = bodyOf(req)
    const status = CURRICULUM_STATUS.includes(body.status) ? body.status : current.status
    await db.query('UPDATE curriculum_mallas SET status = ?, notes = ? WHERE id = ?', [status, body.notes === undefined ? current.notes : text(body.notes, 300), current.id])
    let version = null
    if (req.file) version = await addVersion(db, current.id, req.file, text(body.versionNote, 300) || 'Documento actualizado.', req.user.id)
    res.json({ ok: true, version })
  }))

  router.delete('/api/docs/mallas/:id', requireAuth, requireAdmin, wrap(async (req, res) => {
    const db = getPool()
    const [versions] = await db.query('SELECT file_path FROM curriculum_malla_versions WHERE malla_id = ?', [req.params.id])
    const [result] = await db.query('DELETE FROM curriculum_mallas WHERE id = ?', [req.params.id])
    if (!result.affectedRows) return bad(res, 'La malla curricular ya no existe.', 404)
    await db.query('DELETE FROM curriculum_malla_versions WHERE malla_id = ?', [req.params.id])
    versions.forEach((row) => removeFile(row.file_path))
    res.json({ ok: true })
  }))

  router.get('/api/docs/mallas/:id/versions', requireAuth, wrap(async (req, res) => {
    const [rows] = await getPool().query(
      `SELECT v.id, v.version, v.file_name, v.file_size, v.note, DATE_FORMAT(v.created_at, '%Y-%m-%d %H:%i') AS created, u.name AS user_name
         FROM curriculum_malla_versions v LEFT JOIN users u ON u.id = v.created_by WHERE v.malla_id = ? ORDER BY v.version DESC`,
      [req.params.id],
    )
    res.json({ ok: true, versions: rows.map((row) => ({ id: row.id, version: row.version, file: { name: row.file_name, size: Number(row.file_size || 0) }, note: row.note, createdAt: row.created, user: row.user_name || '' })) })
  }))

  router.get('/api/docs/mallas/versions/:versionId/file', requireAuth, wrap(async (req, res) => {
    const [[row]] = await getPool().query('SELECT file_path, file_name FROM curriculum_malla_versions WHERE id = ?', [req.params.versionId])
    if (!row) return bad(res, 'La versión ya no existe.', 404)
    sendPdf(res, row, req.query.inline === '1')
  }))

  /* ------------------------------------------- teacher assignments (Usuarios) */

  router.get('/api/users/assignments', requireAuth, wrap(async (req, res) => {
    const [rows] = await getPool().query(
      'SELECT id, teacher_id, level, grade, section FROM teacher_assignments WHERE school_year = ? ORDER BY teacher_id, FIELD(level, \'Primaria\', \'Secundaria\'), grade, section',
      [schoolYear(req.query.year)],
    )
    res.json({ ok: true, assignments: rows.map((row) => ({ id: row.id, teacherId: row.teacher_id, level: row.level, grade: row.grade, section: row.section })) })
  }))

  /** Replaces a teacher's assignments for a school year. */
  router.put('/api/users/:id/assignments', requireAuth, requireAdmin, wrap(async (req, res) => {
    const db = getPool()
    const [[teacher]] = await db.query('SELECT id, role FROM users WHERE id = ?', [req.params.id])
    if (!teacher) return bad(res, 'El docente ya no existe.', 404)
    const year = schoolYear(req.body.year)
    const list = Array.isArray(req.body.assignments) ? req.body.assignments : []
    if (list.length > 40) return bad(res, 'Son demasiadas asignaciones para un docente.')
    const unique = new Map()
    for (const item of list) {
      const place = { level: item?.level, grade: item?.grade, section: item?.section }
      if (!validPlace(place)) return bad(res, 'Hay una asignación con nivel, grado o sección no válidos.')
      unique.set(`${place.level}|${place.grade}|${place.section}`, place)
    }
    const connection = await db.getConnection()
    try {
      await connection.beginTransaction()
      await connection.query('DELETE FROM teacher_assignments WHERE teacher_id = ? AND school_year = ?', [teacher.id, year])
      if (unique.size) {
        await connection.query('INSERT INTO teacher_assignments (teacher_id, school_year, level, grade, section) VALUES ?',
          [[...unique.values()].map((place) => [teacher.id, year, place.level, place.grade, place.section])])
      }
      await connection.commit()
    } catch (error) {
      await connection.rollback()
      throw error
    } finally {
      connection.release()
    }
    res.json({ ok: true, count: unique.size })
  }))

  /* ------------------------------------------------------------ teacher */

  /** The signed-in teacher's assignments with their mallas (view and download only). */
  router.get('/api/my-mallas', requireAuth, wrap(async (req, res) => {
    const year = schoolYear(req.query.year)
    res.json({ ok: true, year, assignments: await teacherMallas(req.user.id, year) })
  }))

  /** The current PDF of a malla, only for a teacher assigned to it while it is active. */
  router.get('/api/my-mallas/:mallaId/file', requireAuth, wrap(async (req, res) => {
    const [[row]] = await getPool().query(
      `SELECT v.file_path, v.file_name FROM curriculum_mallas m
         JOIN teacher_assignments a ON a.teacher_id = ? AND a.school_year = m.school_year AND a.level = m.level AND a.grade = m.grade AND a.section = m.section
         JOIN curriculum_malla_versions v ON v.id = (SELECT MAX(id) FROM curriculum_malla_versions WHERE malla_id = m.id)
        WHERE m.id = ? AND m.status = 'Activo' LIMIT 1`,
      [req.user.id, req.params.mallaId],
    )
    if (!row) return bad(res, 'Esta malla curricular no corresponde a tus asignaciones.', 404)
    sendPdf(res, row, req.query.inline === '1')
  }))

  return router
}

export async function ensureMallas() {
  const db = getPool()
  await db.query(`CREATE TABLE IF NOT EXISTS curriculum_mallas (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    school_year SMALLINT UNSIGNED NOT NULL,
    level VARCHAR(20) NOT NULL,
    grade VARCHAR(10) NOT NULL,
    section VARCHAR(10) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'Activo',
    notes VARCHAR(300) NOT NULL DEFAULT '',
    created_by INT UNSIGNED NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_malla_place (school_year, level, grade, section)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)
  await db.query(`CREATE TABLE IF NOT EXISTS curriculum_malla_versions (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    malla_id INT UNSIGNED NOT NULL,
    version SMALLINT UNSIGNED NOT NULL,
    file_path VARCHAR(255) NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    file_size INT UNSIGNED NOT NULL DEFAULT 0,
    note VARCHAR(300) NOT NULL DEFAULT '',
    created_by INT UNSIGNED NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_malla_version (malla_id, version)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)
  await db.query(`CREATE TABLE IF NOT EXISTS teacher_assignments (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    teacher_id INT UNSIGNED NOT NULL,
    school_year SMALLINT UNSIGNED NOT NULL,
    level VARCHAR(20) NOT NULL,
    grade VARCHAR(10) NOT NULL,
    section VARCHAR(10) NOT NULL,
    UNIQUE KEY uq_teacher_assignment (teacher_id, school_year, level, grade, section),
    INDEX idx_assignment_place (school_year, level, grade, section)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)
}
