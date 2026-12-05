import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { CheckCircle2, Download, Eye, Filter, GraduationCap, Printer, QrCode, RefreshCw, Search, Trash2, UserRound, Users } from 'lucide-react'
import { api } from '../../lib/api'
import { useApp } from '../../context/AppContext'
import { useCan } from '../../lib/permissions'
import { SCHOOL } from '../../lib/school'
import schoolLogo from '../../assets/logo-colegio.jpg'
import { PageHeader, Panel, StatCard } from '../campus/kit'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { FilterLabel, LevelChip, Pager, Select, StudentPhoto, gradeOptions, levelOptions, sectionOptions, tableHead, td, th, usePaged, useStudents } from './shared'

const qrOptions = { margin: 1, width: 320, errorCorrectionLevel: 'M', color: { dark: '#0b1730', light: '#ffffff' } }

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = reject
    image.src = src
  })
}

/** Card orientations offered for the screen preview, the PNG and the printout. */
const ORIENTATIONS = { vertical: 'Vertical', horizontal: 'Horizontal' }
const ORIENTATION_KEY = 'qr-card-orientation'
/** Printed size of the card in millimetres: 7 × 10 cm vertical, 10 × 7 cm horizontal. */
const CARD_MM = { vertical: { width: 70, height: 100 }, horizontal: { width: 100, height: 70 } }
/** The PNG is made at print resolution, so it prints sharp at its real size. */
const PRINT_DPI = 300
const savedOrientation = () => {
  try { return ORIENTATIONS[localStorage.getItem(ORIENTATION_KEY)] ? localStorage.getItem(ORIENTATION_KEY) : 'vertical' } catch { return 'vertical' }
}

/** Splits a text into at most `max` lines that fit `width` (the last one ends in «…» if it does not fit). */
function wrapLines(ctx, text, width, max) {
  const words = text.split(/\s+/)
  const lines = []
  let line = ''
  for (const word of words) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width <= width || !line) line = next
    else { lines.push(line); line = word }
  }
  if (line) lines.push(line)
  if (lines.length <= max) return lines
  const kept = lines.slice(0, max)
  let last = `${kept[max - 1]}…`
  while (ctx.measureText(last).width > width && last.length > 2) last = `${last.slice(0, -2)}…`
  kept[max - 1] = last
  return kept
}

