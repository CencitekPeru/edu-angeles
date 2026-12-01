import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Archive, BarChart3, CalendarRange, Check, CheckCircle2, Circle, Eraser, Eye, FileDown, FileSpreadsheet, FileText, FileType2, Forward, Hash, History, IdCard, Inbox,
  Layers, ListChecks, Mail, Network, Paperclip, Phone, Plus, Save, Search, Send, Trash2, UserRound, Users, X,
} from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { useCan } from '../../lib/permissions'
import { api } from '../../lib/api'
import { exportTablePdf, exportTableXlsx } from '../../lib/exporters'
import { MP_SENDER_TYPES, MP_STATUS } from '../../lib/documents'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { PageHeader, Panel, Pill, StatCard, Table } from '../campus/kit'
import { Donut, todayLima } from '../attendance/shared'
import {
  ConfirmDelete, CountedText, DocTypeInput, docTypesOf, Details, Field, FilterLabel, FORM_DIALOG, FormHeader, FormNote, PdfDrop, Select, currentYear, dmy, opts, sendWithFile, useFileActions, useList,
} from './shared'

const fileUrl = (item) => `/api/docs/mesa/${item.id}/file`
const TABS = [
  { key: 'bandeja', label: 'Bandeja de registros', icon: ListChecks },
  { key: 'seguimiento', label: 'Seguimiento de expedientes', icon: Network },
  { key: 'reportes', label: 'Reportes', icon: BarChart3 },
]
/** Muted palette of the panel for the charts (navy first). */
const CHART = ['#1e3a8a', '#b7832f', '#3f7d5c', '#6b5b95', '#b4413c', '#64748b', '#0f766e', '#94a3b8']
const dateTime = (value) => (value ? `${dmy(value.slice(0, 10))} ${value.slice(11, 16)}` : '—')
const sender = (item) => item.senderName + (item.senderType && !['Persona natural', 'Entidad pública', 'Entidad privada'].includes(item.senderType) ? ` (${item.senderType})` : '')

/** «Mesa de Partes»: registration of physical documents, remission to Dirección, follow-up and reports. */
export default function MesaPartesPage() {
  const [params, setParams] = useSearchParams()
  const tab = TABS.some((item) => item.key === params.get('tab')) ? params.get('tab') : 'bandeja'
  const canEdit = useCan('documentos')
  const files = useFileActions()
  const [all, loading, reload] = useList('/api/docs/mesa', 'expedientes')
  // Expedientes issued by Dirección are handled in «Expedientes documentales», not here.
  const expedientes = useMemo(() => all.filter((item) => item.origin !== 'direccion'), [all])
  const [form, setForm] = useState(undefined)
  const [viewing, setViewing] = useState(null)
  const [remitting, setRemitting] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const today = todayLima()

  const count = (test) => expedientes.filter(test).length
  const years = useMemo(() => [...new Set([currentYear(), ...expedientes.map((item) => item.year)])].sort((a, b) => b - a), [expedientes])
  const shared = { expedientes, loading, years, canEdit, today, files, onView: setViewing, onEdit: setForm, onRemit: setRemitting, onDelete: setDeleting }

  return (
    <div className="space-y-4">
      <PageHeader icon={Inbox} title="Mesa de Partes" description="Registro, recepción y remisión de documentos físicos a Dirección, y seguimiento de expedientes." />

      {tab !== 'reportes' && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard icon={Layers} value={count((item) => item.createdAt.slice(0, 10) === today)} label="Registrados (hoy)" hint={`${count((item) => item.status === 'Registrado')} por remitir`} />
          <StatCard tone="amber" icon={Forward} value={count((item) => item.status === 'Remitido a Dirección')} label="Remitidos a Dirección" hint="Esperando revisión" />
          <StatCard tone="green" icon={CheckCircle2} value={count((item) => item.status === 'Atendido')} label="Atendidos" />
          <StatCard tone="neutral" icon={Archive} value={count((item) => item.status === 'Archivado')} label="Archivados" />
        </div>
      )}

      <nav className="grid gap-2 sm:grid-cols-3" aria-label="Secciones de Mesa de Partes">
        {TABS.map((item) => (
          <button key={item.key} type="button" onClick={() => setParams({ tab: item.key })} aria-current={tab === item.key ? 'page' : undefined}
            className={cn('flex items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold transition-colors',
              tab === item.key ? 'border-primary bg-primary text-primary-foreground shadow-sm' : 'border-border bg-card text-foreground hover:bg-muted')}>
            <item.icon className="size-4" /> {item.label}
          </button>
        ))}
      </nav>

      {tab === 'bandeja' && <Bandeja {...shared} onNew={() => setForm(null)} />}
      {tab === 'seguimiento' && <Seguimiento {...shared} />}
      {tab === 'reportes' && <Reportes {...shared} />}

      {form !== undefined && <ExpedienteForm item={form} onClose={() => setForm(undefined)} onSaved={() => { setForm(undefined); reload() }} />}
      {viewing && <DetailDialog item={viewing} files={files} canEdit={canEdit} onClose={() => setViewing(null)} onRemit={() => { setRemitting(viewing); setViewing(null) }} />}
      {remitting && <RemitDialog item={remitting} onClose={() => setRemitting(null)} onDone={() => { setRemitting(null); reload() }} />}
      <ConfirmDelete item={deleting} title="Eliminar expediente" text={`¿Seguro que deseas eliminar el expediente «${deleting?.code}»?`}
        path={`/api/docs/mesa/${deleting?.id}`} onClose={() => setDeleting(null)} onDone={() => { setDeleting(null); reload() }} />
    </div>
  )
}

