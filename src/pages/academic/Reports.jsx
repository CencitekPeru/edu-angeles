import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { BarChart3, Building2, CalendarRange, FileSpreadsheet, FileText, GraduationCap, Info, Loader2, Printer, Search, Users } from 'lucide-react'
import { api } from '../../lib/api'
import { useApp } from '../../context/AppContext'
import { exportTablePdf, exportTableXlsx } from '../../lib/exporters'
import { SCHOOL } from '../../lib/school'
import { ACHIEVEMENT_LEVELS, LEVEL_META, PERIOD_LABEL, areaOf, combinedLevel, emptyCounts, gradeKey, gradeLabel, percentOf, splitGradeKey } from '../../lib/academic'
import { Donut, Pager, usePaged } from '../attendance/shared'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { LabeledSelect, LevelBars, LevelLegend, LevelPill, LevelRadio, areaChoices, gradeChoices, levelSegments, periodOptions, sectionChoices, useAcademicSettings, yearOptions } from './shared'

/** Achievement report of one section and area: levels per competency of every student and the area level. */
export default function AcademicReports() {
  const { toast } = useApp()
  const settings = useAcademicSettings()
  const [params] = useSearchParams()
  const [form, setForm] = useState(() => {
    const level = params.get('level') || 'Secundaria'
    return {
      level,
      year: params.get('year') || '',
      period: params.get('period') || '1',
      grade: params.get('grade') ? gradeKey(level, params.get('grade')) : '',
      section: params.get('section') || '',
      area: params.get('area') || '',
    }
  })
  const [report, setReport] = useState(null)
  const [loading, setLoading] = useState(false)
  const year = form.year || String(settings.currentYear)
  const { grade } = splitGradeKey(form.grade)
  const set = (key) => (value) => setForm((current) => ({ ...current, [key]: value, ...(key === 'level' ? { grade: '', area: areaOf(value, current.area) ? current.area : '' } : {}) }))

  async function generate(event) {
    event?.preventDefault()
    if (!grade || !form.section || !form.area) return toast('Completa grado, sección y área curricular.', 'bad')
    setLoading(true)
    const query = new URLSearchParams({ year, period: form.period, level: form.level, grade, section: form.section, area: form.area })
    const result = await api(`/api/academic/roster?${query}`)
    setLoading(false)
    if (!result.ok) return toast(result.error || 'No se pudo generar el reporte.', 'bad')
    setReport({ ...form, year, grade, students: result.students })
  }

  // Generates right away when the page is opened from the panel with a complete selection.
  useEffect(() => {
    if (grade && form.section && form.area && settings.loaded) generate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.loaded])

  const area = report ? areaOf(report.level, report.area) : null
  const rows = useMemo(() => {
    if (!report || !area) return []
    return report.students.map((student) => {
      const levels = area.competencies.map((_, index) => student.results[area.name]?.[index + 1] || null)
      return { student, levels, areaLevel: combinedLevel(levels) }
    })
  }, [report, area])
  const counts = useMemo(() => rows.reduce((acc, row) => { if (row.areaLevel) acc[row.areaLevel] += 1; return acc }, emptyCounts()), [rows])
  const evaluated = ACHIEVEMENT_LEVELS.reduce((sum, level) => sum + counts[level], 0)
  const byCompetency = useMemo(() => (area ? area.competencies.map((_, index) => {
    const tally = emptyCounts()
    for (const row of rows) if (row.levels[index]) tally[row.levels[index]] += 1
    return { label: `C${index + 1}`, counts: tally }
  }) : []), [area, rows])
  const paged = usePaged(rows, 10)
  const title = report ? `Resultados por estudiante – ${report.area} – ${gradeLabel(report.level, report.grade)} «${report.section}» (${PERIOD_LABEL[report.period]})` : ''
  const modularCode = settings.modularCodes?.[form.level] || ''

  function tableData() {
    return {
      headers: ['N.°', 'Estudiante', ...area.competencies.map((_, index) => `C${index + 1}`), 'Nivel de logro del área'],
      rows: rows.map((row, index) => [index + 1, row.student.fullName, ...row.levels.map((level) => level || '—'), row.areaLevel || '—']),
    }
  }

  async function exportAs(format) {
    if (!rows.length) return toast('Genera el reporte primero.', 'bad')
    const { headers, rows: body } = tableData()
    const payload = {
      title: `Reporte académico – ${report.area}`,
      subtitle: `${gradeLabel(report.level, report.grade)} «${report.section}» · ${PERIOD_LABEL[report.period]} ${report.year}${modularCode ? ` · Código modular ${modularCode}` : ''}`,
      summary: [['Estudiantes', rows.length], ...ACHIEVEMENT_LEVELS.map((level) => [level, `${percentOf(counts[level], evaluated).toFixed(1)}% (${counts[level]})`])],
      headers,
      rows: body,
      widths: headers.map((header) => (header === 'Estudiante' ? 36 : header.startsWith('Nivel') ? 22 : 8)),
    }
    try {
      await (format === 'pdf' ? exportTablePdf(payload) : exportTableXlsx(payload))
      toast(`Reporte exportado a ${format === 'pdf' ? 'PDF' : 'Excel'}.`)
    } catch (error) {
      toast(error.message || 'No se pudo exportar.', 'bad')
    }
  }

  function print() {
    if (!rows.length) return toast('Genera el reporte primero.', 'bad')
    const { headers, rows: body } = tableData()
    const escape = (text) => String(text).replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]))
    const cell = (value, index) => {
      const meta = LEVEL_META[value]
      return `<td${index > 1 ? ' class="c"' : ''}>${meta ? `<span style="background:${meta.color}22;border:1px solid ${meta.color};border-radius:4px;padding:1px 8px;font-weight:700">${value}</span>` : escape(value)}</td>`
    }
    const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${escape(title)}</title>
      <style>body{font-family:system-ui,Segoe UI,Arial,sans-serif;margin:24px;color:#0f172a}h1{font-size:18px;margin:0 0 2px}p{margin:0 0 10px;color:#475569;font-size:12px}
      table{border-collapse:collapse;width:100%;font-size:12px}th,td{border:1px solid #cbd5e1;padding:5px 7px;text-align:left}th{background:#1e3a8a;color:#fff}.c{text-align:center}
      .sum{display:flex;gap:16px;font-size:12px;margin:0 0 12px}</style></head><body>
      <p>${escape(SCHOOL.name.toUpperCase())} · CIST${modularCode ? ` · Código modular ${modularCode}` : ''}</p><h1>${escape(title)}</h1>
      <p>Año ${report.year} · Generado el ${new Intl.DateTimeFormat('es-PE', { dateStyle: 'long' }).format(new Date())}</p>
      <div class="sum"><b>${rows.length} estudiantes</b>${ACHIEVEMENT_LEVELS.map((level) => `<span>${level}: ${percentOf(counts[level], evaluated).toFixed(1)}% (${counts[level]})</span>`).join('')}</div>
      <table><thead><tr>${headers.map((header, index) => `<th${index > 1 ? ' class="c"' : ''}>${escape(header)}</th>`).join('')}</tr></thead>
      <tbody>${body.map((row) => `<tr>${row.map(cell).join('')}</tr>`).join('')}</tbody></table>
      <p style="margin-top:10px">${area.competencies.map((name, index) => `C${index + 1}: ${escape(name)}`).join(' · ')}</p></body></html>`
    const frame = document.createElement('iframe')
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0'
    document.body.appendChild(frame)
    frame.contentDocument.open()
    frame.contentDocument.write(html)
    frame.contentDocument.close()
    frame.contentWindow.focus()
    setTimeout(() => { frame.contentWindow.print(); setTimeout(() => frame.remove(), 1000) }, 150)
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-4">
        <span className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm"><BarChart3 className="size-7" /></span>
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Reportes Académicos</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Consulta y generación de reportes de resultados de aprendizaje por competencias.</p>
        </div>
      </div>

      <form onSubmit={generate} className="space-y-4 rounded-xl border border-border bg-card p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg bg-slate-50 px-4 py-3 dark:bg-muted/40">
          <span className="flex items-center gap-2 text-sm font-semibold"><GraduationCap className="size-5 text-primary" /> Nivel educativo <span className="text-destructive">*</span></span>
          <LevelRadio value={form.level} onChange={set('level')} />
          <span className="flex items-center gap-2 text-sm font-semibold"><Building2 className="size-5 text-primary" /> Código modular</span>
          <span className="rounded-lg border border-border bg-card px-4 py-1.5 font-mono font-bold tabular-nums">{modularCode || 'Sin registrar'}</span>
        </div>
        <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[repeat(5,minmax(0,1fr))_auto]">
          <LabeledSelect label="Año" required value={year} onChange={set('year')} options={yearOptions(settings.years, settings.currentYear)} />
          <LabeledSelect label="Bimestre" required value={form.period} onChange={set('period')} options={periodOptions()} />
          <LabeledSelect label="Grado" required value={form.grade} onChange={set('grade')} options={gradeChoices(form.level, 'Selecciona')} />
          <LabeledSelect label="Sección" required value={form.section} onChange={set('section')} options={sectionChoices('Selecciona')} />
          <LabeledSelect label="Área curricular" required value={form.area} onChange={set('area')} options={areaChoices(form.level, 'Selecciona')} />
          <Button type="submit" className="h-10 px-5 font-semibold" disabled={loading}>{loading ? <Loader2 className="animate-spin" /> : <Search />} Generar Reporte</Button>
        </div>
      </form>

      {!report ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-card px-6 py-14 text-center">
          <CalendarRange className="size-10 text-muted-foreground" />
          <p className="font-semibold">Elige la sección y el área curricular, y pulsa «Generar Reporte».</p>
          <p className="text-sm text-muted-foreground">Verás el nivel de logro de cada estudiante por competencia y el nivel de logro del área.</p>
        </div>
      ) : (
        <>
          <div className="grid gap-4 xl:grid-cols-3">
            <section className="rounded-xl border border-border bg-card p-4 shadow-xs">
              <div className="mb-3 flex items-center gap-3">
                <span className="flex size-12 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300"><Users className="size-6" /></span>
                <div><p className="text-3xl font-extrabold leading-none tabular-nums">{rows.length}</p><p className="text-sm text-muted-foreground">Estudiantes</p></div>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {ACHIEVEMENT_LEVELS.map((level) => (
                  <div key={level} className={cn('rounded-lg border px-2 py-3 text-center', LEVEL_META[level].soft)}>
                    <p className="text-lg font-extrabold">{level}</p>
                    <p className="text-lg font-bold tabular-nums">{percentOf(counts[level], evaluated).toFixed(1)}%</p>
                    <p className="text-xs tabular-nums">({counts[level]})</p>
                  </div>
                ))}
              </div>
              {evaluated < rows.length && <p className="mt-2 text-xs text-muted-foreground">{rows.length - evaluated} estudiante(s) sin resultados en esta área.</p>}
            </section>
            <section className="flex flex-col items-center gap-5 rounded-xl border border-border bg-card p-4 shadow-xs sm:flex-row">
              <Donut size="size-40" segments={levelSegments(counts)} center={evaluated} caption="Estudiantes" />
              <LevelLegend counts={counts} total={evaluated} className="w-full text-xs" />
            </section>
            <section className="rounded-xl border border-border bg-card p-4 shadow-xs">
              <h2 className="mb-2 text-sm font-bold">Resultados por competencia</h2>
              <LevelBars groups={byCompetency} height={150} />
            </section>
          </div>

          <section className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
              <h2 className="flex items-center gap-2 text-[15px] font-bold"><CalendarRange className="size-[18px] text-primary" /> {title}</h2>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={print}><Printer /> Imprimir</Button>
                <Button type="button" variant="outline" size="sm" className="text-[#b4413c]" onClick={() => exportAs('pdf')}><FileText /> Exportar PDF</Button>
                <Button type="button" variant="outline" size="sm" className="text-[#2f6447]" onClick={() => exportAs('xlsx')}><FileSpreadsheet /> Exportar Excel</Button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-foreground/80 dark:bg-muted/40">
                  <tr>
                    <th rowSpan={2} className="w-14 px-4 py-2 text-left font-bold">N.°</th>
                    <th rowSpan={2} className="px-3 py-2 text-left font-bold">Estudiante</th>
                    <th colSpan={area.competencies.length} className="border-x border-border px-3 pt-2 text-center font-bold">Competencias del área</th>
                    <th rowSpan={2} className="px-3 py-2 text-center font-bold">Nivel de logro del área</th>
                  </tr>
                  <tr>{area.competencies.map((name, index) => <th key={name} title={name} className={cn('px-3 pb-2 pt-1 text-center font-bold', index === 0 && 'border-l border-border', index === area.competencies.length - 1 && 'border-r border-border')}>C{index + 1}</th>)}</tr>
                </thead>
                <tbody>
                  {paged.rows.map((row) => (
                    <tr key={row.student.id} className="border-t border-border/70">
                      <td className="px-4 py-2 tabular-nums">{rows.indexOf(row) + 1}</td>
                      <td className="px-3 py-2 font-medium">{row.student.fullName}</td>
                      {row.levels.map((level, index) => <td key={index} className="px-3 py-2 text-center"><LevelPill level={level} /></td>)}
                      <td className="px-3 py-2 text-center"><LevelPill level={row.areaLevel} /></td>
                    </tr>
                  ))}
                  {!rows.length && <tr><td colSpan={area.competencies.length + 3} className="px-4 py-8 text-center text-muted-foreground">No hay estudiantes activos en esta sección.</td></tr>}
                </tbody>
              </table>
            </div>
            <Pager {...paged.pager} label="estudiantes" />
          </section>
          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            El nivel de logro del área se obtiene del promedio de sus competencias (AD = 4, A = 3, B = 2, C = 1), redondeado al nivel más cercano.
            {' '}{area.competencies.map((name, index) => `C${index + 1}: ${name}`).join(' · ')}
          </p>
        </>
      )}
    </div>
  )
}
