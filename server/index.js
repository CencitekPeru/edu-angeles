import bcrypt from 'bcryptjs'
import cors from 'cors'
import express from 'express'
import jwt from 'jsonwebtoken'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { GRADES, SECTIONS, conflictingRequests, validateRequest } from '../src/lib/reservations.js'
import { formatLongDate, isPastEnd, parseISODate, rangesOverlap, toMinutes, todayISO } from '../src/lib/time.js'
import { config } from './config.js'
import { campusRouter, ensureCampus, levelsFor, teacherLevel } from './campus.js'
import { adminRouter } from './admin.js'
import { ensurePsychology, psychologyRouter } from './psychology.js'
import { assetsRouter, ensureAssets } from './assets.js'
import { activitiesRouter, ensureActivities } from './activities.js'
import { attendanceRouter, ensureAttendance } from './attendance.js'
import { ensureParents, parentsRouter } from './parents.js'
import { documentsRouter, ensureDocuments } from './documents.js'
import { ensureGuardianMeetings, guardianMeetingsRouter } from './guardianMeetings.js'
import { classAttendanceRouter, ensureClassAttendance } from './classAttendance.js'
import { ensureMesaPartes, mesaPartesRouter } from './mesaPartes.js'
import { ensureMallas, mallasRouter } from './mallas.js'
import { ensureTransfers, transfersRouter } from './transfers.js'
import { ensureLoans, loansRouter } from './loans.js'
import { academicRouter, ensureAcademic } from './academic.js'
import { initDb, mapNotification, mapRequest, mapUser, pool, resetAndSeed } from './db.js'
import { EDITABLE_ROLES, permissionDiff, roleOriginal, customRoleList, isCustomRole, parseRoles, setCustomRoles, actionForRequest, apiAccessError, can, canSee, moduleForApi, parsePermissions, rolePermissions, setRolePermissions } from '../src/lib/accessModel.js'

/** Role permissions edited in «Roles y permisos»: only the levels that differ from the built-in defaults are stored. */
async function ensureRoles() {
  await pool.query(`CREATE TABLE IF NOT EXISTS role_permissions (
    role VARCHAR(20) PRIMARY KEY,
    permissions TEXT NOT NULL,
    updated_by INT UNSIGNED NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)
  const [rows] = await pool.query('SELECT role, permissions FROM role_permissions')
  setRolePermissions(Object.fromEntries(rows.map((row) => [row.role, row.permissions])))
  // Roles created by Coordinación in «Roles», with their own module permissions.
  await pool.query(`CREATE TABLE IF NOT EXISTS custom_roles (
    role_key VARCHAR(20) PRIMARY KEY,
    label VARCHAR(60) NOT NULL,
    description VARCHAR(255) NOT NULL DEFAULT '',
    permissions TEXT NOT NULL,
    updated_by INT UNSIGNED NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)
  await loadCustomRoles()
}

async function loadCustomRoles() {
  const [rows] = await pool.query('SELECT role_key, label, description, permissions FROM custom_roles ORDER BY label')
  return setCustomRoles(rows.map((row) => ({ key: row.role_key, label: row.label, description: row.description, permissions: row.permissions })))
}

const app = express()
const frontendDirectory = fileURLToPath(new URL('../dist/', import.meta.url))
app.use(cors())
app.use(express.json({ limit: '5mb' }))
app.use(campusRouter())
app.use(attendanceRouter())
app.use(parentsRouter())
app.use(psychologyRouter())
app.use(assetsRouter())
app.use(activitiesRouter())
app.use(documentsRouter())
app.use(guardianMeetingsRouter())
app.use(classAttendanceRouter())
app.use(mesaPartesRouter())
app.use(mallasRouter())
app.use(transfersRouter())
app.use(loansRouter())
app.use(academicRouter())
app.use(adminRouter({
  // An imported dump may predate newer tables and columns: bring it up to the current structure.
  afterImport: async () => {
    await ensureCampus()
    await ensureAttendance()
    await ensurePsychology()
    await ensureAssets()
    await ensureActivities()
    await ensureParents()
    await ensureDocuments()
    await ensureGuardianMeetings()
    await ensureClassAttendance()
    await ensureMesaPartes()
    await ensureMallas()
    await ensureTransfers()
    await ensureLoans()
    await ensureAcademic()
    await ensureRoles()
  },
}))

const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)

app.get('/api/health', wrap(async (_req, res) => {
  await pool.query('SELECT 1')
  res.json({ ok: true, database: config.db.database })
}))

