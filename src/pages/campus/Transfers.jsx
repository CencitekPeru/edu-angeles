import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeftRight, ArrowRight, Box, ClipboardCheck, Download, MoreVertical, Building2, CalendarDays, Check, CheckCircle2, Clock, Eraser, Eye, FileText, ListChecks, MapPin, Monitor,
  Pencil, Plus, Printer, Save, Search, Trash2, Truck, X,
} from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { useCan } from '../../lib/permissions'
import { api } from '../../lib/api'
import { downloadCertificate, printCertificate } from '../../lib/transferCertificate'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { PageHeader, Pill, StatCard } from './kit'
import { Pager, Select, todayLima, usePaged } from '../attendance/shared'

const TYPE_LABEL = { interno: 'Interno', sedes: 'Entre Sedes' }
const TABS = [
  { key: '', label: 'Traslados registrados', icon: ListChecks },
  { key: 'Pendiente', label: 'Pendientes de aprobación', icon: Clock },
  { key: 'En proceso', label: 'En proceso', icon: Truck },
  { key: 'Completado', label: 'Completados', icon: CheckCircle2 },
  { key: 'Borrador', label: 'Borradores', icon: Pencil },
]
/** Banner of each tab: what the list shows. */
const TAB_INFO = {
  '': { icon: ListChecks, title: 'Traslados registrados', text: 'Todos los traslados enviados, en cualquier estado.' },
  Pendiente: { icon: Clock, title: 'Pendientes de aprobación', text: 'Traslados registrados que esperan ser aprobados o rechazados.' },
  'En proceso': { icon: Truck, title: 'Traslados en proceso', text: 'Traslados aprobados que se encuentran en ejecución (traslado físico y/o recepción en el destino).' },
  Completado: { icon: CheckCircle2, title: 'Traslados completados', text: 'Traslados ejecutados y finalizados: los bienes se recepcionaron en el destino y el inventario ya refleja su nueva ubicación. Cada uno conserva su historial y su constancia.' },
  Borrador: { icon: Pencil, title: 'Borradores', text: 'Traslados guardados que aún no se envían a aprobación.' },
}
const dmy = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—')
const dateTime = (value) => (value ? `${dmy(value)} ${value.slice(11, 16)}` : '—')
const normalizeSearch = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

function TypeChip({ type }) {
  const sedes = type === 'sedes'
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold',
      sedes ? 'border-[#ddd5ea] bg-[#f6f3fb] text-[#5b4a86] dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-300' : 'border-[#cfd8ea] bg-[#f2f5fb] text-[#1e3a8a] dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300')}>
      {sedes ? <Building2 className="size-3.5" /> : <Monitor className="size-3.5" />} {TYPE_LABEL[type]}
    </span>
  )
}

function Place({ sede, place }) {
  return (
    <span className="flex items-start gap-1.5">
      <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <span className="leading-tight">{sede ? <><span className="block font-semibold">{sede}</span><span className="text-xs text-muted-foreground">{place || '—'}</span></> : <span className="font-semibold">{place || '—'}</span>}</span>
    </span>
  )
}

