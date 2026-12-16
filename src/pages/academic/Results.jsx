import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowRight, BarChart3, BookOpen, CheckCircle2, ClipboardList, Download, FileDown, FileSpreadsheet, FileText, GraduationCap, Grid3x3, History, Hourglass, LayoutGrid, Loader2, Plus, Upload, Users, Zap,
} from 'lucide-react'
import { api } from '../../lib/api'
import { useApp } from '../../context/AppContext'
import { useActions } from '../../lib/permissions'
import { exportTablePdf, exportTableXlsx } from '../../lib/exporters'
import { ACHIEVEMENT_LEVELS, PERIODS, PERIOD_LABEL, PERIOD_SHORT, areasOf, combinedLevel, gradeKey, gradeLabel, splitGradeKey } from '../../lib/academic'
import { Donut } from '../attendance/shared'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import RecordDialog from './RecordDialog'
import ImportDialog from './ImportDialog'
import { ACADEMIC, LabeledSelect, LevelBars, LevelLegend, areaChoices, downloadTemplate, gradeChoices, levelSegments, periodOptions, sectionChoices, useAcademicSettings, yearOptions } from './shared'

const dmy = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '—')

export default function AcademicResults() {
  const { toast } = useApp()
  const navigate = useNavigate()
  const actions = useActions('resultados')
  const settings = useAcademicSettings()
  const [filters, setFilters] = useState({ year: '', period: '', grade: '', section: '', area: '' })
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(true)
  const [version, setVersion] = useState(0)
  const [dialog, setDialog] = useState(null) // 'record' | 'import' | 'history' | 'heatmap'
  const year = filters.year || String(settings.currentYear)
  const { level, grade } = splitGradeKey(filters.grade)

  useEffect(() => {
    let active = true
    setLoading(true)
    const params = new URLSearchParams(Object.entries({ year, period: filters.period, level, grade, section: filters.section, area: filters.area }).filter(([, value]) => value))
    api(`/api/academic/summary?${params}`).then((result) => {
      if (!active) return
      setLoading(false)
      if (result.ok) setSummary(result)
      else toast(result.error || 'No se pudo cargar el resumen.', 'bad')
    })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, filters.period, level, grade, filters.section, filters.area, version])

  const set = (key) => (value) => setFilters((current) => {
    const next = { ...current, [key]: value }
    // An area that the chosen grade's level doesn't have is reset.
    if (key === 'grade') {
      const nextLevel = splitGradeKey(value).level
      if (nextLevel && next.area && !areasOf(nextLevel).some((area) => area.name === next.area)) next.area = ''
    }
    return next
  })
  const period = summary?.filters.period || Number(filters.period) || 1
  const context = { year, period: filters.period || period, level: level || 'Secundaria', grade, section: filters.section, area: filters.area }
  const reload = () => { setVersion((value) => value + 1); settings.reload() }

  async function template() {
    try {
      const count = await downloadTemplate({ year, period: context.period, level: context.level, grade, section: filters.section, modularCode: settings.modularCodes[context.level] })
      toast(count ? `Plantilla descargada con ${count} estudiantes y sus resultados.` : 'Plantilla descargada. Filtra por grado y sección para que incluya a los estudiantes.')
    } catch {
      toast('No se pudo generar la plantilla.', 'bad')
    }
  }

  const distribution = summary?.distribution || { AD: 0, A: 0, B: 0, C: 0 }
  const evaluated = summary?.evaluated || 0

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm"><LayoutGrid className="size-7" /></span>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-foreground">Resultados Académicos</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">Gestión de resultados de aprendizaje por competencias.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" className="h-10 font-semibold" onClick={template}><Download /> Descargar plantilla</Button>
          {actions.create && <Button type="button" variant="outline" className="h-10 font-semibold" onClick={() => setDialog('import')}><Upload /> Importar (Excel)</Button>}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Kpi icon={Users} tone="bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300" value={summary?.students ?? '—'} label="Estudiantes" />
        <Kpi icon={GraduationCap} tone="bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300" value={summary?.sections ?? '—'} label="Secciones" />
        <Kpi icon={BookOpen} tone="bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300" value={PERIODS.length} label="Bimestres" hint="I, II, III y IV" />
      </div>

      <div className="grid items-end gap-3 rounded-xl border border-border bg-card p-4 shadow-xs sm:grid-cols-2 lg:grid-cols-[repeat(5,minmax(0,1fr))_auto]">
        <LabeledSelect label="Año" value={year} onChange={set('year')} options={yearOptions(settings.years, settings.currentYear)} />
        <LabeledSelect label="Bimestre" value={filters.period} onChange={set('period')} options={periodOptions(summary && !filters.period ? `Último con datos (${PERIOD_LABEL[period]})` : 'Todos')} />
        <LabeledSelect label="Grado" value={filters.grade} onChange={set('grade')} options={gradeChoices('', 'Todos')} />
        <LabeledSelect label="Sección" value={filters.section} onChange={set('section')} options={sectionChoices('Todas')} />
        <LabeledSelect label="Área curricular" value={filters.area} onChange={set('area')} options={areaChoices(level, 'Todas las áreas')} />
        {(actions.create || actions.edit) && (
          <Button type="button" className="h-10 px-5 text-[15px] font-semibold" onClick={() => setDialog('record')}><Plus /> Nuevo Registro</Button>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.15fr)]">
        <Card title={<span>Distribución de niveles de logro <span className="block text-xs font-medium text-muted-foreground">{grade ? gradeLabel(level, grade) : 'Institucional'}{filters.section ? ` «${filters.section}»` : ''}{filters.area ? ` · ${filters.area}` : ''} · {PERIOD_LABEL[period]}</span></span>}>
          <div className="flex flex-col items-center gap-4 sm:flex-row">
            <Donut size="size-40" segments={levelSegments(distribution)} center={evaluated} caption="Estudiantes" />
            <LevelLegend counts={distribution} total={evaluated} className="w-full min-w-0 text-[13px]" />
          </div>
          {!loading && !evaluated && <p className="mt-3 text-center text-xs text-muted-foreground">Aún no hay resultados para estos filtros.</p>}
        </Card>
        <Card title="Resultados por bimestre" icon={BarChart3}>
          <LevelBars groups={(summary?.byPeriod || PERIODS.map((item) => ({ period: item, counts: {} }))).map((item) => ({ label: PERIOD_SHORT[item.period], counts: item.counts }))} />
        </Card>
        <Card title="Estado por sección" icon={ClipboardList} className="lg:col-span-2 2xl:col-span-1">
          <SectionStatus rows={summary?.sectionStatus || []} loading={loading} />
        </Card>
      </div>

      <div className="grid gap-4 2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title="Últimas importaciones" icon={FileSpreadsheet} action={<button type="button" onClick={() => setDialog('history')} className="flex items-center gap-1 text-sm font-semibold text-primary hover:underline">Ver historial <ArrowRight className="size-4" /></button>}>
          <ImportsTable rows={(summary?.imports || []).slice(0, 5)} />
        </Card>
        <Card title="Accesos rápidos" icon={Zap}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Quick icon={BarChart3} color="text-violet-600" label="Reportes Académicos" onClick={() => navigate(`${ACADEMIC.reports}?${new URLSearchParams(Object.entries(context).filter(([, value]) => value))}`)} />
            <Quick icon={FileText} color="text-blue-600" label="Planilla de Resultados" onClick={template} />
            <Quick icon={Grid3x3} color="text-red-500" label="Mapa de Calor" onClick={() => setDialog('heatmap')} />
            <Quick icon={FileDown} color="text-slate-600" label="Exportar Excel / PDF" onClick={() => setDialog('export')} />
          </div>
        </Card>
      </div>

      {dialog === 'record' && <RecordDialog initial={context} settings={settings} canEditExisting={actions.edit} onClose={() => setDialog(null)} onSaved={reload} />}
      {dialog === 'import' && <ImportDialog initial={context} settings={settings} canEditExisting={actions.edit} onClose={() => setDialog(null)} onDone={reload} />}
      {dialog === 'history' && <HistoryDialog onClose={() => setDialog(null)} />}
      {dialog === 'heatmap' && <HeatmapDialog initial={context} settings={settings} onClose={() => setDialog(null)} />}
      {dialog === 'export' && <ExportDialog initial={context} settings={settings} onClose={() => setDialog(null)} />}
    </div>
  )
}

