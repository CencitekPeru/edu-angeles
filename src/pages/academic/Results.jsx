import { useEffect, useMemo, useState } from 'react'
import {
  BarChart3, BookOpen, Building2, CalendarDays, Check, CheckCircle2, ClipboardList, Download, FileSpreadsheet, FileText, History, Layers, LineChart, Loader2, Pencil, Plus, Printer, Search, Shapes, Table2, Target, Upload, Users, X,
} from 'lucide-react'
import { api } from '../../lib/api'
import { useApp } from '../../context/AppContext'
import { useActions } from '../../lib/permissions'
import { exportTablePdf, exportTableXlsx } from '../../lib/exporters'
import { ACHIEVEMENT_LEVELS, LEVEL_META, PERIODS, PERIOD_LABEL, areaOf, areasOf, gradeLabel, percentOf, splitGradeKey } from '../../lib/academic'
import {
  areaShort, competencyList, distribution, evaluatedStudents, evolution, perArea, perCompetency, planilla, scoped, totalOf,
} from '../../lib/academicStats'
import { Donut, Pager, usePaged } from '../attendance/shared'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import RecordDialog from './RecordDialog'
import ImportDialog from './ImportDialog'
import {
  AreaBars, LabeledSelect, LevelBars, LevelLegend, LevelLines, LevelPill, LevelRadio, StackedBars, areaChoices, downloadTemplate, gradeChoices, levelSegments, periodOptions, printTable, sectionChoices, useAcademicSettings, yearOptions,
} from './shared'

const TABS = [
  { id: 'planilla', label: 'Planilla de Resultados', icon: Table2 },
  { id: 'consolidado', label: 'Consolidado por Competencias', icon: Target },
  { id: 'comparativo', label: 'Comparativo por Áreas', icon: BarChart3 },
  { id: 'evolucion', label: 'Evolución Bimestral', icon: LineChart },
]
const dmy = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '—')
const num = (value) => Number(value || 0).toLocaleString('es-PE')

/**
 * «Resultados de Aprendizaje»: one module for the record (manual and SIAGIE import), the analysis and the reports
 * of the achievement levels by competency. The filters choose what is looked at; the tabs show it as the results
 * sheet, the consolidated by competency, the comparison by area and the evolution through the four bimesters.
 */
