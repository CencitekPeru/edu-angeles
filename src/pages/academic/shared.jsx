import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import {
  ACHIEVEMENT_LEVELS, EDU_LEVELS, LEVEL_META, PERIODS, PERIOD_LABEL, areasOf, gradeOptionsFor, percentOf,
} from '../../lib/academic'
import { SCHOOL } from '../../lib/school'
import { cn } from '@/lib/utils'
import { fillTemplate } from './excel'

export const ACADEMIC = { panel: '/admin/resultados' }

/** Year options: the current one, the years that already have results and the previous one. */
export function yearOptions(years = [], current = 2026) {
  return [...new Set([current, ...years, current - 1])].sort((a, b) => b - a).map((year) => ({ value: String(year), label: String(year) }))
}
export const periodOptions = (all) => [...(all ? [{ value: '', label: all }] : []), ...PERIODS.map((period) => ({ value: String(period), label: PERIOD_LABEL[period] }))]
export const gradeChoices = (level, all) => [...(all ? [{ value: '', label: all }] : []), ...gradeOptionsFor(level)]
export const sectionChoices = (all) => [...(all ? [{ value: '', label: all }] : []), ...['A', 'B', 'C', 'D', 'E', 'F'].map((value) => ({ value, label: value }))]
export const areaChoices = (level, all) => {
  const names = level ? areasOf(level).map((area) => area.name) : [...new Set(EDU_LEVELS.flatMap((item) => areasOf(item).map((area) => area.name)))]
  return [...(all ? [{ value: '', label: all }] : []), ...names.map((value) => ({ value, label: value }))]
}

/** Settings of the module (modular codes, years with results). */
export function useAcademicSettings() {
  const [state, setState] = useState({ modularCodes: { Primaria: '', Secundaria: '' }, years: [], currentYear: 2026, loaded: false })
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let active = true
    api('/api/academic/settings').then((result) => { if (active && result.ok) setState({ ...result, loaded: true }) })
    return () => { active = false }
  }, [version])
  return { ...state, reload: () => setVersion((value) => value + 1) }
}

/** Colored pill with an achievement level (AD, A, B, C). `solid` is the strong version used for the selected buttons. */
export function LevelPill({ level, solid = false, className }) {
  if (!level) return <span className="text-muted-foreground">—</span>
  const meta = LEVEL_META[level]
  return (
    <span className={cn('inline-flex min-w-11 items-center justify-center rounded-md border px-2 py-0.5 text-xs font-bold', solid || level === 'AD' ? meta.chip : meta.soft, className)} title={meta.label}>
      {level}
    </span>
  )
}

/** Legend row: color, level, label, percentage and count. */
export function LevelLegend({ counts, total, className }) {
  return (
    <ul className={cn('space-y-2 text-sm', className)}>
      {ACHIEVEMENT_LEVELS.map((level) => (
        <li key={level} className="flex items-center gap-2">
          <span className="size-3 shrink-0 rounded-sm" style={{ background: LEVEL_META[level].color }} />
          <span className="min-w-0 flex-1 truncate"><b>{level}</b> <span className="text-muted-foreground">({LEVEL_META[level].label})</span></span>
          <span className="whitespace-nowrap font-semibold tabular-nums">{percentOf(counts[level], total).toFixed(1)}% <span className="font-normal text-muted-foreground">({(counts[level] || 0).toLocaleString('es-PE')})</span></span>
        </li>
      ))}
    </ul>
  )
}

export const levelSegments = (counts) => ACHIEVEMENT_LEVELS.map((level) => ({ label: `${level} (${LEVEL_META[level].label})`, value: counts[level] || 0, color: LEVEL_META[level].color }))

function LevelKey({ className }) {
  return (
    <div className={cn('flex flex-wrap justify-center gap-3 text-xs', className)}>
      {ACHIEVEMENT_LEVELS.map((level) => (
        <span key={level} className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: LEVEL_META[level].color }} />{level}</span>
      ))}
    </div>
  )
}

