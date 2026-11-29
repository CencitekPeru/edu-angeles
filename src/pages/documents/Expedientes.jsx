import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Archive, CalendarDays, CheckCircle2, ClipboardCheck, Download, Eraser, Eye, FileDown, FileSpreadsheet, FileText, FolderInput, Hash, History, Inbox, Info, Layers, Network,
  Paperclip, Plus, Save, Search, Send, UserRound, X,
} from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { useCan } from '../../lib/permissions'
import { api } from '../../lib/api'
import { exportTablePdf, exportTableXlsx } from '../../lib/exporters'
import { AREAS, MP_DIRECTION_LABEL, MP_DOC_TYPES, MP_ORIGINS, MP_STATUS } from '../../lib/documents'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { PageHeader, Panel, Pill, StatCard, Table } from '../campus/kit'
import { DateChip, todayLima } from '../attendance/shared'
import { CountedText, Details, Field, FilterLabel, FORM_DIALOG, FormHeader, FormNote, PdfDrop, Select, currentYear, dmy, fileSize, opts, sendWithFile, useFileActions, useList } from './shared'

const fileUrl = (item) => `/api/docs/mesa/${item.id}/file`
const CLOSED = ['Atendido', 'Archivado']
/** Statuses as Dirección names them («Remitido a Dirección» is «Por revisar», «En trámite» is «En atención»). */
const label = (status) => MP_DIRECTION_LABEL[status] || status
const DIRECTION_STATUSES = MP_STATUS.filter((status) => status !== 'Registrado')
const dateTime = (value) => (value ? `${dmy(value.slice(0, 10))} ${value.slice(11, 16)}` : '—')
const TABS = [
  { key: 'recibidos', title: 'Expedientes recibidos', text: 'Desde Mesa de Partes', icon: Inbox },
  { key: 'emitidos', title: 'Expedientes emitidos', text: 'Desde Dirección', icon: Send },
  { key: 'todos', title: 'Todos los expedientes', text: 'Recibidos y emitidos', icon: Layers },
]
/** Who the expediente is from (received) or for (issued). */
const party = (item) => (item.origin === 'direccion' ? item.recipient : item.senderName)

