import { useEffect, useState } from 'react'
import { BookMarked, CalendarDays, Download, Eraser, Eye, History, Pencil, Plus, Save, Search, Trash2, Users, X } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { useCan } from '../../lib/permissions'
import { api } from '../../lib/api'
import { CURRICULUM_GRADES, CURRICULUM_LEVELS, CURRICULUM_SECTIONS, CURRICULUM_STATUS, mallaTitle } from '../../lib/documents'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { PageHeader, Panel, Pill, StatCard, Table } from '../campus/kit'
import { ConfirmDelete, CountedText, Field, FilterLabel, FORM_DIALOG, FormHeader, FormNote, PdfDrop, Section, Select, currentYear, dmy, fileSize, opts, pad, sendWithFile, useFileActions, useList, yearOptions } from './shared'

const versionUrl = (versionId) => `/api/docs/mallas/versions/${versionId}/file`
const ALL_GRADES = CURRICULUM_GRADES.Primaria

export function LevelTag({ level }) {
  return (
    <span className={cn('inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold',
      level === 'Primaria' ? 'border-[#cfd8ea] bg-[#f2f5fb] text-[#1e3a8a] dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300' : 'border-[#ddd5ea] bg-[#f6f3fb] text-[#5b4a86] dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-300')}>
      {level}
    </span>
  )
}