/** Draws the printable QR card (vertical or horizontal) onto a canvas and returns it as a PNG data URL. */
async function renderCard(student, orientation = 'vertical') {
  const horizontal = orientation === 'horizontal'
  // Drawing units keep the 7:10 (or 10:7) proportion of the printed card; `scale` takes them to 300 ppp.
  const width = horizontal ? 500 : 350
  const height = horizontal ? 350 : 500
  const mm = CARD_MM[horizontal ? 'horizontal' : 'vertical']
  const pixelWidth = Math.round((mm.width / 25.4) * PRINT_DPI)
  const scale = pixelWidth / width
  const header = horizontal ? 76 : 88
  const canvas = document.createElement('canvas')
  canvas.width = pixelWidth
  canvas.height = Math.round((mm.height / 25.4) * PRINT_DPI)
  const ctx = canvas.getContext('2d')
  ctx.scale(scale, scale)
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.roundRect(0, 0, width, height, 18)
  ctx.fill()
  const gradient = ctx.createLinearGradient(0, 0, width, 0)
  gradient.addColorStop(0, '#0b1730')
  gradient.addColorStop(1, '#1d4ed8')
  ctx.fillStyle = gradient
  ctx.beginPath()
  ctx.roundRect(0, 0, width, header, [18, 18, 0, 0])
  ctx.fill()
  const logo = await loadImage(schoolLogo).catch(() => null)
  const logoSize = horizontal ? 50 : 56
  const logoTop = (header - logoSize) / 2
  if (logo) {
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.roundRect(18, logoTop, logoSize, logoSize, 10)
    ctx.fill()
    ctx.drawImage(logo, 21, logoTop + 3, logoSize - 6, logoSize - 6)
  }
  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 22px Manrope, Arial, sans-serif'
  ctx.fillText(wrapLines(ctx, SCHOOL.name.toUpperCase(), width - 50 - logoSize, 1)[0], 32 + logoSize, header / 2 + 2)
  ctx.font = '14px Manrope, Arial, sans-serif'
  ctx.fillText('Código de Asistencia', 32 + logoSize, header / 2 + 24)
  const qr = await loadImage(await QRCode.toDataURL(student.qrToken, qrOptions))
  const name = `${student.firstNames} ${student.lastNames}`
  const place = `${student.level} – ${student.grade} Grado – Sección ${student.section}`

  if (horizontal) {
    // QR on the left, student data on the right.
    const qrSize = 210
    const qrTop = header + (height - header - 26 - qrSize) / 2
    ctx.drawImage(qr, 26, qrTop, qrSize, qrSize)
    const left = 254
    const textWidth = width - left - 24
    ctx.fillStyle = '#e8effc'
    ctx.font = 'bold 18px Manrope, Arial, sans-serif'
    const nameLines = wrapLines(ctx, name, textWidth - 24, 2)
    const boxHeight = 20 + nameLines.length * 24
    const boxTop = header + 34
    ctx.beginPath()
    ctx.roundRect(left, boxTop, textWidth, boxHeight, 10)
    ctx.fill()
    ctx.fillStyle = '#0b1730'
    nameLines.forEach((line, index) => ctx.fillText(line, left + 12, boxTop + 30 + index * 24))
    ctx.font = '600 16px Manrope, Arial, sans-serif'
    ctx.fillText(`Código: ${student.code}`, left, boxTop + boxHeight + 34)
    ctx.font = '14px Manrope, Arial, sans-serif'
    ctx.fillStyle = '#475569'
    wrapLines(ctx, place, textWidth, 2).forEach((line, index) => ctx.fillText(line, left, boxTop + boxHeight + 60 + index * 20))
  } else {
    ctx.drawImage(qr, (width - 220) / 2, 108, 220, 220)
    ctx.fillStyle = '#e8effc'
    ctx.beginPath()
    ctx.roundRect(25, 346, width - 50, 40, 10)
    ctx.fill()
    ctx.fillStyle = '#0b1730'
    ctx.font = 'bold 17px Manrope, Arial, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(wrapLines(ctx, name, width - 70, 1)[0], width / 2, 372)
    ctx.font = '600 15px Manrope, Arial, sans-serif'
    ctx.fillText(`Código: ${student.code}`, width / 2, 414)
    ctx.font = '14px Manrope, Arial, sans-serif'
    ctx.fillStyle = '#475569'
    ctx.fillText(place, width / 2, 438)
  }
  ctx.fillStyle = gradient
  ctx.beginPath()
  ctx.roundRect(0, height - 26, width, 26, [0, 0, 18, 18])
  ctx.fill()
  return canvas.toDataURL('image/png')
}

async function printCards(students, toast, orientation = 'vertical') {
  if (!students.length) return toast('No hay estudiantes con QR activo para imprimir.', 'bad')
  const win = window.open('', '_blank')
  if (!win) return toast('El navegador bloqueó la ventana de impresión. Permite las ventanas emergentes.', 'bad')
  win.document.write('<p style="font-family:sans-serif">Preparando tarjetas…</p>')
  const images = []
  for (const student of students) images.push(await renderCard(student, orientation))
  win.document.open()
  win.document.write(`<!DOCTYPE html><html><head><title>Códigos QR · ${SCHOOL.name}</title>
    <style>@page{size:A4;margin:10mm}body{margin:0;font-family:sans-serif}
    .grid{display:flex;flex-wrap:wrap;gap:5mm}
    img{width:${CARD_MM[orientation].width}mm;height:${CARD_MM[orientation].height}mm;box-sizing:border-box;border:0.2mm solid #94a3b8;break-inside:avoid;page-break-inside:avoid}</style></head>
    <body><div class="grid">${images.map((src) => `<img src="${src}" alt="">`).join('')}</div>
    <script>window.onload=()=>{window.print()}</script></body></html>`)
  win.document.close()
}