export default function AcademicResults() {
  const { toast } = useApp()
  const actions = useActions('resultados')
  const settings = useAcademicSettings()
  const year0 = String(settings.currentYear)
  const [draft, setDraft] = useState({ level: 'Secundaria', year: '', period: '1', grade: '', section: '', area: 'Matemática' })
  const [filters, setFilters] = useState(draft)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [version, setVersion] = useState(0)
  const [tab, setTab] = useState('planilla')
  const [dialog, setDialog] = useState(null)

  const year = filters.year || year0
  const { grade } = splitGradeKey(filters.grade)
  const { level, area, period, section } = filters

  useEffect(() => {
    if (!settings.loaded) return
    let active = true
    setLoading(true)
    const params = new URLSearchParams(Object.entries({ year, level, grade, section, area }).filter(([, value]) => value))
    api(`/api/academic/data?${params}`).then((result) => {
      if (!active) return
      setLoading(false)
      if (result.ok) setData(result)
      else toast(result.error || 'No se pudieron cargar los resultados.', 'bad')
    })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.loaded, year, level, grade, section, area, version])

  const setDraftField = (key) => (value) => {
    const next = { ...draft, [key]: value }
    if (key === 'level') { next.grade = ''; if (next.area && !areaOf(value, next.area)) next.area = '' }
    setDraft(next)
    // The level changes everything on the page (areas, grades, modular code): it applies at once.
    if (key === 'level') setFilters(next)
  }
  const consult = (event) => { event?.preventDefault(); setFilters(draft); setVersion((value) => value + 1) }
  const reload = () => { setVersion((value) => value + 1); settings.reload() }

  const rows = useMemo(() => scoped(data, period), [data, period])
  const gradeText = grade ? gradeLabel(level, grade).replace(` ${level}`, '') : 'Todos los grados'
  const scope = {
    level, area, period, grade, section, year,
    label: `${area || 'Todas las áreas'} – ${gradeText}${section ? ` ${section}` : grade ? ' (todas las secciones)' : ''} – ${period ? PERIOD_LABEL[period] : 'Todos los bimestres'}`,
    long: `${level} · ${grade ? gradeLabel(level, grade) : 'Todos los grados'} · ${section ? `Sección ${section}` : 'Todas las secciones'} · ${period ? PERIOD_LABEL[period] : 'Todos los bimestres'} · ${year}`,
  }
  const context = { year, period: period || 1, level, grade, section, area }
  const students = data?.students.length || 0
  const competencies = competencyList(level, area)
  const modularCode = settings.modularCodes?.[level] || ''

  async function template() {
    try {
      const count = await downloadTemplate({ year, period: period || 1, level, grade, section, modularCode })
      toast(count ? `Plantilla descargada con ${count} estudiantes y sus resultados.` : 'Plantilla descargada. Elige grado y sección para que incluya a los estudiantes.')
    } catch {
      toast('No se pudo generar la plantilla.', 'bad')
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-4">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm"><BarChart3 className="size-7" /></span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-extrabold tracking-tight text-foreground">Resultados de Aprendizaje</h1>
              <span className="inline-flex items-center gap-1 rounded-full border border-[#c9dccf] bg-[#f1f7f3] px-2.5 py-0.5 text-xs font-bold text-[#2f6447] dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"><CheckCircle2 className="size-3.5" /> Módulo unificado</span>
            </div>
            <p className="mt-0.5 text-sm text-muted-foreground">Planilla, análisis y reportes de los niveles de logro por competencias.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="icon" className="size-10" title="Historial de importaciones" aria-label="Historial de importaciones" onClick={() => setDialog('history')}><History /></Button>
          <Button type="button" variant="outline" className="h-10 font-semibold" onClick={template}><Download /> Descargar plantilla</Button>
          {actions.create && <Button type="button" variant="outline" className="h-10 font-semibold" onClick={() => setDialog('import')}><Upload /> Importar (Excel)</Button>}
          {(actions.create || actions.edit) && <Button type="button" className="h-10 font-semibold" onClick={() => setDialog('record')}><Plus /> Nuevo Registro</Button>}
        </div>
      </div>

      <form onSubmit={consult} className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <span className="flex items-center gap-2 text-sm font-semibold"><Building2 className="size-5 text-primary" /> Nivel educativo <span className="text-destructive">*</span></span>
          <LevelRadio value={draft.level} onChange={setDraftField('level')} />
          <span className="hidden h-8 w-px bg-border sm:block" />
          <ModularCode key={level} level={level} value={modularCode} canEdit={actions.edit} onSaved={settings.reload} />
        </div>
        <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[repeat(5,minmax(0,1fr))_auto]">
          <LabeledSelect label="Año" required value={draft.year || year0} onChange={setDraftField('year')} options={yearOptions(settings.years, settings.currentYear)} />
          <LabeledSelect label="Bimestre" required value={draft.period} onChange={setDraftField('period')} options={periodOptions('Todos los bimestres')} />
          <LabeledSelect label="Grado" required value={draft.grade} onChange={setDraftField('grade')} options={gradeChoices(draft.level, 'Todos los grados')} />
          <LabeledSelect label="Sección" required value={draft.section} onChange={setDraftField('section')} options={sectionChoices('Todas las secciones')} />
          <LabeledSelect label="Área curricular" required value={draft.area} onChange={setDraftField('area')} options={areaChoices(draft.level, 'Todas las áreas')} />
          <Button type="submit" className="h-10 px-5 font-semibold" disabled={loading}>{loading ? <Loader2 className="animate-spin" /> : <Search />} Consultar</Button>
        </div>
      </form>

      {tab !== 'evolucion' && data && <Overview rows={rows} scope={scope} students={students} competencies={competencies} loading={loading} />}

      <div className="flex flex-wrap gap-1 border-b border-border" role="tablist">
        {TABS.map((item) => {
          const active = item.id === tab
          return (
            <button key={item.id} type="button" role="tab" aria-selected={active} onClick={() => setTab(item.id)}
              className={cn('-mb-px flex items-center gap-2 rounded-t-lg border px-4 py-2.5 text-sm font-semibold transition-colors',
                active ? 'border-primary bg-primary text-primary-foreground' : 'border-transparent text-foreground/80 hover:bg-muted')}>
              <item.icon className="size-4" /> {item.label}
            </button>
          )
        })}
      </div>

      {!data ? (
        <p className="flex items-center gap-2 px-1 py-10 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Cargando resultados…</p>
      ) : (
        <>
          {tab === 'planilla' && <PlanillaTab data={data} scope={scope} modularCode={modularCode} />}
          {tab === 'consolidado' && <ConsolidadoTab rows={rows} scope={scope} />}
          {tab === 'comparativo' && <ComparativoTab rows={rows} scope={scope} />}
          {tab === 'evolucion' && <EvolucionTab data={data} scope={scope} students={students} />}
        </>
      )}

      {dialog === 'record' && <RecordDialog initial={context} settings={settings} canEditExisting={actions.edit} onClose={() => setDialog(null)} onSaved={reload} />}
      {dialog === 'import' && <ImportDialog initial={context} settings={settings} canEditExisting={actions.edit} onClose={() => setDialog(null)} onDone={reload} />}
      {dialog === 'history' && <HistoryDialog onClose={() => setDialog(null)} />}
    </div>
  )
}

/** Modular code of the level, taken from the settings («Automático»); people with «Editar» can change it. */
function ModularCode({ level, value, canEdit, onSaved }) {
  const { toast } = useApp()
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(value)
  async function save() {
    const result = await api('/api/academic/settings', { method: 'PATCH', body: { level, modularCode: text } })
    if (!result.ok) return toast(result.error || 'No se pudo guardar el código modular.', 'bad')
    toast(`Código modular de ${level} actualizado.`)
    setEditing(false)
    onSaved()
  }
  return (
    <span className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-semibold">Código modular <span className="text-destructive">*</span></span>
      {editing ? (
        <>
          <input value={text} onChange={(event) => setText(event.target.value.replace(/\D/g, '').slice(0, 7))} inputMode="numeric" autoFocus
            className="h-9 w-28 rounded-lg border border-input bg-card px-3 font-mono font-bold tabular-nums outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40" aria-label={`Código modular de ${level}`} />
          <Button type="button" size="icon" className="size-8" onClick={save} aria-label="Guardar"><Check /></Button>
          <Button type="button" size="icon" variant="outline" className="size-8" onClick={() => setEditing(false)} aria-label="Cancelar"><X /></Button>
        </>
      ) : (
        <>
          <span className="rounded-lg border border-border bg-card px-3 py-1.5 font-mono font-bold tabular-nums">{value || 'Sin registrar'}</span>
          {value && <span className="inline-flex items-center gap-1 rounded-full border border-[#c9dccf] bg-[#f1f7f3] px-2 py-0.5 text-xs font-semibold text-[#2f6447] dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"><CheckCircle2 className="size-3.5" /> Automático</span>}
          {canEdit && <button type="button" onClick={() => { setText(value); setEditing(true) }} className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground" title={`Cambiar el código modular de ${level}`} aria-label="Cambiar código modular"><Pencil className="size-4" /></button>}
        </>
      )}
    </span>
  )
}

function Box({ title, subtitle, children, className }) {
  return (
    <section className={cn('rounded-xl border border-border bg-card p-4 shadow-xs', className)}>
      {title && <h2 className="text-[15px] font-bold leading-tight">{title}</h2>}
      {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
      <div className={cn(title && 'mt-3')}>{children}</div>
    </section>
  )
}

function Kpi({ icon: Icon, value, label, hint }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-xs">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-primary dark:bg-blue-500/15 dark:text-blue-300"><Icon className="size-6" strokeWidth={1.8} /></span>
      <div className="min-w-0">
        <p className="text-2xl font-extrabold leading-none tabular-nums">{value}</p>
        <p className="mt-0.5 text-sm font-medium text-foreground/85">{label}</p>
        {hint && <p className="text-[11px] leading-tight text-muted-foreground">{hint}</p>}
      </div>
    </div>
  )
}

/** KPIs and charts above the tabs: for one area (distribution, competencies, area summary) or for every area. */
function Overview({ rows, scope, students, competencies, loading }) {
  const dist = distribution(rows, scope.area)
  if (scope.area) {
    const byCompetency = perCompetency(rows, scope.level, scope.area)
    const expected = students * competencies.length * (scope.period ? 1 : PERIODS.length)
    return (
      <div className="grid gap-4 lg:grid-cols-[210px_minmax(0,1fr)_minmax(0,1fr)] 2xl:grid-cols-[210px_minmax(0,1.3fr)_minmax(0,1fr)_250px]">
        <div className="grid gap-3">
          <Kpi icon={Users} value={num(students)} label="Estudiantes" />
          <Kpi icon={Shapes} value={competencies.length} label="Competencias" />
          <Kpi icon={Layers} value={num(rows.length)} label="Registros" hint={`de ${num(expected)} (${num(students)} estudiantes × ${competencies.length} comp.${scope.period ? '' : ' × 4 bim.'})`} />
        </div>
        <Box title="Distribución de niveles de logro" subtitle={`(Área: ${scope.area})`}>
          <div className="flex flex-col items-center gap-4 sm:flex-row">
            <Donut size="size-36" segments={levelSegments(dist.counts)} center={dist.total} caption="Estudiantes" />
            <LevelLegend counts={dist.counts} total={dist.total} className="w-full min-w-0 text-xs" />
          </div>
          {!loading && !dist.total && <p className="mt-2 text-center text-xs text-muted-foreground">Sin resultados para esta selección.</p>}
        </Box>
        <Box title="Resultados por competencia">
          <LevelBars values groups={byCompetency.map((item) => ({ label: `C${item.competency}`, counts: item.counts }))} height={150} />
        </Box>
        <Box title="Resumen del área" className="lg:col-span-3 2xl:col-span-1">
          <SummaryTable counts={dist.counts} total={dist.total} />
        </Box>
      </div>
    )
  }
  const areas = perArea(rows, scope.level)
  return (
    <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="grid gap-3">
        <Kpi icon={Users} value={num(students)} label="Estudiantes" hint={`${num(evaluatedStudents(rows))} con resultados`} />
        <Kpi icon={BookOpen} value={areasOf(scope.level).length} label="Áreas curriculares" />
        <Kpi icon={Shapes} value={competencies.length} label="Competencias" />
        <Kpi icon={CalendarDays} value={scope.period ? 1 : 4} label={scope.period ? 'Bimestre' : 'Bimestres'} />
      </div>
      <Box title="Nivel de logro general por área" subtitle={`(% de resultados en A o AD · ${scope.period ? PERIOD_LABEL[scope.period] : 'los 4 bimestres juntos'})`}>
        <AreaBars items={areas.map((item) => ({ label: areaShort(item.area), title: item.area, value: item.achieved }))} height={190} />
      </Box>
      <Box title="Distribución general" subtitle={`(Todas las áreas · ${scope.long})`}>
        <div className="flex flex-col items-center gap-4 sm:flex-row">
          <Donut size="size-36" segments={levelSegments(dist.counts)} center={num(evaluatedStudents(rows))} caption="Estudiantes" />
          <LevelLegend counts={dist.counts} total={dist.total} className="w-full min-w-0 text-xs" />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Sobre {num(dist.total)} resultados (estudiante × competencia{scope.period ? '' : ' × bimestre'}).</p>
      </Box>
    </div>
  )
}

function SummaryTable({ counts, total }) {
  return (
    <table className="w-full text-sm">
      <thead className="bg-[#1e3a8a] text-xs text-white">
        <tr><th className="rounded-tl-md px-2 py-1.5 text-left">Nivel</th><th className="px-2 py-1.5 text-right">Cantidad</th><th className="rounded-tr-md px-2 py-1.5 text-right">Porcentaje</th></tr>
      </thead>
      <tbody>
        {ACHIEVEMENT_LEVELS.map((level) => (
          <tr key={level} className="border-b border-border/70">
            <td className="px-2 py-1.5"><span className={cn('inline-flex w-12 justify-center rounded-md px-2 py-0.5 text-xs font-bold', LEVEL_META[level].head)}>{level}</span></td>
            <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{counts[level]}</td>
            <td className="px-2 py-1.5 text-right tabular-nums">{percentOf(counts[level], total).toFixed(1)}%</td>
          </tr>
        ))}
        <tr className="bg-slate-50 font-bold dark:bg-muted/40"><td className="px-2 py-1.5">Total</td><td className="px-2 py-1.5 text-right tabular-nums">{total}</td><td className="px-2 py-1.5 text-right">{total ? '100%' : '—'}</td></tr>
      </tbody>
    </table>
  )
}

/** Card of a tab: title, the three output buttons and the table. `table()` gives what is exported or printed. */
function TabCard({ icon: Icon = ClipboardList, title, subtitle, table, children }) {
  const { toast } = useApp()
  async function run(kind) {
    const content = table()
    if (!content.rows.length) return toast('No hay datos para esta selección.', 'bad')
    if (kind === 'print') return printTable(content)
    try {
      await (kind === 'pdf'
        ? exportTablePdf({ ...content, fontSize: content.headers.length > 12 ? 6 : 8 })
        : exportTableXlsx({ ...content, widths: content.headers.map((header, index) => (index === 1 ? 42 : Math.max(9, Math.min(22, header.length + 3)))) }))
      toast(`Exportado a ${kind === 'pdf' ? 'PDF' : 'Excel'}.`)
    } catch (error) {
      toast(error.message || 'No se pudo exportar.', 'bad')
    }
  }
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="flex size-9 items-center justify-center rounded-lg bg-blue-50 text-primary dark:bg-blue-500/15 dark:text-blue-300"><Icon className="size-5" /></span>
          <div>
            <h2 className="text-base font-bold leading-tight">{title}</h2>
            {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => run('print')}><Printer /> Imprimir</Button>
          <Button type="button" variant="outline" size="sm" className="text-[#2f6447]" onClick={() => run('xlsx')}><FileSpreadsheet /> Exportar Excel</Button>
          <Button type="button" variant="outline" size="sm" className="text-[#b4413c]" onClick={() => run('pdf')}><FileText /> Exportar PDF</Button>
        </div>
      </div>
      {children}
    </section>
  )
}

const headCell = 'border border-white/15 px-2 py-2 text-center font-bold'
const bodyCell = 'border-t border-border/70 px-2 py-1.5'

/* ---------- Planilla de Resultados ---------- */

function PlanillaTab({ data, scope, modularCode }) {
  const { level, area, period } = scope
  const sheet = useMemo(() => planilla(data, { level, area, period }), [data, level, area, period])
  const paged = usePaged(sheet.rows, 10)
  const group = area ? (period ? 'Competencias del área' : 'Nivel del área por bimestre') : 'Nivel de logro por área curricular'
  const table = () => ({
    title: `Planilla de resultados – ${scope.label}`,
    subtitle: `${scope.long}${modularCode ? ` · Código modular ${modularCode}` : ''}`,
    headers: ['N.°', 'Estudiante', 'Grado y sección', ...sheet.columns.map((column) => column.label), sheet.finalLabel],
    rows: sheet.rows.map((row, index) => [index + 1, row.student.fullName, `${row.student.grade} ${row.student.section}`, ...row.values.map((value) => value || '—'), row.final || '—']),
    note: sheet.columns.map((column) => `${column.label}: ${column.title}`).join(' · '),
  })
  return (
    <TabCard icon={Table2} title={scope.label} subtitle="Nivel de logro de cada estudiante" table={table}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#1e3a8a] text-xs text-white">
            <tr>
              <th rowSpan={2} className={cn(headCell, 'w-12')}>N.°</th>
              <th rowSpan={2} className={cn(headCell, 'min-w-[220px]')}>Estudiante</th>
              {!scope.section && <th rowSpan={2} className={headCell}>Sección</th>}
              <th colSpan={sheet.columns.length} className={headCell}>{group}</th>
              <th rowSpan={2} className={cn(headCell, 'min-w-[120px]')}>{sheet.finalLabel}</th>
            </tr>
            <tr>
              {sheet.columns.map((column) => (
                <th key={column.key} className={cn(headCell, 'min-w-[70px] font-semibold')} title={column.title}>
                  <span className="block text-[13px] font-bold">{column.label}</span>
                  {area && period && <span className="mx-auto mt-0.5 block max-w-[170px] text-[10px] font-normal leading-tight opacity-90">{column.title}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paged.rows.map((row) => (
              <tr key={row.student.id} className="hover:bg-muted/40">
                <td className={cn(bodyCell, 'text-center tabular-nums')}>{sheet.rows.indexOf(row) + 1}</td>
                <td className={cn(bodyCell, 'font-medium')}>{row.student.fullName}</td>
                {!scope.section && <td className={cn(bodyCell, 'whitespace-nowrap text-center')}>{row.student.grade} {row.student.section}</td>}
                {row.values.map((value, index) => <td key={index} className={cn(bodyCell, 'text-center')}><LevelPill level={value} /></td>)}
                <td className={cn(bodyCell, 'text-center')}><LevelPill level={row.final} /></td>
              </tr>
            ))}
            {!sheet.rows.length && <tr><td colSpan={sheet.columns.length + 4} className="px-4 py-8 text-center text-muted-foreground">No hay estudiantes para esta selección.</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager {...paged.pager} label="estudiantes" />
    </TabCard>
  )
}

/* ---------- Consolidado por Competencias ---------- */

function ConsolidadoTab({ rows, scope }) {
  const list = perCompetency(rows, scope.level, scope.area)
  // Total row: with one area, students by their area level (the «promedio del área»); with every area, all the results.
  const dist = distribution(rows, scope.area)
  const totalLabel = scope.area ? 'Total (promedio del área)' : 'Total general (todos los resultados)'
  const percentCells = (counts, total) => ACHIEVEMENT_LEVELS.map((level) => (total ? `${percentOf(counts[level], total).toFixed(1)}%` : '—'))
  const table = () => ({
    title: `Consolidado por competencias – ${scope.label}`,
    subtitle: `${scope.long} · cantidad de resultados por nivel de logro`,
    headers: ['N.°', 'Competencia', 'AD', 'A', 'B', 'C', 'Total', '% AD', '% A', '% B', '% C'],
    rows: [
      ...list.map((item, index) => [index + 1, `${scope.area ? '' : `${areaShort(item.area)} · `}C${item.competency}: ${item.name}`, ...ACHIEVEMENT_LEVELS.map((level) => item.counts[level]), item.total, ...percentCells(item.counts, item.total)]),
      ['', totalLabel, ...ACHIEVEMENT_LEVELS.map((level) => dist.counts[level]), dist.total, ...percentCells(dist.counts, dist.total)],
    ],
  })
  const paged = usePaged(list, scope.area ? 50 : 10)
  return (
    <TabCard icon={Target} title={`Consolidado por Competencias – ${scope.label}`} subtitle="Cantidad de resultados por nivel de logro en cada competencia" table={table}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs">
            <tr className="bg-[#1e3a8a] text-white">
              <th rowSpan={2} className={cn(headCell, 'w-12')}>N.°</th>
              <th rowSpan={2} className={cn(headCell, 'min-w-[280px]')}>Competencia</th>
              <th colSpan={4} className={headCell}>Niveles de logro (Cantidad)</th>
              <th rowSpan={2} className={headCell}>Total</th>
              {ACHIEVEMENT_LEVELS.map((level) => <th key={level} rowSpan={2} className={headCell}>% {level}</th>)}
            </tr>
            <tr>{ACHIEVEMENT_LEVELS.map((level) => <th key={level} className={cn('w-16 border border-white px-2 py-1 text-center font-bold', LEVEL_META[level].head)}>{level}</th>)}</tr>
          </thead>
          <tbody>
            {paged.rows.map((item) => (
              <tr key={`${item.area}${item.competency}`} className="hover:bg-muted/40">
                <td className={cn(bodyCell, 'text-center')}>{list.indexOf(item) + 1}</td>
                <td className={bodyCell}>{!scope.area && <span className="mr-1 text-xs font-semibold text-muted-foreground">{areaShort(item.area)} ·</span>}<b>C{item.competency}:</b> {item.name}</td>
                {ACHIEVEMENT_LEVELS.map((level) => <td key={level} className={cn(bodyCell, 'text-center tabular-nums')}>{item.counts[level]}</td>)}
                <td className={cn(bodyCell, 'text-center font-bold tabular-nums')}>{item.total}</td>
                {percentCells(item.counts, item.total).map((value, index) => <td key={index} className={cn(bodyCell, 'text-center tabular-nums')}>{value}</td>)}
              </tr>
            ))}
            <tr className="bg-[#dbe4f5] font-bold dark:bg-blue-500/15">
              <td className="border-t border-border px-2 py-2" />
              <td className="border-t border-border px-2 py-2">{totalLabel}</td>
              {ACHIEVEMENT_LEVELS.map((level) => <td key={level} className="border-t border-border px-2 py-2 text-center tabular-nums">{num(dist.counts[level])}</td>)}
              <td className="border-t border-border px-2 py-2 text-center tabular-nums">{num(dist.total)}</td>
              {percentCells(dist.counts, dist.total).map((value, index) => <td key={index} className="border-t border-border px-2 py-2 text-center tabular-nums">{value}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
      {scope.area
        ? <p className="px-4 py-2 text-xs text-muted-foreground">La fila total cuenta a cada estudiante una vez, con el nivel de logro del área (promedio de sus competencias).</p>
        : <Pager {...paged.pager} label="competencias" />}
    </TabCard>
  )
}

/* ---------- Comparativo por Áreas ---------- */

const COMPARE_ORDER = ['C', 'B', 'A', 'AD']
const sumCounts = (items) => items.reduce((acc, item) => { ACHIEVEMENT_LEVELS.forEach((level) => { acc[level] += item.counts[level] }); return acc }, { AD: 0, A: 0, B: 0, C: 0 })

/** How many rows each area cell spans on the current page (0 for rows covered by the cell above). */
function areaSpans(rows) {
  return rows.map((item, index) => {
    if (index > 0 && rows[index - 1].area === item.area) return 0
    let span = 1
    while (index + span < rows.length && rows[index + span].area === item.area) span += 1
    return span
  })
}

function ComparativoTab({ rows, scope }) {
  const list = perCompetency(rows, scope.level, scope.area)
  const areaNames = [...new Set(list.map((item) => item.area))]
  const paged = usePaged(list, scope.area ? 50 : 10)
  const total = sumCounts(list)
  const cells = (counts, all) => COMPARE_ORDER.flatMap((level) => [counts[level], all ? `${percentOf(counts[level], all).toFixed(1)}%` : '—'])
  const table = () => ({
    title: `Resultados por área y competencia – ${scope.label}`,
    subtitle: `${scope.long} · cantidad de resultados y porcentaje por nivel de logro`,
    headers: ['Área', 'Competencia', 'C cant.', 'C %', 'B cant.', 'B %', 'A cant.', 'A %', 'AD cant.', 'AD %', 'Total'],
    rows: [
      ...areaNames.flatMap((name) => {
        const items = list.filter((item) => item.area === name)
        const sum = sumCounts(items)
        return [
          ...items.map((item) => [name, `C${item.competency}: ${item.name}`, ...cells(item.counts, item.total), item.total]),
          [name, 'Total del área (Promedio)', ...cells(sum, totalOf(sum)), totalOf(sum)],
        ]
      }),
      ...(scope.area ? [] : [['Todas', 'Total general', ...cells(total, totalOf(total)), totalOf(total)]]),
    ],
  })
  const spans = areaSpans(paged.rows)
  return (
    <TabCard icon={BarChart3} title={`Resultados por Área y Competencia – ${scope.label}`} subtitle={scope.area ? 'Niveles de logro: cantidad de resultados y porcentaje' : `${list.length} competencias de ${areaNames.length} áreas curriculares`} table={table}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs">
            <tr className="bg-[#1e3a8a] text-white">
              {!scope.area && <th rowSpan={3} className={cn(headCell, 'w-10')}>N.°</th>}
              <th rowSpan={3} className={cn(headCell, 'w-40')}>Área curricular</th>
              <th rowSpan={3} className={cn(headCell, 'min-w-[260px]')}>Competencia</th>
              <th colSpan={8} className={headCell}>Niveles de logro – Cantidad de resultados y porcentaje</th>
              <th rowSpan={3} className={headCell}>Total</th>
            </tr>
            <tr>{COMPARE_ORDER.map((level) => <th key={level} colSpan={2} className={cn('border border-white px-2 py-1 text-center', LEVEL_META[level].head)}><span className="block text-sm font-extrabold">{level}</span><span className="font-medium">({LEVEL_META[level].label})</span></th>)}</tr>
            <tr>{COMPARE_ORDER.flatMap((level) => [<th key={`${level}c`} className={cn('border border-white px-2 py-1 text-center font-semibold', LEVEL_META[level].head)}>Cant.</th>, <th key={`${level}p`} className={cn('border border-white px-2 py-1 text-center font-semibold', LEVEL_META[level].head)}>%</th>])}</tr>
          </thead>
          <tbody>
            {paged.rows.map((item, index) => (
              <tr key={`${item.area}${item.competency}`}>
                {spans[index] > 0 && !scope.area && <td rowSpan={spans[index]} className="border border-border/70 px-2 py-1.5 text-center font-bold">{areaNames.indexOf(item.area) + 1}</td>}
                {spans[index] > 0 && <td rowSpan={spans[index]} className="border border-border/70 bg-slate-50 px-3 py-1.5 text-center font-bold dark:bg-muted/30">{item.area}</td>}
                <td className={cn(bodyCell, 'border-r border-border/70')}><b>C{item.competency}:</b> {item.name}</td>
                {cells(item.counts, item.total).map((value, cell) => <td key={cell} className={cn(bodyCell, 'text-center tabular-nums')}>{value}</td>)}
                <td className={cn(bodyCell, 'text-center font-bold tabular-nums')}>{item.total}</td>
              </tr>
            ))}
            <tr className="bg-[#dbe4f5] font-bold dark:bg-blue-500/15">
              <td colSpan={scope.area ? 2 : 3} className="border-t border-border px-3 py-2 text-center">{scope.area ? 'Total del área (Promedio)' : 'Total general (todas las áreas)'}</td>
              {cells(total, totalOf(total)).map((value, cell) => <td key={cell} className="border-t border-border px-2 py-2 text-center tabular-nums">{typeof value === 'number' ? num(value) : value}</td>)}
              <td className="border-t border-border px-2 py-2 text-center tabular-nums">{num(totalOf(total))}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {!scope.area && <Pager {...paged.pager} label={`competencias (${areaNames.length} áreas)`} />}
    </TabCard>
  )
}

/* ---------- Evolución Bimestral ---------- */

function EvolucionTab({ data, scope, students }) {
  const evo = useMemo(() => evolution(data, scope.level, scope.area), [data, scope.level, scope.area])
  const withData = evo.periods.filter((item) => item.values).length
  const totals = evo.periods.map((item) => item.values)
  const percentRow = (values) => (values ? ACHIEVEMENT_LEVELS.map((level) => `${values[level].toFixed(1)}%`) : ['Sin datos', 'Sin datos', 'Sin datos', 'Sin datos'])
  const table = () => ({
    title: `Evolución bimestral del nivel de logro – ${scope.area || 'Todas las áreas'}`,
    subtitle: `${scope.level} · ${scope.grade ? gradeLabel(scope.level, scope.grade) : 'Todos los grados'} · ${scope.section ? `Sección ${scope.section}` : 'Todas las secciones'} · ${scope.year} · porcentaje de estudiantes en cada nivel, por bimestre`,
    headers: ['N.°', 'Área curricular', ...PERIODS.flatMap((period) => ACHIEVEMENT_LEVELS.map((level) => `${level} ${['I', 'II', 'III', 'IV'][period - 1]}`))],
    rows: [
      ...evo.areas.map((item, index) => [index + 1, item.area, ...item.periods.flatMap(percentRow)]),
      ['', 'Total general', ...totals.flatMap(percentRow)],
    ],
  })
  return (
    <TabCard icon={LineChart} title="Evolución Bimestral del Nivel de Logro" subtitle="Análisis del progreso de los estudiantes por bimestre (no depende del filtro de bimestre)." table={table}>
      <div className="grid gap-4 p-4 lg:grid-cols-[200px_minmax(0,1fr)_minmax(0,1fr)]">
        <div className="grid gap-3">
          <Kpi icon={Users} value={num(students)} label="Estudiantes" />
          <Kpi icon={BookOpen} value={evo.areas.length} label={evo.areas.length === 1 ? 'Área curricular' : 'Áreas curriculares'} />
          <Kpi icon={Shapes} value={competencyList(scope.level, scope.area).length} label="Competencias" />
          <Kpi icon={CalendarDays} value={`${withData} de 4`} label="Bimestres con datos" />
        </div>
        <Box title={<>Evolución general del nivel de logro <span className="font-normal text-muted-foreground">({scope.area || 'Todas las áreas'})</span></>}>
          <LevelLines periods={evo.periods} />
        </Box>
        <Box title={<>Evolución por bimestre <span className="font-normal text-muted-foreground">(Distribución %)</span></>}>
          <StackedBars periods={evo.periods} />
        </Box>
      </div>
      <div className="px-4 pb-1 text-sm font-bold">Evolución por área curricular – Porcentaje de estudiantes en cada nivel de logro</div>
      <div className="overflow-x-auto px-4 pb-4">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-[#1e3a8a] text-white">
              <th rowSpan={2} className={cn(headCell, 'w-10')}>N.°</th>
              <th rowSpan={2} className={cn(headCell, 'min-w-[170px]')}>Área curricular</th>
              {PERIODS.map((period) => <th key={period} colSpan={4} className={headCell}>{PERIOD_LABEL[period]}</th>)}
            </tr>
            <tr>{PERIODS.flatMap((period) => ACHIEVEMENT_LEVELS.map((level) => <th key={`${period}${level}`} className={cn('min-w-[54px] border border-white px-1.5 py-1 text-center font-bold', LEVEL_META[level].head)}>{level}</th>))}</tr>
          </thead>
          <tbody>
            {evo.areas.map((item, index) => (
              <tr key={item.area} className="hover:bg-muted/40">
                <td className={cn(bodyCell, 'text-center')}>{index + 1}</td>
                <td className={cn(bodyCell, 'font-semibold')}>{item.area}</td>
                {item.periods.map((values, period) => <PeriodCells key={period} values={values} />)}
              </tr>
            ))}
            <tr className="bg-[#dbe4f5] font-bold dark:bg-blue-500/15">
              <td className="border-t border-border" />
              <td className="border-t border-border px-2 py-2">Total general</td>
              {totals.map((values, period) => <PeriodCells key={period} values={values} />)}
            </tr>
          </tbody>
        </table>
        <p className="mt-2 text-xs text-muted-foreground">
          Cada bimestre se calcula por separado, solo con sus propios resultados (nivel de logro del área de cada estudiante), para ver si los aprendizajes progresan o retroceden.
          Los bimestres sin resultados registrados se muestran como «Sin datos»: no se estiman porcentajes.
        </p>
      </div>
    </TabCard>
  )
}

function PeriodCells({ values }) {
  if (!values) return <td colSpan={4} className={cn(bodyCell, 'border-l border-border/70 text-center italic text-muted-foreground')}>Sin datos</td>
  return ACHIEVEMENT_LEVELS.map((level, index) => <td key={level} className={cn(bodyCell, 'text-center tabular-nums', index === 0 && 'border-l border-border/70')}>{values[level].toFixed(1)}%</td>)
}

/* ---------- Import history ---------- */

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
        {!rows ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Cargando…</p> : !rows.length ? <p className="text-sm text-muted-foreground">Todavía no se importó ningún consolidado.</p> : (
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
