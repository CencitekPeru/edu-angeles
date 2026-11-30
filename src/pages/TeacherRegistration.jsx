import { useEffect, useState } from 'react'
import {
  Briefcase,
  CalendarDays,
  Check,
  FileText,
  GraduationCap,
  IdCard,
  Info,
  Layers,
  Mail,
  Pencil,
  Phone,
  Plus,
  Save,
  Search,
  Trash2,
  UserPlus,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import { useCan } from '../lib/permissions'
import { api } from '../lib/api'
import { CURRICULUM_GRADES, CURRICULUM_SECTIONS } from '../lib/documents'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Choice } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { Filters, PageHeader, Panel, Pill, Table } from './campus/kit'

const AREAS = [
  'Matemática', 'Comunicación', 'Ciencia y Tecnología', 'Ciencias Sociales', 'Desarrollo Personal, Ciudadanía y Cívica',
  'Personal Social', 'Educación Física', 'Arte y Cultura', 'Inglés', 'Educación para el Trabajo', 'Educación Religiosa',
  'Educación Primaria (aula)', 'Computación e Informática', 'Tutoría', 'Psicología',
]
const TEACHING_LEVELS = ['Primaria', 'Secundaria']
/** A teacher may teach several courses; they are stored together as «Matemática / Comunicación». */
const COURSE_SEPARATOR = ' / '
const coursesOf = (subject) => String(subject || '').split(COURSE_SEPARATOR).map((item) => item.trim()).filter(Boolean)
/** Stored level: 'Primaria', 'Secundaria' or 'Ambos' (teaches in both). */
const levelLabel = (level) => (level === 'Ambos' ? 'Primaria y Secundaria' : level || '—')
const levelsOf = (level) => (level === 'Ambos' ? TEACHING_LEVELS : TEACHING_LEVELS.filter((item) => item === level))
const CONDITIONS = ['Nombrado', 'Contratado', 'Reasignado', 'Destacado', 'Practicante', 'Otro']
const GENDERS = ['Femenino', 'Masculino', 'Otro', 'Prefiero no decir']
const emptyForm = { firstNames: '', lastNames: '', dni: '', birthDate: '', gender: '', phone: '', courses: [], otherCourse: '', employmentCondition: '', levels: [], assignments: [], email: '', notes: '' }

function Section({ icon: Icon, title, children }) {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <h3 className="flex items-center gap-2 border-b border-border bg-slate-50 px-4 py-2 text-[15px] font-bold text-foreground dark:bg-muted/60">
        <Icon className="size-[18px] text-primary" /> {title}
      </h3>
      <div className="p-4">{children}</div>
    </section>
  )
}

function F({ label, required, children, className }) {
  return (
    <label className={cn('grid content-start gap-1 text-xs font-semibold text-foreground', className)}>
      <span>{label}{required && <span className="text-destructive"> *</span>}</span>
      {children}
    </label>
  )
}

/** Input or select with a leading icon, matching the reference design. */
function IconField({ icon: Icon, as = 'input', options, className, ...props }) {
  const base = 'h-10 w-full rounded-md border border-input bg-card pl-9 pr-3 text-sm text-foreground shadow-xs outline-none placeholder:text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-ring/40'
  return (
    <div className="relative">
      <Icon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      {as === 'select' ? (
        <select className={cn(base, 'pr-8', !props.value && 'text-muted-foreground', className)} {...props}>
          {options.map((option) => <option key={option.value} value={option.value} className="text-foreground">{option.label}</option>)}
        </select>
      ) : (
        <input className={cn(base, className)} {...props} />
      )}
    </div>
  )
}