/** «Expedientes documentales» (Dirección): received from Mesa de Partes and issued by Dirección; derive, attend and follow them. */
export default function ExpedientesPage() {
  const [params, setParams] = useSearchParams()
  const tab = TABS.some((item) => item.key === params.get('tab')) ? params.get('tab') : 'recibidos'
  const { toast } = useApp()
  const canEdit = useCan('documentos')
  const files = useFileActions()
  const [all, loading, reload] = useList('/api/docs/mesa', 'expedientes')
  const [viewing, setViewing] = useState(null)
  const [deriving, setDeriving] = useState(null)
  const [attending, setAttending] = useState(null)
  const [emitting, setEmitting] = useState(false)
  const today = todayLima()

  // Dirección only sees documents from Mesa de Partes once they have been sent to it.
  const expedientes = useMemo(() => all.filter((item) => item.origin === 'direccion' || item.status !== 'Registrado'), [all])
  const ofTab = expedientes.filter((item) => tab === 'todos' || (tab === 'emitidos' ? item.origin === 'direccion' : item.origin === 'mesa'))
  const years = useMemo(() => [...new Set([currentYear(), ...expedientes.map((item) => item.year)])].sort((a, b) => b - a), [expedientes])
  const empty = { year: String(currentYear()), type: '', origin: '', area: '', status: '', q: '' }
  const [filters, setFilters] = useState(empty)
  const term = filters.q.trim().toLowerCase()
  const visible = ofTab.filter((item) => (!filters.year || item.year === Number(filters.year))
    && (!filters.type || item.docType === filters.type)
    && (!filters.origin || item.origin === filters.origin)
    && (!filters.area || item.area === filters.area)
    && (!filters.status || item.status === filters.status)
    && (!term || `${item.code} ${item.subject} ${party(item)} ${item.docNumber}`.toLowerCase().includes(term)))
  const count = (test) => expedientes.filter((item) => (!filters.year || item.year === Number(filters.year)) && test(item)).length
  const areas = [...new Set(expedientes.map((item) => item.area).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'))
  // A fresh copy of the opened expediente after any change, so the detail dialog shows its new state.
  const current = (item) => (item ? all.find((entry) => entry.id === item.id) || item : null)

  function exportAs(kind) {
    if (!visible.length) return toast('No hay expedientes para exportar.', 'bad')
    const options = {
      title: `Expedientes documentales · ${TABS.find((item) => item.key === tab).title}`,
      subtitle: `${filters.year ? `Año ${filters.year}` : 'Todos los años'} · ${visible.length} expediente(s)`,
      headers: ['N.° Expediente', 'Origen', 'Tipo', 'Asunto', 'Remitente / Destinatario', 'Área / Responsable', 'Registro', 'Plazo', 'Estado', 'Avance'],
      rows: visible.map((item) => [item.code, MP_ORIGINS[item.origin], item.docType, item.subject, party(item), item.area || '—', dmy(item.receivedDate), dmy(item.deadline), label(item.status), `${item.progress} %`]),
    }
    const job = kind === 'pdf' ? exportTablePdf(options) : exportTableXlsx({ ...options, widths: [18, 15, 13, 44, 28, 24, 12, 12, 14, 9] })
    job.then(() => toast('Expedientes exportados.')).catch(() => toast('No se pudo exportar el archivo.', 'bad'))
  }

  return (
    <div className="space-y-4">
      <PageHeader icon={FolderInput} title="Expedientes documentales" description="Recepción, emisión, seguimiento y atención de expedientes." actions={<DateChip date={today} />} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard icon={Layers} value={count(() => true)} label="Total de expedientes" onClick={() => setFilters({ ...filters, status: '' })} />
        <StatCard tone="amber" icon={FileText} value={count((item) => ['Remitido a Dirección', 'En revisión'].includes(item.status))} label="Por revisar" onClick={() => setFilters({ ...filters, status: 'Remitido a Dirección' })} />
        <StatCard icon={Network} value={count((item) => ['En trámite', 'En seguimiento'].includes(item.status))} label="Derivados" hint="En atención o seguimiento" onClick={() => setFilters({ ...filters, status: 'En trámite' })} />
        <StatCard tone="green" icon={CheckCircle2} value={count((item) => item.status === 'Atendido')} label="Atendidos" onClick={() => setFilters({ ...filters, status: 'Atendido' })} />
        <StatCard tone="neutral" icon={Archive} value={count((item) => item.status === 'Archivado')} label="Archivados" onClick={() => setFilters({ ...filters, status: 'Archivado' })} />
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto]">
        {TABS.map((item) => (
          <button key={item.key} type="button" onClick={() => { setParams({ tab: item.key }); setFilters({ ...filters, origin: '' }) }} aria-current={tab === item.key ? 'page' : undefined}
            className={cn('flex items-center gap-3 rounded-lg border px-4 py-2 text-left transition-colors',
              tab === item.key ? 'border-primary bg-primary text-primary-foreground shadow-sm' : 'border-border bg-card text-foreground hover:bg-muted')}>
            <item.icon className="size-5 shrink-0" />
            <span className="leading-tight"><span className="block text-sm font-semibold">{item.title}</span><span className={cn('text-xs', tab === item.key ? 'text-primary-foreground/80' : 'text-muted-foreground')}>({item.text})</span></span>
          </button>
        ))}
        {canEdit && <Button type="button" className="h-auto py-2.5" onClick={() => setEmitting(true)}><Plus /> Registrar expediente emitido</Button>}
      </div>

      <Panel title={`${TABS.find((item) => item.key === tab).title} (${visible.length})`} icon={TABS.find((item) => item.key === tab).icon}
        action={(
          <span className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => exportAs('xlsx')}><FileSpreadsheet className="text-[#3f7d5c]" /> Excel</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => exportAs('pdf')}><FileDown className="text-[#9a2f2a]" /> PDF</Button>
          </span>
        )}>
        <div className="mb-4 grid items-end gap-2.5 sm:grid-cols-3 xl:grid-cols-[repeat(5,minmax(0,1fr))_minmax(0,2fr)_auto]">
          <FilterLabel label="Año escolar"><Select value={filters.year} onChange={(year) => setFilters({ ...filters, year })} options={opts(years, 'Todos')} /></FilterLabel>
          <FilterLabel label="Tipo de documento"><Select value={filters.type} onChange={(type) => setFilters({ ...filters, type })} options={opts(MP_DOC_TYPES, 'Todos')} /></FilterLabel>
          <FilterLabel label="Origen">
            <Select value={filters.origin} disabled={tab !== 'todos'} onChange={(origin) => setFilters({ ...filters, origin })}
              options={tab === 'todos' ? [{ value: '', label: 'Todos' }, ...Object.entries(MP_ORIGINS).map(([value, text]) => ({ value, label: text }))] : [{ value: '', label: tab === 'emitidos' ? 'Dirección' : 'Mesa de Partes' }]} />
          </FilterLabel>
          <FilterLabel label="Área / Responsable"><Select value={filters.area} onChange={(area) => setFilters({ ...filters, area })} options={opts(areas, 'Todas')} /></FilterLabel>
          <FilterLabel label="Estado"><Select value={filters.status} onChange={(status) => setFilters({ ...filters, status })} options={[{ value: '', label: 'Todos' }, ...DIRECTION_STATUSES.map((value) => ({ value, label: label(value) }))]} /></FilterLabel>
          <FilterLabel label="Buscar">
            <span className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-8" placeholder="Buscar por N.° expediente, asunto o remitente…" value={filters.q} onChange={(event) => setFilters({ ...filters, q: event.target.value })} />
            </span>
          </FilterLabel>
          <Button type="button" variant="outline" onClick={() => setFilters(empty)}><Eraser /> Limpiar</Button>
        </div>
        <Table
          rows={visible}
          empty={loading ? 'Cargando…' : 'No hay expedientes con estos filtros.'}
          columns={[
            { key: 'code', label: 'N.° Expediente', render: (item) => (
              <span className="flex items-center gap-1.5 whitespace-nowrap font-semibold tabular-nums">
                {item.code}
                {item.status === 'Remitido a Dirección' && <span className="rounded-full bg-[#9a2f2a] px-1.5 py-px text-[10px] font-bold text-white">NUEVO</span>}
              </span>
            ) },
            { key: 'origin', label: 'Origen', render: (item) => <Origin origin={item.origin} /> },
            { key: 'type', label: 'Tipo de documento', render: (item) => <span className="flex items-center gap-1.5 whitespace-nowrap"><FileText className="size-4 text-muted-foreground" />{item.docType}</span> },
            { key: 'subject', label: 'Asunto', render: (item) => <span className="block max-w-56 leading-tight" title={item.subject}>{item.subject}</span> },
            { key: 'party', label: 'Remitente / Destinatario', render: (item) => <span className="block max-w-44 leading-tight">{party(item)}</span> },
            { key: 'area', label: 'Área / Responsable', render: (item) => <span className="block max-w-40 leading-tight">{item.area || (item.origin === 'mesa' ? 'Dirección' : '—')}</span> },
            { key: 'date', label: 'Fecha registro', render: (item) => <DateText iso={item.receivedDate} /> },
            { key: 'deadline', label: 'Plazo', render: (item) => <DateText iso={item.deadline} late={item.deadline && item.deadline < today && !CLOSED.includes(item.status)} /> },
            { key: 'status', label: 'Estado', render: (item) => <Pill value={label(item.status)} /> },
            { key: 'progress', label: 'Avance', render: (item) => <Progress value={item.progress} /> },
            { key: 'actions', label: 'Acciones', render: (item) => {
              const open = canEdit && !CLOSED.includes(item.status)
              return (
                <span className="flex items-center gap-1">
                  <Action title="Ver detalle" onClick={() => setViewing(item)}><Eye /></Action>
                  <Action title="Derivar" disabled={!open} onClick={() => setDeriving(item)}><Network /></Action>
                  <Action title="Registrar atención" disabled={!open} tone="ok" onClick={() => setAttending(item)}><ClipboardCheck /></Action>
                  <Action title="Historial" onClick={() => setViewing(item)}><History /></Action>
                </span>
              )
            } },
          ]}
        />
      </Panel>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border bg-card px-4 py-2.5 text-xs text-muted-foreground shadow-xs">
        <span className="flex items-center gap-1.5 font-semibold text-foreground"><Info className="size-4 text-primary" /> Origen del expediente:</span>
        <span className="flex items-center gap-1.5"><Origin origin="mesa" /> documento recibido (ingreso)</span>
        <span className="flex items-center gap-1.5"><Origin origin="direccion" /> documento emitido (salida / interno)</span>
        <span className="ml-auto flex flex-wrap gap-3">
          <span className="flex items-center gap-1"><Eye className="size-3.5" /> Ver detalle</span>
          <span className="flex items-center gap-1"><Network className="size-3.5" /> Derivar</span>
          <span className="flex items-center gap-1"><ClipboardCheck className="size-3.5" /> Registrar atención</span>
          <span className="flex items-center gap-1"><History className="size-3.5" /> Historial</span>
        </span>
      </div>

      {viewing && <DetailDialog item={current(viewing)} files={files} canEdit={canEdit} onClose={() => setViewing(null)}
        onDerive={() => { setDeriving(current(viewing)); setViewing(null) }} onAttend={() => { setAttending(current(viewing)); setViewing(null) }} />}
      {deriving && <DeriveDialog item={deriving} onClose={() => setDeriving(null)} onDone={() => { setDeriving(null); reload() }} />}
      {attending && <AttendDialog item={attending} onClose={() => setAttending(null)} onDone={() => { setAttending(null); reload() }} />}
      {emitting && <EmitForm onClose={() => setEmitting(false)} onSaved={() => { setEmitting(false); setParams({ tab: 'emitidos' }); reload() }} />}
    </div>
  )
}

