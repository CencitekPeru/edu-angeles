import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle, Building2, Check, CheckCircle2, CircleDashed, ClipboardList, Clock3, Hourglass, ChevronDown, ChevronLeft, ChevronRight, ClipboardPen, GraduationCap, History, Info, Loader2, RotateCcw, Save, Search, UserRound, Users, X,
} from 'lucide-react'
import { api } from '../../lib/api'
import { useApp } from '../../context/AppContext'
import { ACHIEVEMENT_LEVELS, LEVEL_META, PERIODS, PERIOD_SHORT, areaOf, gradeKey, splitGradeKey } from '../../lib/academic'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { LabeledSelect, LevelRadio, areaChoices, gradeChoices, periodOptions, sectionChoices, yearOptions } from './shared'

const same = (a = {}, b = {}) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].every((key) => (a[key] || null) === (b[key] || null))
}
const filledCount = (results, total) => Array.from({ length: total }, (_, index) => results?.[index + 1]).filter(Boolean).length
const dateTime = (value) => {
  if (!value) return ''
  const [date, time] = String(value).split(' ')
  return `${date.split('-').reverse().join('/')} ${String(time || '').slice(0, 5)}`
}

/**
 * Manual record of results: choose the section and area once, then find a student by name or DNI
 * (or move with the arrows) and mark the level of each competency. Each time a student is selected
 * their saved results are loaded from the server, so nothing is registered twice or replaced by mistake:
 * changing a saved result is marked and asked for before saving.
 */