export default function QrCodesPage() {
  const { toast } = useApp()
  const canEdit = useCan('asistencia')
  const [draft, setDraft] = useState({ q: '', level: '', grade: '', section: '' })
  const [filters, setFilters] = useState(draft)
  const { students, stats, loading, reload } = useStudents(filters)
  const { rows, pager } = usePaged(students, 10)
  const [selected, setSelected] = useState([])
  const [current, setCurrent] = useState(null)
  const [busy, setBusy] = useState('')
  const [confirmMass, setConfirmMass] = useState(false)
  const [orientation, setOrientationState] = useState(savedOrientation)
  const setOrientation = (value) => {
    setOrientationState(value)
    try { localStorage.setItem(ORIENTATION_KEY, value) } catch { /* the choice just is not remembered */ }
  }

  const active = current ? students.find((item) => item.id === current.id) || current : students[0]
  // The eye opens the card in a dialog: the side panel can be below the table, out of sight.
  const [viewing, setViewing] = useState(false)

  async function act(action) {
    if (!active) return
    setBusy(action)
    const result = await api(`/api/students/${active.id}/qr`, { method: 'POST', body: { action } })
    setBusy('')
    if (!result.ok) return toast(result.error || 'No se pudo actualizar el QR.', 'bad')
    toast(action === 'regenerate' ? 'QR regenerado. El carné anterior ya no es válido.' : action === 'deactivate' ? 'QR desactivado.' : 'QR activado.')
    setCurrent(result.student)
    reload()
  }

  async function download() {
    const url = await renderCard(active, orientation)
    const link = document.createElement('a')
    link.href = url
    link.download = `qr-${active.code}.png`
    link.click()
  }

  async function generateAll() {
    setBusy('mass')
    const result = await api('/api/students/qr/generate-all', { method: 'POST', body: {} })
    setBusy('')
    setConfirmMass(false)
    if (!result.ok) return toast(result.error || 'No se pudieron generar los QR.', 'bad')
    toast('Todos los estudiantes tienen su QR activo.')
    reload()
  }

  const printable = (selected.length ? students.filter((item) => selected.includes(item.id)) : students).filter((item) => item.qrActive)
  const allOnPage = rows.length > 0 && rows.every((row) => selected.includes(row.id))

  return (
    <div className="space-y-5">
      <PageHeader
        icon={QrCode}
        title="Códigos QR"
        description="Generación y gestión de los códigos QR de los estudiantes."
        actions={
          <>
            <Button type="button" variant="outline" disabled={busy === 'print'} onClick={async () => { setBusy('print'); await printCards(printable, toast, orientation); setBusy('') }}>
              <Printer /> {busy === 'print' ? 'Preparando…' : `Imprimir masivo${selected.length ? ` (${printable.length})` : ''}`}
            </Button>
            {canEdit && <Button type="button" onClick={() => setConfirmMass(true)}><QrCode /> Generar QR masivo</Button>}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard tone="blue" icon={Users} value={stats.total} label="Total de QR generados" />
        <StatCard tone="green" icon={GraduationCap} value={stats.Primaria} label="Primaria" />
        <StatCard tone="violet" icon={GraduationCap} value={stats.Secundaria} label="Secundaria" />
        <StatCard tone="amber" icon={CheckCircle2} value={`${stats.qrActive}`} label="QR activos" hint={stats.total - stats.qrActive ? `${stats.total - stats.qrActive} desactivados` : 'Todos activos'} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,8fr)_minmax(300px,4fr)]">
        <Panel title="Buscar estudiantes" icon={Search} contentClassName="p-0">
          <form className="grid items-end gap-3 p-4 md:grid-cols-[repeat(3,minmax(0,1fr))_auto]" onSubmit={(event) => { event.preventDefault(); setFilters(draft) }}>
            <div className="relative md:col-span-4">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={draft.q} onChange={(event) => setDraft({ ...draft, q: event.target.value })} placeholder="Buscar por DNI, código, nombre o apellidos…" className="pl-9" />
            </div>
            <FilterLabel label="Nivel"><Select value={draft.level} onChange={(level) => setDraft({ ...draft, level })} options={levelOptions('Todos')} /></FilterLabel>
            <FilterLabel label="Grado"><Select value={draft.grade} onChange={(grade) => setDraft({ ...draft, grade })} options={gradeOptions('Todos')} /></FilterLabel>
            <FilterLabel label="Sección"><Select value={draft.section} onChange={(section) => setDraft({ ...draft, section })} options={sectionOptions('Todas')} /></FilterLabel>
            <Button type="submit"><Filter /> Filtrar</Button>
          </form>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className={tableHead}>
                <tr>
                  <th className="w-10 px-4"><input type="checkbox" checked={allOnPage} onChange={() => setSelected(allOnPage ? selected.filter((id) => !rows.some((row) => row.id === id)) : [...new Set([...selected, ...rows.map((row) => row.id)])])} aria-label="Seleccionar página" /></th>
                  <th className={th}>Foto</th><th className={th}>Código</th><th className={th}>Apellidos y nombres</th><th className={th}>Nivel</th><th className={th}>Grado</th><th className={th}>Sección</th><th className={th}>QR</th><th className={th} />
                </tr>
              </thead>
              <tbody>
                {rows.map((student) => (
                  <tr key={student.id} className={cn('border-t border-border/70 hover:bg-muted/30', active?.id === student.id && 'bg-slate-50 dark:bg-blue-500/10')}>
                    <td className="px-4"><input type="checkbox" checked={selected.includes(student.id)} onChange={() => setSelected(selected.includes(student.id) ? selected.filter((id) => id !== student.id) : [...selected, student.id])} aria-label={`Seleccionar ${student.fullName}`} /></td>
                    <td className={td}><StudentPhoto student={student} size="size-10" /></td>
                    <td className={cn(td, 'font-semibold text-primary')}>{student.code}</td>
                    <td className={cn(td, 'font-medium')}>{student.fullName}</td>
                    <td className={td}><LevelChip level={student.level} /></td>
                    <td className={td}>{student.grade}</td>
                    <td className={td}>{student.section}</td>
                    <td className={td}>
                      <span className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold', student.qrActive ? 'border-border bg-[#f1f7f3] text-[#2f6447] dark:border-green-500/30 dark:bg-green-500/10 dark:text-green-300' : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-300')}>
                        <CheckCircle2 className="size-3.5" /> {student.qrActive ? 'Generado' : 'Desactivado'}
                      </span>
                    </td>
                    <td className={td}>
                      <button type="button" onClick={() => { setCurrent(student); setViewing(true) }} className="flex size-8 items-center justify-center rounded-full border border-border bg-card text-primary hover:bg-muted" aria-label={`Ver QR de ${student.fullName}`}><Eye className="size-4" /></button>
                    </td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={9} className="px-4 py-10 text-center text-muted-foreground">{loading ? 'Cargando…' : 'No hay estudiantes registrados con estos filtros.'}</td></tr>}
              </tbody>
            </table>
          </div>
          <Pager {...pager} label="estudiantes" />
        </Panel>

        <Panel title="Código QR del estudiante" icon={QrCode}>
          {active ? <QrCard student={active} canEdit={canEdit} busy={busy} orientation={orientation} onOrientation={setOrientation} onDownload={download} onPrint={() => printCards([active], toast, orientation)} onAction={act} /> : (
            <div className="flex min-h-80 flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
              <UserRound className="size-10 opacity-40" /> Registra estudiantes para generar sus códigos QR.
            </div>
          )}
        </Panel>
      </div>

      <Dialog open={viewing && Boolean(active)} onOpenChange={setViewing}>
        <DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><QrCode className="size-5 text-primary" /> Código QR del estudiante</DialogTitle>
            <DialogDescription>{active ? `${active.code} · ${active.fullName}` : ''}</DialogDescription>
          </DialogHeader>
          {active && <QrCard student={active} canEdit={canEdit} busy={busy} orientation={orientation} onOrientation={setOrientation} onDownload={download} onPrint={() => printCards([active], toast, orientation)} onAction={act} />}
        </DialogContent>
      </Dialog>

      <Dialog open={confirmMass} onOpenChange={setConfirmMass}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Generar QR masivo</DialogTitle>
            <DialogDescription>Se generará el QR de los estudiantes que no tengan uno y se activarán todos los QR desactivados. Los QR existentes no cambian.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirmMass(false)}>Cancelar</Button>
            <Button type="button" disabled={busy === 'mass'} onClick={generateAll}>{busy === 'mass' ? 'Generando…' : 'Generar'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function QrCard({ student, canEdit, busy, orientation, onOrientation, onDownload, onPrint, onAction }) {
  const [src, setSrc] = useState('')
  const horizontal = orientation === 'horizontal'

  useEffect(() => {
    let active = true
    QRCode.toDataURL(student.qrToken, qrOptions).then((url) => { if (active) setSrc(url) })
    return () => { active = false }
  }, [student.qrToken])

  const qr = src ? <img src={src} alt={`QR de ${student.fullName}`} className={horizontal ? 'size-32 shrink-0 sm:size-36' : 'size-44'} /> : <div className={cn('animate-pulse rounded bg-slate-100', horizontal ? 'size-32 shrink-0 sm:size-36' : 'size-44')} />
  const name = <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm font-bold"><UserRound className="size-4 shrink-0" /><span className="min-w-0">{student.firstNames} {student.lastNames}</span></div>

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-muted-foreground">Orientación de la tarjeta</span>
        <div className="flex rounded-lg border border-border bg-card p-0.5" role="radiogroup" aria-label="Orientación de la tarjeta">
          {Object.entries(ORIENTATIONS).map(([value, label]) => (
            <button key={value} type="button" role="radio" aria-checked={orientation === value} onClick={() => onOrientation(value)}
              className={cn('flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors', orientation === value ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted')}>
              <span className={cn('rounded-[2px] border-[1.5px] border-current', value === 'vertical' ? 'h-3.5 w-2.5' : 'h-2.5 w-3.5')} aria-hidden /> {label}
            </button>
          ))}
        </div>
      </div>
      <div className={cn('mx-auto flex flex-col overflow-hidden rounded-2xl border border-border bg-white text-slate-900 shadow-lg', horizontal ? 'aspect-[10/7] max-w-[420px]' : 'aspect-[7/10] max-w-[280px]', !student.qrActive && 'opacity-50 grayscale')}>
        <div className="flex items-center gap-3 bg-gradient-to-r from-[#0b1730] to-[#1e3a8a] px-4 py-3 text-white">
          <img src={schoolLogo} alt="" className="size-10 rounded-md bg-white object-contain p-0.5" />
          <div className="leading-tight">
            <p className="font-extrabold uppercase">{SCHOOL.name}</p>
            <p className="text-xs text-white/80">Código de Asistencia</p>
          </div>
        </div>
        {horizontal ? (
          <div className="flex items-center gap-4 p-4">
            {qr}
            <div className="min-w-0 flex-1 space-y-2">
              {name}
              <p className="text-sm font-semibold">Código: {student.code}</p>
              <p className="text-xs text-slate-500">{student.level} – {student.grade} Grado – Sección {student.section}</p>
            </div>
          </div>
        ) : (
          <>
            <div className="flex justify-center p-4">{qr}</div>
            <div className="mx-4 flex justify-center">{name}</div>
            <p className="mt-2 text-center text-sm font-semibold">Código: {student.code}</p>
            <p className="pb-3 text-center text-xs text-slate-500">{student.level} – {student.grade} Grado – Sección {student.section}</p>
          </>
        )}
        <div className="mt-auto h-3 shrink-0 bg-gradient-to-r from-[#0b1730] to-[#1e3a8a]" />
      </div>
      <p className="text-center text-xs text-muted-foreground">Tamaño de impresión: {CARD_MM[orientation].width / 10} × {CARD_MM[orientation].height / 10} cm</p>
      {!student.qrActive && <p className="text-center text-xs font-semibold text-destructive">Este QR está desactivado: el lector lo rechazará.</p>}
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" onClick={onDownload} disabled={!student.qrActive}><Download /> Descargar QR (PNG)</Button>
        <Button type="button" variant="outline" onClick={onPrint} disabled={!student.qrActive}><Printer /> Imprimir</Button>
        {canEdit && <Button type="button" variant="outline" disabled={busy === 'regenerate'} onClick={() => onAction('regenerate')}><RefreshCw /> Regenerar QR</Button>}
        {!canEdit ? null : student.qrActive ? (
          <Button type="button" variant="outline" className="border-border text-[#b4413c] hover:bg-muted" disabled={busy === 'deactivate'} onClick={() => onAction('deactivate')}><Trash2 /> Desactivar QR</Button>
        ) : (
          <Button type="button" variant="outline" className="border-border text-[#2f6447] hover:bg-muted" disabled={busy === 'activate'} onClick={() => onAction('activate')}><CheckCircle2 /> Activar QR</Button>
        )}
      </div>
    </div>
  )
}