function Axis({ height, children, labels }) {
  const ticks = [100, 80, 60, 40, 20, 0]
  return (
    <div>
      <div className="flex gap-2" style={{ height }}>
        <div className="flex flex-col justify-between text-right text-[10px] tabular-nums text-muted-foreground">
          {ticks.map((tick) => <span key={tick} className="-my-1 leading-none">{tick}%</span>)}
        </div>
        <div className="relative flex flex-1 items-end justify-around gap-2 border-b border-l border-border">
          {ticks.slice(0, -1).map((tick) => <span key={tick} className="pointer-events-none absolute inset-x-0 border-t border-dashed border-border/70" style={{ bottom: `${tick}%` }} />)}
          {children}
        </div>
      </div>
      <div className="ml-9 flex justify-around gap-2 pt-1.5 text-xs font-semibold text-foreground/80">
        {labels.map((label) => <span key={label} className="flex-1 truncate text-center">{label}</span>)}
      </div>
    </div>
  )
}

/**
 * Grouped bars in percentages: one group per label (competency or bimester), one bar per level.
 * `groups`: [{ label, counts: { AD, A, B, C } }]. `values` writes the percentage over each bar.
 */
export function LevelBars({ groups, height = 170, values = false }) {
  return (
    <div>
      <Axis height={height} labels={groups.map((group) => group.label)}>
        {groups.map((group) => {
          const total = ACHIEVEMENT_LEVELS.reduce((sum, level) => sum + (group.counts[level] || 0), 0)
          return (
            <div key={group.label} className="relative z-10 flex h-full flex-1 items-end justify-center gap-[3px]">
              {ACHIEVEMENT_LEVELS.map((level) => {
                const value = percentOf(group.counts[level] || 0, total)
                return (
                  <span key={level} className="relative w-full max-w-5 rounded-t-sm" style={{ height: `${value}%`, background: LEVEL_META[level].color }}
                    title={`${group.label} · ${level}: ${value.toFixed(1)}% (${group.counts[level] || 0})`}>
                    {values && total > 0 && <span className="absolute -top-4 left-1/2 -translate-x-1/2 whitespace-nowrap text-[9.5px] font-bold text-foreground/85">{Math.round(value)}%</span>}
                  </span>
                )
              })}
            </div>
          )
        })}
      </Axis>
      <LevelKey className="mt-2" />
    </div>
  )
}

const AREA_COLORS = ['#3b82f6', '#16a34a', '#facc15', '#a78bfa', '#fb923c', '#2dd4bf', '#f87171', '#60a5fa', '#c084fc', '#4ade80', '#fbbf24', '#94a3b8']

/** One bar per area: `items` [{ label, title, value (0–100 or null) }]. */
export function AreaBars({ items, height = 150 }) {
  return (
    <Axis height={height} labels={items.map((item) => item.label)}>
      {items.map((item, index) => (
        <div key={item.label} className="relative z-10 flex h-full flex-1 items-end justify-center">
          {item.value == null
            ? <span className="mb-1 text-[9px] text-muted-foreground">Sin datos</span>
            : (
              <span className="relative w-full max-w-10 rounded-t-sm" style={{ height: `${item.value}%`, background: AREA_COLORS[index % AREA_COLORS.length] }} title={`${item.title}: ${item.value.toFixed(1)}%`}>
                <span className="absolute -top-4 left-1/2 -translate-x-1/2 text-[10px] font-bold">{Math.round(item.value)}%</span>
              </span>
            )}
        </div>
      ))}
    </Axis>
  )
}