/* ------------------------------------------------------------------ pieces */

function Origin({ origin }) {
  const mesa = origin !== 'direccion'
  return (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11px] font-semibold',
      mesa ? 'border-[#cfd8ea] bg-[#f2f5fb] text-[#1e3a8a] dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300' : 'border-[#c9dccf] bg-[#f1f7f3] text-[#2f6447] dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300')}>
      {mesa ? <Download className="size-3" /> : <Send className="size-3" />} {MP_ORIGINS[origin] || MP_ORIGINS.mesa}
    </span>
  )
}

function DateText({ iso, late }) {
  if (!iso) return <span className="text-muted-foreground">—</span>
  return (
    <span className={cn('flex items-center gap-1.5 whitespace-nowrap tabular-nums', late && 'font-semibold text-[#9a2f2a] dark:text-red-300')} title={late ? 'Plazo vencido' : undefined}>
      <CalendarDays className="size-4 opacity-60" />{dmy(iso)}
    </span>
  )
}

function Progress({ value }) {
  return (
    <span className="flex items-center gap-2" title={`${value} % de avance`}>
      <span className="h-2 w-20 overflow-hidden rounded-full bg-slate-100 dark:bg-muted">
        <span className={cn('block h-full rounded-full', value >= 100 ? 'bg-[#3f7d5c]' : 'bg-primary')} style={{ width: `${Math.min(100, value)}%` }} />
      </span>
      <span className="w-9 text-right text-xs font-semibold tabular-nums">{value} %</span>
    </span>
  )
}