export default function RecordDialog({ initial, settings, canEditExisting, onClose, onSaved }) {
  const { toast } = useApp()
  const [filters, setFilters] = useState(() => ({
    year: String(initial.year || settings.currentYear),
    period: String(initial.period || 1),
    level: initial.level || 'Secundaria',
    grade: initial.grade && initial.level ? gradeKey(initial.level, initial.grade) : '',
    section: initial.section || '',
    area: initial.area || '',
  }))
  const { level, grade } = { level: filters.level, grade: splitGradeKey(filters.grade).grade }
  const area = areaOf(level, filters.area)
  const competencies = area?.competencies || []
  const ready = Boolean(filters.year && filters.period && grade && filters.section && area)

  const [roster, setRoster] = useState({ students: [], loading: false })
  const [studentId, setStudentId] = useState(null)
  const [saved, setSaved] = useState({})
  const [draft, setDraft] = useState({})
  const [lastUpdate, setLastUpdate] = useState(null)
  const [loadingStudent, setLoadingStudent] = useState(false)
  const [saving, setSaving] = useState(false)
  const [confirmOverwrite, setConfirmOverwrite] = useState(false)
  const [pending, setPending] = useState(null) // action waiting for «save / discard» when there are unsaved changes
  const [advance, setAdvance] = useState(true)
  const [statusVersion, setStatusVersion] = useState(0)

  const dirty = !same(draft, saved)
  const students = roster.students
  const index = students.findIndex((student) => student.id === studentId)
  const student = students[index] || null

  // Section roster with the results of the chosen area (to show who is registered and to move between students).
  const rosterKey = ready ? JSON.stringify([filters.year, filters.period, level, grade, filters.section, filters.area]) : ''
  useEffect(() => {
    if (!rosterKey) { setRoster({ students: [], loading: false }); setStudentId(null); return }
    let active = true
    setRoster((current) => ({ ...current, loading: true }))
    const params = new URLSearchParams({ year: filters.year, period: filters.period, level, grade, section: filters.section, area: filters.area })
    api(`/api/academic/roster?${params}`).then((result) => {
      if (!active) return
      if (!result.ok) { toast(result.error || 'No se pudo cargar la lista de estudiantes.', 'bad'); setRoster({ students: [], loading: false }); return }
      setRoster({ students: result.students, loading: false })
      // Start with the first student who is still missing results.
      const first = result.students.find((item) => filledCount(item.results[filters.area], competencies.length) < competencies.length) || result.students[0]
      setStudentId(first?.id || null)
    })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rosterKey])

  // Fresh results of the selected student, read from the server every time the student changes.
  useEffect(() => {
    if (!studentId || !ready) { setSaved({}); setDraft({}); setLastUpdate(null); return }
    let active = true
    setLoadingStudent(true)
    setConfirmOverwrite(false)
    const params = new URLSearchParams({ studentId, year: filters.year, period: filters.period, area: filters.area })
    api(`/api/academic/results?${params}`).then((result) => {
      if (!active) return
      setLoadingStudent(false)
      if (!result.ok) return toast(result.error || 'No se pudieron cargar los resultados del estudiante.', 'bad')
      setSaved(result.results)
      setDraft(result.results)
      setLastUpdate(result.lastUpdate)
      setRoster((current) => ({ ...current, students: current.students.map((item) => (item.id === studentId ? { ...item, results: { ...item.results, [filters.area]: result.results } } : item)) }))
    })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentId, rosterKey])

  /** Runs `action` now, or asks first when there are unsaved changes. */
  const guard = (action) => (dirty ? setPending(() => action) : action())
  const changeFilter = (key, value) => guard(() => {
    setFilters((current) => {
      const next = { ...current, [key]: value }
      if (key === 'level') { next.grade = ''; next.area = areaOf(value, current.area) ? current.area : '' }
      return next
    })
  })
  const goTo = (id) => { if (id && id !== studentId) guard(() => setStudentId(id)) }

  const overwrites = competencies
    .map((_, offset) => offset + 1)
    .filter((competency) => saved[competency] && (draft[competency] || null) !== saved[competency])

  function pick(competency, value) {
    if (saved[competency] && !canEditExisting) return toast('No tienes permiso para modificar resultados ya registrados.', 'bad')
    setConfirmOverwrite(false)
    setDraft((current) => ({ ...current, [competency]: current[competency] === value ? null : value }))
  }

  async function save({ then } = {}) {
    if (!student || !dirty) return
    if (overwrites.length && !confirmOverwrite) { setConfirmOverwrite(true); return }
    setSaving(true)
    const levels = Object.fromEntries(competencies.map((_, offset) => [offset + 1, draft[offset + 1] || null]))
    const result = await api('/api/academic/results', {
      method: 'POST',
      body: { studentId: student.id, year: Number(filters.year), period: Number(filters.period), area: filters.area, levels, expected: saved },
    })
    setSaving(false)
    setConfirmOverwrite(false)
    if (!result.ok) {
      toast(result.error || 'No se pudo guardar.', 'bad')
      if (result.conflict) { setSaved(result.results); setDraft(result.results) }
      return
    }
    setSaved(result.results)
    setDraft(result.results)
    setLastUpdate({ at: new Date().toISOString().slice(0, 19).replace('T', ' '), by: 'ti', source: 'manual' })
    const updatedStudents = students.map((item) => (item.id === student.id ? { ...item, results: { ...item.results, [filters.area]: result.results } } : item))
    setRoster((current) => ({ ...current, students: updatedStudents }))
    const parts = [result.created && `${result.created} nuevo(s)`, result.updated && `${result.updated} actualizado(s)`, result.removed && `${result.removed} quitado(s)`].filter(Boolean)
    toast(`Resultados de ${student.fullName} guardados${parts.length ? `: ${parts.join(', ')}` : ''}.`)
    onSaved?.()
    setStatusVersion((value) => value + 1)
    if (then) return then()
    if (advance) {
      const next = updatedStudents.slice(index + 1).find((item) => filledCount(item.results[filters.area], competencies.length) < competencies.length)
      if (next) setStudentId(next.id)
    }
  }

  const registered = filledCount(saved, competencies.length)
  const sectionDone = students.filter((item) => filledCount(item.results[filters.area], competencies.length) === competencies.length).length
  const status = !student ? null
    : dirty ? { tone: 'warn', icon: AlertTriangle, text: overwrites.length ? `Cambios sin guardar · ${overwrites.length} resultado(s) registrado(s) se reemplazarán` : 'Cambios sin guardar' }
      : registered === competencies.length ? { tone: 'ok', icon: CheckCircle2, text: 'Todos los resultados registrados' }
        : { tone: 'neutral', icon: Info, text: `${registered} de ${competencies.length} competencias registradas` }

  const modularCode = settings.modularCodes?.[level] || ''

  return (
    <Dialog open onOpenChange={(open) => { if (!open) guard(onClose) }}>
      <DialogContent className="max-h-[94vh] gap-0 overflow-y-auto p-0 sm:max-w-6xl" showCloseButton={false}>
        <div className="flex items-start gap-4 border-b border-border px-6 py-5">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"><ClipboardPen className="size-6" /></span>
          <div className="min-w-0 flex-1">
            <DialogTitle className="text-xl font-extrabold tracking-tight">Nuevo Registro de Resultados</DialogTitle>
            <DialogDescription>Registre los niveles de logro por competencia para un estudiante.</DialogDescription>
          </div>
          <button type="button" onClick={() => guard(onClose)} className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Cerrar"><X className="size-5" /></button>
        </div>

        <div className="space-y-4 px-6 py-5">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-border bg-slate-50 px-4 py-3 dark:bg-muted/40">
            <span className="flex items-center gap-2 text-sm font-semibold"><GraduationCap className="size-5 text-primary" /> Nivel educativo <span className="text-destructive">*</span></span>
            <LevelRadio value={level} onChange={(value) => changeFilter('level', value)} />
            <span className="hidden h-8 w-px bg-border sm:block" />
            <span className="flex items-center gap-2 text-sm font-semibold"><Building2 className="size-5 text-primary" /> Código modular:</span>
            <span className="rounded-lg border border-border bg-card px-4 py-1.5 font-mono text-base font-bold tabular-nums">{modularCode || 'Sin registrar'}</span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <LabeledSelect label="Año" required value={filters.year} onChange={(value) => changeFilter('year', value)} options={yearOptions(settings.years, settings.currentYear)} />
            <LabeledSelect label="Bimestre" required value={filters.period} onChange={(value) => changeFilter('period', value)} options={periodOptions()} />
            <LabeledSelect label="Grado" required value={filters.grade} onChange={(value) => changeFilter('grade', value)} options={gradeChoices(level, 'Selecciona')} />
            <LabeledSelect label="Sección" required value={filters.section} onChange={(value) => changeFilter('section', value)} options={sectionChoices('Selecciona')} />
            <LabeledSelect label="Área curricular" required value={filters.area} onChange={(value) => changeFilter('area', value)} options={areaChoices(level, 'Selecciona')} />
          </div>

          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
            <div className="min-w-0 space-y-4">
            {!ready ? (
              <p className="flex items-center gap-2 rounded-lg border border-dashed border-border px-4 py-6 text-sm text-muted-foreground"><Info className="size-4 text-primary" /> Elige grado, sección y área curricular para ver la lista de estudiantes.</p>
            ) : roster.loading ? (
              <p className="flex items-center gap-2 px-1 py-6 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Cargando estudiantes…</p>
            ) : !students.length ? (
              <p className="flex items-center gap-2 rounded-lg border border-dashed border-border px-4 py-6 text-sm text-muted-foreground"><Users className="size-4" /> No hay estudiantes activos en {gradeChoices(level).find((item) => item.value === filters.grade)?.label} «{filters.section}».</p>
            ) : (
              <>
                <div className="flex flex-wrap items-end gap-3">
                  <div className="min-w-[260px] flex-1">
                    <p className="mb-1 text-xs font-semibold text-foreground/80">Estudiante <span className="text-destructive">*</span></p>
                    <StudentPicker students={students} value={studentId} area={filters.area} total={competencies.length} onChange={goTo} />
                  </div>
                  <span className="flex h-10 items-center gap-2 rounded-lg bg-slate-100 px-3 text-sm text-primary dark:bg-muted">
                    <Users className="size-4" /> Estudiante <b className="tabular-nums">{index + 1} de {students.length}</b>
                  </span>
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" size="icon" className="size-10" disabled={index <= 0} onClick={() => goTo(students[index - 1]?.id)} aria-label="Estudiante anterior"><ChevronLeft /></Button>
                    <Button type="button" size="icon" className="size-10" disabled={index >= students.length - 1} onClick={() => goTo(students[index + 1]?.id)} aria-label="Estudiante siguiente"><ChevronRight /></Button>
                  </div>
                </div>
                <p className="-mt-1 text-xs text-muted-foreground">{sectionDone} de {students.length} estudiantes con todas las competencias de {filters.area} registradas.</p>

                {!loadingStudent && registered > 0 && (
                  <div className="flex items-start gap-2 rounded-lg border border-[#cfd8ea] bg-[#f2f5fb] px-3 py-2 text-xs text-[#1e3a8a] dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200">
                    <History className="mt-0.5 size-4 shrink-0" />
                    <span>
                      Este estudiante ya tiene {registered} resultado(s) en {filters.area} para este bimestre; se cargaron para revisarlos o corregirlos. Guardar no crea un registro nuevo: actualiza el existente.
                      {lastUpdate?.at && <> Última actualización: {dateTime(lastUpdate.at)}{lastUpdate.by ? ` por ${lastUpdate.by}` : ''}{lastUpdate.source === 'siagie' ? ' (importación SIAGIE)' : ''}.</>}
                      {!canEditExisting && ' Solo puedes completar las competencias que faltan.'}
                    </span>
                  </div>
                )}

                <div className="overflow-hidden rounded-xl border border-border">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-xs text-foreground/80 dark:bg-muted/40">
                      <tr>
                        <th className="w-16 px-4 py-2.5 text-left font-bold">N.°</th>
                        <th className="px-3 py-2.5 text-left font-bold">Competencia del área <span className="font-medium text-muted-foreground">({filters.area})</span></th>
                        <th className="w-[270px] px-3 py-2.5 text-center font-bold">Nivel de logro</th>
                      </tr>
                    </thead>
                    <tbody className={cn(loadingStudent && 'opacity-50')}>
                      {competencies.map((name, offset) => {
                        const competency = offset + 1
                        const current = draft[competency] || null
                        const before = saved[competency] || null
                        const changed = before && current !== before
                        const locked = Boolean(before) && !canEditExisting
                        return (
                          <tr key={name} className={cn('border-t border-border/70', changed && 'bg-amber-50/70 dark:bg-amber-500/10')}>
                            <td className="px-4 py-2.5 font-bold">C{competency}</td>
                            <td className="px-3 py-2.5">
                              {name}
                              {changed && <span className="mt-0.5 block text-xs font-semibold text-[#8a5a12] dark:text-amber-300">Registrado: {before} → {current ? `cambiará a ${current}` : 'se quitará'}</span>}
                            </td>
                            <td className="px-3 py-2">
                              <div className="flex justify-center gap-2" role="radiogroup" aria-label={`Nivel de logro C${competency}`}>
                                {ACHIEVEMENT_LEVELS.map((value) => {
                                  const active = current === value
                                  return (
                                    <button key={value} type="button" role="radio" aria-checked={active} disabled={loadingStudent || (locked && !active)}
                                      onClick={() => pick(competency, value)} title={LEVEL_META[value].label}
                                      className={cn('h-8 w-14 rounded-md border text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                                        active ? LEVEL_META[value].chip : 'border-border bg-card text-foreground hover:bg-muted')}>
                                      {value}
                                    </button>
                                  )
                                })}
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                {confirmOverwrite && (
                  <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#ead9b8] bg-[#fbf6ec] px-4 py-3 text-sm text-[#8a5a12] dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                    <AlertTriangle className="size-5 shrink-0" />
                    <span className="min-w-0 flex-1">
                      Vas a reemplazar {overwrites.length} resultado(s) ya registrado(s) de {student?.fullName}: {overwrites.map((competency) => `C${competency} ${saved[competency]} → ${draft[competency] || 'vacío'}`).join(', ')}. ¿Confirmas?
                    </span>
                    <Button type="button" variant="outline" size="sm" onClick={() => setConfirmOverwrite(false)}>Revisar</Button>
                    <Button type="button" size="sm" onClick={() => save()} disabled={saving}>Sí, reemplazar</Button>
                  </div>
                )}

                {pending && (
                  <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#ead9b8] bg-[#fbf6ec] px-4 py-3 text-sm text-[#8a5a12] dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                    <AlertTriangle className="size-5 shrink-0" />
                    <span className="min-w-0 flex-1">Tienes cambios sin guardar de {student?.fullName}.</span>
                    <Button type="button" variant="outline" size="sm" onClick={() => setPending(null)}>Seguir editando</Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => { const action = pending; setPending(null); setDraft(saved); action() }}>Descartar</Button>
                    <Button type="button" size="sm" disabled={saving} onClick={() => { const action = pending; setPending(null); if (overwrites.length) { setConfirmOverwrite(true); toast('Confirma el reemplazo de los resultados registrados antes de continuar.', 'bad') } else save({ then: action }) }}>Guardar y continuar</Button>
                  </div>
                )}
              </>
            )}
            </div>
            <SectionStatusPanel year={filters.year} level={level} area={filters.area} grade={grade} section={filters.section} version={statusVersion} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-border bg-slate-50/60 px-6 py-4 dark:bg-muted/20">
          {status ? (
            <span className={cn('flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold',
              status.tone === 'ok' && 'border-[#c9dccf] bg-[#f1f7f3] text-[#2f6447] dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300',
              status.tone === 'warn' && 'border-[#ead9b8] bg-[#fbf6ec] text-[#8a5a12] dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300',
              status.tone === 'neutral' && 'border-border bg-card text-foreground/80')}>
              <status.icon className="size-4" /> {status.text}
            </span>
          ) : <span />}
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={advance} onChange={(event) => setAdvance(event.target.checked)} className="size-4 accent-[var(--primary)]" />
            Al guardar, pasar al siguiente estudiante pendiente
          </label>
          <div className="ml-auto flex gap-2">
            <Button type="button" variant="outline" disabled={!dirty || saving} onClick={() => { setDraft(saved); setConfirmOverwrite(false) }} title="Quita los cambios que aún no guardaste">
              <RotateCcw /> Limpiar
            </Button>
            <Button type="button" className="bg-[#15803d] text-white hover:bg-[#166534]" disabled={!student || !dirty || saving || loadingStudent} onClick={() => save()}>
              {saving ? <Loader2 className="animate-spin" /> : <Save />} Guardar Registro
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Student search: type part of the name or the DNI; arrows and Enter choose. Each student shows
 * whether the area is complete, partly registered or still empty, so nobody has to go through the whole list.
 */
function StudentPicker({ students, value, area, total, onChange }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [onlyPending, setOnlyPending] = useState(false)
  const [cursor, setCursor] = useState(0)
  const box = useRef(null)
  const input = useRef(null)
  const selected = students.find((student) => student.id === value)

  const list = useMemo(() => {
    const words = query.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/\s+/).filter(Boolean)
    return students
      .map((student, position) => ({ student, position, done: filledCount(student.results[area], total) }))
      .filter(({ student, done }) => {
        if (onlyPending && done === total) return false
        const text = `${student.fullName} ${student.dni} ${student.code}`.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
        return words.every((word) => text.includes(word))
      })
  }, [students, query, onlyPending, area, total])

  useEffect(() => {
    if (!open) return
    const close = (event) => { if (!box.current?.contains(event.target)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  function choose(id) {
    onChange(id)
    setOpen(false)
    setQuery('')
  }

  function onKey(event) {
    if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); setCursor((current) => Math.min(list.length - 1, current + 1)) }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setCursor((current) => Math.max(0, current - 1)) }
    else if (event.key === 'Enter') { event.preventDefault(); if (list[cursor]) choose(list[cursor].student.id) }
    else if (event.key === 'Escape') { if (open) { event.stopPropagation(); setOpen(false) } }
  }

  return (
    <div ref={box} className="relative">
      <div className={cn('flex h-10 items-center gap-2 rounded-lg border border-input bg-card px-3 shadow-xs', open && 'ring-[3px] ring-ring/40')}>
        {open ? <Search className="size-4 shrink-0 text-muted-foreground" /> : <UserRound className="size-4 shrink-0 text-muted-foreground" />}
        <input
          ref={input}
          value={open ? query : selected?.fullName || ''}
          onChange={(event) => { setQuery(event.target.value); setCursor(0); setOpen(true) }}
          onFocus={() => { setOpen(true); setCursor(Math.max(0, list.findIndex((item) => item.student.id === value))) }}
          onKeyDown={onKey}
          placeholder={open ? 'Buscar por apellidos, nombres o DNI…' : 'Selecciona un estudiante'}
          className="h-full min-w-0 flex-1 bg-transparent text-sm font-medium outline-none placeholder:font-normal placeholder:text-muted-foreground"
          aria-label="Buscar estudiante"
          role="combobox"
          aria-expanded={open}
        />
        <button type="button" tabIndex={-1} onClick={() => { setOpen(!open); if (!open) input.current?.focus() }} aria-label="Ver lista"><ChevronDown className="size-4 text-muted-foreground" /></button>
      </div>
      {open && (
        <div className="absolute z-50 mt-1 w-full overflow-hidden rounded-lg border border-border bg-popover shadow-lg">
          <label className="flex items-center gap-2 border-b border-border px-3 py-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={onlyPending} onChange={(event) => { setOnlyPending(event.target.checked); setCursor(0) }} className="size-3.5" />
            Mostrar solo estudiantes con resultados pendientes
          </label>
          <ul className="max-h-64 overflow-y-auto py-1" role="listbox">
            {list.map(({ student, position, done }, row) => (
              <li key={student.id} role="option" aria-selected={student.id === value}>
                <button type="button" onMouseEnter={() => setCursor(row)} onClick={() => choose(student.id)}
                  className={cn('flex w-full items-center gap-3 px-3 py-2 text-left text-sm', row === cursor && 'bg-muted', student.id === value && 'font-semibold text-primary')}>
                  <span className="w-6 text-right text-xs tabular-nums text-muted-foreground">{position + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{student.fullName}{student.dni && <span className="ml-2 text-xs font-normal text-muted-foreground">DNI {student.dni}</span>}</span>
                  {done === total
                    ? <span className="flex items-center gap-1 text-xs font-semibold text-[#2f6447] dark:text-emerald-300"><Check className="size-3.5" /> Completo</span>
                    : done > 0
                      ? <span className="text-xs font-semibold text-[#8a5a12] dark:text-amber-300">{done}/{total}</span>
                      : <span className="text-xs text-muted-foreground">Sin registro</span>}
                </button>
              </li>
            ))}
            {!list.length && <li className="px-3 py-4 text-center text-sm text-muted-foreground">Ningún estudiante coincide.</li>}
          </ul>
        </div>
      )}
    </div>
  )
}

const STATUS_META = {
  complete: { label: 'Completo', icon: CheckCircle2, className: 'border-[#c9dccf] bg-[#f1f7f3] text-[#2f6447] dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300' },
  progress: { label: 'En proceso', icon: Clock3, className: 'border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8] dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300' },
  pending: { label: 'Pendiente', icon: Hourglass, className: 'border-[#ead9b8] bg-[#fbf6ec] text-[#8a5a12] dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300' },
}

function StatusBadge({ value, progress }) {
  const meta = STATUS_META[value]
  if (!meta) return <span className="text-muted-foreground" title="Sin registro">—</span>
  return (
    <span className={cn('inline-flex items-center gap-0.5 whitespace-nowrap rounded-full border px-1 py-0.5 text-[9.5px] font-semibold [&_svg]:size-2.5', meta.className)} title={progress != null ? `${progress}% registrado` : meta.label}>
      <meta.icon />{meta.label}
    </span>
  )
}

/**
 * Progress of every section of the level in the chosen area (or every area), per bimester, so the person
 * registering sees at a glance which sections are complete, in progress, pending or without records.
 */
function SectionStatusPanel({ year, level, area, grade, section, version }) {
  const [rows, setRows] = useState(null)
  useEffect(() => {
    let active = true
    const params = new URLSearchParams(Object.entries({ year, level, area }).filter(([, value]) => value))
    api(`/api/academic/summary?${params}`).then((result) => { if (active) setRows(result.ok ? result.sectionStatus : []) })
    return () => { active = false }
  }, [year, level, area, version])
  return (
    <section className="rounded-xl border border-border bg-slate-50/60 p-3 dark:bg-muted/20">
      <h3 className="mb-0.5 flex items-center gap-2 text-sm font-bold"><ClipboardList className="size-4 text-primary" /> Estado por sección</h3>
      <p className="mb-2 text-[11px] text-muted-foreground">{level} · {area || 'todas las áreas'} · {year}</p>
      {!rows ? <p className="flex items-center gap-2 py-4 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Cargando…</p> : !rows.length ? <p className="py-4 text-xs text-muted-foreground">No hay secciones con estudiantes.</p> : (
        <div className="max-h-[300px] overflow-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-slate-50 text-foreground/80 dark:bg-muted">
              <tr>
                <th className="px-1 py-1.5 text-left font-bold">Grado</th>
                <th className="px-1 py-1.5 text-center font-bold">Secc.</th>
                {PERIODS.map((period) => <th key={period} className="px-1 py-1.5 text-center font-bold">{PERIOD_SHORT[period]}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const current = row.grade === grade && row.section === section
                return (
                  <tr key={`${row.grade}${row.section}`} className={cn('border-t border-border/60', current && 'bg-blue-50 font-semibold dark:bg-blue-500/10')}>
                    <td className="px-1 py-1.5">{row.grade.replace('°', '.°')}</td>
                    <td className="px-1 py-1.5 text-center">{row.section}</td>
                    {PERIODS.map((period) => <td key={period} className="px-0.5 py-1.5 text-center"><StatusBadge value={row.status[period]} progress={row.status[`${period}Progress`]} /></td>)}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-1.5 border-t border-border pt-2">
        {Object.keys(STATUS_META).map((key) => <StatusBadge key={key} value={key} />)}
        <span className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-1.5 py-0.5 text-[10.5px] font-semibold text-muted-foreground"><CircleDashed className="size-3" />— Sin registro</span>
      </div>
    </section>
  )
}
