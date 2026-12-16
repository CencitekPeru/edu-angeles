import express from 'express'
import { getPool } from './db.js'
import { requireAuth } from './campus.js'
import { can } from '../src/lib/accessModel.js'
import {
  EDU_LEVELS, GRADES_OF, PERIODS, areaOf, areasOf, combinedLevel, emptyCounts, normalizeLevel, plain,
} from '../src/lib/academic.js'

/**
 * Resultados académicos por competencias.
 * Two ways in: the manual record (one student at a time, to register or correct) and the bulk import
 * of the consolidated Excel that Dirección downloads from SIAGIE. Each result is unique per
 * student + year + bimester + area + competency, so registering again updates instead of duplicating.
 */

const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)

const MODULAR_KEY = { Primaria: 'academic_modular_primaria', Secundaria: 'academic_modular_secundaria' }

export async function ensureAcademic() {
  const db = getPool()
  await db.query(`CREATE TABLE IF NOT EXISTS academic_imports (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(20) NOT NULL UNIQUE,
    file_name VARCHAR(200) NOT NULL,
    year SMALLINT UNSIGNED NOT NULL,
    period TINYINT UNSIGNED NOT NULL,
    level VARCHAR(12) NOT NULL,
    records INT UNSIGNED NOT NULL DEFAULT 0,
    students INT UNSIGNED NOT NULL DEFAULT 0,
    created_count INT UNSIGNED NOT NULL DEFAULT 0,
    updated_count INT UNSIGNED NOT NULL DEFAULT 0,
    skipped INT UNSIGNED NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'Importado',
    created_by INT UNSIGNED NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_academic_imports_period (year, period)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)
  await db.query(`CREATE TABLE IF NOT EXISTS academic_results (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    student_id INT UNSIGNED NOT NULL,
    year SMALLINT UNSIGNED NOT NULL,
    period TINYINT UNSIGNED NOT NULL,
    area VARCHAR(80) NOT NULL,
    competency TINYINT UNSIGNED NOT NULL,
    achievement VARCHAR(2) NOT NULL,
    source VARCHAR(10) NOT NULL DEFAULT 'manual',
    import_id INT UNSIGNED NULL,
    updated_by INT UNSIGNED NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_academic_result (student_id, year, period, area, competency),
    INDEX idx_academic_results_period (year, period, area),
    CONSTRAINT fk_academic_results_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)
}

/* ---------- Helpers ---------- */

const currentYear = () => Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric' }).format(new Date()))

function parseYear(value) {
  const year = Number(value)
  return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : null
}
function parsePeriod(value) {
  const period = Number(value)
  return PERIODS.includes(period) ? period : null
}

/** Filters of a query: year, period (optional), level, grade, section, area. Invalid values are ignored. */
function readFilters(query) {
  const level = EDU_LEVELS.includes(query.level) ? query.level : ''
  const grade = level && GRADES_OF[level].includes(query.grade) ? query.grade : (!level && ['1°', '2°', '3°', '4°', '5°', '6°'].includes(query.grade) ? query.grade : '')
  const section = /^[A-Z0-9]{1,6}$/.test(String(query.section || '').toUpperCase()) ? String(query.section).toUpperCase() : ''
  return {
    year: parseYear(query.year) || currentYear(),
    period: parsePeriod(query.period),
    level,
    grade,
    section,
    area: String(query.area || '').trim().slice(0, 80),
  }
}

/** WHERE for the students of the filters (alias `s`). */
function studentWhere(filters) {
  const where = ['s.active = 1']
  const params = []
  if (filters.level) { where.push('s.level = ?'); params.push(filters.level) }
  if (filters.grade) { where.push('s.grade = ?'); params.push(filters.grade) }
  if (filters.section) { where.push('s.section = ?'); params.push(filters.section) }
  return { where: where.join(' AND '), params }
}

/** Competencies expected for a student of `level` in `area` (or every area of the level when no area is given). */
function expectedCount(level, area) {
  if (area) return areaOf(level, area)?.competencies.length || 0
  return areasOf(level).reduce((sum, item) => sum + item.competencies.length, 0)
}

const mapImport = (row) => ({
  id: row.id,
  code: row.code,
  fileName: row.file_name,
  year: row.year,
  period: row.period,
  level: row.level,
  records: row.records,
  students: row.students,
  created: row.created_count,
  updated: row.updated_count,
  skipped: row.skipped,
  status: row.status,
  createdBy: row.created_by_name || '',
  createdAt: row.created_at,
})

async function nextImportCode(connection) {
  const [rows] = await connection.query("SELECT MAX(CAST(SUBSTRING(code, 4) AS UNSIGNED)) AS n FROM academic_imports WHERE code LIKE 'IM-%'")
  return `IM-${String(Number(rows[0].n || 0) + 1).padStart(3, '0')}`
}

async function recentImports(limit = 5) {
  const [rows] = await getPool().query(
    `SELECT i.*, u.name AS created_by_name FROM academic_imports i LEFT JOIN users u ON u.id = i.created_by
     ORDER BY i.created_at DESC, i.id DESC LIMIT ?`, [limit],
  )
  return rows.map(mapImport)
}

async function modularCodes() {
  const [rows] = await getPool().query('SELECT k, v FROM app_settings WHERE k IN (?, ?)', [MODULAR_KEY.Primaria, MODULAR_KEY.Secundaria])
  const map = Object.fromEntries(rows.map((row) => [row.k, row.v]))
  return { Primaria: map[MODULAR_KEY.Primaria] || '', Secundaria: map[MODULAR_KEY.Secundaria] || '' }
}

/** Students of the filters with their results of one bimester (optionally one area): the roster of a section. */
async function roster(filters) {
  const { where, params } = studentWhere(filters)
  const [students] = await getPool().query(
    `SELECT s.id, s.code, s.dni, s.first_names, s.last_names, s.level, s.grade, s.section FROM students s
     WHERE ${where} ORDER BY s.level DESC, s.grade, s.section, s.last_names, s.first_names`, params,
  )
  if (!students.length || !filters.period) return students.map((row) => ({ ...mapRosterStudent(row), results: {} }))
  const [results] = await getPool().query(
    `SELECT r.student_id, r.area, r.competency, r.achievement FROM academic_results r JOIN students s ON s.id = r.student_id
     WHERE ${where} AND r.year = ? AND r.period = ? ${filters.area ? 'AND r.area = ?' : ''}`,
    [...params, filters.year, filters.period, ...(filters.area ? [filters.area] : [])],
  )
  const byStudent = new Map()
  for (const row of results) {
    if (!byStudent.has(row.student_id)) byStudent.set(row.student_id, {})
    const areas = byStudent.get(row.student_id)
    areas[row.area] ||= {}
    areas[row.area][row.competency] = row.achievement
  }
  return students.map((row) => ({ ...mapRosterStudent(row), results: byStudent.get(row.id) || {} }))
}

function mapRosterStudent(row) {
  return {
    id: row.id,
    code: row.code,
    dni: row.dni || '',
    fullName: `${row.last_names}, ${row.first_names}`,
    level: row.level,
    grade: row.grade,
    section: row.section,
  }
}

/** Achievement level of a student over the results given ({ area: { competency: level } }). */
function studentLevel(results, area) {
  const areas = area ? [results[area] || {}] : Object.values(results)
  return combinedLevel(areas.flatMap((competencies) => Object.values(competencies)))
}

/* ---------- Router ---------- */

export function academicRouter() {
  const router = express.Router()
  router.use('/api/academic', requireAuth)

  /** Settings of the module: modular code of each level and the years that have results. */
  router.get('/api/academic/settings', wrap(async (_req, res) => {
    const [years] = await getPool().query('SELECT DISTINCT year FROM academic_results ORDER BY year DESC')
    res.json({ ok: true, modularCodes: await modularCodes(), years: years.map((row) => row.year), currentYear: currentYear() })
  }))

  router.patch('/api/academic/settings', wrap(async (req, res) => {
    const level = String(req.body.level || '')
    const code = String(req.body.modularCode || '').replace(/\D/g, '')
    if (!MODULAR_KEY[level]) return res.status(400).json({ ok: false, error: 'Indica el nivel: Primaria o Secundaria.' })
    if (code && !/^\d{7}$/.test(code)) return res.status(400).json({ ok: false, error: 'El código modular tiene 7 dígitos.' })
    await getPool().query('INSERT INTO app_settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [MODULAR_KEY[level], code])
    res.json({ ok: true, modularCodes: await modularCodes() })
  }))

  /**
   * Panel summary for the filters: students and sections, distribution of achievement levels (one level per
   * student), results by bimester, status of each section per bimester and the latest imports.
   */
  router.get('/api/academic/summary', wrap(async (req, res) => {
    const filters = readFilters(req.query)
    const { where, params } = studentWhere(filters)
    const [counts] = await getPool().query(
      `SELECT COUNT(*) AS students, COUNT(DISTINCT CONCAT(s.level, s.grade, s.section)) AS sections FROM students s WHERE ${where}`, params,
    )
    const [sections] = await getPool().query(
      `SELECT s.level, s.grade, s.section, COUNT(*) AS students FROM students s WHERE ${where}
       GROUP BY s.level, s.grade, s.section ORDER BY s.level DESC, s.grade, s.section`, params,
    )
    const [results] = await getPool().query(
      `SELECT r.student_id, r.period, r.area, r.competency, r.achievement, s.level, s.grade, s.section
       FROM academic_results r JOIN students s ON s.id = r.student_id
       WHERE ${where} AND r.year = ? ${filters.area ? 'AND r.area = ?' : ''}`,
      [...params, filters.year, ...(filters.area ? [filters.area] : [])],
    )

    // Per bimester: each student's results, grouped by area.
    const perPeriod = Object.fromEntries(PERIODS.map((period) => [period, new Map()]))
    for (const row of results) {
      const students = perPeriod[row.period]
      if (!students) continue
      if (!students.has(row.student_id)) students.set(row.student_id, { level: row.level, grade: row.grade, section: row.section, results: {} })
      const entry = students.get(row.student_id).results
      entry[row.area] ||= {}
      entry[row.area][row.competency] = row.achievement
    }
    const distributionOf = (period) => {
      const counts = emptyCounts()
      for (const student of perPeriod[period].values()) {
        const level = studentLevel(student.results, filters.area)
        if (level) counts[level] += 1
      }
      return counts
    }
    const byPeriod = PERIODS.map((period) => ({ period, counts: distributionOf(period) }))
    const period = filters.period || [...PERIODS].reverse().find((item) => perPeriod[item].size) || 1

    // Section status: «Completo» when every student has every expected competency, «Pendiente» when some are missing, null when nothing yet.
    const sectionStatus = sections.map((section) => {
      const expected = Number(section.students) * expectedCount(section.level, filters.area)
      const status = {}
      for (const item of PERIODS) {
        let registered = 0
        for (const student of perPeriod[item].values()) {
          if (student.level !== section.level || student.grade !== section.grade || student.section !== section.section) continue
          for (const [area, competencies] of Object.entries(student.results)) {
            const max = areaOf(section.level, area)?.competencies.length || 0
            registered += Object.keys(competencies).filter((competency) => Number(competency) <= max).length
          }
        }
        status[item] = registered === 0 ? null : registered >= expected ? 'complete' : 'pending'
        if (status[item] === 'pending') status[`${item}Progress`] = expected ? Math.round((registered / expected) * 100) : 0
      }
      return { level: section.level, grade: section.grade, section: section.section, students: Number(section.students), status }
    })

    const distribution = distributionOf(period)
    res.json({
      ok: true,
      filters: { ...filters, period },
      students: Number(counts[0].students),
      sections: Number(counts[0].sections),
      evaluated: Object.values(distribution).reduce((sum, value) => sum + value, 0),
      distribution,
      byPeriod,
      sectionStatus,
      imports: await recentImports(5),
    })
  }))

  /** Students of a section (or of the filters) with their results of a bimester; used by the manual record and the reports. */
  router.get('/api/academic/roster', wrap(async (req, res) => {
    const filters = readFilters(req.query)
    if (!filters.period) return res.status(400).json({ ok: false, error: 'Selecciona el bimestre.' })
    if (!filters.level) return res.status(400).json({ ok: false, error: 'Selecciona el nivel educativo.' })
    const students = await roster(filters)
    res.json({ ok: true, filters, students })
  }))

  /** Results of one student in a bimester and area, read fresh from the database (the manual record loads them on each change of student). */
  router.get('/api/academic/results', wrap(async (req, res) => {
    const year = parseYear(req.query.year)
    const period = parsePeriod(req.query.period)
    const area = String(req.query.area || '')
    if (!year || !period || !area) return res.status(400).json({ ok: false, error: 'Indica año, bimestre y área.' })
    const [rows] = await getPool().query(
      `SELECT r.competency, r.achievement, r.source, r.updated_at, u.name AS updated_by_name FROM academic_results r
       LEFT JOIN users u ON u.id = r.updated_by
       WHERE r.student_id = ? AND r.year = ? AND r.period = ? AND r.area = ? ORDER BY r.competency`,
      [req.query.studentId, year, period, area],
    )
    const last = rows.reduce((latest, row) => (!latest || String(row.updated_at) > String(latest.updated_at) ? row : latest), null)
    res.json({
      ok: true,
      results: Object.fromEntries(rows.map((row) => [row.competency, row.achievement])),
      lastUpdate: last ? { at: last.updated_at, by: last.updated_by_name || '', source: last.source } : null,
    })
  }))

  /**
   * Saves the results of one student (manual record). `levels` maps competency → 'AD' | 'A' | 'B' | 'C' | null (null clears it).
   * `expected` are the values the form loaded: if someone else changed them meanwhile, nothing is saved (409),
   * so a result is never overwritten by accident. Changing or clearing existing results also needs «Editar».
   */
  router.post('/api/academic/results', wrap(async (req, res) => {
    const studentId = Number(req.body.studentId)
    const year = parseYear(req.body.year)
    const period = parsePeriod(req.body.period)
    const area = String(req.body.area || '')
    if (!year || !period) return res.status(400).json({ ok: false, error: 'Selecciona el año y el bimestre.' })
    const [students] = await getPool().query('SELECT id, level FROM students WHERE id = ? AND active = 1', [studentId])
    if (!students[0]) return res.status(404).json({ ok: false, error: 'No se encontró el estudiante.' })
    const definition = areaOf(students[0].level, area)
    if (!definition) return res.status(400).json({ ok: false, error: `El área «${area}» no corresponde al nivel ${students[0].level}.` })
    const input = req.body.levels && typeof req.body.levels === 'object' ? req.body.levels : {}
    const expected = req.body.expected && typeof req.body.expected === 'object' ? req.body.expected : null
    const changes = []
    for (const [key, value] of Object.entries(input)) {
      const competency = Number(key)
      if (!Number.isInteger(competency) || competency < 1 || competency > definition.competencies.length) continue
      const level = value === null || value === '' ? null : normalizeLevel(value)
      if (value !== null && value !== '' && !level) return res.status(400).json({ ok: false, error: `Nivel de logro no válido en C${competency}.` })
      changes.push({ competency, level })
    }
    if (!changes.length) return res.status(400).json({ ok: false, error: 'Selecciona el nivel de logro de al menos una competencia.' })

    const connection = await getPool().getConnection()
    try {
      await connection.beginTransaction()
      const [rows] = await connection.query(
        'SELECT competency, achievement FROM academic_results WHERE student_id = ? AND year = ? AND period = ? AND area = ? FOR UPDATE',
        [studentId, year, period, area],
      )
      const current = Object.fromEntries(rows.map((row) => [row.competency, row.achievement]))
      if (expected) {
        const conflict = definition.competencies.some((_, index) => (current[index + 1] || null) !== (expected[index + 1] || null))
        if (conflict) {
          await connection.rollback()
          return res.status(409).json({ ok: false, conflict: true, results: current, error: 'Otro usuario cambió los resultados de este estudiante mientras los editabas. Se cargaron los valores actuales: revísalos antes de guardar.' })
        }
      }
      const overwrites = changes.filter((change) => current[change.competency] && current[change.competency] !== change.level)
      if (overwrites.length && req.user.role !== 'admin' && !can(req.user, 'resultados', 'edit')) {
        await connection.rollback()
        return res.status(403).json({ ok: false, error: 'No tienes permiso para modificar resultados ya registrados.' })
      }
      let created = 0
      let updated = 0
      let removed = 0
      for (const { competency, level } of changes) {
        if (!level) {
          if (current[competency]) {
            await connection.query('DELETE FROM academic_results WHERE student_id = ? AND year = ? AND period = ? AND area = ? AND competency = ?', [studentId, year, period, area, competency])
            removed += 1
          }
          continue
        }
        if (current[competency] === level) continue
        await connection.query(
          `INSERT INTO academic_results (student_id, year, period, area, competency, achievement, source, updated_by) VALUES (?, ?, ?, ?, ?, ?, 'manual', ?)
           ON DUPLICATE KEY UPDATE achievement = VALUES(achievement), source = 'manual', import_id = NULL, updated_by = VALUES(updated_by)`,
          [studentId, year, period, area, competency, level, req.user.id],
        )
        if (current[competency]) updated += 1
        else created += 1
      }
      await connection.commit()
      const [saved] = await getPool().query('SELECT competency, achievement FROM academic_results WHERE student_id = ? AND year = ? AND period = ? AND area = ?', [studentId, year, period, area])
      res.json({ ok: true, created, updated, removed, results: Object.fromEntries(saved.map((row) => [row.competency, row.achievement])) })
    } catch (error) {
      await connection.rollback()
      throw error
    } finally {
      connection.release()
    }
  }))

  /**
   * Bulk import of the SIAGIE consolidated Excel (read in the browser). Body:
   * { fileName, year, period, level, grade?, section?, overwrite, dryRun, entries: [{ dni, name, area, competency, level }] }.
   * Students are found by DNI, or by their full name (only when the name is unique among the active students of the level,
   * and of the grade/section when given). With `dryRun` nothing is saved: it returns what would happen.
   * Existing results that differ are only replaced when `overwrite` is true.
   */
  router.post('/api/academic/import', wrap(async (req, res) => {
    const year = parseYear(req.body.year)
    const period = parsePeriod(req.body.period)
    const level = EDU_LEVELS.includes(req.body.level) ? req.body.level : ''
    const grade = level && GRADES_OF[level].includes(req.body.grade) ? req.body.grade : ''
    const section = /^[A-Z0-9]{1,6}$/.test(String(req.body.section || '')) ? String(req.body.section) : ''
    const fileName = String(req.body.fileName || 'Consolidado SIAGIE.xlsx').slice(0, 200)
    const dryRun = req.body.dryRun === true
    const overwrite = req.body.overwrite === true
    if (!year || !period || !level) return res.status(400).json({ ok: false, error: 'Selecciona el año, el bimestre y el nivel educativo del archivo.' })
    const entries = Array.isArray(req.body.entries) ? req.body.entries.slice(0, 60000) : []
    if (!entries.length) return res.status(400).json({ ok: false, error: 'El archivo no tiene resultados para importar.' })
    if (overwrite && !dryRun && req.user.role !== 'admin' && !can(req.user, 'resultados', 'edit')) {
      return res.status(403).json({ ok: false, error: 'No tienes permiso para reemplazar resultados ya registrados.' })
    }

    // Students of the level (and grade/section, when given) to match the rows of the file.
    const { where, params } = studentWhere({ level, grade, section })
    const [students] = await getPool().query(`SELECT s.id, s.dni, s.first_names, s.last_names FROM students s WHERE ${where}`, params)
    const byDni = new Map(students.filter((row) => row.dni).map((row) => [row.dni, row.id]))
    const byName = new Map()
    for (const row of students) {
      for (const name of [`${row.last_names} ${row.first_names}`, `${row.first_names} ${row.last_names}`]) {
        const key = plain(name)
        byName.set(key, byName.has(key) && byName.get(key) !== row.id ? 0 : row.id)
      }
    }
    const findStudent = (entry) => {
      const dni = String(entry.dni || '').replace(/\D/g, '')
      if (dni && byDni.has(dni)) return byDni.get(dni)
      return byName.get(plain(entry.name)) || null
    }

    const unmatched = new Map()
    const errors = []
    const valid = new Map() // key → { studentId, area, competency, level }
    for (const entry of entries) {
      const area = areaOf(level, entry.area)
      const competency = Number(entry.competency)
      const achievement = normalizeLevel(entry.level)
      if (!area) { errors.push(`Área no reconocida: «${String(entry.area).slice(0, 60)}».`); continue }
      if (!Number.isInteger(competency) || competency < 1 || competency > area.competencies.length) { errors.push(`${area.name}: competencia C${entry.competency} no existe.`); continue }
      if (!achievement) continue
      const studentId = findStudent(entry)
      if (!studentId) {
        const label = String(entry.name || entry.dni || 'Sin nombre').slice(0, 120)
        unmatched.set(label, entry.dni || '')
        continue
      }
      valid.set(`${studentId}|${area.name}|${competency}`, { studentId, area: area.name, competency, level: achievement })
    }

    const rows = [...valid.values()]
    const studentIds = [...new Set(rows.map((row) => row.studentId))]
    const current = new Map()
    if (studentIds.length) {
      const [existing] = await getPool().query(
        'SELECT student_id, area, competency, achievement FROM academic_results WHERE year = ? AND period = ? AND student_id IN (?)',
        [year, period, studentIds],
      )
      for (const row of existing) current.set(`${row.student_id}|${row.area}|${row.competency}`, row.achievement)
    }
    let created = 0
    let changed = 0
    let unchanged = 0
    for (const row of rows) {
      const before = current.get(`${row.studentId}|${row.area}|${row.competency}`)
      if (!before) created += 1
      else if (before === row.level) unchanged += 1
      else changed += 1
    }
    const uniqueErrors = [...new Set(errors)]
    const summary = {
      records: rows.length,
      students: studentIds.length,
      created,
      changed,
      unchanged,
      unmatched: [...unmatched.entries()].slice(0, 100).map(([name, dni]) => ({ name, dni })),
      unmatchedCount: unmatched.size,
      errors: uniqueErrors.slice(0, 30),
    }
    if (dryRun) return res.json({ ok: true, dryRun: true, ...summary })
    if (!rows.length) return res.status(400).json({ ok: false, error: 'Ningún resultado del archivo coincide con los estudiantes registrados.', ...summary })

    const connection = await getPool().getConnection()
    let importId
    let code
    try {
      await connection.beginTransaction()
      code = await nextImportCode(connection)
      const updated = overwrite ? changed : 0
      const [created_] = await connection.query(
        `INSERT INTO academic_imports (code, file_name, year, period, level, records, students, created_count, updated_count, skipped, status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Importado', ?)`,
        [code, fileName, year, period, level, rows.length, studentIds.length, created, updated, unmatched.size + (overwrite ? 0 : changed), req.user.id],
      )
      importId = created_.insertId
      const toWrite = rows.filter((row) => {
        const before = current.get(`${row.studentId}|${row.area}|${row.competency}`)
        return !before || (overwrite && before !== row.level)
      })
      for (let index = 0; index < toWrite.length; index += 500) {
        const chunk = toWrite.slice(index, index + 500)
        await connection.query(
          `INSERT INTO academic_results (student_id, year, period, area, competency, achievement, source, import_id, updated_by) VALUES ?
           ON DUPLICATE KEY UPDATE achievement = VALUES(achievement), source = 'siagie', import_id = VALUES(import_id), updated_by = VALUES(updated_by)`,
          [chunk.map((row) => [row.studentId, year, period, row.area, row.competency, row.level, 'siagie', importId, req.user.id])],
        )
      }
      await connection.commit()
    } catch (error) {
      await connection.rollback()
      throw error
    } finally {
      connection.release()
    }
    res.json({ ok: true, id: importId, code, ...summary, updated: overwrite ? changed : 0, keptExisting: overwrite ? 0 : changed })
  }))

  router.get('/api/academic/imports', wrap(async (_req, res) => {
    res.json({ ok: true, imports: await recentImports(200) })
  }))

  /**
   * Heat map: share of students at A or AD (the expected level or above) for each section × area
   * in a bimester. Each cell also carries the distribution of levels.
   */
  router.get('/api/academic/heatmap', wrap(async (req, res) => {
    const filters = readFilters(req.query)
    if (!filters.level) return res.status(400).json({ ok: false, error: 'Selecciona el nivel educativo.' })
    const period = filters.period || 1
    const { where, params } = studentWhere({ ...filters, area: '' })
    const [rows] = await getPool().query(
      `SELECT r.student_id, r.area, r.achievement, s.grade, s.section FROM academic_results r JOIN students s ON s.id = r.student_id
       WHERE ${where} AND r.year = ? AND r.period = ?`, [...params, filters.year, period],
    )
    const cells = new Map()
    for (const row of rows) {
      const key = `${row.grade}|${row.section}|${row.area}`
      if (!cells.has(key)) cells.set(key, new Map())
      const students = cells.get(key)
      if (!students.has(row.student_id)) students.set(row.student_id, [])
      students.get(row.student_id).push(row.achievement)
    }
    const result = []
    for (const [key, students] of cells) {
      const [grade, section, area] = key.split('|')
      const counts = emptyCounts()
      for (const levels of students.values()) counts[combinedLevel(levels)] += 1
      const total = students.size
      result.push({ grade, section, area, total, counts, achieved: total ? Math.round(((counts.AD + counts.A) / total) * 1000) / 10 : 0 })
    }
    const [sections] = await getPool().query(
      `SELECT DISTINCT s.grade, s.section FROM students s WHERE ${where} ORDER BY s.grade, s.section`, params,
    )
    res.json({ ok: true, period, level: filters.level, year: filters.year, areas: areasOf(filters.level).map((area) => area.name), sections, cells: result })
  }))

  return router
}