function Kpi({ icon: Icon, tone, value, label, hint }) {
  return (
    <div className="flex items-center gap-4 rounded-xl border border-border bg-card p-4 shadow-xs">
      <span className={cn('flex size-14 shrink-0 items-center justify-center rounded-xl', tone)}><Icon className="size-7" strokeWidth={1.8} /></span>
      <div>
        <p className="text-3xl font-extrabold leading-none tracking-tight tabular-nums">{value}</p>
        <p className="mt-1 text-[15px] font-semibold text-foreground/85">{label}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  )
}

function Card({ title, icon: Icon, action, children, className }) {
  return (
    <section className={cn('rounded-xl border border-border bg-card p-4 shadow-xs', className)}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[15px] font-bold">{Icon && <Icon className="size-[18px] text-primary" />}{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function StatusChip({ value, progress }) {
  if (value === 'complete') return <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#c9dccf] bg-[#f1f7f3] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#2f6447] dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"><CheckCircle2 className="size-3" />Completo</span>
  if (value === 'pending') return <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#ead9b8] bg-[#fbf6ec] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#8a5a12] dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300" title={progress != null ? `${progress}% registrado` : undefined}><Hourglass className="size-3" />Pendiente</span>
  return <span className="text-muted-foreground">—</span>
}

function SectionStatus({ rows, loading }) {
  if (loading && !rows.length) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Cargando…</p>
  if (!rows.length) return <p className="text-sm text-muted-foreground">No hay secciones con estudiantes para estos filtros.</p>
  return (
    <div className="max-h-64 overflow-auto">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-card text-foreground/80">
          <tr>
            <th className="px-1.5 py-2 text-left font-bold">Grado</th>
            <th className="px-1.5 py-2 text-center font-bold">Sección</th>
            {PERIODS.map((period) => <th key={period} className="px-1.5 py-2 text-center font-bold">{PERIOD_SHORT[period]}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.level}${row.grade}${row.section}`} className="border-t border-border/60">
              <td className="whitespace-nowrap px-1.5 py-1.5 font-semibold">{row.grade.replace('°', '.°')} <span className="font-normal text-muted-foreground">{row.level === 'Primaria' ? 'Prim.' : 'Sec.'}</span></td>
              <td className="px-1.5 py-1.5 text-center font-semibold">{row.section}</td>
              {PERIODS.map((period) => <td key={period} className="px-1 py-1.5 text-center"><StatusChip value={row.status[period]} progress={row.status[`${period}Progress`]} /></td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ImportsTable({ rows }) {
  if (!rows.length) return <p className="py-4 text-sm text-muted-foreground">Todavía no se importó ningún consolidado del SIAGIE.</p>
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs text-foreground/80 dark:bg-muted/40">
          <tr>{['#', 'Archivo', 'Periodo', 'Fecha', 'Registros', 'Estado'].map((label) => <th key={label} className={cn('px-3 py-2 font-bold', label === 'Registros' ? 'text-right' : 'text-left')}>{label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-t border-border/70">
              <td className="whitespace-nowrap px-3 py-2 font-semibold">{row.code}</td>
              <td className="max-w-[220px] truncate px-3 py-2" title={row.fileName}>{row.fileName}</td>
              <td className="whitespace-nowrap px-3 py-2">{PERIOD_LABEL[row.period]} {row.year}</td>
              <td className="whitespace-nowrap px-3 py-2">{dmy(row.createdAt)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{row.records.toLocaleString('es-PE')}</td>
              <td className="px-3 py-2"><span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#c9dccf] bg-[#f1f7f3] px-2 py-0.5 text-[11px] font-semibold text-[#2f6447] dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"><CheckCircle2 className="size-3" />{row.status}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Quick({ icon: Icon, color, label, onClick }) {
  return (
    <button type="button" onClick={onClick} className="flex flex-col items-center justify-center gap-2 rounded-xl border border-border bg-slate-50/60 px-2 py-4 text-center text-sm font-semibold text-foreground transition hover:border-primary/40 hover:bg-card hover:shadow-sm dark:bg-muted/30">
      <Icon className={cn('size-8', color)} strokeWidth={1.7} />
      {label}
    </button>
  )
}

function HistoryDialog({ onClose }) {
  const [rows, setRows] = useState(null)
  useEffect(() => { api('/api/academic/imports').then((result) => setRows(result.ok ? result.imports : [])) }, [])
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><History className="size-5 text-primary" /> Historial de importaciones</DialogTitle>
          <DialogDescription>Consolidados del SIAGIE cargados en la plataforma.</DialogDescription>
        </DialogHeader>
        {!rows ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Cargando…</p> : !rows.length ? <p className="text-sm text-muted-foreground">Sin importaciones.</p> : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-foreground/80 dark:bg-muted/40">
                <tr>{['#', 'Archivo', 'Nivel', 'Periodo', 'Fecha', 'Estudiantes', 'Nuevos', 'Actualizados', 'Omitidos', 'Importado por'].map((label) => <th key={label} className="whitespace-nowrap px-2.5 py-2 text-left font-bold">{label}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-t border-border/70">
                    <td className="px-2.5 py-1.5 font-semibold">{row.code}</td>
                    <td className="max-w-[220px] truncate px-2.5 py-1.5" title={row.fileName}>{row.fileName}</td>
                    <td className="px-2.5 py-1.5">{row.level}</td>
                    <td className="whitespace-nowrap px-2.5 py-1.5">{PERIOD_LABEL[row.period]} {row.year}</td>
                    <td className="whitespace-nowrap px-2.5 py-1.5">{dmy(row.createdAt)} {String(row.createdAt).slice(11, 16)}</td>
                    <td className="px-2.5 py-1.5 tabular-nums">{row.students}</td>
                    <td className="px-2.5 py-1.5 tabular-nums">{row.created}</td>
                    <td className="px-2.5 py-1.5 tabular-nums">{row.updated}</td>
                    <td className="px-2.5 py-1.5 tabular-nums">{row.skipped}</td>
                    <td className="px-2.5 py-1.5">{row.createdBy || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Color of a heat-map cell from the share of students at A or AD. */
function heatColor(value) {
  if (value >= 85) return 'bg-[#15803d] text-white'
  if (value >= 70) return 'bg-[#4ade80] text-[#052e16]'
  if (value >= 55) return 'bg-[#fde047] text-[#422006]'
  if (value >= 40) return 'bg-[#fb923c] text-[#431407]'
  return 'bg-[#ef4444] text-white'
}

function HeatmapDialog({ initial, settings, onClose }) {
  const [form, setForm] = useState({ year: initial.year, period: String(initial.period || 1), level: initial.level || 'Secundaria' })
  const [data, setData] = useState(null)
  useEffect(() => {
    let active = true
    setData(null)
    api(`/api/academic/heatmap?${new URLSearchParams(form)}`).then((result) => { if (active) setData(result.ok ? result : { cells: [], sections: [], areas: [] }) })
    return () => { active = false }
  }, [form])
  const cell = (grade, section, area) => data.cells.find((item) => item.grade === grade && item.section === section && item.area === area)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Grid3x3 className="size-5 text-red-500" /> Mapa de calor</DialogTitle>
          <DialogDescription>Porcentaje de estudiantes con logro esperado o destacado (A + AD) por sección y área curricular.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          <LabeledSelect label="Nivel" value={form.level} onChange={(level) => setForm({ ...form, level })} options={[{ value: 'Primaria', label: 'Primaria' }, { value: 'Secundaria', label: 'Secundaria' }]} />
          <LabeledSelect label="Año" value={form.year} onChange={(year) => setForm({ ...form, year })} options={yearOptions(settings.years, settings.currentYear)} />
          <LabeledSelect label="Bimestre" value={form.period} onChange={(period) => setForm({ ...form, period })} options={periodOptions()} />
        </div>
        {!data ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Cargando…</p> : !data.sections.length ? <p className="text-sm text-muted-foreground">No hay secciones con estudiantes.</p> : (
          <>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-muted/40">
                  <tr>
                    <th className="sticky left-0 bg-slate-50 px-3 py-2 text-left font-bold dark:bg-muted">Sección</th>
                    {data.areas.map((area) => <th key={area} className="min-w-[84px] px-2 py-2 text-center font-bold leading-tight">{area}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {data.sections.map((section) => (
                    <tr key={`${section.grade}${section.section}`} className="border-t border-border/60">
                      <td className="sticky left-0 whitespace-nowrap bg-card px-3 py-1.5 font-semibold">{section.grade.replace('°', '.°')} «{section.section}»</td>
                      {data.areas.map((area) => {
                        const item = cell(section.grade, section.section, area)
                        return (
                          <td key={area} className="p-1 text-center">
                            {item ? (
                              <span className={cn('block rounded-md px-1 py-2 font-bold tabular-nums', heatColor(item.achieved))}
                                title={`${area} · ${item.total} estudiantes · ${ACHIEVEMENT_LEVELS.map((level) => `${level}: ${item.counts[level]}`).join(' · ')}`}>
                                {item.achieved.toFixed(0)}%
                              </span>
                            ) : <span className="block rounded-md bg-slate-100 py-2 text-muted-foreground dark:bg-muted">—</span>}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              {[['≥ 85%', 85], ['70 – 84%', 70], ['55 – 69%', 55], ['40 – 54%', 40], ['< 40%', 0]].map(([label, value]) => <span key={label} className="flex items-center gap-1.5"><span className={cn('size-3 rounded-sm', heatColor(value))} />{label}</span>)}
              <span className="text-muted-foreground">— sin resultados</span>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Consolidated per student: the area level of every area (with the area filter, each competency instead). */
function ExportDialog({ initial, settings, onClose }) {
  const { toast } = useApp()
  const [form, setForm] = useState({ year: initial.year, period: String(initial.period || 1), grade: initial.grade ? gradeKey(initial.level, initial.grade) : '', section: initial.section || '', area: initial.area || '' })
  const [busy, setBusy] = useState('')
  const { level, grade } = splitGradeKey(form.grade)

  async function run(format) {
    if (!grade) return toast('Elige el grado para exportar.', 'bad')
    setBusy(format)
    const params = new URLSearchParams(Object.entries({ year: form.year, period: form.period, level, grade, section: form.section, area: form.area }).filter(([, value]) => value))
    const result = await api(`/api/academic/roster?${params}`)
    if (!result.ok) { setBusy(''); return toast(result.error || 'No se pudo exportar.', 'bad') }
    const areas = form.area ? [] : areasOf(level)
    const area = areasOf(level).find((item) => item.name === form.area)
    const headers = ['N.°', 'DNI', 'Estudiante', 'Sección', ...(area ? area.competencies.map((_, index) => `C${index + 1}`) : areas.map((item) => item.name)), 'Nivel de logro']
    const rows = result.students.map((student, index) => {
      const values = area
        ? area.competencies.map((_, offset) => student.results[area.name]?.[offset + 1] || '—')
        : areas.map((item) => combinedLevel(Object.values(student.results[item.name] || {})) || '—')
      const overall = combinedLevel(area ? Object.values(student.results[area.name] || {}) : Object.values(student.results).flatMap((item) => Object.values(item)))
      return [index + 1, student.dni || '—', student.fullName, student.section, ...values, overall || '—']
    })
    const payload = {
      title: `Consolidado de resultados${area ? ` – ${area.name}` : ''}`,
      subtitle: `${gradeLabel(level, grade)}${form.section ? ` «${form.section}»` : ''} · ${PERIOD_LABEL[form.period]} ${form.year}${settings.modularCodes[level] ? ` · Código modular ${settings.modularCodes[level]}` : ''}`,
      headers,
      rows,
      widths: headers.map((header) => (header === 'Estudiante' ? 34 : header.length > 12 ? 16 : 9)),
      fontSize: area ? 8 : 6.5,
    }
    try {
      await (format === 'pdf' ? exportTablePdf(payload) : exportTableXlsx(payload))
      toast(`Consolidado exportado a ${format === 'pdf' ? 'PDF' : 'Excel'}.`)
      onClose()
    } catch (error) {
      toast(error.message || 'No se pudo exportar.', 'bad')
    }
    setBusy('')
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><FileDown className="size-5 text-primary" /> Exportar consolidado</DialogTitle>
          <DialogDescription>Nivel de logro por área de cada estudiante (o por competencia si eliges un área).</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <LabeledSelect label="Año" value={form.year} onChange={(year) => setForm({ ...form, year })} options={yearOptions(settings.years, settings.currentYear)} />
          <LabeledSelect label="Bimestre" value={form.period} onChange={(period) => setForm({ ...form, period })} options={periodOptions()} />
          <LabeledSelect label="Grado" required value={form.grade} onChange={(value) => setForm({ ...form, grade: value, area: '' })} options={gradeChoices('', 'Selecciona')} />
          <LabeledSelect label="Sección" value={form.section} onChange={(section) => setForm({ ...form, section })} options={sectionChoices('Todas')} />
          <LabeledSelect label="Área curricular" className="sm:col-span-2" value={form.area} onChange={(area) => setForm({ ...form, area })} options={areaChoices(level, 'Todas las áreas (nivel de logro por área)')} />
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" className="text-[#2f6447]" disabled={Boolean(busy)} onClick={() => run('xlsx')}>{busy === 'xlsx' ? <Loader2 className="animate-spin" /> : <FileSpreadsheet />} Excel</Button>
          <Button type="button" variant="outline" className="text-[#b4413c]" disabled={Boolean(busy)} onClick={() => run('pdf')}>{busy === 'pdf' ? <Loader2 className="animate-spin" /> : <FileText />} PDF</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