/* ------------------------------------------------------------------ filters */

function useFilters(extra = {}) {
  const empty = { year: String(currentYear()), type: '', status: '', q: '', ...extra }
  const [filters, setFilters] = useState(empty)
  const apply = (list) => {
    const term = filters.q.trim().toLowerCase()
    return list.filter((item) => (!filters.year || item.year === Number(filters.year))
      && (!filters.type || item.docType === filters.type)
      && (!filters.status || item.status === filters.status)
      && (!filters.from || item.receivedDate >= filters.from)
      && (!filters.to || item.receivedDate <= filters.to)
      && (!term || `${item.code} ${item.senderName} ${item.subject} ${item.docNumber}`.toLowerCase().includes(term)))
  }
  return { filters, setFilters, apply, clear: () => setFilters(empty) }
}

function SearchBox({ value, onChange }) {
  return (
    <span className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input className="pl-8" placeholder="Buscar por N.° expediente, remitente o asunto…" value={value} onChange={(event) => onChange(event.target.value)} />
    </span>
  )
}

function FilterBar({ state, years, types, statuses, children }) {
  const { filters, setFilters, clear } = state
  return (
    <div className="mb-4 grid items-end gap-2.5 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,2fr)_auto]">
      <FilterLabel label="Año"><Select value={filters.year} onChange={(year) => setFilters({ ...filters, year })} options={opts(years, 'Todos')} /></FilterLabel>
      <FilterLabel label="Tipo de documento"><Select value={filters.type} onChange={(type) => setFilters({ ...filters, type })} options={opts(types, 'Todos')} /></FilterLabel>
      {statuses
        ? <FilterLabel label="Estado"><Select value={filters.status} onChange={(status) => setFilters({ ...filters, status })} options={opts(statuses, 'Todos')} /></FilterLabel>
        : children}
      <FilterLabel label="Buscar"><SearchBox value={filters.q} onChange={(q) => setFilters({ ...filters, q })} /></FilterLabel>
      <Button type="button" variant="outline" onClick={clear}><Eraser /> Limpiar</Button>
    </div>
  )
}

const Code = ({ item, today }) => (
  <span className="flex items-center gap-1.5 whitespace-nowrap font-semibold tabular-nums">
    {item.code}
    {today && item.createdAt.slice(0, 10) === today && <span className="rounded-full bg-[#9a2f2a] px-1.5 py-px text-[10px] font-bold text-white">NUEVO</span>}
  </span>
)
const TypeCell = ({ item }) => <span className="flex items-center gap-1.5 whitespace-nowrap"><FileText className="size-4 text-muted-foreground" />{item.docType}</span>
const SenderCell = ({ item }) => <span className="block max-w-52 leading-tight">{item.senderName}{sender(item) !== item.senderName && <span className="block text-xs text-muted-foreground">{item.senderType}</span>}</span>
const SubjectCell = ({ item }) => <span className="block max-w-64 leading-tight" title={item.subject}>{item.subject}</span>

/* ------------------------------------------------------------------ bandeja */