/** «Mallas curriculares»: Dirección registers one PDF per level, grade and section; teachers see the ones of their assignments. */
export default function MallasPage() {
  const canEdit = useCan('documentos')
  const files = useFileActions()
  const [mallas, loading, reload] = useList('/api/docs/mallas', 'mallas')
  const empty = { year: String(currentYear()), level: '', grade: '', section: '', status: '', q: '' }
  const [filters, setFilters] = useState(empty)
  const [form, setForm] = useState(undefined)
  const [history, setHistory] = useState(null)
  const [deleting, setDeleting] = useState(null)

  const ofYear = mallas.filter((item) => !filters.year || item.year === Number(filters.year))
  const term = filters.q.trim().toLowerCase()
  const visible = ofYear.filter((item) => (!filters.level || item.level === filters.level)
    && (!filters.grade || item.grade === filters.grade)
    && (!filters.section || item.section === filters.section)
    && (!filters.status || item.status === filters.status)
    && (!term || `${item.title} ${item.file.name}`.toLowerCase().includes(term)))

  return (
    <div className="space-y-4">
      <PageHeader icon={BookMarked} title="Mallas curriculares" description="Dirección registra la malla de cada nivel, grado y sección; cada docente la ve según sus asignaciones."
        actions={canEdit && <Button type="button" onClick={() => setForm(null)}><Plus /> Registrar malla curricular</Button>} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={BookMarked} value={ofYear.length} label="Mallas registradas" hint={filters.year ? `Año ${filters.year}` : 'Todos los años'} />
        <StatCard tone="green" icon={BookMarked} value={ofYear.filter((item) => item.status === 'Activo').length} label="Activas" hint="Visibles para los docentes" />
        <StatCard icon={Users} value={ofYear.filter((item) => item.teachers > 0).length} label="Con docentes asignados" />
        <StatCard tone="amber" icon={History} value={ofYear.filter((item) => item.versions > 1).length} label="Actualizadas" hint="Con más de una versión" />
      </div>

      <Panel title={`Mallas curriculares (${visible.length})`} icon={BookMarked}>
        <div className="mb-4 grid items-end gap-2.5 sm:grid-cols-3 xl:grid-cols-[repeat(5,minmax(0,1fr))_minmax(0,2fr)_auto]">
          <FilterLabel label="Año escolar"><Select value={filters.year} onChange={(year) => setFilters({ ...filters, year })} options={opts(yearOptions(), 'Todos')} /></FilterLabel>
          <FilterLabel label="Nivel educativo"><Select value={filters.level} onChange={(level) => setFilters({ ...filters, level, grade: '' })} options={opts(CURRICULUM_LEVELS, 'Todos')} /></FilterLabel>
          <FilterLabel label="Grado"><Select value={filters.grade} onChange={(grade) => setFilters({ ...filters, grade })} options={opts(filters.level ? CURRICULUM_GRADES[filters.level] : ALL_GRADES, 'Todos')} /></FilterLabel>
          <FilterLabel label="Sección"><Select value={filters.section} onChange={(section) => setFilters({ ...filters, section })} options={opts(CURRICULUM_SECTIONS, 'Todos')} /></FilterLabel>
          <FilterLabel label="Estado"><Select value={filters.status} onChange={(status) => setFilters({ ...filters, status })} options={opts(CURRICULUM_STATUS, 'Todos')} /></FilterLabel>
          <FilterLabel label="Buscar">
            <span className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-8" placeholder="Buscar malla curricular…" value={filters.q} onChange={(event) => setFilters({ ...filters, q: event.target.value })} />
            </span>
          </FilterLabel>
          <Button type="button" variant="outline" onClick={() => setFilters(empty)}><Eraser /> Limpiar</Button>
        </div>
        <Table
          rows={visible}
          empty={loading ? 'Cargando…' : 'No hay mallas curriculares con estos filtros.'}
          columns={[
            { key: 'n', label: 'N.°', render: (item) => <span className="font-semibold tabular-nums">{pad(visible.indexOf(item) + 1)}</span> },
            { key: 'level', label: 'Nivel', render: (item) => <LevelTag level={item.level} /> },
            { key: 'grade', label: 'Grado', render: (item) => <span className="font-medium">{item.grade}</span> },
            { key: 'section', label: 'Sección', render: (item) => item.section },
            { key: 'name', label: 'Nombre del documento', render: (item) => (
              <span className="flex items-center gap-2">
                <PdfIcon />
                <span className="leading-tight"><span className="block">{item.title}</span><span className="text-xs text-muted-foreground">{item.teachers ? `${item.teachers} docente(s) la ven` : 'Sin docentes asignados'}</span></span>
              </span>
            ) },
            { key: 'date', label: 'Fecha de registro', render: (item) => <span className="flex items-center gap-1.5 whitespace-nowrap tabular-nums"><CalendarDays className="size-4 text-muted-foreground" />{dmy(item.createdAt)}</span> },
            { key: 'version', label: 'Versión', render: (item) => (
              <button type="button" onClick={() => setHistory(item)} title="Ver historial de versiones"
                className="rounded-md border border-border bg-slate-50 px-2 py-0.5 text-xs font-semibold tabular-nums hover:border-primary/50 dark:bg-muted">v{item.version}.0</button>
            ) },
            { key: 'status', label: 'Estado', render: (item) => <Pill value={item.status} /> },
            { key: 'actions', label: 'Acciones', render: (item) => (
              <span className="flex items-center gap-1">
                <IconAction title="Ver PDF" onClick={() => files.view(versionUrl(item.versionId))}><Eye /></IconAction>
                <IconAction title="Descargar" onClick={() => files.save(versionUrl(item.versionId), item.file.name)}><Download /></IconAction>
                {canEdit && <IconAction title="Editar / nueva versión" onClick={() => setForm(item)}><Pencil /></IconAction>}
                {canEdit && <IconAction title="Eliminar" danger onClick={() => setDeleting(item)}><Trash2 /></IconAction>}
              </span>
            ) },
          ]}
        />
      </Panel>
      <FormNote>Cada docente ve automáticamente las mallas <strong>activas</strong> de las secciones que tiene asignadas (se asignan en Usuarios › Docentes). Al subir un PDF nuevo se crea otra versión y se conserva el historial.</FormNote>

      {form !== undefined && <MallaForm item={form} onClose={() => setForm(undefined)} onSaved={() => { setForm(undefined); reload() }} />}
      {history && <HistoryDialog item={history} files={files} onClose={() => setHistory(null)} />}
      <ConfirmDelete item={deleting} title="Eliminar malla curricular" text={`¿Seguro que deseas eliminar la «${deleting?.title}» y todas sus versiones? Los docentes asignados verán «Documento pendiente de registro».`}
        path={`/api/docs/mallas/${deleting?.id}`} onClose={() => setDeleting(null)} onDone={() => { setDeleting(null); reload() }} />
    </div>
  )
}

export function PdfIcon() {
  return <span className="flex h-6 w-5 shrink-0 items-center justify-center rounded-sm border border-[#e8c4c1] bg-[#fbf1f0] text-[8px] font-black text-[#9a2f2a]">PDF</span>
}

function IconAction({ title, danger, onClick, children }) {
  return (
    <Button type="button" variant="ghost" size="icon" title={title} aria-label={title} onClick={onClick}
      className={cn('size-8 rounded-md border border-border text-primary', danger && 'text-destructive hover:bg-destructive/10')}>{children}</Button>
  )
}