app.get('/api/public/today', wrap(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT grade, section, start_time, end_time, status, date
     FROM requests
     WHERE date = ? AND status IN ('pending', 'approved')
     ORDER BY start_time`,
    // Today in Lima (MySQL's CURDATE() follows the database server's clock, often UTC).
    [todayISO()],
  )
  res.json({
    ok: true,
    items: rows.map((row) => ({
      date: String(row.date).slice(0, 10),
      startTime: String(row.start_time).slice(0, 5),
      endTime: String(row.end_time).slice(0, 5),
      grade: row.grade,
      section: row.section,
      status: row.status,
    })),
  })
}))

app.post('/api/auth/login', wrap(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase()
  const dni = String(req.body.dni || '').trim()
  if (!email || !dni) {
    return res.status(400).json({ ok: false, error: 'Ingresa tu correo y DNI.' })
  }
  const [rows] = await pool.query('SELECT * FROM users WHERE email = ?', [email])
  const user = rows[0]
  const validCredential = user && (user.dni
    ? /^\d{8}$/.test(dni) && user.dni === dni
    : bcrypt.compareSync(dni, user.password_hash))
  if (!validCredential) {
    return res.status(401).json({ ok: false, error: 'Correo o DNI incorrectos.' })
  }
  if (!user.active) {
    return res.status(403).json({ ok: false, error: 'Tu cuenta está desactivada. Escribe a coordinación.' })
  }
  // «Recordarme» extends the session; otherwise it lasts a school day.
  const token = jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, { expiresIn: req.body.remember === true ? '30d' : '12h' })
  res.json({ ok: true, token, user: mapUser(user) })
}))

app.get('/api/auth/me', requireAuth, wrap(async (req, res) => {
  const [rows] = await pool.query('SELECT id, name, email, dni, profile_photo, role, extra_roles, subject, active, permissions, teaching_level FROM users WHERE id = ?', [req.user.id])
  res.json({ ok: true, user: rows[0] ? mapUser(rows[0]) : req.user })
}))

app.get('/api/profile', requireAuth, wrap(async (req, res) => {
  const [rows] = await pool.query('SELECT id, name, email, dni, profile_photo, role, extra_roles, subject, active, permissions, teaching_level FROM users WHERE id = ?', [req.user.id])
  if (!rows[0]) return res.status(404).json({ ok: false, error: 'No se encontró el perfil.' })
  res.json({ ok: true, user: mapUser(rows[0]) })
}))

app.patch('/api/profile', requireAuth, wrap(async (req, res) => {
  const name = String(req.body.name || '').trim()
  const email = String(req.body.email || '').trim().toLowerCase()
  const dni = String(req.body.dni || '').trim()
  if (name.length < 5) return res.status(400).json({ ok: false, error: 'Escribe nombre y apellido.' })
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ ok: false, error: 'El correo no es válido.' })
  }
  if (!/^\d{8}$/.test(dni)) {
    return res.status(400).json({ ok: false, error: 'El DNI debe tener exactamente 8 dígitos.' })
  }
  const [duplicateEmail] = await pool.query('SELECT id FROM users WHERE email = ? AND id <> ?', [email, req.user.id])
  if (duplicateEmail.length) return res.status(409).json({ ok: false, error: 'Ese correo ya está registrado.' })
  const [duplicateDni] = await pool.query('SELECT id FROM users WHERE dni = ? AND id <> ?', [dni, req.user.id])
  if (duplicateDni.length) return res.status(409).json({ ok: false, error: 'Ese DNI ya está asociado a otra cuenta.' })
  await pool.query('UPDATE users SET name = ?, email = ?, dni = ? WHERE id = ?', [name, email, dni, req.user.id])
  const [rows] = await pool.query('SELECT id, name, email, dni, profile_photo, role, extra_roles, subject, active, permissions, teaching_level FROM users WHERE id = ?', [req.user.id])
  res.json({ ok: true, user: mapUser(rows[0]) })
}))

app.get('/api/bootstrap', requireAuth, wrap(async (req, res) => {
  const [users, requests, notifications] = await Promise.all([
    pool.query(`SELECT id, name, email, ${canSee(req.user, 'usuarios') ? `dni, ${USER_PROFILE_COLUMNS}, permissions, ` : ''}profile_photo, role, extra_roles, subject, active FROM users ORDER BY role DESC, name`),
    loadRequests(req.user),
    pool.query(
      'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 30',
      [req.user.id],
    ),
  ])
  res.json({
    ok: true,
    users: users[0].map(mapUser),
    rolePermissions: rolePermissions(),
    customRoles: customRoleList(),
    requests,
    notifications: notifications[0].map(mapNotification),
  })
}))

app.post('/api/requests', requireAuth, wrap(async (req, res) => {
  if (req.user.role !== 'teacher') {
    return res.status(403).json({ ok: false, error: 'Tu cuenta no puede enviar solicitudes.' })
  }
  const input = normalizeInput(req.body)
  if (!GRADES.includes(input.grade) || !SECTIONS.includes(input.section)) {
    return res.status(400).json({ ok: false, error: 'Grado o grupo no válido.' })
  }

  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const roomId = await resolveRoomId(input.roomId)
    input.roomId = roomId
    const levels = levelsFor(await teacherLevel(req.user.id))
    if (levels) {
      const [[room]] = await connection.query('SELECT level FROM rooms WHERE id = ?', [roomId])
      if (!levels.includes(room?.level)) {
        await connection.rollback()
        return res.status(403).json({ ok: false, error: `Solo puedes reservar salas de ${levels.join(' y ')}.` })
      }
    }
    const [locked] = await connection.query(
      `SELECT * FROM requests WHERE date = ? AND room_id = ? AND status IN ('pending', 'approved') FOR UPDATE`,
      [input.date, roomId],
    )
    const [mine] = await connection.query(
      `SELECT * FROM requests WHERE teacher_id = ? AND date = ? AND status IN ('pending', 'approved')`,
      [req.user.id, input.date],
    )
    const visible = uniqueRows([...locked, ...mine]).map(mapRequest)
    const check = validateRequest(visible, input, { teacherId: req.user.id })
    const blocked = await fixedHits(connection, { date: input.date, startTime: input.startTime, endTime: input.endTime, roomId })
    if (!check.ok || blocked.length) {
      await connection.rollback()
      return res.status(400).json({
        ok: false,
        error: blocked.length
          ? `Ese horario ya está ocupado por el horario fijo de ${blocked[0].teacher_name}.`
          : firstError(check.errors),
        errors: check.errors,
        conflicts: check.conflicts,
      })
    }
    const [created] = await connection.query(
      `INSERT INTO requests
        (teacher_id, room_id, date, start_time, end_time, grade, section, students, purpose, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user.id, roomId, input.date, input.startTime, input.endTime, input.grade, input.section, Number(input.students), input.purpose.trim(), (input.notes || '').trim()],
    )
    const when = `${formatLongDate(input.date)}, ${input.startTime}–${input.endTime}`
    await notify(connection, await adminIds(connection), {
      title: 'Nueva solicitud',
      body: `${req.user.name} pidió la sala el ${when}, ${input.grade} ${input.section}.`,
      href: '/admin/solicitudes',
    })
    await connection.commit()
    const request = await findRequest(created.insertId)
    res.status(201).json({ ok: true, request })
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}))

