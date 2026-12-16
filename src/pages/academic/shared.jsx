import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import {
  ACHIEVEMENT_LEVELS, EDU_LEVELS, LEVEL_META, PERIODS, PERIOD_LABEL, areasOf, gradeOptionsFor, percentOf,
} from '../../lib/academic'
import { cn } from '@/lib/utils'
import { fillTemplate } from './excel'

export const ACADEMIC = { panel: '/admin/resultados', reports: '/admin/resultados/reportes' }

/** Year options: the current one, the years that already have results and the previous one. */
export function yearOptions(years = [], current = new Date().getFullYear()) {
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
  const [state, setState] = useState({ modularCodes: { Primaria: '', Secundaria: '' }, years: [], currentYear: new Date().getFullYear(), loaded: false })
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
          <span className="size-3 shrink-0 rounded-full" style={{ background: LEVEL_META[level].color }} />
          <span className="min-w-0 flex-1 truncate"><b>{level}</b> <span className="text-muted-foreground">({LEVEL_META[level].label})</span></span>
          <span className="tabular-nums font-semibold">{percentOf(counts[level], total).toFixed(1)}%</span>
          <span className="w-12 text-right tabular-nums text-muted-foreground">({counts[level]})</span>
        </li>
      ))}
    </ul>
  )
}

export const levelSegments = (counts) => ACHIEVEMENT_LEVELS.map((level) => ({ label: `${level} (${LEVEL_META[level].label})`, value: counts[level] || 0, color: LEVEL_META[level].color }))

/**
 * Grouped bar chart in percentages: one group per label (bimester or competency), one bar per level.
 * `groups`: [{ label, counts: { AD, A, B, C } }].
 */
export function LevelBars({ groups, height = 170 }) {
  const ticks = [100, 80, 60, 40, 20, 0]
  return (
    <div>
      <div className="flex gap-2" style={{ height }}>
        <div className="flex flex-col justify-between pb-5 text-right text-[10px] tabular-nums text-muted-foreground">
          {ticks.map((tick) => <span key={tick} className="leading-none">{tick}%</span>)}
        </div>
        <div className="relative flex flex-1 items-end justify-around gap-2 border-b border-l border-border pb-0">
          {ticks.slice(0, -1).map((tick) => (
            <span key={tick} className="pointer-events-none absolute inset-x-0 border-t border-dashed border-border/70" style={{ bottom: `${tick}%` }} />
          ))}
          {groups.map((group) => {
            const total = ACHIEVEMENT_LEVELS.reduce((sum, level) => sum + (group.counts[level] || 0), 0)
            return (
              <div key={group.label} className="relative z-10 flex h-full flex-1 items-end justify-center gap-[3px]">
                {ACHIEVEMENT_LEVELS.map((level) => {
                  const value = percentOf(group.counts[level] || 0, total)
                  return (
                    <span key={level} className="w-full max-w-4 rounded-t-sm transition-[height]" style={{ height: `${value}%`, background: LEVEL_META[level].color }}
                      title={`${group.label} · ${level}: ${value.toFixed(1)}% (${group.counts[level] || 0})`} />
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
      <div className="ml-9 flex justify-around gap-2 pt-1.5 text-xs font-medium text-foreground/80">
        {groups.map((group) => <span key={group.label} className="flex-1 text-center">{group.label}</span>)}
      </div>
      <div className="mt-2 flex flex-wrap justify-center gap-3 text-xs">
        {ACHIEVEMENT_LEVELS.map((level) => (
          <span key={level} className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: LEVEL_META[level].color }} />{level}</span>
        ))}
      </div>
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