/** Line per level across the bimesters; `periods` [{ label, values: { AD, A, B, C } | null }]. A null bimester breaks the line and reads «Sin datos». */
export function LevelLines({ periods, height = 180 }) {
  const width = 400
  const top = 16
  const bottom = 36
  const left = 34
  const step = (width - left - 60) / Math.max(1, periods.length - 1)
  const x = (index) => left + 24 + index * step
  const y = (value) => top + (1 - value / 100) * (height - top - bottom)
  return (
    <div className="flex gap-3">
      <svg viewBox={`0 0 ${width} ${height}`} className="min-w-0 flex-1" role="img" aria-label="Evolución del nivel de logro por bimestre">
        {[0, 20, 40, 60, 80, 100].map((tick) => (
          <g key={tick}>
            <line x1={left} x2={width - 4} y1={y(tick)} y2={y(tick)} className="stroke-border" strokeDasharray={tick ? '3 3' : undefined} />
            <text x={left - 5} y={y(tick) + 3} textAnchor="end" className="fill-muted-foreground text-[9px]">{tick}%</text>
          </g>
        ))}
        {periods.map((period, index) => (
          <g key={period.label}>
            <text x={x(index)} y={height - 6} textAnchor="middle" className="fill-foreground text-[10px] font-semibold">{period.label}</text>
            {!period.values && <text x={x(index)} y={y(50)} textAnchor="middle" className="fill-muted-foreground text-[10px]">Sin datos</text>}
          </g>
        ))}
        {ACHIEVEMENT_LEVELS.map((level) => {
          const color = LEVEL_META[level].color
          const segments = []
          let current = []
          periods.forEach((period, index) => {
            if (period.values) current.push([x(index), y(period.values[level]), period.values[level]])
            else if (current.length) { segments.push(current); current = [] }
          })
          if (current.length) segments.push(current)
          return (
            <g key={level}>
              {segments.map((points, index) => <polyline key={index} fill="none" stroke={color} strokeWidth="2.2" points={points.map(([px, py]) => `${px},${py}`).join(' ')} />)}
              {segments.flat().map(([px, py, value]) => (
                <g key={`${px}`}>
                  <circle cx={px} cy={py} r="3.5" fill={color} />
                  <text x={px} y={level === 'C' ? py + 12 : py - 6} textAnchor="middle" className="text-[9px] font-bold" fill={color}>{Math.round(value)}%</text>
                </g>
              ))}
            </g>
          )
        })}
      </svg>
      <LevelKey className="flex-col justify-center" />
    </div>
  )
}

/** 100 % stacked bars per bimester; a bimester without data shows «Sin datos». */
export function StackedBars({ periods, height = 170 }) {
  const order = ['C', 'B', 'A', 'AD'] // drawn from the bottom
  return (
    <div className="flex gap-3">
      <div className="min-w-0 flex-1">
        <Axis height={height} labels={periods.map((period) => period.label)}>
          {periods.map((period) => (
            <div key={period.label} className="relative z-10 flex h-full flex-1 flex-col-reverse items-center">
              {period.values ? order.map((level) => (
                <span key={level} className="flex w-full max-w-14 items-center justify-center text-[10px] font-bold text-white" style={{ height: `${period.values[level]}%`, background: LEVEL_META[level].color }} title={`${period.label} · ${level}: ${period.values[level].toFixed(1)}%`}>
                  {period.values[level] >= 7 ? `${Math.round(period.values[level])}%` : ''}
                </span>
              )) : <span className="flex h-full w-full max-w-14 items-center justify-center rounded-sm border border-dashed border-border text-[10px] text-muted-foreground">Sin datos</span>}
            </div>
          ))}
        </Axis>
      </div>
      <LevelKey className="flex-col justify-center" />
    </div>
  )
}

/** Small native select with label, styled like the rest of the filters. */
export function LabeledSelect({ label, required, value, onChange, options, disabled, className }) {
  return (
    <label className={cn('grid gap-1 text-xs font-semibold text-foreground/80', className)}>
      <span>{label}{required && <span className="text-destructive"> *</span>}</span>
      <select
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm font-medium text-foreground shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:opacity-60"
      >
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  )
}