app.post('/api/requests/:id/cancel', requireAuth, wrap(async (req, res) => {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [rows] = await connection.query('SELECT * FROM requests WHERE id = ? FOR UPDATE', [req.params.id])
    const current = rows[0] ? mapRequest(rows[0]) : null
    if (!current) {
      await connection.rollback()
      return res.status(404).json({ ok: false, error: 'La solicitud ya no existe.' })
    }
    const isAdmin = req.user.role === 'admin'
    if (!isAdmin && current.teacherId !== req.user.id) {
      await connection.rollback()
      return res.status(403).json({ ok: false, error: 'Solo puedes cancelar tus solicitudes.' })
    }
    if (current.status !== 'pending' && current.status !== 'approved') {
      await connection.rollback()
      return res.status(400).json({ ok: false, error: 'Esta solicitud ya no se puede cancelar.' })
    }
    if (current.status === 'approved' && isPastEnd(current.date, current.endTime)) {
      await connection.rollback()
      return res.status(400).json({ ok: false, error: 'La clase ya finalizó.' })
    }
    await connection.query(
      `UPDATE requests SET status = 'cancelled', decided_at = NOW() WHERE id = ?`,
      [current.id],
    )
    const when = `${formatLongDate(current.date)}, ${current.startTime}–${current.endTime}`
    if (isAdmin) {
      await notify(connection, [current.teacherId], {
        title: 'Horario liberado',
        body: `Coordinación canceló la reserva del ${when}.`,
        href: '/panel/solicitudes',
      })
    } else {
      await notify(connection, await adminIds(connection), {
        title: 'Solicitud cancelada',
        body: `${req.user.name} canceló el ${when}. El horario quedó libre.`,
        href: '/admin/solicitudes',
      })
    }
    await connection.commit()
    res.json({ ok: true })
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}))

app.post('/api/requests/:id/decide', requireAuth, requireAdmin, wrap(async (req, res) => {
  const status = req.body.status
  const adminNote = String(req.body.adminNote || '').trim()
  if (status !== 'approved' && status !== 'rejected') {
    return res.status(400).json({ ok: false, error: 'Decisión no válida.' })
  }
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [rows] = await connection.query('SELECT * FROM requests WHERE id = ? FOR UPDATE', [req.params.id])
    const current = rows[0] ? mapRequest(rows[0]) : null
    if (!current || current.status !== 'pending') {
      await connection.rollback()
      return res.status(400).json({ ok: false, error: 'Esta solicitud ya fue resuelta.' })
    }
    if (status === 'rejected' && !adminNote) {
      await connection.rollback()
      return res.status(400).json({ ok: false, error: 'Escribe el motivo del rechazo.' })
    }
    if (status === 'approved') {
      if (isPastEnd(current.date, current.endTime)) {
        await connection.rollback()
        return res.status(400).json({ ok: false, error: 'Ese horario ya pasó. Rechaza la solicitud.' })
      }
      const [locked] = await connection.query(
        `SELECT * FROM requests WHERE date = ? AND room_id = ? AND status IN ('pending', 'approved') FOR UPDATE`,
        [current.date, current.roomId],
      )
      const conflicts = conflictingRequests(locked.map(mapRequest), {
        date: current.date,
        start: current.startTime,
        end: current.endTime,
        ignoreId: current.id,
        roomId: current.roomId,
      })
      const blocked = await fixedHits(connection, {
        date: current.date,
        startTime: current.startTime,
        endTime: current.endTime,
        roomId: current.roomId,
      })
      if (blocked.length) {
        await connection.rollback()
        return res.status(409).json({
          ok: false,
          error: `Ese horario pertenece al horario fijo de ${blocked[0].teacher_name}.`,
        })
      }
      if (conflicts.length) {
        await connection.rollback()
        return res.status(409).json({
          ok: false,
          error: 'El horario se cruza con otra solicitud activa.',
          conflicts,
        })
      }
    }
    await connection.query(
      'UPDATE requests SET status = ?, admin_note = ?, decided_at = NOW() WHERE id = ?',
      [status, adminNote, current.id],
    )
    const when = `${formatLongDate(current.date)}, ${current.startTime}–${current.endTime}`
    await notify(connection, [current.teacherId], {
      title: status === 'approved' ? 'Solicitud aprobada' : 'Solicitud rechazada',
      body: status === 'approved'
        ? `Tu clase del ${when} quedó confirmada.`
        : `Tu pedido del ${when} fue rechazado. ${adminNote}`,
      href: '/panel/solicitudes',
    })
    await connection.commit()
    res.json({ ok: true })
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}))

