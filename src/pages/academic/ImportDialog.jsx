import { useState } from 'react'
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Info, Loader2, Upload } from 'lucide-react'
import { api } from '../../lib/api'
import { useApp } from '../../context/AppContext'
import { PERIOD_LABEL, gradeKey, splitGradeKey } from '../../lib/academic'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { readResults } from './excel'
import { LabeledSelect, LevelRadio, downloadTemplate, gradeChoices, periodOptions, sectionChoices, yearOptions } from './shared'

/**
 * Bulk import of the consolidated Excel that Dirección downloads from SIAGIE (or the module's template).
 * The file is read in the browser; the server first answers what would happen (new results, changes to
 * results already registered, students not found) and nothing is saved until the import is confirmed.
 */
export default function ImportDialog({ initial, settings, canEditExisting, onClose, onDone }) {
  const { toast } = useApp()
  const [form, setForm] = useState(() => ({
    year: String(initial.year || settings.currentYear),
    period: String(initial.period || 1),
    level: initial.level || 'Secundaria',
    grade: initial.grade && initial.level ? gradeKey(initial.level, initial.grade) : '',
    section: initial.section || '',
  }))
  const [file, setFile] = useState(null)
  const [parsed, setParsed] = useState(null)
  const [preview, setPreview] = useState(null)
  const [overwrite, setOverwrite] = useState(false)
  const [busy, setBusy] = useState('')
  const [done, setDone] = useState(null)
  const { grade } = splitGradeKey(form.grade)

  const payload = (extra) => ({
    fileName: file?.name, year: Number(form.year), period: Number(form.period), level: form.level, grade, section: form.section, entries: parsed?.entries || [], ...extra,
  })

  async function check(nextParsed = parsed, nextForm = form) {
    if (!nextParsed?.entries.length) return setPreview(null)
    setBusy('check')
    const { grade: nextGrade } = splitGradeKey(nextForm.grade)
    const result = await api('/api/academic/import', {
      method: 'POST',
      body: { fileName: file?.name, year: Number(nextForm.year), period: Number(nextForm.period), level: nextForm.level, grade: nextGrade, section: nextForm.section, entries: nextParsed.entries, dryRun: true },
    })
    setBusy('')
    if (!result.ok) return toast(result.error || 'No se pudo revisar el archivo.', 'bad')
    setPreview(result)
  }

  async function read(nextFile, nextForm = form) {
    if (!nextFile) return
    setFile(nextFile)
    setDone(null)
    setPreview(null)
    setBusy('read')
    try {
      const { default: ExcelJS } = await import('exceljs')
      const workbook = new ExcelJS.Workbook()
      await workbook.xlsx.load(await nextFile.arrayBuffer())
      const result = readResults(workbook, nextForm.level)
      setParsed(result)
      setBusy('')
      if (!result.entries.length) return toast('No se encontraron niveles de logro (AD, A, B, C) en el archivo.', 'bad')
      await check(result, nextForm)
    } catch (error) {
      console.error(error)
      setBusy('')
      setParsed(null)
      toast('No se pudo leer el archivo. Usa un .xlsx (consolidado SIAGIE o la plantilla).', 'bad')
    }
  }

  function change(key, value) {
    const next = { ...form, [key]: value, ...(key === 'level' ? { grade: '' } : {}) }
    setForm(next)
    setDone(null)
    // The level decides which areas are recognized, so the file is read again; other fields only change the matching.
    if (file && key === 'level') read(file, next)
    else if (parsed) check(parsed, next)
  }

  async function submit() {
    setBusy('import')
    const result = await api('/api/academic/import', { method: 'POST', body: payload({ overwrite }) })
    setBusy('')
    if (!result.ok) return toast(result.error || 'No se pudo importar.', 'bad')
    setDone(result)
    toast(`Importación ${result.code} lista: ${result.created} nuevos${result.updated ? `, ${result.updated} actualizados` : ''}.`)
    onDone?.()
  }

  async function template() {
    setBusy('template')
    try {
      const count = await downloadTemplate({ year: form.year, period: form.period, level: form.level, grade, section: form.section, modularCode: settings.modularCodes?.[form.level] })
      toast(count ? `Plantilla descargada con ${count} estudiantes.` : 'Plantilla descargada. Elige grado y sección para que incluya a los estudiantes.')
    } catch {
      toast('No se pudo generar la plantilla.', 'bad')
    }
    setBusy('')
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && busy !== 'import') onClose() }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-bold"><FileSpreadsheet className="size-5 text-primary" /> Importación masiva (SIAGIE)</DialogTitle>
          <DialogDescription>Carga el Excel consolidado que Dirección descarga del SIAGIE. Se reconocen las áreas, las competencias (C1, C2…) y los niveles AD, A, B y C; cada estudiante se identifica por su DNI o por su nombre completo.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold">Nivel educativo <span className="text-destructive">*</span></span>
            <LevelRadio value={form.level} onChange={(value) => change('level', value)} disabled={Boolean(busy)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <LabeledSelect label="Año" required value={form.year} onChange={(value) => change('year', value)} options={yearOptions(settings.years, settings.currentYear)} />
            <LabeledSelect label="Bimestre" required value={form.period} onChange={(value) => change('period', value)} options={periodOptions()} />
            <LabeledSelect label="Grado" value={form.grade} onChange={(value) => change('grade', value)} options={gradeChoices(form.level, 'Todos')} />
            <LabeledSelect label="Sección" value={form.section} onChange={(value) => change('section', value)} options={sectionChoices('Todas')} />
          </div>
          <p className="-mt-2 text-xs text-muted-foreground">Grado y sección son opcionales: ayudan a reconocer a los estudiantes cuyo DNI no figura en el archivo.</p>

          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-border p-4">
            <label className={cn('inline-flex cursor-pointer items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90', busy && 'pointer-events-none opacity-60')}>
              <Upload className="size-4" /> Elegir archivo .xlsx
              <input type="file" accept=".xlsx" className="sr-only" onChange={(event) => { read(event.target.files?.[0]); event.target.value = '' }} />
            </label>
            {file ? <span className="text-sm font-medium">{file.name}</span> : <span className="text-sm text-muted-foreground">Ningún archivo seleccionado</span>}
            <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={template} disabled={Boolean(busy)}><Download /> Descargar plantilla</Button>
          </div>

          {(busy === 'read' || busy === 'check') && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> {busy === 'read' ? 'Leyendo el archivo…' : 'Comparando con los resultados registrados…'}</p>}

          {parsed?.warnings.length > 0 && (
            <ul className="space-y-1 rounded-lg border border-[#ead9b8] bg-[#fbf6ec] px-4 py-2 text-xs text-[#8a5a12] dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
              {parsed.warnings.map((warning) => <li key={warning} className="flex gap-2"><AlertTriangle className="size-3.5 shrink-0" />{warning}</li>)}
            </ul>
          )}

          {parsed?.sheets.length > 0 && (
            <div className="overflow-hidden rounded-lg border border-border">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-foreground/75 dark:bg-muted/40">
                  <tr>{['Hoja', 'Área(s) reconocida(s)', 'Competencias', 'Estudiantes', 'Resultados'].map((label) => <th key={label} className="px-3 py-2 text-left font-bold">{label}</th>)}</tr>
                </thead>
                <tbody>
                  {parsed.sheets.map((sheet) => (
                    <tr key={sheet.name} className={cn('border-t border-border/70', !sheet.values && 'text-muted-foreground')}>
                      <td className="px-3 py-1.5">{sheet.name}</td><td className="px-3 py-1.5">{sheet.area}</td><td className="px-3 py-1.5 tabular-nums">{sheet.competencies}</td>
                      <td className="px-3 py-1.5 tabular-nums">{sheet.students}</td><td className="px-3 py-1.5 tabular-nums">{sheet.values}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {preview && !done && (
            <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-4 text-sm">
              <p className="font-semibold">Resumen para {PERIOD_LABEL[form.period]} {form.year} · {form.level}</p>
              <div className="grid gap-2 sm:grid-cols-4">
                <Figure label="Estudiantes reconocidos" value={preview.students} />
                <Figure label="Resultados nuevos" value={preview.created} tone="ok" />
                <Figure label="Ya registrados con otro nivel" value={preview.changed} tone={preview.changed ? 'warn' : undefined} />
                <Figure label="Ya registrados igual" value={preview.unchanged} />
              </div>
              {preview.changed > 0 && (
                <label className={cn('flex items-start gap-2 rounded-md border border-[#ead9b8] bg-[#fbf6ec] p-3 text-[#8a5a12] dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200', !canEditExisting && 'opacity-60')}>
                  <input type="checkbox" className="mt-0.5 size-4" checked={overwrite} disabled={!canEditExisting} onChange={(event) => setOverwrite(event.target.checked)} />
                  <span>
                    Reemplazar los {preview.changed} resultado(s) ya registrados con el nivel del archivo SIAGIE.
                    <span className="block text-xs opacity-80">{canEditExisting ? 'Si no lo marcas, se conservan los resultados actuales y solo se agregan los nuevos.' : 'No tienes permiso para modificar resultados registrados: solo se agregarán los nuevos.'}</span>
                  </span>
                </label>
              )}
              {preview.unmatchedCount > 0 && (
                <details className="rounded-md border border-border bg-card p-3 text-xs">
                  <summary className="cursor-pointer font-semibold text-[#9a2f2a] dark:text-red-300">{preview.unmatchedCount} estudiante(s) del archivo no se encontraron (se omitirán)</summary>
                  <ul className="mt-2 max-h-32 list-disc overflow-auto pl-5 text-muted-foreground">{preview.unmatched.map((item) => <li key={item.name}>{item.name}{item.dni ? ` · ${item.dni}` : ''}</li>)}</ul>
                  <p className="mt-2 text-muted-foreground">Registra a esos estudiantes en «Estudiantes» (con su DNI) o revisa que el nivel, grado y sección elegidos sean los del archivo.</p>
                </details>
              )}
              {preview.errors.length > 0 && <ul className="list-disc pl-5 text-xs text-destructive">{preview.errors.map((error) => <li key={error}>{error}</li>)}</ul>}
            </div>
          )}

          {done && (
            <div className="flex items-start gap-3 rounded-lg border border-[#c9dccf] bg-[#f1f7f3] p-4 text-sm text-[#2f6447] dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
              <CheckCircle2 className="size-5 shrink-0" />
              <div>
                <p className="font-bold">Importación {done.code} registrada</p>
                <p>{done.created} resultados nuevos · {done.updated} actualizados · {done.keptExisting} conservados · {done.unchanged} sin cambios · {done.students} estudiantes.</p>
              </div>
            </div>
          )}

          <p className="flex items-start gap-2 text-xs text-muted-foreground"><Info className="mt-0.5 size-3.5 shrink-0" /> Cada resultado es único por estudiante, área, competencia y bimestre: volver a importar el mismo archivo no duplica registros.</p>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy === 'import'}>{done ? 'Cerrar' : 'Cancelar'}</Button>
          {!done && (
            <Button type="button" disabled={!preview || !(preview.created || (overwrite && preview.changed)) || Boolean(busy)} onClick={submit}>
              {busy === 'import' ? <Loader2 className="animate-spin" /> : <Upload />} Importar {preview ? (preview.created + (overwrite ? preview.changed : 0)) : ''} resultados
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Figure({ label, value, tone }) {
  return (
    <div className={cn('rounded-md border border-border bg-card px-3 py-2', tone === 'ok' && 'border-[#c9dccf]', tone === 'warn' && 'border-[#ead9b8] bg-[#fbf6ec] dark:bg-amber-500/10')}>
      <p className="text-xl font-extrabold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  )
}