function Action({ title, onClick, disabled, tone, children }) {
  return (
    <Button type="button" variant="ghost" size="icon" title={title} aria-label={title} disabled={disabled} onClick={onClick}
      className={cn('size-8 rounded-md border border-border text-primary disabled:opacity-35', tone === 'ok' && 'text-[#2f6447]')}>
      {children}
    </Button>
  )
}

/* ------------------------------------------------------------------ dialogs */

async function sendMovement(item, body, toast) {
  const result = await api(`/api/docs/mesa/${item.id}/movements`, { method: 'POST', body })
  if (!result.ok) toast(result.error || 'No se pudo registrar la acción.', 'bad')
  return result
}

function DetailDialog({ item, files, canEdit, onClose, onDerive, onAttend }) {
  const { toast } = useApp()
  const [movements, setMovements] = useState(null)
  useEffect(() => {
    let active = true
    api(`/api/docs/mesa/${item.id}/movements`).then((result) => {
      if (!active) return
      if (result.ok) setMovements(result.movements)
      else { setMovements([]); toast(result.error || 'No se pudo cargar el historial.', 'bad') }
    })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, item.status])
  const open = canEdit && !CLOSED.includes(item.status)
  return (
    <Dialog open onOpenChange={(value) => { if (!value) onClose() }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <FormHeader icon={Eye} title="Detalle del expediente" text="Información, documento y acciones de gestión." />
        <div className="grid gap-3 rounded-lg border border-border bg-slate-50 p-3 sm:grid-cols-3 dark:bg-muted/40">
          <Summary icon={FileText} label="N.° de expediente" value={<span className="flex items-center gap-1.5">{item.code}{item.status === 'Remitido a Dirección' && <span className="rounded-full bg-[#9a2f2a] px-1.5 py-px text-[10px] font-bold text-white">NUEVO</span>}</span>} />
          <Summary icon={CalendarDays} label="Fecha de registro" value={dateTime(item.createdAt)} />
          <Summary icon={Layers} label="Estado actual" value={<Pill value={label(item.status)} />} />
        </div>
        <div className="grid gap-3 md:grid-cols-[3fr_2fr]">
          <section className="rounded-lg border border-border p-3">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-bold"><Info className="size-4 text-primary" /> Información del documento</h3>
            <Details rows={[
              ['Origen', MP_ORIGINS[item.origin]],
              ['Tipo de documento', `${item.docType}${item.docNumber ? ` · ${item.docNumber}` : ''}`],
              [item.origin === 'direccion' ? 'Destinatario' : 'Remitente', item.origin === 'direccion' ? item.recipient : `${item.senderName}${item.senderType ? ` (${item.senderType})` : ''}`],
              ['Asunto', item.subject],
              ['Descripción', item.description],
              ['Área / Responsable', item.area],
              ['Plazo', dmy(item.deadline)],
              ['Avance', `${item.progress} %`],
            ]} />
          </section>
          <section className="rounded-lg border border-border p-3">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-bold"><Paperclip className="size-4 text-primary" /> Documento adjunto</h3>
            {item.file ? (
              <div className="flex items-center gap-3 rounded-lg border border-border px-3 py-2">
                <FileText className="size-7 shrink-0 text-[#9a2f2a]" />
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{item.file.name}</p><p className="text-xs text-muted-foreground">{fileSize(item.file.size)}</p></div>
                <Action title="Ver PDF" onClick={() => files.view(fileUrl(item))}><Eye /></Action>
                <Action title="Descargar" onClick={() => files.save(fileUrl(item), item.file.name)}><Download /></Action>
              </div>
            ) : <p className="text-sm text-muted-foreground">Sin documento adjunto.</p>}
          </section>
        </div>
        <section className="rounded-lg border border-border p-3">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-bold"><History className="size-4 text-primary" /> Historial del expediente</h3>
          <ol className="relative space-y-3 border-l-2 border-border pl-4">
            {(movements || []).map((move) => (
              <li key={move.id} className="relative">
                <span className="absolute top-1 -left-[23px] size-3 rounded-full border-2 border-card bg-primary" />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">{move.stage} <Pill value={label(move.status)} /></p>
                  <span className="flex items-center gap-1 text-xs text-muted-foreground tabular-nums"><CalendarDays className="size-3.5" />{dateTime(move.createdAt)}</span>
                </div>
                {move.user && <p className="text-xs text-muted-foreground">Por: {move.user}</p>}
                {move.note && <p className="mt-0.5 text-sm">{move.note}</p>}
              </li>
            ))}
            {movements === null && <li className="text-sm text-muted-foreground">Cargando…</li>}
          </ol>
        </section>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}><X /> Cerrar</Button>
          {open && <Button type="button" variant="outline" onClick={onDerive}><Network /> Derivar expediente</Button>}
          {open && <Button type="button" onClick={onAttend}><ClipboardCheck /> Registrar atención</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Summary({ icon: Icon, label: title, value }) {
  return (
    <div className="flex items-center gap-2.5">
      <Icon className="size-5 shrink-0 text-primary" />
      <div className="min-w-0"><p className="text-xs text-muted-foreground">{title}</p><div className="text-sm font-bold">{value}</div></div>
    </div>
  )
}

/** Derive the expediente to an area, with an optional deadline and Dirección's instruction. */
function DeriveDialog({ item, onClose, onDone }) {
  const { toast } = useApp()
  const today = todayLima()
  const [area, setArea] = useState(item.area && item.area !== 'Dirección' ? item.area : '')
  const [deadline, setDeadline] = useState(item.deadline && item.deadline >= today ? item.deadline : '')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(event) {
    event.preventDefault()
    setBusy(true)
    const result = await sendMovement(item, { status: 'En trámite', area, deadline, note }, toast)
    setBusy(false)
    if (!result.ok) return
    toast(`${item.code} derivado a ${area}.`)
    onDone()
  }
  return (
    <Dialog open onOpenChange={(value) => { if (!value && !busy) onClose() }}>
      <DialogContent className="sm:max-w-lg">
        <FormHeader icon={Network} title="Derivar expediente" text={`${item.code} · ${item.subject}`} />
        <form id="exp-derive" onSubmit={save} className="grid gap-3 sm:grid-cols-2">
          <Field label="Área / Responsable" required><Select value={area} onChange={setArea} options={opts(AREAS.filter((value) => value !== 'Dirección'), 'Seleccione el área')} /></Field>
          <Field label="Plazo de atención"><Input type="date" value={deadline} min={today} onChange={(event) => setDeadline(event.target.value)} /></Field>
          <Field label="Indicaciones de Dirección" required className="sm:col-span-2"><CountedText rows={3} max={500} value={note} onChange={setNote} placeholder="Ej. Atender y emitir informe en el plazo indicado." required /></Field>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}><X /> Cancelar</Button>
          <Button type="submit" form="exp-derive" disabled={busy || !area}><Network /> {busy ? 'Derivando…' : 'Derivar'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Record the attention given: progress (100 % closes it as attended), or archive it. */
function AttendDialog({ item, onClose, onDone }) {
  const { toast } = useApp()
  const [mode, setMode] = useState('avance')
  const [progress, setProgress] = useState(Math.max(item.progress, 0))
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const status = mode === 'archivar' ? 'Archivado' : mode === 'revision' ? 'En revisión' : progress >= 100 ? 'Atendido' : 'En seguimiento'
  async function save(event) {
    event.preventDefault()
    setBusy(true)
    const result = await sendMovement(item, { status, progress: Number(progress), note }, toast)
    setBusy(false)
    if (!result.ok) return
    toast(`${item.code}: ${label(result.status).toLowerCase()}${result.status === 'En seguimiento' ? ` (${result.progress} %)` : ''}.`)
    onDone()
  }
  const MODES = [
    ['avance', 'Registrar avance'],
    ...(['Remitido a Dirección'].includes(item.status) ? [['revision', 'Marcar en revisión']] : []),
    ['archivar', 'Archivar'],
  ]
  return (
    <Dialog open onOpenChange={(value) => { if (!value && !busy) onClose() }}>
      <DialogContent className="sm:max-w-lg">
        <FormHeader icon={ClipboardCheck} title="Registrar atención" text={`${item.code} · ${item.subject}`} />
        <form id="exp-attend" onSubmit={save} className="grid gap-3">
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Acción">
            {MODES.map(([value, text]) => (
              <button key={value} type="button" role="radio" aria-checked={mode === value} onClick={() => setMode(value)}
                className={cn('rounded-md border px-3 py-1.5 text-sm font-semibold', mode === value ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted')}>{text}</button>
            ))}
          </div>
          {mode === 'avance' && (
            <Field label={`Avance de la atención: ${progress} %${Number(progress) >= 100 ? ' (se marcará como atendido)' : ''}`}>
              <span className="flex items-center gap-3">
                <input type="range" min="0" max="100" step="5" value={progress} onChange={(event) => setProgress(Number(event.target.value))} className="flex-1 accent-[#1e3a8a]" />
                <Input type="number" min="0" max="100" value={progress} onChange={(event) => setProgress(Math.max(0, Math.min(100, Number(event.target.value) || 0)))} className="h-8 w-20" />
              </span>
            </Field>
          )}
          <Field label={mode === 'archivar' ? 'Motivo del archivo' : 'Detalle de la atención'} required>
            <CountedText rows={3} max={500} value={note} onChange={setNote} placeholder={mode === 'archivar' ? 'Ej. Documento de conocimiento; no requiere acción.' : 'Ej. Se emitió la autorización solicitada.'} required />
          </Field>
          <p className="text-xs text-muted-foreground">Nuevo estado: <b>{label(status)}</b></p>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}><X /> Cancelar</Button>
          <Button type="submit" form="exp-attend" disabled={busy}><Save /> {busy ? 'Guardando…' : 'Guardar'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** «Registrar expediente» issued by Dirección (DIR-AAAA-00001). */
function EmitForm({ onClose, onSaved }) {
  const { toast } = useApp()
  const today = todayLima()
  const [form, setForm] = useState({ docType: 'Oficio', docNumber: '', date: today, subject: '', description: '', recipient: '', area: 'Dirección', deadline: '' })
  const [code, setCode] = useState('')
  const [file, setFile] = useState(null)
  const [saving, setSaving] = useState(false)
  const set = (patch) => setForm((current) => ({ ...current, ...patch }))
  const year = form.date.slice(0, 4)
  useEffect(() => {
    if (!year) return
    api(`/api/docs/mesa/next-code?origin=direccion&date=${year}-01-01`).then((result) => { if (result.ok) setCode(result.code) })
  }, [year])

  async function save(event) {
    event.preventDefault()
    setSaving(true)
    const result = await sendWithFile('/api/docs/mesa/emitted', 'POST', form, file)
    setSaving(false)
    if (!result.ok) return toast(result.error || 'No se pudo registrar el expediente.', 'bad')
    toast(`Expediente ${result.code} registrado.`)
    onSaved()
  }

  return (
    <Dialog open onOpenChange={(value) => { if (!value && !saving) onClose() }}>
      <DialogContent className={FORM_DIALOG}>
        <FormHeader icon={Send} title="Registrar expediente emitido" text="Documento emitido por Dirección (salida o interno) y área responsable de su atención." />
        <form id="exp-emit" className="grid gap-3 lg:grid-cols-2" onSubmit={save}>
          <section className="grid content-start gap-3 rounded-lg border border-border p-3 sm:grid-cols-2">
            <h3 className="flex items-center gap-2 text-sm font-bold text-primary sm:col-span-2"><Info className="size-4" /> Datos del documento</h3>
            <Field label="Tipo de documento" required><Select value={form.docType} onChange={(docType) => set({ docType })} options={opts(MP_DOC_TYPES)} /></Field>
            <Field label="N.° de expediente">
              <span className="flex h-9 items-center gap-2 rounded-md border border-border bg-slate-50 px-3 text-sm font-bold tabular-nums dark:bg-muted/40">{code || '…'} <span className="text-[11px] font-normal text-muted-foreground">(automático)</span></span>
            </Field>
            <Field label="N.° de documento"><span className="relative"><Hash className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-8" value={form.docNumber} onChange={(event) => set({ docNumber: event.target.value })} maxLength={80} placeholder="Ej. OF. N.° 045-2026-IE" /></span></Field>
            <Field label="Fecha de emisión" required><Input type="date" value={form.date} max={today} onChange={(event) => set({ date: event.target.value })} required /></Field>
            <Field label="Asunto" required className="sm:col-span-2"><CountedText rows={2} max={250} value={form.subject} onChange={(subject) => set({ subject })} placeholder="Asunto del documento…" required /></Field>
            <Field label="Descripción" className="sm:col-span-2"><CountedText rows={3} max={500} value={form.description} onChange={(description) => set({ description })} placeholder="Detalle o indicaciones (opcional)…" /></Field>
          </section>
          <div className="grid content-start gap-3">
            <section className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2">
              <h3 className="flex items-center gap-2 text-sm font-bold text-primary sm:col-span-2"><UserRound className="size-4" /> Destino y atención</h3>
              <Field label="Destinatario" required className="sm:col-span-2"><Input value={form.recipient} onChange={(event) => set({ recipient: event.target.value })} maxLength={160} placeholder="Ej. UGEL Pichanaki, Coordinación de TOE…" required /></Field>
              <Field label="Área / Responsable" required><Select value={form.area} onChange={(area) => set({ area })} options={opts(AREAS)} /></Field>
              <Field label="Plazo de atención"><Input type="date" value={form.deadline} min={form.date} onChange={(event) => set({ deadline: event.target.value })} /></Field>
            </section>
            <section className="grid gap-2 rounded-lg border border-border p-3">
              <h3 className="flex items-center gap-2 text-sm font-bold text-primary"><Paperclip className="size-4" /> Documento digital (PDF)</h3>
              <PdfDrop file={file} onFile={setFile} onRemove={() => setFile(null)} />
            </section>
          </div>
        </form>
        <DialogFooter className="items-center gap-2 sm:justify-between">
          <FormNote>El expediente queda <strong>en atención</strong> del área responsable; su avance se registra desde «Registrar atención».</FormNote>
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}><X /> Cancelar</Button>
            <Button type="submit" form="exp-emit" disabled={saving}><Save /> {saving ? 'Guardando…' : 'Registrar expediente'}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