const USER_PROFILE_COLUMNS = "first_names, last_names, DATE_FORMAT(birth_date, '%Y-%m-%d') AS birth_date, gender, phone, employment_condition, teaching_level, notes, DATE_FORMAT(created_at, '%Y-%m-%d') AS created_on"

const GENDERS = ['Femenino', 'Masculino', 'Otro', 'Prefiero no decir']
/** 'Ambos' = teaches in Primaria and Secundaria. */
const TEACHING_LEVELS = ['Primaria', 'Secundaria', 'Ambos']
const CONDITIONS = ['Nombrado', 'Contratado', 'Reasignado', 'Destacado', 'Practicante', 'Otro']

/** Optional profile data; full name is rebuilt from first and last names when both are given. */
function profileInput(body) {
  const firstNames = String(body.firstNames || '').trim().slice(0, 120)
  const lastNames = String(body.lastNames || '').trim().slice(0, 120)
  const birthDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.birthDate || '')) ? body.birthDate : null
  const has = (key) => Object.prototype.hasOwnProperty.call(body, key)
  return {
    provided: has('firstNames'),
    // Contact fields can be sent on their own (the Usuarios view edits only these).
    has: { gender: has('gender'), phone: has('phone'), employmentCondition: has('employmentCondition'), teachingLevel: has('teachingLevel'), notes: has('notes'), birthDate: has('birthDate') },
    firstNames,
    lastNames,
    fullName: firstNames && lastNames ? `${firstNames} ${lastNames}` : '',
    birthDate,
    gender: GENDERS.includes(body.gender) ? body.gender : '',
    phone: String(body.phone || '').replace(/[^\d+\s-]/g, '').trim().slice(0, 30),
    employmentCondition: CONDITIONS.includes(body.employmentCondition) ? body.employmentCondition : '',
    teachingLevel: TEACHING_LEVELS.includes(body.teachingLevel) ? body.teachingLevel : '',
    notes: String(body.notes || '').trim().slice(0, 500),
  }
}

const ROLES = ['admin', 'teacher', 'director', 'auxiliar', 'psicologo']
const STAFF = ['admin', 'director', 'auxiliar', 'psicologo']
const ROLE_SUBJECT = { admin: 'Coordinación académica', director: 'Dirección', auxiliar: 'Auxiliar de educación', psicologo: 'Psicología' }
/** Text shown under a staff member's name: the built-in description, or the name of a created role. */
const roleSubject = (role) => ROLE_SUBJECT[role] || customRoleList().find((item) => item.key === role)?.label || 'Personal'