/** Primaria / Secundaria radio pills. */
export function LevelRadio({ value, onChange, disabled }) {
  return (
    <div className="flex gap-2" role="radiogroup" aria-label="Nivel educativo">
      {EDU_LEVELS.map((level) => {
        const active = value === level
        return (
          <button key={level} type="button" role="radio" aria-checked={active} disabled={disabled} onClick={() => onChange(level)}
            className={cn('flex h-9 items-center gap-2 rounded-lg border px-4 text-sm font-semibold transition-colors disabled:opacity-60',
              active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-muted')}>
            <span className={cn('flex size-4 items-center justify-center rounded-full border-2', active ? 'border-white' : 'border-slate-400')}>
              {active && <span className="size-1.5 rounded-full bg-white" />}
            </span>
            {level}
          </button>
        )
      })}
    </div>
  )
}

/** Downloads the results template (optionally pre-filled with a section's students and their results). */
export async function downloadTemplate({ year, period, level, grade, section, modularCode }) {
  let students = []
  let results = {}
  if (grade && section) {
    const params = new URLSearchParams({ year, period, level, grade, section })
    const roster = await api(`/api/academic/roster?${params}`)
    if (roster.ok) {
      students = roster.students
      results = Object.fromEntries(roster.students.map((student) => [student.id, student.results]))
    }
  }
  const { default: ExcelJS } = await import('exceljs')
  const workbook = fillTemplate(new ExcelJS.Workbook(), { year, period, level, grade, section, modularCode, students, results })
  const buffer = await workbook.xlsx.writeBuffer()
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `resultados-${level.toLowerCase()}${grade ? `-${grade.replace('°', '')}` : ''}${section ? section : ''}-${year}-bim${period}.xlsx`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
  return students.length
}

/** Prints a table (title, subtitle, headers, rows) from a hidden frame, with the school header and level colors. */
export function printTable({ title, subtitle = '', headers, rows, note = '' }) {
  const escape = (text) => String(text ?? '').replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]))
  const cell = (value) => {
    const meta = LEVEL_META[value]
    return meta
      ? `<td class="c"><span style="background:${meta.color}22;border:1px solid ${meta.color};border-radius:4px;padding:1px 8px;font-weight:700">${value}</span></td>`
      : `<td${/^[\d.,%\s-]+$|^Sin datos$/.test(String(value)) ? ' class="c"' : ''}>${escape(value)}</td>`
  }
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${escape(title)}</title>
    <style>@page{size:landscape}body{font-family:system-ui,Segoe UI,Arial,sans-serif;margin:20px;color:#0f172a}h1{font-size:17px;margin:0 0 2px}p{margin:0 0 8px;color:#475569;font-size:11px}
    table{border-collapse:collapse;width:100%;font-size:11px}th,td{border:1px solid #cbd5e1;padding:4px 6px;text-align:left}th{background:#1e3a8a;color:#fff}.c{text-align:center}</style></head><body>
    <p>${escape(SCHOOL.name.toUpperCase())} · CIST · ${escape(new Intl.DateTimeFormat('es-PE', { dateStyle: 'long' }).format(new Date()))}</p><h1>${escape(title)}</h1><p>${escape(subtitle)}</p>
    <table><thead><tr>${headers.map((header) => `<th>${escape(header)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((row) => `<tr>${row.map(cell).join('')}</tr>`).join('')}</tbody></table>${note ? `<p style="margin-top:8px">${escape(note)}</p>` : ''}</body></html>`
  const frame = document.createElement('iframe')
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0'
  document.body.appendChild(frame)
  frame.contentDocument.open()
  frame.contentDocument.write(html)
  frame.contentDocument.close()
  frame.contentWindow.focus()
  setTimeout(() => { frame.contentWindow.print(); setTimeout(() => frame.remove(), 1000) }, 150)
}