function MallaForm({ item, onClose, onSaved }) {
  const { toast } = useApp()
  const editing = Boolean(item)
  const [form, setForm] = useState(() => (item
    ? { year: String(item.year), level: item.level, grade: item.grade, section: item.section, status: item.status, notes: item.notes, versionNote: '' }
    : { year: String(currentYear()), level: 'Primaria', grade: '1°', section: 'A', status: 'Activo', notes: '', versionNote: '' }))
  const [file, setFile] = useState(null)
  const [saving, setSaving] = useState(false)
  const set = (patch) => setForm((current) => ({ ...current, ...patch }))

  async function save(event) {
    event.preventDefault()
    if (!editing && !file) return toast('Adjunta la malla curricular en PDF.', 'bad')
    setSaving(true)
    const result = await sendWithFile(editing ? `/api/docs/mallas/${item.id}` : '/api/docs/mallas', editing ? 'PATCH' : 'POST', form, file)
    setSaving(false)
    if (!result.ok) return toast(result.error || 'No se pudo guardar.', 'bad')
    toast(editing ? (result.version ? `Se publicó la versión v${result.version}.0.` : 'Malla curricular actualizada.') : 'Malla curricular registrada.')
    onSaved()
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose() }}>
      <DialogContent className={cn(FORM_DIALOG, 'sm:max-w-3xl')}>
        <FormHeader icon={BookMarked} title={editing ? `Editar ${item.title}` : 'Registrar malla curricular'} text={editing ? `Año ${item.year} · versión actual v${item.version}.0` : 'Selecciona nivel, grado y sección y adjunta el PDF.'} />
        <form id="malla-form" className="grid gap-3" onSubmit={save}>
          <Section icon={BookMarked} title="Asignación" className="sm:grid-cols-5">
            <Field label="Año escolar" required><Select value={form.year} disabled={editing} onChange={(year) => set({ year })} options={opts(yearOptions())} /></Field>
            <Field label="Nivel" required><Select value={form.level} disabled={editing} onChange={(level) => set({ level, grade: CURRICULUM_GRADES[level].includes(form.grade) ? form.grade : '1°' })} options={opts(CURRICULUM_LEVELS)} /></Field>
            <Field label="Grado" required><Select value={form.grade} disabled={editing} onChange={(grade) => set({ grade })} options={opts(CURRICULUM_GRADES[form.level])} /></Field>
            <Field label="Sección" required><Select value={form.section} disabled={editing} onChange={(section) => set({ section })} options={opts(CURRICULUM_SECTIONS)} /></Field>
            <Field label="Estado" required><Select value={form.status} onChange={(status) => set({ status })} options={opts(CURRICULUM_STATUS)} /></Field>
            <p className="text-xs text-muted-foreground sm:col-span-5">Documento: <strong>{mallaTitle(form)}</strong>{form.status === 'Inactivo' ? ' · inactiva: los docentes no la verán.' : ''}</p>
          </Section>
          <Section icon={Download} title={editing ? 'Nueva versión (opcional)' : 'Documento (PDF)'}>
            <PdfDrop file={file} onFile={setFile} onRemove={() => setFile(null)} hint={editing ? 'Sube un PDF solo si cambió la malla: se guardará como una nueva versión y la anterior quedará en el historial.' : undefined} />
            {editing && file && <Field label="Motivo del cambio"><CountedText rows={2} max={300} value={form.versionNote} onChange={(versionNote) => set({ versionNote })} placeholder="Ej. Se actualizaron las competencias del área de Comunicación." /></Field>}
          </Section>
          <Field label="Observaciones"><CountedText rows={2} max={300} value={form.notes} onChange={(notes) => set({ notes })} placeholder="Opcional" /></Field>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={onClose}><X /> Cancelar</Button>
          <Button type="submit" form="malla-form" disabled={saving}><Save /> {saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Registrar malla'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function HistoryDialog({ item, files, onClose }) {
  const { toast } = useApp()
  const [versions, setVersions] = useState(null)
  useEffect(() => {
    api(`/api/docs/mallas/${item.id}/versions`).then((result) => {
      if (result.ok) setVersions(result.versions)
      else { setVersions([]); toast(result.error || 'No se pudo cargar el historial.', 'bad') }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id])
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <FormHeader icon={History} title="Historial de versiones" text={item.title} />
        <ul className="divide-y divide-border rounded-lg border border-border">
          {(versions || []).map((version, index) => (
            <li key={version.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
              <span className={cn('rounded-md border px-2 py-0.5 text-xs font-semibold tabular-nums', index === 0 ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-slate-50 dark:bg-muted')}>v{version.version}.0</span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{version.file.name} <span className="font-normal text-muted-foreground">· {fileSize(version.file.size)}</span>{index === 0 && <span className="ml-1 text-xs text-primary">(vigente)</span>}</p>
                <p className="text-xs text-muted-foreground">{version.createdAt.slice(0, 10).split('-').reverse().join('/')} {version.createdAt.slice(11)}{version.user ? ` · ${version.user}` : ''}{version.note ? ` · ${version.note}` : ''}</p>
              </div>
              <IconAction title="Ver" onClick={() => files.view(versionUrl(version.id))}><Eye /></IconAction>
              <IconAction title="Descargar" onClick={() => files.save(versionUrl(version.id), version.file.name)}><Download /></IconAction>
            </li>
          ))}
          {versions === null && <li className="px-3 py-4 text-sm text-muted-foreground">Cargando…</li>}
        </ul>
        <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cerrar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