/** «Traslados y Movimientos»: moving inventory items between rooms or sedes, with approval and an inventory update on completion. */
export default function TransfersPage() {
  const { toast } = useApp()
  const canEdit = useCan('traslados')
  const [data, setData] = useState({ transfers: [], sedes: [] })
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState('')
  const empty = { type: '', sede: '', place: '', from: '', to: '', q: '' }
  const [filters, setFilters] = useState(empty)
  const [form, setForm] = useState(null)
  const [viewing, setViewing] = useState(null)
  const [rejecting, setRejecting] = useState(null)
  const [receiving, setReceiving] = useState(null)
  const [busy, setBusy] = useState('')

  async function load() {
    const result = await api('/api/transfers')
    setLoading(false)
    if (result.ok) setData(result)
    else toast(result.error || 'No se pudieron cargar los traslados.', 'bad')
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [])

  const transfers = data.transfers
  const count = (status) => transfers.filter((item) => item.status === status).length
  const sedes = [...new Set(transfers.flatMap((item) => [item.originSede, item.destSede]))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'))
  const places = [...new Set(transfers.flatMap((item) => [item.originPlace, item.destPlace]))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'))
  const term = filters.q.trim().toLowerCase()
  const visible = transfers.filter((item) => (tab ? item.status === tab : item.status !== 'Borrador')
    && (!filters.type || item.type === filters.type)
    && (!filters.sede || item.originSede === filters.sede || item.destSede === filters.sede)
    && (!filters.place || item.originPlace === filters.place || item.destPlace === filters.place)
    && (!filters.from || item.date >= filters.from)
    && (!filters.to || item.date <= filters.to)
    && (!term || `${item.code} ${item.reason} ${item.items.map((entry) => `${entry.code} ${entry.name}`).join(' ')}`.toLowerCase().includes(term)))
  const { rows, pager } = usePaged(visible, 10)
  // «Completados»: finished transfers, with reception data and the certificate.
  const done = tab === 'Completado'
  const current = (item) => (item ? transfers.find((entry) => entry.id === item.id) || item : null)

  async function run(key, path, body, message) {
    setBusy(key)
    const result = await api(path, { method: 'POST', body })
    setBusy('')
    if (!result.ok) { toast(result.error || 'No se pudo completar la acción.', 'bad'); return false }
    toast(message)
    await load()
    return true
  }
  const approve = (item) => run(`a${item.id}`, `/api/transfers/${item.id}/decide`, { decision: 'aprobar' }, `${item.code} aprobado: ya está en proceso.`)
  const complete = (item, reception) => run(`c${item.id}`, `/api/transfers/${item.id}/complete`, reception, `${item.code} recepcionado: el inventario se actualizó con la nueva ubicación.`)
  const certificate = async (item, mode) => {
    try {
      if (mode === 'print') await printCertificate(item)
      else { await downloadCertificate(item); toast(`Constancia ${item.code} descargada.`) }
    } catch (error) {
      console.error(error)
      toast('No se pudo generar la constancia.', 'bad')
    }
  }
  async function remove(item) {
    if (!window.confirm(item.status === 'Borrador' ? `¿Eliminar el borrador ${item.code}?` : `¿Eliminar el traslado ${item.code}? Aún no fue aprobado.`)) return
    const result = await api(`/api/transfers/${item.id}`, { method: 'DELETE' })
    if (!result.ok) return toast(result.error || 'No se pudo eliminar.', 'bad')
    toast('Traslado eliminado.')
    setViewing(null)
    load()
  }

  return (
    <div className="space-y-4">
      <PageHeader icon={ArrowLeftRight} title="Traslados y Movimientos" description="Gestiona el traslado de bienes tecnológicos y mobiliarios entre ambientes o sedes de la institución."
        actions={canEdit && <Button type="button" onClick={() => setForm({ type: 'interno' })}><Plus /> Registrar traslado</Button>} />


      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={ArrowLeftRight} value={transfers.filter((item) => item.status !== 'Borrador').length} label="Traslados registrados" hint={count('Borrador') ? `${count('Borrador')} borrador(es)` : undefined} onClick={() => setTab('')} />
        <StatCard tone="green" icon={CheckCircle2} value={count('Completado')} label="Completados" onClick={() => setTab('Completado')} />
        <StatCard tone="amber" icon={Clock} value={count('En proceso')} label="En proceso" onClick={() => setTab('En proceso')} />
        <StatCard icon={FileText} value={count('Pendiente')} label="Pendientes de aprobación" onClick={() => setTab('Pendiente')} />
      </div>

      <section className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <div className="flex flex-wrap gap-1 border-b border-border px-3">
          {TABS.map((item) => {
            const total = item.key ? count(item.key) : transfers.filter((entry) => entry.status !== 'Borrador').length
            const urgent = ['Pendiente', 'En proceso'].includes(item.key) && total > 0
            return (
              <button key={item.key || 'all'} type="button" onClick={() => setTab(item.key)} aria-current={tab === item.key ? 'page' : undefined}
                className={cn('-mb-px flex items-center gap-2 border-b-2 px-3 py-3 text-sm font-semibold transition-colors', tab === item.key ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
                <item.icon className="size-4" /> {item.label}
                {(urgent || (item.key && total > 0)) && (
                  <span className={cn('min-w-5 rounded-full px-1.5 text-center text-[11px] font-bold leading-5', urgent ? 'bg-[#b4413c] text-white' : 'bg-slate-100 text-muted-foreground dark:bg-muted')}>{total}</span>
                )}
              </button>
            )
          })}
        </div>

        <div className="space-y-3 p-4">
          {(() => {
            const info = TAB_INFO[tab]
            return (
              <div className="flex items-center gap-3 rounded-lg border border-[#cfd8ea] bg-[#f2f5fb] px-4 py-2.5 dark:border-blue-500/30 dark:bg-blue-500/10">
                <info.icon className="size-7 shrink-0 text-primary" />
                <div className="leading-tight">
                  <p className="text-sm font-bold text-primary">{info.title}</p>
                  <p className="text-xs text-foreground/80">{info.text}</p>
                </div>
              </div>
            )
          })()}

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.4fr)_minmax(0,1.6fr)_auto]">
            <Select value={filters.type} onChange={(type) => setFilters({ ...filters, type })} aria-label="Tipo" options={[{ value: '', label: 'Todos los tipos' }, { value: 'interno', label: 'Interno' }, { value: 'sedes', label: 'Entre sedes' }]} />
            <Select value={filters.sede} onChange={(sede) => setFilters({ ...filters, sede })} aria-label="Sede" options={[{ value: '', label: 'Todas las sedes' }, ...sedes.map((value) => ({ value, label: value }))]} />
            <Select value={filters.place} onChange={(place) => setFilters({ ...filters, place })} aria-label="Ambiente" options={[{ value: '', label: 'Todos los ambientes' }, ...places.map((value) => ({ value, label: value }))]} />
            <span className="flex h-9 items-center gap-1.5 rounded-md border border-input bg-card px-2">
              <CalendarDays className="size-4 shrink-0 text-muted-foreground" />
              <input type="date" value={filters.from} max={filters.to || undefined} onChange={(event) => setFilters({ ...filters, from: event.target.value })} aria-label="Fecha inicio" className="min-w-0 flex-1 bg-transparent text-xs outline-none" />
              <span className="text-muted-foreground">–</span>
              <input type="date" value={filters.to} min={filters.from || undefined} onChange={(event) => setFilters({ ...filters, to: event.target.value })} aria-label="Fecha fin" className="min-w-0 flex-1 bg-transparent text-xs outline-none" />
            </span>
            <span className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-8" placeholder="Buscar por código o motivo…" value={filters.q} onChange={(event) => setFilters({ ...filters, q: event.target.value })} />
            </span>
            <Button type="button" variant="outline" title="Limpiar filtros" onClick={() => setFilters(empty)}><Eraser /> <span className="lg:sr-only">Limpiar</span></Button>
          </div>

          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-foreground/75 dark:bg-muted/40">
                <tr>{(done
                  ? ['N.° Traslado', 'Tipo', 'Origen', '', 'Destino', 'Bienes (cant.)', 'Fecha del traslado', 'Fecha de recepción', 'Recibido por', 'Estado', 'Acciones']
                  : ['N.° Traslado', 'Tipo', 'Origen', '', 'Destino', 'Bienes (cant.)', 'Motivo', tab === 'En proceso' ? 'Fecha inicio' : 'Fecha', 'Estado', 'Acciones']).map((label, index) => (
                  <th key={index} className={cn('px-3 py-2.5 text-left font-bold whitespace-nowrap', label === 'Acciones' && 'text-center')}>{label}</th>
                ))}</tr>
              </thead>
              <tbody>
                {rows.map((item) => (
                  <tr key={item.id} className="border-t border-border/70 align-middle hover:bg-muted/30">
                    <td className="px-3 py-2.5 font-bold whitespace-nowrap tabular-nums">{item.code}</td>
                    <td className="px-3 py-2.5"><TypeChip type={item.type} /></td>
                    <td className="px-3 py-2.5"><Place sede={item.originSede} place={item.originPlace} /></td>
                    <td className="px-1 py-2.5"><ArrowRight className="size-4 text-foreground/70" /></td>
                    <td className="px-3 py-2.5"><Place sede={item.destSede} place={item.destPlace} /></td>
                    <td className="px-3 py-2.5"><ItemsCell items={item.items} /></td>
                    {done ? (
                      <>
                        <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">{dmy(item.date)}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">{dateTime(item.completedAt)}</td>
                        <td className="px-3 py-2.5"><span className="block max-w-40 leading-tight">{item.receivedName || '—'}{item.conformity && <span className={cn('block text-xs', item.conformity === 'Conforme' ? 'text-[#2f6447]' : 'text-[#8a5a12]')}>{item.conformity}</span>}</span></td>
                      </>
                    ) : (
                      <>
                        <td className="px-3 py-2.5"><span className="block max-w-48 leading-tight" title={item.reason}>{item.reason || '—'}</span></td>
                        <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">{dmy(item.date)}</td>
                      </>
                    )}
                    <td className="px-3 py-2.5"><Pill value={item.status} /></td>
                    <td className="px-3 py-2.5">
                      <span className="flex items-center justify-end gap-1.5">
                        <Action title="Ver detalle" onClick={() => setViewing(item)}><Eye /></Action>
                        <PrimaryAction item={item} canEdit={canEdit} busy={busy} onApprove={approve} onReceive={setReceiving} onCertificate={certificate} onContinue={(entry) => setForm({ item: entry })} />
                        <RowMenu item={item} canEdit={canEdit} onView={setViewing} onReject={setRejecting} onDelete={remove} onCertificate={certificate} />
                      </span>
                    </td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={done ? 11 : 10} className="px-4 py-10 text-center text-muted-foreground">{loading ? 'Cargando…' : 'No hay traslados con estos filtros.'}</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
        <Pager {...pager} label="registros" />
      </section>

      {form && <TransferForm item={form.item} initialType={form.type} sedes={data.sedes} onClose={() => setForm(null)} onSaved={(draft) => { setForm(null); setTab(draft ? 'Borrador' : 'Pendiente'); load() }} />}
      {viewing && <DetailDialog item={current(viewing)} canEdit={canEdit} busy={busy} onClose={() => setViewing(null)} onApprove={approve} onReject={(item) => setRejecting(item)} onComplete={(item) => { setViewing(null); setReceiving(item) }} onDelete={remove} onCertificate={certificate} onEdit={(item) => { setViewing(null); setForm({ item }) }} />}
      {receiving && <ReceiveDialog item={current(receiving)} busy={busy === `c${receiving.id}`} onClose={() => setReceiving(null)} onConfirm={async (reception) => { if (await complete(receiving, reception)) setReceiving(null) }} />}
      {rejecting && <RejectDialog item={rejecting} onClose={() => setRejecting(null)} onDone={async (note) => {
        const ok = await run(`r${rejecting.id}`, `/api/transfers/${rejecting.id}/decide`, { decision: 'rechazar', note }, `${rejecting.code} rechazado.`)
        if (ok) setRejecting(null)
      }} />}
    </div>
  )
}

/** «2 Laptops» with an icon per group, as in the table design. */
function ItemsCell({ items }) {
  const groups = new Map()
  for (const item of items) {
    const key = item.type || item.name
    const group = groups.get(key) || { kind: item.kind, quantity: 0 }
    group.quantity += item.quantity
    groups.set(key, group)
  }
  return (
    <span className="grid gap-0.5 text-sm">
      {[...groups.entries()].map(([type, group]) => (
        <span key={type} className="flex items-center gap-1.5 whitespace-nowrap">
          {group.kind === 'equipo' ? <Monitor className="size-4 text-muted-foreground" /> : <Box className="size-4 text-muted-foreground" />} {group.quantity} {type}
        </span>
      ))}
      {!items.length && <span className="text-muted-foreground">—</span>}
    </span>
  )
}

/** The main action of a row, depending on its status. */
function PrimaryAction({ item, canEdit, busy, onApprove, onReceive, onCertificate, onContinue }) {
  const base = 'h-8 gap-1.5 border-primary/40 px-3 text-primary hover:bg-primary/5'
  if (item.status === 'Completado') {
    return (
      <>
        <Action title="Imprimir constancia" onClick={() => onCertificate(item, 'print')}><Printer /></Action>
        <Action title="Descargar constancia (PDF)" onClick={() => onCertificate(item, 'download')}><Download /></Action>
      </>
    )
  }
  if (!canEdit) return null
  if (item.status === 'En proceso') return <Button type="button" variant="outline" size="sm" className={base} onClick={() => onReceive(item)}><ClipboardCheck /> Recepcionar</Button>
  if (item.status === 'Pendiente') return <Button type="button" variant="outline" size="sm" className={cn(base, 'border-[#c9dccf] text-[#2f6447] hover:bg-[#f1f7f3]')} disabled={busy === `a${item.id}`} onClick={() => onApprove(item)}><Check /> Aprobar</Button>
  if (item.status === 'Borrador') return <Button type="button" variant="outline" size="sm" className={base} onClick={() => onContinue(item)}><Pencil /> Continuar</Button>
  return null
}

/** «⋮»: the other actions of a row. */
function RowMenu({ item, canEdit, onView, onReject, onDelete, onCertificate }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="size-8 rounded-md border border-border" aria-label={`Más acciones de ${item.code}`}><MoreVertical /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem onSelect={() => onView(item)}><Eye /> Ver detalle</DropdownMenuItem>
        {item.status === 'Completado' && <DropdownMenuItem onSelect={() => onCertificate(item, 'print')}><Printer /> Imprimir constancia</DropdownMenuItem>}
        {item.status === 'Completado' && <DropdownMenuItem onSelect={() => onCertificate(item, 'download')}><Download /> Descargar constancia</DropdownMenuItem>}
        {canEdit && item.status === 'Pendiente' && <DropdownMenuItem onSelect={() => onReject(item)} className="text-[#b4413c]"><X /> Rechazar</DropdownMenuItem>}
        {canEdit && ['Borrador', 'Pendiente'].includes(item.status) && <DropdownMenuItem onSelect={() => onDelete(item)} className="text-destructive"><Trash2 /> Eliminar</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Reception at the destination with its conformity; the inventory is then updated. */
function ReceiveDialog({ item, busy, onClose, onConfirm }) {
  const { user } = useApp()
  const [form, setForm] = useState({ receivedName: user?.name || '', receivedRole: '', conformity: 'Conforme', note: '' })
  const set = (patch) => setForm((current) => ({ ...current, ...patch }))
  const needsNote = form.conformity === 'Con observaciones'
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ClipboardCheck className="size-5 text-primary" /> Recepcionar traslado {item.code}</DialogTitle>
          <DialogDescription>Registra la conformidad de recepción en <strong>{[item.destSede, item.destPlace].filter(Boolean).join(' · ')}</strong>. El inventario se actualizará con esa ubicación.</DialogDescription>
        </DialogHeader>
        <ul className="max-h-48 divide-y divide-border overflow-y-auto rounded-lg border border-border">
          {item.items.map((entry) => (
            <li key={entry.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              {entry.kind === 'equipo' ? <Monitor className="size-4 shrink-0 text-muted-foreground" /> : <Box className="size-4 shrink-0 text-muted-foreground" />}
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{entry.name}</span><span className="text-xs text-muted-foreground">{[entry.patrimonial, entry.code].filter(Boolean).join(' · ')}</span></span>
              <span className="text-xs font-semibold tabular-nums">× {entry.quantity}</span>
            </li>
          ))}
        </ul>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-xs font-semibold">Recibido por <span className="sr-only">(obligatorio)</span>
            <Input value={form.receivedName} onChange={(event) => set({ receivedName: event.target.value })} maxLength={160} placeholder="Nombre de quien recibe" />
          </label>
          <label className="grid gap-1 text-xs font-semibold">Cargo
            <Input value={form.receivedRole} onChange={(event) => set({ receivedRole: event.target.value })} maxLength={120} placeholder="Ej. Docente de Cómputo" />
          </label>
        </div>
        <div>
          <p className="mb-1.5 text-xs font-semibold">Conformidad de recepción</p>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Conformidad de recepción">
            {[['Conforme', 'Los bienes llegaron completos y en buen estado.'], ['Con observaciones', 'Hubo faltantes, daños u otra novedad.']].map(([value, text]) => (
              <button key={value} type="button" role="radio" aria-checked={form.conformity === value} onClick={() => set({ conformity: value })}
                className={cn('rounded-lg border p-2.5 text-left', form.conformity === value ? 'border-primary bg-[#f2f5fb] ring-1 ring-primary dark:bg-blue-500/10' : 'border-border hover:bg-muted')}>
                <span className="block text-sm font-semibold">{value}</span>
                <span className="block text-xs text-muted-foreground">{text}</span>
              </button>
            ))}
          </div>
        </div>
        <label className="grid gap-1 text-xs font-semibold">Observaciones de la recepción{needsNote && <span className="text-destructive"> *</span>}
          <Textarea rows={2} maxLength={500} value={form.note} onChange={(event) => set({ note: event.target.value })} placeholder={needsNote ? 'Describe la novedad encontrada.' : 'Opcional'} />
        </label>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancelar</Button>
          <Button type="button" disabled={busy || !form.receivedName.trim() || (needsNote && form.note.trim().length < 3)} onClick={() => onConfirm(form)}><ClipboardCheck /> {busy ? 'Registrando…' : 'Confirmar recepción'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Action({ title, onClick, disabled, tone, children }) {
  return (
    <Button type="button" variant="ghost" size="icon" title={title} aria-label={title} disabled={disabled} onClick={onClick}
      className={cn('size-8 rounded-md border border-border text-primary', tone === 'ok' && 'text-[#2f6447]', tone === 'bad' && 'text-[#b4413c] hover:bg-destructive/10')}>
      {children}
    </Button>
  )
}

/* ---------------------------------------------------------------- form */

function TransferForm({ item, initialType, sedes, onClose, onSaved }) {
  const { toast } = useApp()
  const today = todayLima()
  const editing = Boolean(item)
  const [form, setForm] = useState(() => (item
    ? { type: item.type, originSede: item.originSede, originPlaceId: String(item.originPlaceId || ''), destSede: item.destSede, destPlaceId: String(item.destPlaceId || ''), date: item.date, responsible: item.responsible, reason: item.reason, notes: item.notes }
    : { type: initialType, originSede: '', originPlaceId: '', destSede: '', destPlaceId: '', date: today, responsible: '', reason: '', notes: '' }))
  const [places, setPlaces] = useState([])
  const [equipment, setEquipment] = useState([])
  const [materials, setMaterials] = useState([])
  // Chosen items: { key: quantity } — the table of «Bienes a trasladar».
  const [picked, setPicked] = useState(() => Object.fromEntries((item?.items || []).map((entry) => [`${entry.kind}:${entry.refId}`, entry.quantity])))
  const [marked, setMarked] = useState([])
  const [adding, setAdding] = useState(false)
  const [code, setCode] = useState(item?.code || '')
  const [saving, setSaving] = useState('')
  const set = (patch) => setForm((current) => ({ ...current, ...patch }))
  const interno = form.type === 'interno'

  useEffect(() => {
    Promise.all([api('/api/places'), api('/api/equipment'), api('/api/materials')]).then(([placeData, equipmentData, materialData]) => {
      if (placeData.ok) setPlaces(placeData.places)
      if (equipmentData.ok) setEquipment(equipmentData.equipment || [])
      if (materialData.ok) setMaterials(materialData.materials || [])
    })
  }, [])
  useEffect(() => {
    if (editing) return
    api(`/api/transfers/next-code?date=${form.date}`).then((result) => { if (result.ok) setCode(result.code) })
  }, [form.date, editing])

  const origin = places.find((place) => String(place.id) === String(form.originPlaceId))
  // Everything that is in the origin room and can be moved.
  const available = useMemo(() => {
    if (!origin) return []
    return [
      ...equipment.filter((entry) => Number(entry.placeId) === Number(origin.id)).map((entry) => ({
        key: `equipo:${entry.id}`, kind: 'equipo', refId: entry.id, code: entry.patrimonial || entry.code || entry.serial, identifiers: [entry.patrimonial, entry.code, entry.serial].filter(Boolean),
        searchTerms: [entry.category, entry.brand, entry.model, entry.mac, entry.processor, entry.ram, entry.storage].filter(Boolean),
        name: entry.name, type: entry.type, place: entry.place, max: 1,
      })),
      ...materials.filter((entry) => entry.place === origin.name && Number(entry.quantity) > 0).map((entry) => ({
        key: `material:${entry.id}`, kind: 'material', refId: entry.id, code: entry.codMinedu || '—', identifiers: [entry.codMinedu].filter(Boolean),
        searchTerms: [entry.category, entry.type].filter(Boolean), name: entry.name, type: entry.type || entry.category, place: entry.place, max: Number(entry.quantity),
      })),
    ]
  }, [origin, equipment, materials])
  const selected = available.filter((entry) => picked[entry.key])

  function changeOrigin(originPlaceId) {
    set({ originPlaceId, destPlaceId: form.destPlaceId === originPlaceId ? '' : form.destPlaceId })
    setPicked({})
    setMarked([])
  }
  const removeItems = (keys) => {
    setPicked((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !keys.includes(key))))
    setMarked((current) => current.filter((key) => !keys.includes(key)))
  }

  async function save(draft) {
    setSaving(draft ? 'draft' : 'send')
    const body = { ...form, draft, destSede: interno ? form.originSede : form.destSede, items: selected.map((entry) => ({ kind: entry.kind, refId: entry.refId, quantity: picked[entry.key] })) }
    const result = editing ? await api(`/api/transfers/${item.id}`, { method: 'PATCH', body }) : await api('/api/transfers', { method: 'POST', body })
    setSaving('')
    if (!result.ok) return toast(result.error || 'No se pudo guardar el traslado.', 'bad')
    toast(draft ? `Borrador ${result.code} guardado.` : `Traslado ${result.code} registrado: queda pendiente de aprobación.`)
    onSaved(draft)
  }

  const placeOptions = (exclude) => [{ value: '', label: 'Seleccione el ambiente' }, ...places.filter((place) => !exclude || String(place.id) !== String(exclude)).map((place) => ({ value: String(place.id), label: place.name }))]
  const allMarked = selected.length > 0 && selected.every((entry) => marked.includes(entry.key))

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose() }}>
      <DialogContent showCloseButton={false} className="flex max-h-[94vh] w-[96vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-6xl">
        {/* Header, same as the other forms of the panel */}
        <div className="flex items-start gap-4 border-b border-border px-6 pb-3 pt-5">
          <span className="flex size-12 items-center justify-center rounded-xl border border-border bg-slate-50 text-primary dark:bg-muted"><ArrowLeftRight className="size-6" /></span>
          <div className="flex-1">
            <DialogTitle className="text-2xl font-extrabold">{editing ? `Editar borrador · ${item.code}` : 'Registrar traslado'}</DialogTitle>
            <DialogDescription>{!editing && code ? `${code} · ` : ''}Complete la información del traslado. Queda pendiente de aprobación y, al recepcionarse, el inventario se actualiza con la nueva ubicación.</DialogDescription>
          </div>
          <button type="button" onClick={onClose} disabled={Boolean(saving)} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Cerrar"><X className="size-5" /></button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 border-b border-border bg-slate-50 px-6 pt-2 dark:bg-muted/40">
          <span className="-mb-px flex items-center justify-center gap-2 rounded-t-lg border border-border border-b-card bg-card px-4 py-2.5 text-sm font-semibold text-primary shadow-[inset_0_-2px_0_var(--primary)]">
            <FileText className="size-4" /> Información del traslado
          </span>
        </div>

        <form id="transfer-form" onSubmit={(event) => { event.preventDefault(); save(false) }} className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-[#f7f8fa] p-5 dark:bg-background">
          <FormSection icon={ArrowLeftRight} title="Tipo de traslado">
            <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Tipo de traslado">
              {[
                ['interno', Monitor, 'Traslado Interno', 'Movimiento de bienes entre ambientes de una misma sede.'],
                ['sedes', Building2, 'Traslado Entre Sedes', 'Movimiento de bienes de una sede a otra de la institución.'],
              ].map(([type, Icon, title, text]) => {
                const on = form.type === type
                return (
                  <button key={type} type="button" role="radio" aria-checked={on} onClick={() => set({ type })}
                    className={cn('flex items-center gap-3 rounded-lg border p-3 text-left transition-colors', on ? 'border-primary bg-[#f2f5fb] ring-1 ring-primary dark:bg-blue-500/10' : 'border-border bg-card hover:bg-muted')}>
                    <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-lg', on ? 'bg-primary text-primary-foreground' : 'bg-slate-100 text-primary dark:bg-muted')}><Icon className="size-5" /></span>
                    <span className="min-w-0 flex-1"><span className="block text-sm font-bold">{title}</span><span className="block text-xs text-muted-foreground">{text}</span></span>
                    <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-full border-2', on ? 'border-primary' : 'border-slate-300')}>{on && <span className="size-2.5 rounded-full bg-primary" />}</span>
                  </button>
                )
              })}
            </div>
          </FormSection>

          <datalist id="transfer-sedes">{sedes.map((sede) => <option key={sede} value={sede} />)}</datalist>
          <FormSection icon={MapPin} title="Origen y destino">
            <div className="grid items-end gap-3 md:grid-cols-[1fr_auto_1fr]">
              <div className="grid gap-3">
                {!interno && <Label text="Sede de origen" required><Input list="transfer-sedes" value={form.originSede} onChange={(event) => set({ originSede: event.target.value })} placeholder="Ej. Tambo" maxLength={80} /></Label>}
                <Label text="Ambiente de origen" required><Select value={form.originPlaceId} onChange={changeOrigin} options={placeOptions()} /></Label>
              </div>
              <ArrowRight className="mb-2 hidden size-6 text-primary md:block" />
              <div className="grid gap-3">
                {!interno && <Label text="Sede de destino" required><Input list="transfer-sedes" value={form.destSede} onChange={(event) => set({ destSede: event.target.value })} placeholder="Ej. Chilca" maxLength={80} /></Label>}
                <Label text="Ambiente de destino" required><Select value={form.destPlaceId} onChange={(destPlaceId) => set({ destPlaceId })} options={placeOptions(interno ? form.originPlaceId : '')} /></Label>
              </div>
            </div>
          </FormSection>

          <FormSection icon={FileText} title="Datos del traslado">
            <div className="grid gap-3 md:grid-cols-4">
              <Label text="Motivo del traslado" required className="md:col-span-3">
                <span className="relative">
                  <Textarea rows={2} maxLength={250} value={form.reason} onChange={(event) => set({ reason: event.target.value })} placeholder="Ej. Redistribución de equipos en la sala de cómputo." className="pb-5" />
                  <span className="pointer-events-none absolute right-2 bottom-1 text-[11px] font-normal text-muted-foreground">{form.reason.length} / 250</span>
                </span>
              </Label>
              <Label text="Fecha de traslado" required><Input type="date" value={form.date} onChange={(event) => set({ date: event.target.value })} /></Label>
              <Label text="Responsable del traslado"><Input value={form.responsible} onChange={(event) => set({ responsible: event.target.value })} maxLength={160} placeholder="Opcional" /></Label>
              <Label text="Observaciones" className="md:col-span-3"><Input value={form.notes} onChange={(event) => set({ notes: event.target.value })} maxLength={500} placeholder="Opcional" /></Label>
            </div>
          </FormSection>

          <section className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-slate-50 px-4 py-2 dark:bg-muted/60">
              <h3 className="flex items-center gap-2 text-[15px] font-bold text-foreground">
                <Box className="size-[18px] text-primary" /> Bienes a trasladar
                {selected.length > 0 && <span className="text-sm font-normal text-muted-foreground">({selected.reduce((total, entry) => total + picked[entry.key], 0)})</span>}
              </h3>
              <span className="flex gap-2">
                {marked.length > 0 && <Button type="button" variant="outline" size="sm" className="text-[#b4413c]" onClick={() => removeItems(marked)}><Trash2 /> Quitar ({marked.length})</Button>}
                <Button type="button" variant="outline" size="sm" disabled={!origin} title={origin ? '' : 'Primero elige el ambiente de origen'} onClick={() => setAdding(true)}><Plus /> Agregar bienes</Button>
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-foreground/75">
                  <tr>
                    <th className="w-10 px-3 py-2"><input type="checkbox" checked={allMarked} disabled={!selected.length} onChange={() => setMarked(allMarked ? [] : selected.map((entry) => entry.key))} aria-label="Marcar todos" /></th>
                    {['N.°', 'Código / Serie', 'Denominación', 'Categoría', 'Ubicación actual', 'Cantidad', 'Acciones'].map((label) => <th key={label} className="px-3 py-2 text-left font-bold whitespace-nowrap">{label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {selected.map((entry, index) => (
                    <tr key={entry.key} className="border-t border-border/70">
                      <td className="px-3 py-2"><input type="checkbox" checked={marked.includes(entry.key)} onChange={() => setMarked(marked.includes(entry.key) ? marked.filter((key) => key !== entry.key) : [...marked, entry.key])} aria-label={`Marcar ${entry.name}`} /></td>
                      <td className="px-3 py-2 tabular-nums">{index + 1}</td>
                      <td className="px-3 py-2 tabular-nums whitespace-nowrap">{entry.code}</td>
                      <td className="px-3 py-2"><span className="flex items-center gap-2">{entry.kind === 'equipo' ? <Monitor className="size-4 shrink-0 text-muted-foreground" /> : <Box className="size-4 shrink-0 text-muted-foreground" />}<span className="leading-tight">{entry.name}</span></span></td>
                      <td className="px-3 py-2"><CategoryChip kind={entry.kind} /></td>
                      <td className="px-3 py-2 whitespace-nowrap"><span className="flex items-center gap-1.5"><MapPin className="size-4 text-muted-foreground" />{entry.place}</span></td>
                      <td className="px-3 py-2">
                        {entry.kind === 'material'
                          ? <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Input type="number" min={1} max={entry.max} value={picked[entry.key]} onChange={(event) => setPicked({ ...picked, [entry.key]: Math.max(1, Math.min(entry.max, Number(event.target.value) || 1)) })} className="h-8 w-20" aria-label="Cantidad" /> de {entry.max}</span>
                          : <span className="tabular-nums">1</span>}
                      </td>
                      <td className="px-3 py-2"><Action title="Quitar" tone="bad" onClick={() => removeItems([entry.key])}><Trash2 /></Action></td>
                    </tr>
                  ))}
                  {!selected.length && (
                    <tr><td colSpan={8} className="px-4 py-8 text-center text-sm text-muted-foreground">{origin ? 'Aún no agregaste bienes. Usa «Agregar bienes».' : 'Elige el ambiente de origen y luego agrega los bienes que se trasladan.'}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </form>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-6 py-3">
          <p className="text-xs text-muted-foreground">Los campos marcados con <span className="text-destructive">*</span> son obligatorios.</p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={Boolean(saving)} onClick={onClose}><X /> Cancelar</Button>
            <Button type="button" variant="outline" disabled={Boolean(saving) || !origin} onClick={() => save(true)}><FileText /> {saving === 'draft' ? 'Guardando…' : 'Guardar borrador'}</Button>
            <Button type="submit" form="transfer-form" disabled={Boolean(saving) || !selected.length}><Save /> {saving === 'send' ? 'Registrando…' : 'Registrar traslado'}</Button>
          </div>
        </div>
        {adding && <ItemPicker available={available} picked={picked} origin={origin} onClose={() => setAdding(false)}
          onAdd={(keys) => {
            setPicked((current) => ({ ...current, ...Object.fromEntries(keys.map((key) => [key, available.find((entry) => entry.key === key).max])) }))
            setAdding(false)
          }} />}
      </DialogContent>
    </Dialog>
  )
}

/** Section of the form, same look as «Registrar bien tecnológico». */
function FormSection({ icon: Icon, title, children }) {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <h3 className="flex items-center gap-2 border-b border-border bg-slate-50 px-4 py-2 text-[15px] font-bold text-foreground dark:bg-muted/60">
        <Icon className="size-[18px] text-primary" /> {title}
      </h3>
      <div className="p-4">{children}</div>
    </section>
  )
}

function Label({ text, required, className, children }) {
  return (
    <label className={cn('grid content-start gap-1 text-xs font-semibold text-foreground', className)}>
      <span>{text}{required && <span className="text-destructive"> *</span>}</span>
      {children}
    </label>
  )
}

function CategoryChip({ kind }) {
  const tech = kind === 'equipo'
  return (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold',
      tech ? 'border-[#cfd8ea] bg-[#f2f5fb] text-[#1e3a8a] dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300' : 'border-[#ddd5ea] bg-[#f6f3fb] text-[#5b4a86] dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-300')}>
      <span className="size-1.5 rounded-full bg-current" /> {tech ? 'Tecnológico' : 'Mobiliario'}
    </span>
  )
}

/** «Agregar bienes»: what is in the origin room and has not been added yet. */
function ItemPicker({ available, picked, origin, onClose, onAdd }) {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('')
  const [chosen, setChosen] = useState([])
  const terms = normalizeSearch(query).trim().split(/\s+/).filter(Boolean)
  const free = available.filter((entry) => !picked[entry.key])
  const shown = free.filter((entry) => {
    const searchable = normalizeSearch([entry.name, entry.type, entry.kind, ...entry.identifiers, ...entry.searchTerms].join(' '))
    return (!kind || entry.kind === kind) && terms.every((term) => searchable.includes(term))
  })
  const toggle = (key) => setChosen(chosen.includes(key) ? chosen.filter((item) => item !== key) : [...chosen, key])
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-h-[88vh] w-[94vw] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Plus className="size-5 text-primary" /> Agregar bienes</DialogTitle>
          <DialogDescription>Bienes registrados en {origin?.name}. Marca los que se trasladan.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 sm:grid-cols-[1fr_180px]">
          <span className="relative"><Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-8" autoFocus placeholder="Buscar por código, serie, nombre, marca…" value={query} onChange={(event) => setQuery(event.target.value)} /></span>
          <Select value={kind} onChange={setKind} options={[{ value: '', label: 'Todas las categorías' }, { value: 'equipo', label: 'Tecnológico' }, { value: 'material', label: 'Mobiliario' }]} />
        </div>
        <ul className="max-h-[50vh] divide-y divide-border overflow-y-auto rounded-lg border border-border">
          {shown.map((entry) => (
            <li key={entry.key}>
              <label className={cn('flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/50', chosen.includes(entry.key) && 'bg-primary/5')}>
                <input type="checkbox" checked={chosen.includes(entry.key)} onChange={() => toggle(entry.key)} />
                {entry.kind === 'equipo' ? <Monitor className="size-4 shrink-0 text-muted-foreground" /> : <Box className="size-4 shrink-0 text-muted-foreground" />}
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{entry.name}</span><span className="text-xs text-muted-foreground">{[...new Set([...entry.identifiers, entry.type, entry.kind === 'material' ? `${entry.max} unidad(es)` : ''].filter(Boolean))].join(' · ')}</span></span>
                <CategoryChip kind={entry.kind} />
              </label>
            </li>
          ))}
          {!shown.length && <li className="px-3 py-6 text-center text-sm text-muted-foreground">{free.length ? 'Ningún bien coincide con la búsqueda.' : 'Todos los bienes de este ambiente ya están en la lista.'}</li>}
        </ul>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
          <Button type="button" disabled={!chosen.length} onClick={() => onAdd(chosen)}><Plus /> Agregar {chosen.length ? `(${chosen.length})` : ''}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/* --------------------------------------------------------------- dialogs */

function DetailDialog({ item, canEdit, busy, onClose, onApprove, onReject, onComplete, onDelete, onCertificate, onEdit }) {
  const steps = [
    { label: 'Registrado', at: item.createdAt, by: item.createdBy, done: true },
    item.status === 'Rechazado'
      ? { label: 'Rechazado', at: item.approvedAt, by: item.approvedBy, done: true, note: item.decisionNote, bad: true }
      : { label: 'Aprobado', at: item.approvedAt, by: item.approvedBy, done: Boolean(item.approvedAt), note: item.decisionNote },
    ...(item.status === 'Rechazado' ? [] : [{
      label: 'Recepcionado en el destino',
      at: item.completedAt,
      by: [item.receivedName && `Recibió: ${item.receivedName}${item.receivedRole ? ` (${item.receivedRole})` : ''}`, item.completedBy && `registró: ${item.completedBy}`].filter(Boolean).join(' · '),
      done: item.status === 'Completado',
      note: item.status === 'Completado' ? `${item.conformity || 'Conforme'}${item.receptionNote ? ` — ${item.receptionNote}` : ''}` : '',
    }]),
  ]
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-h-[92vh] w-[96vw] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">{item.code} <TypeChip type={item.type} /> <Pill value={item.status} /></DialogTitle>
          <DialogDescription>{item.reason}</DialogDescription>
        </DialogHeader>
        <div className="grid items-center gap-3 rounded-lg border border-border p-3 sm:grid-cols-[1fr_auto_1fr]">
          <Place sede={item.originSede} place={item.originPlace} />
          <ArrowRight className="hidden size-5 text-muted-foreground sm:block" />
          <Place sede={item.destSede} place={item.destPlace} />
        </div>
        <dl className="grid grid-cols-[150px_1fr] gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">Fecha del traslado</dt><dd className="flex items-center gap-1.5"><CalendarDays className="size-4 text-muted-foreground" />{dmy(item.date)}</dd>
          {item.status === 'Completado' && <><dt className="text-muted-foreground">Fecha de recepción</dt><dd>{dateTime(item.completedAt)}</dd></>}
          {item.status === 'Completado' && <><dt className="text-muted-foreground">Conformidad</dt><dd>{item.conformity || 'Conforme'}{item.receivedName ? ` · recibió ${item.receivedName}` : ''}</dd></>}
          <dt className="text-muted-foreground">Responsable</dt><dd>{item.responsible || '—'}</dd>
          <dt className="text-muted-foreground">Observaciones</dt><dd>{item.notes || '—'}</dd>
        </dl>
        <section>
          <h3 className="mb-2 text-sm font-bold">Bienes ({item.items.reduce((total, entry) => total + entry.quantity, 0)})</h3>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {item.items.map((entry) => (
              <li key={entry.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                {entry.kind === 'equipo' ? <Monitor className="size-4 shrink-0 text-muted-foreground" /> : <Box className="size-4 shrink-0 text-muted-foreground" />}
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{entry.name}</span><span className="text-xs text-muted-foreground">{[entry.patrimonial && `Cód. patrimonial ${entry.patrimonial}`, entry.code, entry.type].filter(Boolean).join(' · ')}</span></span>
                <span className="text-xs font-semibold tabular-nums">× {entry.quantity}</span>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h3 className="mb-2 text-sm font-bold">Seguimiento</h3>
          <ol className="relative space-y-3 border-l-2 border-border pl-4">
            {steps.map((step) => (
              <li key={step.label} className="relative">
                <span className={cn('absolute top-1 -left-[23px] size-3 rounded-full border-2 border-card', step.bad ? 'bg-[#b4413c]' : step.done ? 'bg-primary' : 'bg-slate-300')} />
                <p className={cn('text-sm font-semibold', !step.done && 'text-muted-foreground')}>{step.label}</p>
                <p className="text-xs text-muted-foreground">{step.done ? `${dateTime(step.at)}${step.by ? ` · ${step.by}` : ''}` : 'Pendiente'}</p>
                {step.note && <p className="text-sm">{step.note}</p>}
              </li>
            ))}
          </ol>
        </section>
        <DialogFooter className="flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Cerrar</Button>
          {item.status === 'Completado' && <Button type="button" variant="outline" onClick={() => onCertificate(item, 'print')}><Printer /> Imprimir constancia</Button>}
          {item.status === 'Completado' && <Button type="button" onClick={() => onCertificate(item, 'download')}><Download /> Descargar constancia</Button>}
          {canEdit && ['Borrador', 'Pendiente'].includes(item.status) && <Button type="button" variant="outline" className="text-destructive" onClick={() => onDelete(item)}><Trash2 /> Eliminar</Button>}
          {canEdit && item.status === 'Borrador' && onEdit && <Button type="button" onClick={() => onEdit(item)}><Pencil /> Continuar borrador</Button>}
          {canEdit && item.status === 'Pendiente' && <Button type="button" variant="outline" className="text-[#b4413c]" onClick={() => onReject(item)}><X /> Rechazar</Button>}
          {canEdit && item.status === 'Pendiente' && <Button type="button" disabled={busy === `a${item.id}`} onClick={() => onApprove(item)}><Check /> Aprobar</Button>}
          {canEdit && item.status === 'En proceso' && <Button type="button" disabled={busy === `c${item.id}`} onClick={() => onComplete(item)}><ClipboardCheck /> Recepcionar</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function RejectDialog({ item, onClose, onDone }) {
  const [note, setNote] = useState('')
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Rechazar traslado {item.code}</DialogTitle>
          <DialogDescription>Los bienes se quedan en {item.originPlace}. Indica el motivo.</DialogDescription>
        </DialogHeader>
        <Textarea rows={3} maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Ej. El ambiente de destino aún no está habilitado." />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
          <Button type="button" variant="destructive" disabled={note.trim().length < 3} onClick={() => onDone(note)}><X /> Rechazar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