function Bandeja({ expedientes, loading, years, canEdit, today, files, onView, onEdit, onRemit, onDelete, onNew }) {
  const state = useFilters()
  const pending = expedientes.filter((item) => item.status === 'Registrado')
  const visible = state.apply(pending)
  return (
    <>
      <Panel title={`Bandeja de registros (${visible.length})`} icon={ListChecks}
        action={canEdit && <Button type="button" onClick={onNew}><Plus /> Registrar documento</Button>}>
        <p className="mb-3 text-sm text-muted-foreground">Documentos registrados en Mesa de Partes, pendientes de remisión a Dirección.</p>
        <FilterBar state={state} years={years} types={docTypesOf(expedientes)}>
          <FilterLabel label="Estado"><Select value="Registrado" onChange={() => {}} disabled options={[{ value: 'Registrado', label: 'Registrado' }]} /></FilterLabel>
        </FilterBar>
        <Table
          rows={visible}
          empty={loading ? 'Cargando…' : 'No hay documentos pendientes de remitir.'}
          columns={[
            { key: 'code', label: 'N.° Expediente', render: (item) => <Code item={item} today={today} /> },
            { key: 'type', label: 'Tipo', render: (item) => <TypeCell item={item} /> },
            { key: 'sender', label: 'Remitente', render: (item) => <SenderCell item={item} /> },
            { key: 'subject', label: 'Asunto', render: (item) => <SubjectCell item={item} /> },
            { key: 'created', label: 'Fecha de registro', render: (item) => <span className="whitespace-nowrap tabular-nums">{dateTime(item.createdAt)}</span> },
            { key: 'status', label: 'Estado', render: (item) => <Pill value={item.status} /> },
            { key: 'actions', label: 'Acciones', render: (item) => (
              <span className="flex items-center gap-1">
                <IconButton title="Ver detalle" onClick={() => onView(item)}><Eye /></IconButton>
                {item.file && <IconButton title="Ver PDF" onClick={() => files.view(fileUrl(item))}><FileText /></IconButton>}
                {canEdit && <IconButton title="Editar" onClick={() => onEdit(item)}><FileType2 /></IconButton>}
                {canEdit && <IconButton title="Eliminar" danger onClick={() => onDelete(item)}><Trash2 /></IconButton>}
                {canEdit && <Button type="button" variant="outline" size="sm" className="ml-1 whitespace-nowrap" onClick={() => onRemit(item)}><Send /> Remitir a Dirección</Button>}
              </span>
            ) },
          ]}
        />
      </Panel>
      <FormNote><strong>Nota:</strong> los documentos de esta bandeja están registrados en Mesa de Partes y pendientes de ser remitidos a Dirección.</FormNote>
    </>
  )
}

function IconButton({ title, danger, onClick, children }) {
  return (
    <Button type="button" variant="ghost" size="icon" title={title} aria-label={title} onClick={onClick}
      className={cn('size-8 rounded-md border border-border text-primary', danger && 'text-destructive hover:bg-destructive/10')}>
      {children}
    </Button>
  )
}

/* ------------------------------------------------------------- seguimiento */

/** Three-step route: Mesa de Partes → Dirección → area / review / archive. */
function Route({ item }) {
  const sent = item.status !== 'Registrado'
  const last = {
    Registrado: { label: 'Dirección', state: 'todo' },
    'Remitido a Dirección': { label: 'Por revisar', state: 'todo' },
    'En revisión': { label: 'En revisión', state: 'current' },
    'En trámite': { label: item.area || 'En trámite', state: 'current' },
    'En seguimiento': { label: item.area || 'En seguimiento', state: 'current' },
    Atendido: { label: item.area || 'Atendido', state: 'done' },
    Archivado: { label: 'Archivado', state: 'archived' },
  }[item.status]
  const steps = [
    { label: 'Mesa de Partes', state: 'done' },
    { label: 'Dirección', state: sent ? 'done' : 'current' },
    ...(sent ? [last] : []),
  ]
  const DOT = {
    done: 'border-primary bg-primary text-primary-foreground',
    current: 'border-[#b7832f] bg-[#fbf6ec] text-[#8a5a12]',
    archived: 'border-slate-400 bg-slate-100 text-slate-500 dark:bg-slate-700',
    todo: 'border-border bg-card text-muted-foreground',
  }
  return (
    <ol className="flex min-w-60 items-start">
      {steps.map((step, index) => (
        <li key={step.label + index} className="relative flex flex-1 flex-col items-center text-center">
          {index > 0 && <span className={cn('absolute top-2.5 right-1/2 h-0.5 w-full -translate-y-1/2', step.state === 'todo' ? 'bg-border' : 'bg-primary/60')} aria-hidden />}
          <span className={cn('relative z-10 flex size-5 items-center justify-center rounded-full border-2 [&_svg]:size-3', DOT[step.state])}>
            {step.state === 'done' ? <Check strokeWidth={3} /> : step.state === 'archived' ? <Archive /> : <Circle className="fill-current" />}
          </span>
          <span className="mt-1 max-w-24 text-[11px] leading-tight text-muted-foreground">{step.label}</span>
        </li>
      ))}
    </ol>
  )
}

