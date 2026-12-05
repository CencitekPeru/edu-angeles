import { useEffect, useMemo, useState } from 'react'
import { ArrowLeftRight, Box, CalendarClock, CheckCircle2, Clock, Eye, Handshake, History, Monitor, Package, Plus, Save, Search, Trash2, TriangleAlert, UserRound, X } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { useCan } from '../../lib/permissions'
import { api } from '../../lib/api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { PageHeader, Pill, StatCard } from './kit'
import { Pager, Select, usePaged } from '../attendance/shared'

const STATES = ['Bueno', 'Regular', 'Malo']

/** Current date and time in Lima as «2026-12-04 10:15». */
function limaNow() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((part) => [part.type, part.value]))
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`
}
const toMinutes = (value) => (value ? Date.UTC(...value.slice(0, 10).split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0)), ...value.slice(11, 16).split(':').map(Number)) / 60000 : 0)
const dateTime = (value) => (value ? `${value.slice(0, 10).split('-').reverse().join('/')} ${value.slice(11, 16)}` : '—')
const toInput = (value) => value.replace(' ', 'T')
/** «6 h 20 min», «2 d 3 h». */
function duration(from, to) {
  const minutes = Math.max(0, Math.round(toMinutes(to) - toMinutes(from)))
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const rest = minutes % 60
  if (days) return `${days} d ${hours} h`
  if (hours) return `${hours} h ${rest} min`
  return `${rest} min`
}
/** Display status: an open loan past its due time is «Vencido»; a return with novelties is «Devuelto con observaciones». */
function loanStatus(loan, now) {
  if (loan.status === 'Activo') return now > loan.dueAt ? 'Vencido' : 'En préstamo'
  const novelty = loan.returnNotes || loan.items.some((item) => STATES.indexOf(item.returnState) > STATES.indexOf(item.deliveryState)
    || item.accessories.some((name) => !item.accessoriesReturned.includes(name)) || item.returnNotes)
  return novelty ? 'Devuelto con observaciones' : 'Devuelto'
}
const ItemIcon = ({ kind, className = 'size-4' }) => (kind === 'equipo' ? <Monitor className={cn(className, 'shrink-0 text-muted-foreground')} /> : <Package className={cn(className, 'shrink-0 text-muted-foreground')} />)

/** «Préstamos de bienes»: the CIST lends equipment or material to teachers and records their return. */
export default function LoansPage() {
  const { toast } = useApp()
  const canEdit = useCan('prestamos')
  const [loans, setLoans] = useState([])
  const [loading, setLoading] = useState(true)
  const [now, setNow] = useState(limaNow())
  const [tab, setTab] = useState('activos')
  const [filters, setFilters] = useState({ q: '', type: '', status: '' })
  const [creating, setCreating] = useState(false)
  const [viewing, setViewing] = useState(null)
  const [returning, setReturning] = useState(null)

  async function load() {
    const result = await api('/api/loans')
    setLoading(false)
    if (result.ok) setLoans(result.loans)
    else toast(result.error || 'No se pudieron cargar los préstamos.', 'bad')
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [])
  // The time of use and «Vencido» keep up with the clock.
  useEffect(() => { const timer = setInterval(() => setNow(limaNow()), 30000); return () => clearInterval(timer) }, [])

  const active = loans.filter((loan) => loan.status === 'Activo')
  const history = loans.filter((loan) => loan.status !== 'Activo')
  const ofTab = tab === 'activos' ? active : history
  const types = [...new Set(loans.flatMap((loan) => loan.items.map((item) => item.type)))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'))
  const term = filters.q.trim().toLowerCase()
  const visible = ofTab.filter((loan) => (!filters.type || loan.items.some((item) => item.type === filters.type))
    && (!filters.status || loanStatus(loan, now) === filters.status)
    && (!term || `${loan.code} ${loan.teacherName} ${loan.items.map((item) => `${item.code} ${item.serial} ${item.name} ${item.type}`).join(' ')}`.toLowerCase().includes(term)))
  const { rows, pager } = usePaged(visible, 10)
  const statusOptions = tab === 'activos' ? ['En préstamo', 'Vencido'] : ['Devuelto', 'Devuelto con observaciones']
  const today = now.slice(0, 10)

  return (
    <div className="space-y-4">
      <PageHeader icon={Handshake} title="Préstamos de bienes" description="Préstamo de equipos y materiales del CIST a los docentes, con su entrega y devolución."
        actions={canEdit && <Button type="button" onClick={() => setCreating(true)}><Plus /> Registrar préstamo</Button>} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Handshake} value={active.length} label="Préstamos activos" onClick={() => { setTab('activos'); setFilters({ ...filters, status: '' }) }} />
        <StatCard tone="red" icon={TriangleAlert} value={active.filter((loan) => now > loan.dueAt).length} label="Vencidos" hint="Pasó la hora de devolución" onClick={() => { setTab('activos'); setFilters({ ...filters, status: 'Vencido' }) }} />
        <StatCard tone="amber" icon={Box} value={active.reduce((total, loan) => total + loan.items.reduce((sum, item) => sum + item.quantity, 0), 0)} label="Bienes en préstamo" />
        <StatCard tone="green" icon={CheckCircle2} value={history.filter((loan) => loan.returnedAt.slice(0, 10) === today).length} label="Devueltos hoy" onClick={() => setTab('historial')} />
      </div>

      <section className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <div className="flex flex-wrap gap-1 border-b border-border px-3">
          {[['activos', `Préstamos activos (${active.length})`, Handshake], ['historial', `Historial (${history.length})`, History]].map(([key, label, Icon]) => (
            <button key={key} type="button" onClick={() => { setTab(key); setFilters({ ...filters, status: '' }) }} aria-current={tab === key ? 'page' : undefined}
              className={cn('-mb-px flex items-center gap-2 border-b-2 px-3 py-3 text-sm font-semibold transition-colors', tab === key ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
              <Icon className="size-4" /> {label}
            </button>
          ))}
        </div>
        <div className="space-y-3 p-4">
          <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <span className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-8" placeholder="Buscar por docente, código o bien…" value={filters.q} onChange={(event) => setFilters({ ...filters, q: event.target.value })} />
            </span>
            <Select value={filters.type} onChange={(type) => setFilters({ ...filters, type })} aria-label="Bien" options={[{ value: '', label: 'Todos los bienes' }, ...types.map((value) => ({ value, label: value }))]} />
            <Select value={filters.status} onChange={(status) => setFilters({ ...filters, status })} aria-label="Estado" options={[{ value: '', label: 'Todos los estados' }, ...statusOptions.map((value) => ({ value, label: value }))]} />
          </div>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-foreground/75 dark:bg-muted/40">
                <tr>{['N.° Préstamo', 'Docente', 'Bien(es)', 'Fecha y hora de entrega', tab === 'activos' ? 'Devolución prevista' : 'Devolución real', 'Tiempo de uso', 'Estado', 'Acciones'].map((label) => (
                  <th key={label} className={cn('px-3 py-2.5 text-left font-bold whitespace-nowrap', ['Tiempo de uso', 'Estado', 'Acciones'].includes(label) && 'text-center')}>{label}</th>
                ))}</tr>
              </thead>
              <tbody>
                {rows.map((loan) => {
                  const status = loanStatus(loan, now)
                  return (
                    <tr key={loan.id} className="border-t border-border/70 hover:bg-muted/30">
                      <td className="px-3 py-2.5 font-bold whitespace-nowrap tabular-nums">{loan.code}</td>
                      <td className="px-3 py-2.5"><span className="flex items-center gap-2 whitespace-nowrap"><UserRound className="size-4 text-muted-foreground" />{loan.teacherName}</span></td>
                      <td className="px-3 py-2.5"><ItemsCell items={loan.items} /></td>
                      <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">{dateTime(loan.deliveredAt)}</td>
                      <td className={cn('px-3 py-2.5 whitespace-nowrap tabular-nums', status === 'Vencido' && 'font-semibold text-[#9a2f2a] dark:text-red-300')}>{dateTime(tab === 'activos' ? loan.dueAt : loan.returnedAt)}</td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap tabular-nums">{duration(loan.deliveredAt, loan.returnedAt || now)}</td>
                      <td className="px-3 py-2.5 text-center"><Pill value={status} /></td>
                      <td className="px-3 py-2.5">
                        <span className="flex items-center justify-center gap-1.5">
                          <IconAction title="Ver detalle" onClick={() => setViewing(loan)}><Eye /></IconAction>
                          {canEdit && loan.status === 'Activo' && <IconAction title="Registrar devolución" tone="brand" onClick={() => setReturning(loan)}><ArrowLeftRight /></IconAction>}
                        </span>
                      </td>
                    </tr>
                  )
                })}
                {!rows.length && <tr><td colSpan={8} className="px-4 py-10 text-center text-muted-foreground">{loading ? 'Cargando…' : tab === 'activos' ? 'No hay préstamos activos.' : 'Aún no hay préstamos devueltos.'}</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
        <Pager {...pager} label="préstamos" />
      </section>

      {creating && <LoanForm onClose={() => setCreating(false)} onSaved={() => { setCreating(false); setTab('activos'); load() }} />}
      {viewing && <LoanDetail loan={viewing} now={now} canEdit={canEdit} onClose={() => setViewing(null)} onReturn={() => { setReturning(viewing); setViewing(null) }} />}
      {returning && <ReturnDialog loan={returning} onClose={() => setReturning(null)} onDone={() => { setReturning(null); setTab('historial'); load() }} />}
    </div>
  )
}

function ItemsCell({ items }) {
  const groups = new Map()
  for (const item of items) {
    const group = groups.get(item.type) || { kind: item.kind, quantity: 0 }
    group.quantity += item.quantity
    groups.set(item.type, group)
  }
  return (
    <span className="grid gap-0.5">
      {[...groups.entries()].map(([type, group]) => <span key={type} className="flex items-center gap-1.5 whitespace-nowrap"><ItemIcon kind={group.kind} /> {type} ({group.quantity})</span>)}
    </span>
  )
}

function IconAction({ title, onClick, tone, children }) {
  return (
    <Button type="button" variant="ghost" size="icon" title={title} aria-label={title} onClick={onClick}
      className={cn('size-8 rounded-md border border-border text-primary', tone === 'brand' && 'border-[#cfd8ea] bg-[#f2f5fb] dark:bg-blue-500/10')}>{children}</Button>
  )
}

/* ------------------------------------------------------------ dialogs */

function FormSection({ icon: Icon, title, action, children }) {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-slate-50 px-4 py-2 dark:bg-muted/60">
        <h3 className="flex items-center gap-2 text-[15px] font-bold text-foreground"><Icon className="size-[18px] text-primary" /> {title}</h3>
        {action}
      </div>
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

/** «Registrar préstamo»: teacher, items with their series, condition and accessories, and the schedule. */
function LoanForm({ onClose, onSaved }) {
  const { toast, users } = useApp()
  const [form, setForm] = useState(() => {
    const now = limaNow()
    const due = new Date(Date.now() + 2 * 3600 * 1000)
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(due).map((part) => [part.type, part.value]))
    return { teacherId: '', deliveredAt: toInput(now), dueAt: `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`, notes: '' }
  })
  const [inventory, setInventory] = useState([])
  const [lines, setLines] = useState([])
  const [adding, setAdding] = useState(false)
  const [saving, setSaving] = useState(false)
  const set = (patch) => setForm((current) => ({ ...current, ...patch }))
  const teachers = useMemo(() => users.filter((user) => user.role === 'teacher' && user.active !== false).sort((a, b) => a.name.localeCompare(b.name, 'es')), [users])

  useEffect(() => { api('/api/loans/available').then((result) => { if (result.ok) setInventory(result.items) }) }, [])
  const updateLine = (key, patch) => setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)))

  async function save(event) {
    event.preventDefault()
    setSaving(true)
    const result = await api('/api/loans', {
      method: 'POST',
      body: { ...form, items: lines.map((line) => ({ kind: line.kind, refId: line.refId, quantity: line.quantity, serial: line.serial, state: line.state, notes: line.notes, accessories: line.accessories })) },
    })
    setSaving(false)
    if (!result.ok) return toast(result.error || 'No se pudo registrar el préstamo.', 'bad')
    toast(`Préstamo ${result.code} registrado: los bienes quedan «En préstamo».`)
    onSaved()
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose() }}>
      <DialogContent showCloseButton={false} className="flex max-h-[94vh] w-[96vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-6xl">
        <div className="flex items-start gap-4 border-b border-border px-6 pb-3 pt-5">
          <span className="flex size-12 items-center justify-center rounded-xl border border-border bg-slate-50 text-primary dark:bg-muted"><Handshake className="size-6" /></span>
          <div className="flex-1">
            <DialogTitle className="text-2xl font-extrabold">Registrar préstamo</DialogTitle>
            <DialogDescription>El docente recibe los bienes en el CIST. Al guardar, los bienes quedan «En préstamo» hasta su devolución.</DialogDescription>
          </div>
          <button type="button" onClick={onClose} disabled={saving} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Cerrar"><X className="size-5" /></button>
        </div>

        <form id="loan-form" onSubmit={save} className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-[#f7f8fa] p-5 dark:bg-background">
          <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
            <FormSection icon={UserRound} title="Docente">
              <TeacherSearch teachers={teachers} value={form.teacherId} onChange={(teacherId) => set({ teacherId })} />
            </FormSection>
            <FormSection icon={CalendarClock} title="Horario del préstamo">
              <div className="grid gap-3 sm:grid-cols-2">
                <Label text="Entrega" required><Input type="datetime-local" value={form.deliveredAt} max={toInput(limaNow())} onChange={(event) => set({ deliveredAt: event.target.value })} required /></Label>
                <Label text="Devolución prevista" required><Input type="datetime-local" value={form.dueAt} min={form.deliveredAt} onChange={(event) => set({ dueAt: event.target.value })} required /></Label>
              </div>
            </FormSection>
          </div>

          <FormSection icon={Box} title={`Bienes a prestar${lines.length ? ` (${lines.reduce((total, line) => total + line.quantity, 0)})` : ''}`}
            action={<Button type="button" variant="outline" size="sm" onClick={() => setAdding(true)}><Plus /> Agregar bienes</Button>}>
            {!lines.length ? <p className="py-6 text-center text-sm text-muted-foreground">Busca en el inventario los bienes que se entregan con «Agregar bienes».</p> : (
              <ul className="grid gap-3">
                {lines.map((line) => (
                  <li key={line.key} className="rounded-lg border border-border p-3">
                    <div className="mb-2 flex items-start gap-3">
                      <ItemIcon kind={line.kind} className="mt-0.5 size-5" />
                      <div className="min-w-0 flex-1"><p className="font-semibold leading-tight">{line.name}</p><p className="text-xs text-muted-foreground">{[line.code, line.type, line.place].filter(Boolean).join(' · ')}</p></div>
                      <Button type="button" variant="ghost" size="icon-sm" className="text-destructive hover:bg-destructive/10" aria-label={`Quitar ${line.name}`} onClick={() => setLines(lines.filter((entry) => entry.key !== line.key))}><Trash2 /></Button>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-[1fr_140px_2fr]">
                      {line.kind === 'equipo'
                        ? <Label text="N.° de serie"><Input value={line.serial} onChange={(event) => updateLine(line.key, { serial: event.target.value })} maxLength={80} placeholder="Serie del equipo" /></Label>
                        : <Label text={`Cantidad (de ${line.max})`}><Input type="number" min={1} max={line.max} value={line.quantity} onChange={(event) => updateLine(line.key, { quantity: Math.max(1, Math.min(line.max, Number(event.target.value) || 1)) })} /></Label>}
                      <Label text="Estado al entregar"><Select value={line.state} onChange={(state) => updateLine(line.key, { state })} options={STATES.map((value) => ({ value, label: value }))} /></Label>
                      <Label text="Observaciones"><Input value={line.notes} onChange={(event) => updateLine(line.key, { notes: event.target.value })} maxLength={300} placeholder="Opcional" /></Label>
                    </div>
                    {line.kind === 'equipo' && line.knownAccessories.length > 0 && (
                      <div className="mt-2">
                        <p className="mb-1 text-xs font-semibold">Accesorios que se entregan</p>
                        <div className="flex flex-wrap gap-1.5">
                          {line.knownAccessories.map((name) => {
                            const on = line.accessories.includes(name)
                            return (
                              <button key={name} type="button" role="checkbox" aria-checked={on} onClick={() => updateLine(line.key, { accessories: on ? line.accessories.filter((entry) => entry !== name) : [...line.accessories, name] })}
                                className={cn('rounded-full border px-2.5 py-1 text-xs font-medium', on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted')}>{name}</button>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </FormSection>
          <Label text="Observaciones del préstamo"><Textarea rows={2} maxLength={500} value={form.notes} onChange={(event) => set({ notes: event.target.value })} placeholder="Ej. Para la clase de 3.° A en el aula 12." /></Label>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-6 py-3">
          <p className="text-xs text-muted-foreground">Los campos marcados con <span className="text-destructive">*</span> son obligatorios. La entrega queda registrada a tu nombre.</p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}><X /> Cancelar</Button>
            <Button type="submit" form="loan-form" disabled={saving || !form.teacherId || !lines.length}><Save /> {saving ? 'Registrando…' : 'Registrar préstamo'}</Button>
          </div>
        </div>
        {adding && <ItemPicker inventory={inventory} chosen={lines.map((line) => line.key)} onClose={() => setAdding(false)}
          onAdd={(entries) => {
            setLines((current) => [...current, ...entries.map((entry) => ({
              key: entry.key, kind: entry.kind, refId: entry.refId, code: entry.code, name: entry.name, type: entry.type, place: entry.place, max: entry.available,
              serial: entry.serial, quantity: 1, state: STATES.includes(entry.state) ? entry.state : 'Bueno', notes: '', knownAccessories: entry.accessories, accessories: [...entry.accessories],
            }))])
            setAdding(false)
          }} />}
      </DialogContent>
    </Dialog>
  )
}

/** Teacher search: results appear while typing; a click selects the teacher. */
function TeacherSearch({ teachers, value, onChange }) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const selected = teachers.find((teacher) => String(teacher.id) === String(value))
  // Search ignores accents and case: «maria» finds «María».
  const plain = (text) => String(text || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
  const term = plain(query.trim())
  const results = (term ? teachers.filter((teacher) => plain(`${teacher.name} ${teacher.dni || ''} ${teacher.subject || ''}`).includes(term)) : teachers).slice(0, 8)
  const choose = (teacher) => { onChange(String(teacher.id)); setQuery(''); setOpen(false) }

  if (selected) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-primary/40 bg-[#f2f5fb] px-3 py-2 dark:bg-blue-500/10">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">{selected.name.split(' ').slice(0, 2).map((word) => word[0]).join('')}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{selected.name}</p>
          <p className="truncate text-xs text-muted-foreground">{[selected.dni && `DNI ${selected.dni}`, selected.subject].filter(Boolean).join(' · ') || 'Docente'}</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => onChange('')}>Cambiar</Button>
      </div>
    )
  }
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input className="pl-8" placeholder="Escribe el nombre, DNI o área del docente…" value={query} autoComplete="off"
        role="combobox" aria-expanded={open} aria-controls="loan-teacher-results"
        onChange={(event) => { setQuery(event.target.value); setOpen(true); setActive(0) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); setActive((index) => Math.min(index + 1, results.length - 1)) }
          if (event.key === 'ArrowUp') { event.preventDefault(); setActive((index) => Math.max(index - 1, 0)) }
          if (event.key === 'Enter' && open && results[active]) { event.preventDefault(); choose(results[active]) }
          if (event.key === 'Escape') setOpen(false)
        }} />
      {open && (
        <ul id="loan-teacher-results" role="listbox" className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-border bg-card py-1 shadow-lg">
          {results.map((teacher, index) => (
            <li key={teacher.id} role="option" aria-selected={index === active}>
              <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => choose(teacher)} onMouseEnter={() => setActive(index)}
                className={cn('flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm', index === active ? 'bg-muted' : 'hover:bg-muted/60')}>
                <UserRound className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{teacher.name}</span><span className="block truncate text-xs text-muted-foreground">{[teacher.dni && `DNI ${teacher.dni}`, teacher.subject].filter(Boolean).join(' · ')}</span></span>
              </button>
            </li>
          ))}
          {!results.length && <li className="px-3 py-3 text-sm text-muted-foreground">Ningún docente coincide con «{query}».</li>}
        </ul>
      )}
    </div>
  )
}

/** Inventory search: only available items can be added. */
function ItemPicker({ inventory, chosen, onClose, onAdd }) {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('')
  const [picked, setPicked] = useState([])
  const term = query.trim().toLowerCase()
  const shown = inventory.filter((entry) => !chosen.includes(entry.key) && (!kind || entry.kind === kind)
    && (!term || `${entry.code} ${entry.serial} ${entry.patrimonial} ${entry.name} ${entry.type}`.toLowerCase().includes(term))).slice(0, 150)
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-h-[88vh] w-[94vw] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Search className="size-5 text-primary" /> Buscar bienes en el inventario</DialogTitle>
          <DialogDescription>Solo se pueden agregar los bienes disponibles.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 sm:grid-cols-[1fr_170px]">
          <span className="relative"><Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-8" autoFocus placeholder="Código, serie, patrimonial o nombre…" value={query} onChange={(event) => setQuery(event.target.value)} /></span>
          <Select value={kind} onChange={setKind} options={[{ value: '', label: 'Equipos y materiales' }, { value: 'equipo', label: 'Equipos' }, { value: 'material', label: 'Materiales' }]} />
        </div>
        <ul className="max-h-[50vh] divide-y divide-border overflow-y-auto rounded-lg border border-border">
          {shown.map((entry) => {
            const free = entry.availability === 'Disponible'
            const on = picked.includes(entry.key)
            return (
              <li key={entry.key}>
                <label className={cn('flex items-center gap-3 px-3 py-2 text-sm', free ? 'cursor-pointer hover:bg-muted/50' : 'cursor-not-allowed opacity-55', on && 'bg-primary/5')}>
                  <input type="checkbox" disabled={!free} checked={on} onChange={() => setPicked(on ? picked.filter((key) => key !== entry.key) : [...picked, entry.key])} />
                  <ItemIcon kind={entry.kind} />
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{entry.name}</span><span className="text-xs text-muted-foreground">{[entry.code, entry.serial && `S/N ${entry.serial}`, entry.place, entry.kind === 'material' ? `${entry.available} disponible(s)` : ''].filter(Boolean).join(' · ')}</span></span>
                  <Pill value={entry.availability} />
                </label>
              </li>
            )
          })}
          {!shown.length && <li className="px-3 py-6 text-center text-sm text-muted-foreground">Ningún bien coincide con la búsqueda.</li>}
        </ul>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
          <Button type="button" disabled={!picked.length} onClick={() => onAdd(inventory.filter((entry) => picked.includes(entry.key)))}><Plus /> Agregar {picked.length ? `(${picked.length})` : ''}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Return at the CIST: check each item and accessory, its condition and the real time. */
function ReturnDialog({ loan, onClose, onDone }) {
  const { toast } = useApp()
  const [returnedAt, setReturnedAt] = useState(toInput(limaNow()))
  const [notes, setNotes] = useState('')
  const [checks, setChecks] = useState(() => Object.fromEntries(loan.items.map((item) => [item.id, { state: item.deliveryState, notes: '', accessoriesReturned: [...item.accessories] }])))
  const [saving, setSaving] = useState(false)
  const update = (id, patch) => setChecks((current) => ({ ...current, [id]: { ...current[id], ...patch } }))
  async function save() {
    setSaving(true)
    const result = await api(`/api/loans/${loan.id}/return`, { method: 'POST', body: { returnedAt, notes, items: loan.items.map((item) => ({ id: item.id, ...checks[item.id] })) } })
    setSaving(false)
    if (!result.ok) return toast(result.error || 'No se pudo registrar la devolución.', 'bad')
    toast(`${loan.code} devuelto: los bienes vuelven a estar disponibles.`)
    onDone()
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose() }}>
      <DialogContent className="max-h-[92vh] w-[96vw] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ArrowLeftRight className="size-5 text-primary" /> Registrar devolución · {loan.code}</DialogTitle>
          <DialogDescription>{loan.teacherName} · entregado el {dateTime(loan.deliveredAt)} · previsto {dateTime(loan.dueAt)}. Verifica cada bien y sus accesorios.</DialogDescription>
        </DialogHeader>
        <ul className="grid gap-3">
          {loan.items.map((item) => {
            const check = checks[item.id]
            const missing = item.accessories.filter((name) => !check.accessoriesReturned.includes(name))
            const worse = STATES.indexOf(check.state) > STATES.indexOf(item.deliveryState)
            return (
              <li key={item.id} className={cn('rounded-lg border p-3', missing.length || worse ? 'border-[#ead9b8] bg-[#fbf6ec]/60 dark:bg-amber-500/5' : 'border-border')}>
                <div className="mb-2 flex items-start gap-3">
                  <ItemIcon kind={item.kind} className="mt-0.5 size-5" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold leading-tight">{item.name}{item.quantity > 1 && ` (×${item.quantity})`}</p>
                    <p className="text-xs text-muted-foreground">{[item.code, item.serial && `S/N ${item.serial}`, `entregado en estado ${item.deliveryState}`].filter(Boolean).join(' · ')}</p>
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-[150px_1fr]">
                  <Label text="Estado de retorno" required><Select value={check.state} onChange={(state) => update(item.id, { state })} options={STATES.map((value) => ({ value, label: value }))} /></Label>
                  <Label text="Observaciones" required={Boolean(missing.length || worse)}><Input value={check.notes} onChange={(event) => update(item.id, { notes: event.target.value })} maxLength={300} placeholder={missing.length ? `Falta: ${missing.join(', ')}` : worse ? 'Describe el daño' : 'Opcional'} /></Label>
                </div>
                {item.accessories.length > 0 && (
                  <div className="mt-2">
                    <p className="mb-1 text-xs font-semibold">Accesorios devueltos</p>
                    <div className="flex flex-wrap gap-2">
                      {item.accessories.map((name) => (
                        <label key={name} className="flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 text-xs">
                          <input type="checkbox" checked={check.accessoriesReturned.includes(name)} onChange={() => update(item.id, { accessoriesReturned: check.accessoriesReturned.includes(name) ? check.accessoriesReturned.filter((entry) => entry !== name) : [...check.accessoriesReturned, name] })} /> {name}
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
          <Label text="Hora real de devolución" required><Input type="datetime-local" value={returnedAt} min={toInput(loan.deliveredAt)} max={toInput(limaNow())} onChange={(event) => setReturnedAt(event.target.value)} /></Label>
          <Label text="Observaciones de la devolución"><Input value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} placeholder="Opcional" /></Label>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancelar</Button>
          <Button type="button" disabled={saving} onClick={save}><CheckCircle2 /> {saving ? 'Registrando…' : 'Confirmar devolución'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function LoanDetail({ loan, now, canEdit, onClose, onReturn }) {
  const status = loanStatus(loan, now)
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-h-[92vh] w-[96vw] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">{loan.code} <Pill value={status} /></DialogTitle>
          <DialogDescription>{loan.teacherName}{loan.teacherSubject ? ` · ${loan.teacherSubject}` : ''}</DialogDescription>
        </DialogHeader>
        <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-[150px_1fr_150px_1fr]">
          <dt className="text-muted-foreground">Entrega</dt><dd>{dateTime(loan.deliveredAt)}</dd>
          <dt className="text-muted-foreground">Entregado por</dt><dd>{loan.deliveredBy || '—'}</dd>
          <dt className="text-muted-foreground">Devolución prevista</dt><dd>{dateTime(loan.dueAt)}</dd>
          <dt className="text-muted-foreground">Tiempo de uso</dt><dd className="flex items-center gap-1.5"><Clock className="size-4 text-muted-foreground" />{duration(loan.deliveredAt, loan.returnedAt || now)}</dd>
          <dt className="text-muted-foreground">Devolución real</dt><dd>{dateTime(loan.returnedAt)}</dd>
          <dt className="text-muted-foreground">Recibido por</dt><dd>{loan.receivedBy || '—'}</dd>
        </dl>
        {(loan.notes || loan.returnNotes) && (
          <div className="grid gap-1 rounded-lg border border-border bg-slate-50 px-3 py-2 text-sm dark:bg-muted/40">
            {loan.notes && <p><span className="font-semibold">Al entregar:</span> {loan.notes}</p>}
            {loan.returnNotes && <p><span className="font-semibold">Al devolver:</span> {loan.returnNotes}</p>}
          </div>
        )}
        <ul className="grid gap-2">
          {loan.items.map((item) => (
            <li key={item.id} className="rounded-lg border border-border p-3 text-sm">
              <p className="flex items-center gap-2 font-semibold"><ItemIcon kind={item.kind} /> {item.name}{item.quantity > 1 && ` (×${item.quantity})`}</p>
              <p className="text-xs text-muted-foreground">{[item.code, item.serial && `S/N ${item.serial}`, item.type].filter(Boolean).join(' · ')}</p>
              <div className="mt-1.5 grid gap-1 text-xs sm:grid-cols-2">
                <p><span className="font-semibold">Entrega:</span> {item.deliveryState}{item.deliveryNotes ? ` — ${item.deliveryNotes}` : ''}{item.accessories.length ? ` · Accesorios: ${item.accessories.join(', ')}` : ''}</p>
                {loan.status !== 'Activo' && (
                  <p><span className="font-semibold">Devolución:</span> {item.returnState}{item.returnNotes ? ` — ${item.returnNotes}` : ''}
                    {item.accessories.some((name) => !item.accessoriesReturned.includes(name)) && <span className="text-[#9a2f2a]"> · Faltó: {item.accessories.filter((name) => !item.accessoriesReturned.includes(name)).join(', ')}</span>}</p>
                )}
              </div>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cerrar</Button>
          {canEdit && loan.status === 'Activo' && <Button type="button" onClick={onReturn}><ArrowLeftRight /> Registrar devolución</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