/** Adds a typed course to the list (ignoring empty text and repeats). */
function addCourse(courses, text) {
  const course = String(text || '').replaceAll('/', ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
  if (!course || courses.some((item) => item.toLowerCase() === course.toLowerCase())) return courses
  return [...courses, course]
}

/** Several courses: the usual areas as toggles, plus any other course typed in. */
function CoursePicker({ courses, other, onChange, onOther }) {
  const toggle = (course) => onChange(courses.includes(course) ? courses.filter((item) => item !== course) : [...courses, course])
  const extra = courses.filter((course) => !AREAS.includes(course))
  const add = () => { onChange(addCourse(courses, other)); onOther('') }
  return (
    <div className="grid gap-2 font-normal">
      <div className="flex flex-wrap gap-1.5">
        {[...AREAS, ...extra].map((course) => {
          const on = courses.includes(course)
          return (
            <button key={course} type="button" role="checkbox" aria-checked={on} onClick={() => toggle(course)}
              className={cn('flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors', on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-muted')}>
              {on && <Check className="size-3.5" />} {course}
            </button>
          )
        })}
      </div>
      <div className="flex gap-2">
        <div className="flex-1"><IconField icon={Layers} value={other} onChange={(e) => onOther(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }} placeholder="¿Otro curso? Escríbelo y pulsa Añadir" maxLength={80} /></div>
        <Button type="button" variant="outline" className="h-10" disabled={!other.trim()} onClick={add}><Plus /> Añadir</Button>
      </div>
      <span className="text-xs text-muted-foreground">{courses.length ? `${courses.length} seleccionado(s): ${courses.join(COURSE_SEPARATOR)}` : 'Ningún curso seleccionado.'}</span>
    </div>
  )
}

/**
 * Grades and sections a teacher is in charge of. The teacher sees the malla curricular of each one;
 * a teacher with several sections sees all of them.
 */
function AssignmentList({ value, levels, onChange }) {
  const available = levels.length ? levels : TEACHING_LEVELS
  const update = (index, patch) => onChange(value.map((item, position) => {
    if (position !== index) return item
    const next = { ...item, ...patch }
    if (!CURRICULUM_GRADES[next.level].includes(next.grade)) next.grade = CURRICULUM_GRADES[next.level][0]
    return next
  }))
  const duplicate = (item, index) => value.some((other, position) => position < index && other.level === item.level && other.grade === item.grade && other.section === item.section)
  const select = 'h-9 rounded-md border border-input bg-card px-2 text-sm font-normal text-foreground'
  return (
    <div className="grid gap-2 font-normal">
      {value.map((item, index) => (
        <div key={index} className="flex flex-wrap items-center gap-2">
          <select className={select} value={item.level} aria-label="Nivel" onChange={(e) => update(index, { level: e.target.value })}>
            {TEACHING_LEVELS.map((level) => <option key={level} value={level} disabled={!available.includes(level)}>{level}</option>)}
          </select>
          <select className={select} value={item.grade} aria-label="Grado" onChange={(e) => update(index, { grade: e.target.value })}>
            {CURRICULUM_GRADES[item.level].map((grade) => <option key={grade} value={grade}>{grade} grado</option>)}
          </select>
          <select className={select} value={item.section} aria-label="Sección" onChange={(e) => update(index, { section: e.target.value })}>
            {CURRICULUM_SECTIONS.map((section) => <option key={section} value={section}>Sección {section}</option>)}
          </select>
          <Button type="button" variant="ghost" size="icon-sm" className="text-destructive hover:bg-destructive/10" aria-label="Quitar asignación" onClick={() => onChange(value.filter((_, position) => position !== index))}><Trash2 className="size-4" /></Button>
          {duplicate(item, index) && <span className="text-xs text-[#8a5a12]">Repetida: se guardará una sola vez.</span>}
          {!available.includes(item.level) && <span className="text-xs text-destructive">El docente no está marcado en {item.level}.</span>}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...value, { level: available[0], grade: '1°', section: 'A' }])}><Plus /> Añadir grado y sección</Button>
        <span className="text-xs text-muted-foreground">{value.length ? `${value.length} asignación(es). El docente verá la malla curricular de cada una.` : 'Sin asignaciones: el docente no verá mallas curriculares.'}</span>
      </div>
    </div>
  )
}

const pick = (placeholder, list) => [{ value: '', label: placeholder }, ...list.map((value) => ({ value, label: value }))]

function teacherToForm(teacher) {
  const [first = '', ...rest] = String(teacher.name || '').split(' ')
  return {
    firstNames: teacher.firstNames || (teacher.lastNames ? '' : (rest.length >= 2 ? `${first} ${rest.slice(0, rest.length - 2).join(' ')}`.trim() : first)),
    lastNames: teacher.lastNames || (rest.length >= 2 ? rest.slice(-2).join(' ') : rest.join(' ')),
    dni: teacher.dni || '',
    birthDate: teacher.birthDate || '',
    gender: teacher.gender || '',
    phone: teacher.phone || '',
    courses: coursesOf(teacher.subject),
    otherCourse: '',
    employmentCondition: teacher.employmentCondition || '',
    levels: levelsOf(teacher.teachingLevel),
    email: teacher.email || '',
    notes: teacher.notes || '',
  }
}

export default function TeacherRegistration() {
  const { users, requests, addTeacher, updateTeacher, deleteTeacher, setTeacherActive, toast } = useApp()
  const canEdit = useCan()
  const [form, setForm] = useState(emptyForm)
  const [editing, setEditing] = useState(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [open, setOpen] = useState(false)
  const [deletingTeacher, setDeletingTeacher] = useState(null)
  const [deleteError, setDeleteError] = useState('')
  const [deleteConflict, setDeleteConflict] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deactivating, setDeactivating] = useState(false)

  const [filters, setFilters] = useState({ q: '', area: '', level: '', condition: '', status: '' })
  // Grades and sections each teacher has this school year (they decide which mallas curriculares the teacher sees).
  const schoolYear = new Date().getFullYear()
  const [assignments, setAssignments] = useState([])
  const loadAssignments = () => api(`/api/users/assignments?year=${schoolYear}`).then((result) => { if (result.ok) setAssignments(result.assignments) })
  useEffect(() => { loadAssignments() }, [])
  const assignmentsOf = (teacherId) => assignments.filter((item) => item.teacherId === teacherId)

  const teachers = users
    .filter((user) => user.role === 'teacher')
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
  const areaOptions = [...new Set(teachers.flatMap((teacher) => coursesOf(teacher.subject)))].sort((a, b) => a.localeCompare(b, 'es'))
  const term = filters.q.trim().toLowerCase()
  const visibleTeachers = teachers.filter((teacher) => {
    if (term && ![teacher.name, teacher.firstNames, teacher.lastNames, teacher.dni, teacher.email].some((value) => String(value || '').toLowerCase().includes(term))) return false
    if (filters.area && !coursesOf(teacher.subject).includes(filters.area)) return false
    // A teacher of both levels appears under Primaria and under Secundaria.
    if (filters.level && !levelsOf(teacher.teachingLevel).includes(filters.level)) return false
    if (filters.condition && teacher.employmentCondition !== filters.condition) return false
    if (filters.status === 'Habilitado' && !teacher.active) return false
    if (filters.status === 'Inactivo' && teacher.active) return false
    return true
  })
  const hasFilters = Boolean(term || filters.area || filters.level || filters.condition || filters.status)
  const set = (patch) => setForm((current) => ({ ...current, ...patch }))

  function openNew() {
    setForm(emptyForm)
    setEditing(null)
    setError('')
    setOpen(true)
  }

  function editTeacher(teacher) {
    setEditing(teacher)
    setForm({ ...teacherToForm(teacher), assignments: assignmentsOf(teacher.id).map(({ level, grade, section }) => ({ level, grade, section })) })
    setError('')
    setOpen(true)
  }

  async function save(event) {
    event.preventDefault()
    const courses = addCourse(form.courses, form.otherCourse)
    const subject = courses.join(COURSE_SEPARATOR)
    if (!form.firstNames.trim() || !form.lastNames.trim()) return setError('Escribe los nombres y apellidos del docente.')
    if (!/^\d{8}$/.test(form.dni)) return setError('El DNI debe tener exactamente 8 dígitos.')
    if (!courses.length) return setError('Selecciona al menos un área o curso.')
    if (subject.length > 255) return setError('Son demasiados cursos: el total admite hasta 255 caracteres.')
    if (!form.levels.length) return setError('Selecciona el nivel: Primaria, Secundaria o ambos.')
    if (!form.employmentCondition) return setError('Selecciona la condición laboral.')
    const outside = form.assignments.find((item) => !form.levels.includes(item.level))
    if (outside) return setError(`Hay una asignación de ${outside.level}, pero el docente no está marcado en ese nivel.`)
    setSaving(true)
    setError('')
    const payload = {
      firstNames: form.firstNames.trim(),
      lastNames: form.lastNames.trim(),
      dni: form.dni,
      birthDate: form.birthDate,
      gender: form.gender,
      phone: form.phone,
      subject,
      employmentCondition: form.employmentCondition,
      teachingLevel: form.levels.length === 2 ? 'Ambos' : form.levels[0],
      email: form.email.trim(),
      notes: form.notes,
    }
    const result = editing ? await updateTeacher(editing.id, payload) : await addTeacher(payload)
    if (!result.ok) { setSaving(false); return setError(result.error || 'No se pudo guardar al docente.') }
    const teacherId = editing ? editing.id : (result.teacher || result.user).id
    const saved = await api(`/api/users/${teacherId}/assignments`, { method: 'PUT', body: { year: schoolYear, assignments: form.assignments } })
    setSaving(false)
    loadAssignments()
    if (!saved.ok) {
      if (!editing) setEditing(result.teacher || result.user)
      return setError(`Se guardaron los datos del docente, pero no sus grados y secciones: ${saved.error || 'inténtalo de nuevo.'}`)
    }
    toast(editing ? `Datos de ${result.user.name} actualizados.` : `Docente ${(result.teacher || result.user).name} registrado. Ingresará con su correo y su DNI.`)
    setForm(emptyForm)
    setEditing(null)
    setOpen(false)
  }

  async function removeTeacher() {
    if (!deletingTeacher) return
    setDeleting(true)
    setDeleteError('')
    setDeleteConflict(false)
    const result = await deleteTeacher(deletingTeacher.id)
    setDeleting(false)
    if (!result.ok) {
      setDeleteError(result.error || 'No se pudo eliminar al docente.')
      setDeleteConflict(result.status === 409)
      return
    }
    toast(`Docente ${deletingTeacher.name} eliminado.`)
    setDeletingTeacher(null)
  }

  async function deactivateTeacher() {
    if (!deletingTeacher) return
    setDeactivating(true)
    const result = await setTeacherActive(deletingTeacher.id, false)
    setDeactivating(false)
    if (!result.ok) return setDeleteError(result.error || 'No se pudo desactivar al docente.')
    toast(`Acceso de ${deletingTeacher.name} desactivado. Se conservó su historial.`)
    setDeletingTeacher(null)
  }

  return (
    <div className="space-y-5">
      <PageHeader
        icon={GraduationCap}
        title="Docentes"
        description="Administra el cuerpo docente habilitado para la reserva de recursos y salas tecnológicas."
        actions={canEdit && <Button type="button" onClick={openNew}><UserPlus /> Nuevo docente</Button>}
      />

      <Panel title="Padrón de docentes registrados" icon={Users}>
        <Filters className="xl:grid-cols-5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input className="pl-8" placeholder="Buscar por nombre, DNI o correo" aria-label="Buscar docente" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} />
          </div>
          <Choice value={filters.area || 'todas'} onChange={(value) => setFilters({ ...filters, area: value === 'todas' ? '' : value })} options={[{ value: 'todas', label: 'Todas las áreas' }, ...areaOptions.map((item) => ({ value: item, label: item }))]} />
          <Choice value={filters.level || 'todos'} onChange={(value) => setFilters({ ...filters, level: value === 'todos' ? '' : value })} options={[{ value: 'todos', label: 'Todos los niveles' }, ...TEACHING_LEVELS.map((item) => ({ value: item, label: item }))]} />
          <Choice value={filters.condition || 'todas'} onChange={(value) => setFilters({ ...filters, condition: value === 'todas' ? '' : value })} options={[{ value: 'todas', label: 'Todas las condiciones' }, ...CONDITIONS.map((item) => ({ value: item, label: item }))]} />
          <Choice value={filters.status || 'todos'} onChange={(value) => setFilters({ ...filters, status: value === 'todos' ? '' : value })} options={[{ value: 'todos', label: 'Todos los estados' }, { value: 'Habilitado', label: 'Habilitado' }, { value: 'Inactivo', label: 'Inactivo' }]} />
        </Filters>
        <Table
          rows={visibleTeachers}
          empty={hasFilters ? 'No hay docentes que coincidan con los filtros.' : 'No hay docentes registrados en el sistema.'}
          columns={[
            { key: 'name', label: 'Apellidos y nombres', render: (teacher) => (
              <span>
                <span className="block font-medium">{teacher.lastNames ? `${teacher.lastNames}, ${teacher.firstNames}` : teacher.name}</span>
                <span className="text-xs text-muted-foreground">{teacher.email}</span>
              </span>
            ) },
            { key: 'dni', label: 'DNI', render: (teacher) => teacher.dni || '—' },
            { key: 'subject', label: 'Áreas / Cursos', render: (teacher) => (
              <span className="flex max-w-64 flex-wrap gap-1">
                {coursesOf(teacher.subject).map((course) => <span key={course} className="rounded-md border border-border bg-slate-50 px-1.5 py-0.5 text-xs dark:bg-muted">{course}</span>)}
              </span>
            ) },
            { key: 'teachingLevel', label: 'Nivel', render: (teacher) => <span className="whitespace-nowrap">{levelLabel(teacher.teachingLevel)}</span> },
            { key: 'assignments', label: `Grados y secciones ${schoolYear}`, render: (teacher) => {
              const list = assignmentsOf(teacher.id)
              if (!list.length) return <span className="text-xs text-muted-foreground">Sin asignar</span>
              return (
                <span className="flex max-w-56 flex-wrap gap-1">
                  {list.map((item) => <span key={item.id} className="rounded-md border border-border bg-slate-50 px-1.5 py-0.5 text-xs tabular-nums dark:bg-muted" title={item.level}>{item.grade} {item.section} · {item.level.slice(0, 3)}.</span>)}
                </span>
              )
            } },
            { key: 'employmentCondition', label: 'Condición laboral', render: (teacher) => teacher.employmentCondition || '—' },
            { key: 'phone', label: 'Teléfono', render: (teacher) => teacher.phone || '—' },
            { key: 'requests', label: 'Solicitudes', render: (teacher) => <span className="text-xs font-semibold">{requests.filter((request) => request.teacherId === teacher.id).length}</span> },
            { key: 'status', label: 'Estado de acceso', render: (teacher) => <Pill value={teacher.active ? 'Habilitado' : 'Inactivo'} /> },
            {
              key: 'actions',
              label: 'Acciones',
              hidden: !canEdit,
              render: (teacher) => (
                <div className="flex items-center gap-1">
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Editar ${teacher.name}`} title="Editar docente" onClick={() => editTeacher(teacher)}><Pencil className="size-4" /></Button>
                  <Button type="button" variant="ghost" size="icon-sm" className="text-destructive hover:bg-destructive/10" aria-label={`Eliminar ${teacher.name}`} title="Eliminar docente"
                    onClick={() => { setDeletingTeacher(teacher); setDeleteError(''); setDeleteConflict(false) }}>
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              ),
            },
          ]}
        />
      </Panel>

      <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) { setEditing(null); setError('') } }}>
        <DialogContent showCloseButton={false} className="flex max-h-[94vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
          <div className="flex items-start gap-4 border-b border-border px-6 pb-4 pt-5">
            <span className="flex size-12 items-center justify-center rounded-xl border border-border bg-slate-50 text-primary dark:bg-muted"><GraduationCap className="size-6" /></span>
            <div className="flex-1">
              <DialogTitle className="text-2xl font-extrabold">{editing ? 'Editar docente' : 'Nuevo Docente'}</DialogTitle>
              <DialogDescription>{editing ? `Actualiza la información de ${editing.name}.` : 'Registra la información del docente en el sistema.'}</DialogDescription>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Cerrar"><X className="size-5" /></button>
          </div>

          <form id="teacher-form" onSubmit={save} className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-[#f7f8fa] p-5 dark:bg-background">
            <Section icon={UserRound} title="Datos personales">
              <div className="grid gap-3 sm:grid-cols-3">
                <F label="Nombres" required><IconField icon={UserRound} autoFocus value={form.firstNames} onChange={(e) => set({ firstNames: e.target.value })} placeholder="Ingrese nombres" maxLength={120} /></F>
                <F label="Apellidos" required><IconField icon={UserRound} value={form.lastNames} onChange={(e) => set({ lastNames: e.target.value })} placeholder="Ingrese apellidos" maxLength={120} /></F>
                <F label="DNI" required><IconField icon={IdCard} inputMode="numeric" value={form.dni} onChange={(e) => set({ dni: e.target.value.replace(/\D/g, '').slice(0, 8) })} placeholder="Ingrese el número de DNI" maxLength={8} /></F>
                <F label="Fecha de nacimiento"><IconField icon={CalendarDays} type="date" value={form.birthDate} max={new Date().toISOString().slice(0, 10)} onChange={(e) => set({ birthDate: e.target.value })} /></F>
                <F label="Género"><IconField icon={Users} as="select" value={form.gender} onChange={(e) => set({ gender: e.target.value })} options={pick('Seleccione', GENDERS)} /></F>
                <F label="Teléfono"><IconField icon={Phone} type="tel" inputMode="tel" value={form.phone} onChange={(e) => set({ phone: e.target.value.replace(/[^\d+\s-]/g, '').slice(0, 15) })} placeholder="Ingrese número de teléfono" /></F>
              </div>
            </Section>

            <Section icon={GraduationCap} title="Información profesional">
              <div className="grid gap-4">
                <F label="Áreas / Cursos que dicta (puede elegir varios)" required>
                  <CoursePicker courses={form.courses} other={form.otherCourse} onChange={(courses) => set({ courses })} onOther={(otherCourse) => set({ otherCourse })} />
                </F>
                <div className="grid gap-3 sm:grid-cols-2">
                  <F label="Nivel en el que enseña" required>
                    <div className="grid grid-cols-2 gap-2" role="group" aria-label="Nivel en el que enseña">
                      {TEACHING_LEVELS.map((level) => {
                        const on = form.levels.includes(level)
                        return (
                          <button key={level} type="button" role="checkbox" aria-checked={on}
                            onClick={() => set({ levels: on ? form.levels.filter((item) => item !== level) : TEACHING_LEVELS.filter((item) => item === level || form.levels.includes(item)) })}
                            className={cn('flex h-10 items-center justify-center gap-2 rounded-md border text-sm font-semibold transition-colors', on ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card text-foreground hover:bg-muted')}>
                            {on && <Check className="size-4" />} {level}
                          </button>
                        )
                      })}
                    </div>
                    <span className="text-xs font-normal text-muted-foreground">{form.levels.length === 2 ? 'Enseña en ambos niveles: podrá usar las salas de Primaria y de Secundaria.' : 'Marca los dos si enseña en ambos niveles.'}</span>
                  </F>
                  <F label="Condición laboral" required><IconField icon={Briefcase} as="select" value={form.employmentCondition} onChange={(e) => set({ employmentCondition: e.target.value })} options={pick('Seleccione la condición', CONDITIONS)} /></F>
                </div>
                <F label={`Grados y secciones a cargo (${schoolYear})`}>
                  <AssignmentList value={form.assignments} levels={form.levels} onChange={(list) => set({ assignments: list })} />
                </F>
              </div>
            </Section>

            <Section icon={Mail} title="Acceso al sistema">
              <div className="grid items-end gap-3 sm:grid-cols-2">
                <F label="Correo electrónico" required><IconField icon={Mail} type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} placeholder="Ingrese el correo institucional o personal" required /></F>
                <p className="flex items-start gap-2 rounded-lg border border-border bg-slate-50 p-2.5 text-xs text-muted-foreground dark:bg-muted">
                  <Info className="mt-0.5 size-4 shrink-0 text-primary" />
                  El docente ingresará al sistema con este correo y su número de DNI.
                </p>
              </div>
            </Section>

            <Section icon={FileText} title="Observaciones">
              <Textarea value={form.notes} maxLength={500} onChange={(e) => set({ notes: e.target.value })} placeholder="Ingrese observaciones (opcional)" />
            </Section>

            {error && <p role="alert" className="rounded-lg bg-destructive/10 p-2.5 text-xs font-semibold text-destructive">{error}</p>}
          </form>

          <div className="flex justify-end gap-2 border-t border-border bg-card px-6 py-3">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}><X /> Cancelar</Button>
            <Button type="submit" form="teacher-form" disabled={saving}><Save /> {saving ? 'Guardando…' : 'Guardar docente'}</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deletingTeacher)} onOpenChange={(next) => { if (!next && !deleting) { setDeletingTeacher(null); setDeleteError(''); setDeleteConflict(false) } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Eliminar docente</DialogTitle>
            <DialogDescription>
              ¿Seguro que deseas eliminar a {deletingTeacher?.name}? No se podrá eliminar si tiene solicitudes u horarios fijos asociados, para conservar el historial.
            </DialogDescription>
          </DialogHeader>
          {deleteError && (
            <div role="alert" className="space-y-3 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
              <p>{deleteError}</p>
              {deleteConflict && <p className="text-xs">Puedes desactivar su acceso en lugar de eliminarlo; así se conserva el historial y no podrá volver a ingresar.</p>}
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeletingTeacher(null)} disabled={deleting || deactivating}>Cancelar</Button>
            {deleteConflict && <Button type="button" variant="outline" onClick={deactivateTeacher} disabled={deactivating}>{deactivating ? 'Desactivando…' : 'Desactivar acceso'}</Button>}
            <Button type="button" variant="destructive" onClick={removeTeacher} disabled={deleting || deactivating}>{deleting ? 'Eliminando…' : 'Eliminar docente'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