function exportRows(list) {
  return list.map((item) => [item.code, item.docType, item.docNumber || '—', sender(item), item.senderDni, item.subject, dmy(item.receivedDate), dateTime(item.createdAt), item.status, item.area || '—'])
}
const EXPORT_HEADERS = ['N.° Expediente', 'Tipo', 'N.° documento', 'Remitente', 'DNI / RUC', 'Asunto', 'Recepción', 'Registro', 'Estado actual', 'Área']

function Seguimiento({ expedientes, loading, years, files, onView }) {
  const { toast } = useApp()
  const state = useFilters()
  const visible = state.apply(expedientes)
  const subtitle = `${state.filters.year ? `Año ${state.filters.year}` : 'Todos los años'} · ${visible.length} expediente(s)`
  const exportAs = (kind) => {
    if (!visible.length) return toast('No hay expedientes para exportar.', 'bad')
    const options = { title: 'Mesa de Partes · Seguimiento de expedientes', subtitle, headers: EXPORT_HEADERS, rows: exportRows(visible) }
    const job = kind === 'pdf' ? exportTablePdf(options) : exportTableXlsx({ ...options, widths: [18, 14, 20, 30, 13, 46, 12, 17, 20, 22] })
    job.then(() => toast('Seguimiento exportado.')).catch(() => toast('No se pudo exportar el archivo.', 'bad'))
  }
  return (
    <>
      <Panel title={`Seguimiento de expedientes (${visible.length})`} icon={Network}
        action={(
          <span className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => exportAs('xlsx')}><FileSpreadsheet className="text-[#3f7d5c]" /> Excel</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => exportAs('pdf')}><FileDown className="text-[#9a2f2a]" /> PDF</Button>
          </span>
        )}>
        <p className="mb-3 text-sm text-muted-foreground">Estado y recorrido de los expedientes registrados en Mesa de Partes.</p>
        <FilterBar state={state} years={years} types={docTypesOf(expedientes)} statuses={MP_STATUS} />
        <Table
          rows={visible}
          empty={loading ? 'Cargando…' : 'No hay expedientes con estos filtros.'}
          columns={[
            { key: 'code', label: 'N.° Expediente', render: (item) => <Code item={item} /> },
            { key: 'type', label: 'Tipo', render: (item) => <TypeCell item={item} /> },
            { key: 'sender', label: 'Remitente', render: (item) => <SenderCell item={item} /> },
            { key: 'subject', label: 'Asunto', render: (item) => <SubjectCell item={item} /> },
            { key: 'created', label: 'Fecha de registro', render: (item) => <span className="whitespace-nowrap tabular-nums">{dateTime(item.createdAt)}</span> },
            { key: 'route', label: 'Seguimiento / Derivación', render: (item) => <Route item={item} /> },
            { key: 'status', label: 'Estado actual', render: (item) => <Pill value={item.status} /> },
            { key: 'actions', label: 'Acciones', render: (item) => (
              <span className="flex items-center gap-1">
                <IconButton title="Ver detalle y recorrido" onClick={() => onView(item)}><Eye /></IconButton>
                {item.file && <IconButton title="Ver PDF" onClick={() => files.view(fileUrl(item))}><FileText /></IconButton>}
              </span>
            ) },
          ]}
        />
      </Panel>
      <FormNote><strong>Importante:</strong> el seguimiento muestra el recorrido de cada documento, desde su registro en Mesa de Partes hasta su atención o archivo.</FormNote>
    </>
  )
}

/* ----------------------------------------------------------------- reportes */