app.post('/api/users', requireAuth, requireAdmin, wrap(async (req, res) => {
  const profile = profileInput(req.body)
  const name = profile.fullName || String(req.body.name || '').trim()
  const email = String(req.body.email || '').trim().toLowerCase()
  const dni = String(req.body.dni || '').trim()
  const role = String(req.body.role || 'teacher')
  if (!ROLES.includes(role) && !isCustomRole(role)) return res.status(400).json({ ok: false, error: 'El rol seleccionado no es válido.' })
  if (role === 'admin' && req.user.role !== 'admin') return res.status(403).json({ ok: false, error: 'Solo Coordinación CIST puede crear cuentas de coordinación.' })
  const subject = role === 'teacher' ? String(req.body.subject || '').trim() : roleSubject(role)
  if (name.length < 5) return res.status(400).json({ ok: false, error: 'Escribe nombre y apellido.' })
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ ok: false, error: 'El correo no es válido.' })
  if (role === 'teacher' && subject.length < 3) return res.status(400).json({ ok: false, error: 'Indica el área o asignatura.' })
  if (subject.length > 255) return res.status(400).json({ ok: false, error: 'Las áreas o cursos admiten hasta 255 caracteres en total.' })
  if (!/^\d{8}$/.test(dni)) return res.status(400).json({ ok: false, error: 'El DNI debe tener exactamente 8 dígitos.' })
  const [dup] = await pool.query('SELECT id, email, dni FROM users WHERE email = ? OR dni = ?', [email, dni])
  if (dup.some((item) => item.email === email)) return res.status(409).json({ ok: false, error: 'Ese correo ya está registrado.' })
  if (dup.some((item) => item.dni === dni)) return res.status(409).json({ ok: false, error: 'Ese DNI ya está asociado a otra cuenta.' })
  const [created] = await pool.query(
    `INSERT INTO users (name, email, dni, password_hash, role, subject, first_names, last_names, birth_date, gender, phone, employment_condition, teaching_level, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [name, email, dni, bcrypt.hashSync(randomBytes(32).toString('hex'), 10), role, subject, profile.firstNames, profile.lastNames, profile.birthDate, profile.gender, profile.phone, profile.employmentCondition, profile.teachingLevel, profile.notes],
  )
  const [rows] = await pool.query(`SELECT id, name, email, dni, profile_photo, role, extra_roles, subject, active, permissions, ${USER_PROFILE_COLUMNS} FROM users WHERE id = ?`, [created.insertId])
  const user = mapUser(rows[0])
  res.status(201).json({ ok: true, user, ...(role === 'teacher' ? { teacher: user } : {}) })
}))

/** Coordinación accounts can only be changed by Coordinación (their email and DNI are the login). */
async function mayManage(req, targetId) {
  if (req.user.role === 'admin') return true
  const [rows] = await pool.query('SELECT role FROM users WHERE id = ?', [targetId])
  return rows[0]?.role !== 'admin'
}

app.patch('/api/users/:id', requireAuth, requireAdmin, wrap(async (req, res) => {
  if (!(await mayManage(req, req.params.id))) return res.status(403).json({ ok: false, error: 'Solo Coordinación CIST puede modificar cuentas de coordinación.' })
  const profile = profileInput(req.body)
  const name = profile.fullName || String(req.body.name || '').trim()
  const email = String(req.body.email || '').trim().toLowerCase()
  const subject = String(req.body.subject || '').trim()
  const dni = String(req.body.dni || '').trim()
  if (name.length < 5) return res.status(400).json({ ok: false, error: 'Escribe nombre y apellido.' })
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ ok: false, error: 'El correo no es válido.' })
  if (!/^\d{8}$/.test(dni)) return res.status(400).json({ ok: false, error: 'El DNI debe tener exactamente 8 dígitos.' })
  const [targets] = await pool.query('SELECT id, role FROM users WHERE id = ?', [req.params.id])
  const target = targets[0]
  if (!target) return res.status(404).json({ ok: false, error: 'El usuario no existe.' })
  // Staff accounts can switch between staff roles; teachers stay teachers.
  let role = target.role
  if (target.role !== 'teacher' && req.body.role) {
    role = String(req.body.role)
    if (!STAFF.includes(role) && !isCustomRole(role)) return res.status(400).json({ ok: false, error: 'El rol seleccionado no es válido.' })
    if ((role === 'admin' || target.role === 'admin') && role !== target.role && req.user.role !== 'admin') {
      return res.status(403).json({ ok: false, error: 'Solo Coordinación CIST puede otorgar o quitar el rol de coordinación.' })
    }
    if (Number(target.id) === Number(req.user.id) && role !== 'admin') {
      return res.status(400).json({ ok: false, error: 'No puedes quitarte el rol de coordinación a ti mismo.' })
    }
  }
  if (subject.length > 255) return res.status(400).json({ ok: false, error: 'Las áreas o cursos admiten hasta 255 caracteres en total.' })
  if (target.role === 'teacher' && subject.length < 3) {
    return res.status(400).json({ ok: false, error: 'Indica el área o asignatura.' })
  }
  const [duplicateEmail] = await pool.query('SELECT id FROM users WHERE email = ? AND id <> ?', [email, req.params.id])
  if (duplicateEmail.length) return res.status(409).json({ ok: false, error: 'Ese correo ya está registrado.' })
  const [duplicate] = await pool.query('SELECT id FROM users WHERE dni = ? AND id <> ?', [dni, req.params.id])
  if (duplicate.length) return res.status(409).json({ ok: false, error: 'Ese DNI ya está asociado a otra cuenta.' })
  const [result] = await pool.query(
    // Profile columns only change when the form sends them (the Usuarios view does not).
    `UPDATE users SET name = ?, email = ?, subject = ?, dni = ?, role = ?,
       first_names = IF(?, ?, first_names), last_names = IF(?, ?, last_names), birth_date = IF(?, ?, birth_date),
       gender = IF(?, ?, gender), phone = IF(?, ?, phone), employment_condition = IF(?, ?, employment_condition), teaching_level = IF(?, ?, teaching_level), notes = IF(?, ?, notes)
     WHERE id = ?`,
    [name, email, role === 'teacher' ? subject : roleSubject(role), dni, role,
      profile.provided, profile.firstNames, profile.provided, profile.lastNames,
      profile.has.birthDate, profile.birthDate, profile.has.gender, profile.gender, profile.has.phone, profile.phone,
      profile.has.employmentCondition, profile.employmentCondition, profile.has.teachingLevel, profile.teachingLevel, profile.has.notes, profile.notes,
      req.params.id],
  )
  if (!result.affectedRows) {
    const [rows] = await pool.query('SELECT id FROM users WHERE id = ?', [req.params.id])
    if (!rows.length) return res.status(404).json({ ok: false, error: 'El usuario no existe.' })
  }
  const [rows] = await pool.query(`SELECT id, name, email, dni, profile_photo, role, extra_roles, subject, active, permissions, ${USER_PROFILE_COLUMNS} FROM users WHERE id = ?`, [req.params.id])
  res.json({ ok: true, user: mapUser(rows[0]) })
}))

/** Custom module permissions of a staff account. Only Coordinación CIST assigns them (no self-escalation). */
app.patch('/api/users/:id/permissions', requireAuth, wrap(async (req, res) => {
  if (req.user.role !== 'admin' || !can(req.user, 'usuarios', 'edit')) return res.status(403).json({ ok: false, error: 'Solo el administrador (Coordinación CIST) puede asignar permisos.' })
  const [targets] = await pool.query('SELECT id, role FROM users WHERE id = ?', [req.params.id])
  const target = targets[0]
  if (!target) return res.status(404).json({ ok: false, error: 'El usuario no existe.' })
  // Nobody changes their own permissions, so the system always keeps an administrator with full access.
  if (Number(target.id) === Number(req.user.id)) return res.status(400).json({ ok: false, error: 'No puedes cambiar tus propios permisos.' })
  // null (or an empty object) restores the role's defaults.
  const permissions = req.body.permissions === null ? null : parsePermissions(req.body.permissions)
  await pool.query('UPDATE users SET permissions = ? WHERE id = ?', [permissions ? JSON.stringify(permissions) : null, req.params.id])
  // Additional roles chosen with the role checkboxes (the main role stays in `role`).
  if (req.body.roles !== undefined) {
    const extra = parseRoles(req.body.roles).filter((role) => role !== target.role)
    await pool.query('UPDATE users SET extra_roles = ? WHERE id = ?', [extra.length ? JSON.stringify(extra) : null, req.params.id])
  }
  res.json({ ok: true, permissions })
}))

/** Default permissions of a role. Only Coordinación CIST edits them; `null` restores the built-in defaults. */
app.put('/api/roles/:role/permissions', requireAuth, wrap(async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ ok: false, error: 'Solo Coordinación CIST puede modificar los permisos de los roles.' })
  const { role } = req.params
  if (!EDITABLE_ROLES.includes(role)) return res.status(400).json({ ok: false, error: 'Los permisos de este rol no se pueden modificar.' })
  const actions = req.body.permissions === null ? null : parsePermissions(req.body.permissions)
  // Whole modules (with all their views) that differ from the role's original permissions.
  const changed = actions ? permissionDiff({ ...roleOriginal(role), ...actions }, roleOriginal(role)) : {}
  if (Object.keys(changed).length) {
    await pool.query('INSERT INTO role_permissions (role, permissions, updated_by) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE permissions = VALUES(permissions), updated_by = VALUES(updated_by)',
      [role, JSON.stringify(changed), req.user.id])
  } else {
    await pool.query('DELETE FROM role_permissions WHERE role = ?', [role])
  }
  setRolePermissions({ ...rolePermissions(), [role]: Object.keys(changed).length ? changed : null })
  res.json({ ok: true, rolePermissions: rolePermissions() })
}))

/** Name and description of a created role, validated; `key` is the role being edited (so it can keep its own name). */
function customRoleInput(body, key) {
  const label = String(body.label || '').trim().replace(/\s+/g, ' ').slice(0, 60)
  const description = String(body.description || '').trim().slice(0, 255)
  if (label.length < 3) return { error: 'Escribe un nombre para el rol (mínimo 3 caracteres).' }
  const taken = [...Object.values(BUILTIN_ROLE_LABELS), ...customRoleList().filter((item) => item.key !== key).map((item) => item.label)]
  if (taken.some((item) => item.toLowerCase() === label.toLowerCase())) return { error: 'Ya existe un rol con ese nombre.' }
  const permissions = parsePermissions(body.permissions) || {}
  return { label, description, permissions: JSON.stringify(permissions) }
}
const BUILTIN_ROLE_LABELS = { admin: 'Coordinación CIST', director: 'Directora', auxiliar: 'Auxiliar', psicologo: 'Psicología', teacher: 'Docente' }

/** Creates a role with its own permissions. Only Coordinación CIST. */
app.post('/api/roles', requireAuth, wrap(async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ ok: false, error: 'Solo Coordinación CIST puede crear roles.' })
  const input = customRoleInput(req.body)
  if (input.error) return res.status(400).json({ ok: false, error: input.error })
  const key = `r_${randomBytes(4).toString('hex')}`
  await pool.query('INSERT INTO custom_roles (role_key, label, description, permissions, updated_by) VALUES (?, ?, ?, ?, ?)',
    [key, input.label, input.description, input.permissions, req.user.id])
  const customRoles = await loadCustomRoles()
  res.status(201).json({ ok: true, role: customRoles.find((item) => item.key === key), customRoles })
}))

/** Renames a created role or changes its permissions. */
app.put('/api/roles/:key', requireAuth, wrap(async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ ok: false, error: 'Solo Coordinación CIST puede modificar roles.' })
  const { key } = req.params
  if (!isCustomRole(key)) return res.status(404).json({ ok: false, error: 'El rol no existe o no se puede modificar.' })
  const input = customRoleInput(req.body, key)
  if (input.error) return res.status(400).json({ ok: false, error: input.error })
  await pool.query('UPDATE custom_roles SET label = ?, description = ?, permissions = ?, updated_by = ? WHERE role_key = ?',
    [input.label, input.description, input.permissions, req.user.id, key])
  // Staff whose main role is this one show its name under theirs.
  await pool.query('UPDATE users SET subject = ? WHERE role = ?', [input.label, key])
  res.json({ ok: true, customRoles: await loadCustomRoles() })
}))

/** Deletes a created role, only when no account uses it. */
app.delete('/api/roles/:key', requireAuth, wrap(async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ ok: false, error: 'Solo Coordinación CIST puede eliminar roles.' })
  const { key } = req.params
  if (!isCustomRole(key)) return res.status(404).json({ ok: false, error: 'El rol no existe o no se puede eliminar.' })
  const [used] = await pool.query('SELECT COUNT(*) AS total FROM users WHERE role = ? OR extra_roles LIKE ?', [key, `%"${key}"%`])
  const total = Number(used[0].total)
  if (total) return res.status(409).json({ ok: false, error: `No se puede eliminar: ${total === 1 ? '1 usuario tiene' : `${total} usuarios tienen`} este rol. Quítaselo primero.` })
  await pool.query('DELETE FROM custom_roles WHERE role_key = ?', [key])
  res.json({ ok: true, customRoles: await loadCustomRoles() })
}))

app.post('/api/users/:id/active', requireAuth, requireAdmin, wrap(async (req, res) => {
  if (!(await mayManage(req, req.params.id))) return res.status(403).json({ ok: false, error: 'Solo Coordinación CIST puede modificar cuentas de coordinación.' })
  const active = req.body.active ? 1 : 0
  if (Number(req.params.id) === Number(req.user.id)) return res.status(400).json({ ok: false, error: 'No puedes desactivar tu propia cuenta.' })
  const [result] = await pool.query('UPDATE users SET active = ? WHERE id = ?', [active, req.params.id])
  if (!result.affectedRows) return res.status(404).json({ ok: false, error: 'Usuario no encontrado.' })
  res.json({ ok: true })
}))

app.delete('/api/users/:id', requireAuth, requireAdmin, wrap(async (req, res) => {
  if (!(await mayManage(req, req.params.id))) return res.status(403).json({ ok: false, error: 'Solo Coordinación CIST puede modificar cuentas de coordinación.' })
  if (Number(req.params.id) === Number(req.user.id)) {
    return res.status(400).json({ ok: false, error: 'No puedes eliminar tu propia cuenta.' })
  }
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [users] = await connection.query('SELECT id FROM users WHERE id = ? FOR UPDATE', [req.params.id])
    if (!users.length) {
      await connection.rollback()
      return res.status(404).json({ ok: false, error: 'El usuario no existe.' })
    }
    const [references] = await connection.query(
      `SELECT
         (SELECT COUNT(*) FROM requests WHERE teacher_id = ?) AS requests,
         (SELECT COUNT(*) FROM fixed_schedules WHERE teacher_id = ?) AS schedules`,
      [req.params.id, req.params.id],
    )
    if (Number(references[0].requests) > 0 || Number(references[0].schedules) > 0) {
      await connection.rollback()
      return res.status(409).json({
        ok: false,
        error: 'No se puede eliminar: el usuario tiene solicitudes u horarios fijos asociados. Desactiva la cuenta para conservar el historial.',
      })
    }
    await connection.query('UPDATE equipment SET responsible_id = NULL WHERE responsible_id = ?', [req.params.id])
    await connection.query('UPDATE maintenance SET responsible_id = NULL WHERE responsible_id = ?', [req.params.id])
    await connection.query('UPDATE incidents SET assignee_id = NULL WHERE assignee_id = ?', [req.params.id])
    await connection.query('DELETE FROM teacher_assignments WHERE teacher_id = ?', [req.params.id])
    await connection.query('DELETE FROM users WHERE id = ?', [req.params.id])
    await connection.commit()
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
  res.json({ ok: true })
}))

app.post('/api/notifications/read', requireAuth, wrap(async (req, res) => {
  if (req.body.all) {
    await pool.query('UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND read_at IS NULL', [req.user.id])
  } else {
    await pool.query(
      'UPDATE notifications SET read_at = NOW() WHERE id = ? AND user_id = ?',
      [req.body.id, req.user.id],
    )
  }
  const [rows] = await pool.query(
    'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 30',
    [req.user.id],
  )
  res.json({ ok: true, notifications: rows.map(mapNotification) })
}))

if (process.env.NODE_ENV !== 'production') {
  app.post('/api/demo/reset', requireAuth, requireAdmin, wrap(async (_req, res) => {
    await resetAndSeed()
    await ensureCampus()
    await ensureAttendance()
    await ensurePsychology()
    await ensureAssets()
    await ensureActivities()
    await ensureParents()
    await ensureDocuments()
    await ensureGuardianMeetings()
    await ensureClassAttendance()
    await ensureMesaPartes()
    await ensureMallas()
    await ensureTransfers()
    await ensureLoans()
    await ensureAcademic()
    await ensureRoles()
    res.json({ ok: true })
  }))
}

app.use(express.static(frontendDirectory))
app.use((req, res, next) => {
  if (
    req.method !== 'GET'
    || req.path === '/api'
    || req.path.startsWith('/api/')
    || !req.accepts('html')
  ) {
    return next()
  }
  res.sendFile('index.html', { root: frontendDirectory }, next)
})

app.use((error, _req, res, _next) => {
  console.error(error)
  if (error?.status === 400) {
    return res.status(400).json({ ok: false, error: error.message })
  }
  const connectionError = [
    'ECONNREFUSED',
    'ETIMEDOUT',
    'EHOSTUNREACH',
    'ENOTFOUND',
    'PROTOCOL_CONNECTION_LOST',
  ].includes(error?.code)
  res.status(500).json({
    ok: false,
    error: connectionError
      ? 'No hay conexión con el servidor MySQL configurado. Verifica el host, el puerto y el acceso de red.'
      : 'No se pudo completar la operación.',
  })
})

initDb()
  .then(async () => {
    await ensureCampus()
    await ensureAttendance()
    await ensurePsychology()
    await ensureAssets()
    await ensureActivities()
    await ensureParents()
    await ensureDocuments()
    await ensureGuardianMeetings()
    await ensureClassAttendance()
    await ensureMesaPartes()
    await ensureMallas()
    await ensureTransfers()
    await ensureLoans()
    await ensureAcademic()
    await ensureRoles()
    app.listen(config.port, '0.0.0.0', () => {
      console.log(`API de Nodo escuchando en el puerto ${config.port}`)
      console.log(`Base de datos ${config.db.database} en ${config.db.host}:${config.db.port}`)
    })
  })
  .catch((error) => {
    console.error('No se pudo preparar MySQL.')
    console.error(`Código del error: ${error.code || 'sin código'}`)
    if (['ECONNREFUSED', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENOTFOUND'].includes(error.code)) {
      console.error('Verifica DB_HOST, DB_PORT y que el servicio MySQL permita conexiones desde esta aplicación.')
    } else if (error.code === 'ER_BAD_DB_ERROR') {
      console.error('La base de datos indicada por DB_NAME no existe en ese servidor.')
    } else if (error.code === 'ER_ACCESS_DENIED_ERROR') {
      console.error('Verifica DB_USER y DB_PASSWORD en las variables de entorno del servicio.')
    } else {
      console.error('Verifica las credenciales y permisos de la base de datos configurada.')
    }
    process.exit(1)
  })

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token) return res.status(401).json({ ok: false, error: 'Inicia sesión.' })
  try {
    const payload = jwt.verify(token, config.jwtSecret)
    if (payload.kind === 'guardian') return res.status(401).json({ ok: false, error: 'Inicia sesión.' })
    const [rows] = await pool.query(
      'SELECT id, name, email, dni, profile_photo, role, extra_roles, subject, active, permissions FROM users WHERE id = ? AND active = 1',
      [payload.sub],
    )
    if (!rows[0]) return res.status(401).json({ ok: false, error: 'Tu sesión ya no es válida.' })
    req.user = mapUser(rows[0])
    // Per-user permissions: writes need «Editar» on their module, private modules need «Ver» to read.
    const denied = apiAccessError(req.user, req.method, req.originalUrl.split('?')[0])
    if (denied) return res.status(403).json({ ok: false, error: denied })
    next()
  } catch {
    return res.status(401).json({ ok: false, error: 'Inicia sesión de nuevo.' })
  }
}

function requireAdmin(req, res, next) {
  // Coordinación, or anyone with the action this request needs on its module (create / edit / delete).
  if (req.user.role === 'admin') return next()
  const module = moduleForApi(req.originalUrl.split('?')[0])
  const path = req.originalUrl.split('?')[0]
  if (module && can(req.user, module, actionForRequest(req.method, path))) return next()
  return res.status(403).json({ ok: false, error: module ? 'No tienes permiso para esta acción en este módulo.' : 'Solo coordinación puede hacer esto.' })
}

async function loadRequests(user) {
  const sql = `SELECT r.*, rooms.name AS room_name
    FROM requests r LEFT JOIN rooms ON rooms.id = r.room_id`
  const [rows] = canSee(user, 'reservas')
    ? await pool.query(`${sql} ORDER BY r.date, r.start_time`)
    : await pool.query(
      `${sql} WHERE r.status IN ('pending', 'approved') OR r.teacher_id = ? ORDER BY r.date, r.start_time`,
      [user.id],
    )
  return rows.map(mapRequest)
}

async function findRequest(id) {
  const [rows] = await pool.query(
    `SELECT r.*, rooms.name AS room_name FROM requests r LEFT JOIN rooms ON rooms.id = r.room_id WHERE r.id = ?`,
    [id],
  )
  return rows[0] ? mapRequest(rows[0]) : null
}

async function resolveRoomId(value) {
  const id = Number(value)
  if (id) {
    const [rows] = await pool.query(
      'SELECT id FROM rooms WHERE id = ? AND is_computer_room = 1',
      [id],
    )
    if (rows[0]) return rows[0].id
  }
  const error = new Error('Selecciona una sala exclusiva de cómputo disponible.')
  error.status = 400
  throw error
}

async function fixedHits(connection, { date, startTime, endTime, roomId }) {
  const weekday = parseISODate(date).getDay()
  const [rows] = await connection.query(
    `SELECT f.start_time, f.end_time, u.name AS teacher_name
     FROM fixed_schedules f JOIN users u ON u.id = f.teacher_id
     WHERE f.room_id = ? AND f.weekday = ?`,
    [roomId, weekday],
  )
  const start = toMinutes(startTime)
  const end = toMinutes(endTime)
  return rows.filter((row) => rangesOverlap(
    start,
    end,
    toMinutes(String(row.start_time).slice(0, 5)),
    toMinutes(String(row.end_time).slice(0, 5)),
  ))
}

async function adminIds(connection) {
  const [rows] = await connection.query(`SELECT id FROM users WHERE role = 'admin' AND active = 1`)
  return rows.map((row) => row.id)
}

async function notify(connection, userIds, note) {
  const ids = [...new Set(userIds)].filter(Boolean)
  if (!ids.length) return
  await connection.query(
    'INSERT INTO notifications (user_id, title, body, href) VALUES ?',
    [ids.map((id) => [id, note.title, note.body, note.href])],
  )
}

function normalizeInput(body) {
  return {
    roomId: body.roomId,
    date: String(body.date || ''),
    startTime: String(body.startTime || ''),
    endTime: String(body.endTime || ''),
    grade: String(body.grade || ''),
    section: String(body.section || ''),
    students: body.students,
    purpose: String(body.purpose || ''),
    notes: String(body.notes || ''),
  }
}

function firstError(errors) {
  return errors.overlap || errors.limit || errors.date || errors.endTime || errors.students || errors.purpose || errors.grade || errors.section || 'Revisa la solicitud.'
}

function uniqueRows(rows) {
  const seen = new Set()
  return rows.filter((row) => {
    if (seen.has(row.id)) return false
    seen.add(row.id)
    return true
  })
}