const REPORTS = [
  { key: 'resumen', label: 'Resumen general', icon: FileText },
  { key: 'tipo', label: 'Por tipo de documento', icon: BarChart3 },
  { key: 'remitente', label: 'Por remitente', icon: Users },
  { key: 'estado', label: 'Por estado', icon: Network },
  { key: 'periodo', label: 'Por período', icon: CalendarRange },
  { key: 'detalle', label: 'Detalle de expedientes', icon: ListChecks },
]
const monthLabel = (key) => {
  const [y, m] = key.split('-').map(Number)
  const text = new Intl.DateTimeFormat('es-PE', { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1))
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function groupBy(list, keyOf, order) {
  const map = new Map()
  for (const item of list) map.set(keyOf(item), (map.get(keyOf(item)) || 0) + 1)
  const keys = order ? order.filter((key) => map.has(key)) : [...map.keys()].sort((a, b) => map.get(b) - map.get(a))
  return keys.map((key) => ({ key, value: map.get(key) }))
}

function Reportes({ expedientes, years }) {
  const { toast } = useApp()
  const state = useFilters({ from: '', to: '' })
  const { filters, setFilters, clear } = state
  const [report, setReport] = useState('resumen')
  const list = state.apply(expedientes)
  const total = list.length
  const pct = (value) => (total ? `${((value / total) * 100).toFixed(1)} %` : '0.0 %')
  const count = (status) => list.filter((item) => item.status === status).length

  const groups = {
    tipo: { head: 'Tipo de documento', rows: groupBy(list, (item) => item.docType) },
    remitente: { head: 'Tipo de remitente', rows: groupBy(list, (item) => item.senderType, MP_SENDER_TYPES) },
    estado: { head: 'Estado', rows: groupBy(list, (item) => item.status, MP_STATUS) },
    periodo: { head: 'Mes', rows: groupBy(list, (item) => item.receivedDate.slice(0, 7)).sort((a, b) => a.key.localeCompare(b.key)).map((row) => ({ ...row, label: monthLabel(row.key) })) },
  }
  const byType = groups.tipo.rows
  const latest = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6)
  const range = [filters.from && `desde ${dmy(filters.from)}`, filters.to && `hasta ${dmy(filters.to)}`].filter(Boolean).join(' ')
  const subtitle = [filters.year ? `Año ${filters.year}` : 'Todos los años', range, filters.type, filters.status].filter(Boolean).join(' · ')
  const reportLabel = REPORTS.find((item) => item.key === report).label

  function exportAs(kind) {
    if (!total) return toast('No hay expedientes en este reporte.', 'bad')
    const summary = [['Total', total], ['En revisión', count('En revisión')], ['En trámite', count('En trámite')], ['Atendidos', count('Atendido')], ['Archivados', count('Archivado')]]
    const grouped = groups[report === 'resumen' ? 'tipo' : report]
    const options = report === 'detalle' || !grouped
      ? { headers: EXPORT_HEADERS, rows: exportRows(list), widths: [18, 14, 20, 30, 13, 46, 12, 17, 20, 22] }
      : { headers: [grouped.head, 'Expedientes', '%'], rows: grouped.rows.map((row) => [row.label || row.key, row.value, pct(row.value)]), widths: [34, 14, 10] }
    const title = `Mesa de Partes · ${reportLabel}`
    const job = kind === 'pdf' ? exportTablePdf({ title, subtitle, summary, ...options }) : exportTableXlsx({ title, subtitle, summary, ...options })
    job.then(() => toast('Reporte exportado.')).catch(() => toast('No se pudo exportar el reporte.', 'bad'))
  }

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard icon={Layers} value={total} label="Total de expedientes" />
        <StatCard tone="amber" icon={Forward} value={count('En trámite')} label="En trámite" />
        <StatCard tone="amber" icon={Eye} value={count('En revisión') + count('Remitido a Dirección')} label="En revisión" hint="Incluye los por revisar" />
        <StatCard tone="green" icon={CheckCircle2} value={count('Atendido')} label="Atendidos" />
        <StatCard tone="neutral" icon={Archive} value={count('Archivado')} label="Archivados" />
      </div>

      <Panel title="Reportes" icon={BarChart3}>
        <p className="mb-3 text-sm text-muted-foreground">Informes y estadísticas de los expedientes registrados en Mesa de Partes.</p>
        <div className="mb-4 grid items-end gap-2.5 sm:grid-cols-3 lg:grid-cols-[repeat(5,minmax(0,1fr))_auto]">
          <FilterLabel label="Año"><Select value={filters.year} onChange={(year) => setFilters({ ...filters, year })} options={opts(years, 'Todos')} /></FilterLabel>
          <FilterLabel label="Desde"><Input type="date" value={filters.from} max={filters.to || undefined} onChange={(event) => setFilters({ ...filters, from: event.target.value })} /></FilterLabel>
          <FilterLabel label="Hasta"><Input type="date" value={filters.to} min={filters.from || undefined} onChange={(event) => setFilters({ ...filters, to: event.target.value })} /></FilterLabel>
          <FilterLabel label="Tipo de documento"><Select value={filters.type} onChange={(type) => setFilters({ ...filters, type })} options={opts(docTypesOf(expedientes), 'Todos')} /></FilterLabel>
          <FilterLabel label="Estado"><Select value={filters.status} onChange={(status) => setFilters({ ...filters, status })} options={opts(MP_STATUS, 'Todos')} /></FilterLabel>
          <Button type="button" variant="outline" onClick={clear}><Eraser /> Limpiar</Button>
        </div>
        <div className="mb-4 grid gap-2 sm:grid-cols-3 xl:grid-cols-6">
          {REPORTS.map((item) => (
            <button key={item.key} type="button" onClick={() => setReport(item.key)} aria-pressed={report === item.key}
              className={cn('flex flex-col items-center gap-1 rounded-lg border px-3 py-2.5 text-xs font-semibold transition-colors',
                report === item.key ? 'border-primary bg-primary/5 text-primary ring-1 ring-primary/30' : 'border-border bg-card text-foreground hover:bg-muted')}>
              <item.icon className="size-5" /> {item.label}
            </button>
          ))}
        </div>

        {report === 'resumen' && (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <section className="rounded-lg border border-border p-4">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-bold"><Layers className="size-4 text-primary" /> Expedientes por tipo de documento</h3>
              <div className="flex flex-col items-center gap-5 sm:flex-row">
                <Donut size="size-40" center={total} caption="Expedientes" segments={byType.map((row, index) => ({ label: row.key, value: row.value, color: CHART[index % CHART.length] }))} />
                <ul className="w-full space-y-1.5 text-sm">
                  {byType.map((row, index) => (
                    <li key={row.key} className="flex items-center gap-2">
                      <span className="size-3 shrink-0 rounded-sm" style={{ background: CHART[index % CHART.length] }} />
                      <span className="flex-1">{row.key} ({row.value})</span>
                      <span className="tabular-nums text-muted-foreground">{pct(row.value)}</span>
                    </li>
                  ))}
                  {!byType.length && <li className="text-muted-foreground">Sin expedientes en este período.</li>}
                </ul>
              </div>
            </section>
            <section className="overflow-hidden rounded-lg border border-border">
              <h3 className="flex items-center gap-2 border-b border-border px-4 py-2.5 text-sm font-bold"><History className="size-4 text-primary" /> Últimos expedientes registrados</h3>
              <ReportTable headers={['N.° Expediente', 'Tipo', 'Remitente', 'Asunto', 'Recepción', 'Estado']}
                rows={latest.map((item) => [<span key="c" className="font-semibold whitespace-nowrap">{item.code}</span>, item.docType, item.senderName, <span key="s" className="line-clamp-2">{item.subject}</span>, dmy(item.receivedDate), <Pill key="p" value={item.status} />])} />
            </section>
          </div>
        )}

        {groups[report] && (
          <div className="overflow-hidden rounded-lg border border-border">
            <ReportTable headers={[groups[report].head, 'Expedientes', 'Porcentaje', '']}
              rows={groups[report].rows.map((row) => [row.label || row.key, <span key="v" className="font-semibold tabular-nums">{row.value}</span>, pct(row.value),
                <span key="b" className="block h-2 w-40 overflow-hidden rounded-full bg-slate-100 dark:bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: pct(row.value).replace(' ', '') }} /></span>])} />
          </div>
        )}

        {report === 'detalle' && (
          <div className="overflow-x-auto rounded-lg border border-border">
            <ReportTable headers={EXPORT_HEADERS} rows={exportRows(list)} />
          </div>
        )}
      </Panel>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <FormNote><strong>Nota:</strong> el reporte usa los filtros de arriba; puedes descargarlo en Excel o PDF.</FormNote>
        <span className="flex gap-2">
          <Button type="button" variant="outline" onClick={() => exportAs('xlsx')}><FileSpreadsheet className="text-[#3f7d5c]" /> Exportar a Excel</Button>
          <Button type="button" variant="outline" onClick={() => exportAs('pdf')}><FileDown className="text-[#9a2f2a]" /> Exportar a PDF</Button>
        </span>
      </div>
    </>
  )
}

function ReportTable({ headers, rows }) {
  return (
    <table className="w-full text-sm">
      <thead className="bg-slate-50 text-xs text-foreground/75 dark:bg-muted/40"><tr>{headers.map((head, index) => <th key={head + index} className="px-3 py-2 text-left font-bold whitespace-nowrap">{head}</th>)}</tr></thead>
      <tbody>
        {rows.map((row, index) => <tr key={index} className="border-t border-border/70">{row.map((cell, cellIndex) => <td key={cellIndex} className="px-3 py-2 align-top">{cell}</td>)}</tr>)}
        {!rows.length && <tr><td colSpan={headers.length} className="px-3 py-6 text-center text-muted-foreground">Sin expedientes con estos filtros.</td></tr>}
      </tbody>
    </table>
  )
}

/* ------------------------------------------------------------------ dialogs */

function Step({ number, icon: Icon, title, children, className }) {
  return (
    <section className={cn('overflow-hidden rounded-lg border border-border', className)}>
      <h3 className="flex items-center gap-2 border-b border-border bg-slate-50 px-3 py-2 text-sm font-bold text-primary dark:bg-muted/40">
        <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[11px] text-primary-foreground">{number}</span>
        {Icon && <Icon className="size-4" />} {title}
      </h3>
      <div className="grid gap-3 p-3 sm:grid-cols-2">{children}</div>
    </section>
  )
}

function IconInput({ icon: Icon, ...props }) {
  return (
    <span className="relative">
      <Icon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input className="pl-8" {...props} />
    </span>
  )
}

/** «Registrar documento»: physical document received at the school. */
function ExpedienteForm({ item, onClose, onSaved }) {
  const { toast } = useApp()
  const files = useFileActions()
  const editing = Boolean(item)
  const today = todayLima()
  const [form, setForm] = useState(() => (item
    ? { docType: item.docType, docNumber: item.docNumber, subject: item.subject, receivedDate: item.receivedDate, senderName: item.senderName, senderDni: item.senderDni, senderPhone: item.senderPhone, senderEmail: item.senderEmail, senderType: item.senderType }
    : { docType: 'Solicitud', docNumber: '', subject: '', receivedDate: today, senderName: '', senderDni: '', senderPhone: '', senderEmail: '', senderType: 'Persona natural' }))
  const [nextCode, setNextCode] = useState(item?.code || '')
  const [file, setFile] = useState(null)
  const [removeFile, setRemoveFile] = useState(false)
  const [saving, setSaving] = useState(false)
  const set = (patch) => setForm((current) => ({ ...current, ...patch }))
  const stored = editing && !removeFile ? item.file : null

  // The correlative is per year: it only needs refreshing when the reception year changes.
  const receivedYear = form.receivedDate.slice(0, 4)
  useEffect(() => {
    if (editing || !receivedYear) return
    api(`/api/docs/mesa/next-code?date=${receivedYear}-01-01`).then((result) => { if (result.ok) setNextCode(result.code) })
  }, [editing, receivedYear])

  async function save(event) {
    event.preventDefault()
    setSaving(true)
    const result = await sendWithFile(editing ? `/api/docs/mesa/${item.id}` : '/api/docs/mesa', editing ? 'PATCH' : 'POST', { ...form, removeFile: removeFile && !file }, file)
    setSaving(false)
    if (!result.ok) return toast(result.error || 'No se pudo guardar.', 'bad')
    toast(editing ? 'Expediente actualizado.' : `Documento registrado con el expediente ${result.code}.`)
    onSaved()
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose() }}>
      <DialogContent className={FORM_DIALOG}>
        <FormHeader icon={FileText} title={editing ? `Editar expediente ${item.code}` : 'Registrar documento'} text="Ingreso de un documento físico recibido en la institución." />
        <form id="mp-form" className="grid gap-3 lg:grid-cols-2" onSubmit={save}>
          <Step number={1} title="Datos del documento" className="lg:row-span-2">
            <Field label="Tipo de documento" required hint="elige o escribe cualquier tipo" className="sm:col-span-2"><DocTypeInput value={form.docType} onChange={(docType) => set({ docType })} /></Field>
            <Field label="N.° de expediente">
              <span className="flex h-9 items-center gap-2 rounded-md border border-border bg-slate-50 px-3 text-sm font-bold tabular-nums dark:bg-muted/40">
                {nextCode || '…'} {!editing && <span className="text-[11px] font-normal text-muted-foreground">(automático)</span>}
              </span>
            </Field>
            <Field label="Fecha de recepción" required><Input type="date" value={form.receivedDate} max={today} onChange={(event) => set({ receivedDate: event.target.value })} required /></Field>
            <Field label="N.° de documento" className="sm:col-span-2"><IconInput icon={Hash} value={form.docNumber} onChange={(event) => set({ docNumber: event.target.value })} maxLength={80} placeholder="Ej. OF. N.° 123-2026" /></Field>
            <Field label="Asunto" required className="sm:col-span-2"><CountedText rows={4} max={250} value={form.subject} onChange={(subject) => set({ subject })} placeholder="Ingrese el asunto del documento…" required /></Field>
          </Step>
          <Step number={2} icon={UserRound} title="Datos del remitente">
            <Field label="Remitente" required className="sm:col-span-2"><IconInput icon={UserRound} value={form.senderName} onChange={(event) => set({ senderName: event.target.value })} maxLength={160} placeholder="Nombre completo o entidad remitente…" required /></Field>
            <Field label="DNI / RUC" required><IconInput icon={IdCard} inputMode="numeric" value={form.senderDni} onChange={(event) => set({ senderDni: event.target.value.replace(/\D/g, '').slice(0, 11) })} placeholder="Ej. 75123456" required /></Field>
            <Field label="Teléfono (opcional)"><IconInput icon={Phone} type="tel" value={form.senderPhone} onChange={(event) => set({ senderPhone: event.target.value.replace(/[^\d+\s-]/g, '').slice(0, 15) })} placeholder="Ej. 987 654 321" /></Field>
            <Field label="Tipo de remitente" required><Select value={form.senderType} onChange={(senderType) => set({ senderType })} options={opts(MP_SENDER_TYPES)} /></Field>
            <Field label="Correo (opcional)"><IconInput icon={Mail} type="email" value={form.senderEmail} onChange={(event) => set({ senderEmail: event.target.value })} maxLength={120} placeholder="Ej. correo@dominio.com" /></Field>
          </Step>
          <Step number={3} icon={Paperclip} title="Documento digital (PDF)">
            <div className="sm:col-span-2">
              <PdfDrop file={file} current={stored} onFile={setFile} onView={() => files.view(fileUrl(item))} onRemove={() => { if (file) setFile(null); else setRemoveFile(true) }} />
            </div>
          </Step>
        </form>
        <DialogFooter className="items-center gap-2 sm:justify-between">
          <FormNote><strong>Importante:</strong> el documento registrado se remite únicamente a Dirección, que decide a qué área se deriva.</FormNote>
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}><X /> Cancelar</Button>
            <Button type="submit" form="mp-form" disabled={saving}><Save /> {saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Registrar documento'}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function RemitDialog({ item, onClose, onDone }) {
  const { toast } = useApp()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  async function remit(event) {
    event.preventDefault()
    setBusy(true)
    const result = await api(`/api/docs/mesa/${item.id}/remit`, { method: 'POST', body: { note } })
    setBusy(false)
    if (!result.ok) return toast(result.error || 'No se pudo remitir.', 'bad')
    toast(`Expediente ${item.code} remitido a Dirección.`)
    onDone()
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <DialogContent className="sm:max-w-lg">
        <FormHeader icon={Send} title="Remitir a Dirección" text={`${item.code} · ${item.docType}: ${item.subject}`} />
        <form id="mp-remit" onSubmit={remit} className="grid gap-2">
          <Field label="Observación (opcional)"><CountedText rows={3} max={500} value={note} onChange={setNote} placeholder="Ej. Se adjunta el original en folder." /></Field>
          <p className="text-xs text-muted-foreground">Dirección recibirá una notificación. Después de remitirlo ya no podrás editar ni eliminar el expediente.</p>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}><X /> Cancelar</Button>
          <Button type="submit" form="mp-remit" disabled={busy}><Send /> {busy ? 'Remitiendo…' : 'Remitir a Dirección'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function DetailDialog({ item, files, canEdit, onClose, onRemit }) {
  const { toast } = useApp()
  const [movements, setMovements] = useState(null)
  useEffect(() => {
    api(`/api/docs/mesa/${item.id}/movements`).then((result) => {
      if (result.ok) setMovements(result.movements)
      else { setMovements([]); toast(result.error || 'No se pudo cargar el recorrido.', 'bad') }
    })
  }, [item.id])
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <FormHeader icon={FileText} title={item.code} text={item.subject} />
        <div className="grid gap-4 md:grid-cols-[3fr_2fr]">
          <Details rows={[
            ['Estado', <Pill key="s" value={item.status} />],
            ['Tipo de documento', item.docType],
            ['N.° de documento', item.docNumber],
            ['Fecha de recepción', dmy(item.receivedDate)],
            ['Remitente', item.senderName],
            ['Tipo de remitente', item.senderType],
            ['DNI / RUC', item.senderDni],
            ['Teléfono', item.senderPhone],
            ['Correo', item.senderEmail],
            ['Área derivada', item.area],
            ['Documento', item.file ? item.file.name : 'Sin PDF adjunto'],
            ['Registrado', `${dateTime(item.createdAt)}${item.createdBy ? ` por ${item.createdBy}` : ''}`],
          ]} />
          <section>
            <h3 className="mb-2 flex items-center gap-2 text-sm font-bold"><History className="size-4 text-primary" /> Recorrido del expediente</h3>
            <ol className="relative space-y-3 border-l-2 border-border pl-4">
              {(movements || []).map((move) => (
                <li key={move.id} className="relative">
                  <span className="absolute top-1 -left-[23px] size-3 rounded-full border-2 border-card bg-primary" />
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">{move.stage} <Pill value={move.status} /></p>
                  <p className="text-xs text-muted-foreground">{dateTime(move.createdAt)}{move.user ? ` · ${move.user}` : ''}</p>
                  {move.note && <p className="mt-0.5 text-sm">{move.note}</p>}
                </li>
              ))}
              {movements === null && <li className="text-sm text-muted-foreground">Cargando…</li>}
            </ol>
          </section>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cerrar</Button>
          {item.file && <Button type="button" variant="outline" onClick={() => files.view(fileUrl(item))}><FileText /> Ver PDF</Button>}
          {canEdit && item.status === 'Registrado' && <Button type="button" onClick={onRemit}><Send /> Remitir a Dirección</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

