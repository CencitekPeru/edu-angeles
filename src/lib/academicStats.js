import { ACHIEVEMENT_LEVELS, PERIODS, PERIOD_SHORT, areaOf, areasOf, combinedLevel, emptyCounts, percentOf } from './academic.js'

/**
 * Statistics of the unified «Resultados de Aprendizaje» page, worked out from the rows of /api/academic/data:
 * `data.results` = [[studentId, period, area, competency, level], …]. Every tab uses these functions,
 * so the numbers of the charts, the tables and the exports always agree.
 *
 * Two units are used, and each table says which one:
 *  - results  (one per student, competency and bimester): «Consolidado por Competencias», «Comparativo por Áreas».
 *  - students (one area level per student, from the average of their competencies): distribution of an area,
 *    «Resumen del área», «Planilla» and «Evolución Bimestral».
 */

const AREA_SHORT = {
  'Matemática': 'Mat.', 'Comunicación': 'Com.', 'Inglés': 'Ing.', 'Ciencias Sociales': 'CCSS', 'Personal Social': 'PS',
  'Desarrollo Personal, Ciudadanía y Cívica': 'DPCC', 'Ciencia y Tecnología': 'CyT', 'Educación para el Trabajo': 'EPT',
  'Arte y Cultura': 'Arte', 'Educación Física': 'E.F.', 'Educación Religiosa': 'Rel.', 'Competencias transversales': 'Transv.',
}
export const areaShort = (name) => AREA_SHORT[name] || name

const tally = (levels) => levels.reduce((counts, level) => { if (level) counts[level] += 1; return counts }, emptyCounts())
export const totalOf = (counts) => ACHIEVEMENT_LEVELS.reduce((sum, level) => sum + (counts[level] || 0), 0)
export const shares = (counts) => {
  const total = totalOf(counts)
  return Object.fromEntries(ACHIEVEMENT_LEVELS.map((level) => [level, percentOf(counts[level], total)]))
}
export const pct = (value) => (value == null ? 'Sin datos' : `${value.toFixed(1)}%`)

/** Rows of the selected bimester (all of them when `period` is empty). */
export function scoped(data, period) {
  const rows = data?.results || []
  return period ? rows.filter((row) => row[1] === Number(period)) : rows
}

/** Competencies in view: the area's, or every competency of the level. */
export function competencyList(level, area) {
  const areas = area ? [areaOf(level, area)].filter(Boolean) : areasOf(level)
  return areas.flatMap((item) => item.competencies.map((name, index) => ({ area: item.name, competency: index + 1, name })))
}

/** { studentId → { area → [levels] } } of a set of rows (all bimesters of the rows together). */
function groupByStudentArea(rows) {
  const map = new Map()
  for (const [studentId, , area, , level] of rows) {
    if (!map.has(studentId)) map.set(studentId, {})
    const areas = map.get(studentId)
    ;(areas[area] ||= []).push(level)
  }
  return map
}

/** Area level of every student and area in the rows: [{ studentId, area, level }]. */
export function studentAreaLevels(rows) {
  const list = []
  for (const [studentId, areas] of groupByStudentArea(rows)) {
    for (const [area, levels] of Object.entries(areas)) list.push({ studentId, area, level: combinedLevel(levels) })
  }
  return list
}

/**
 * Distribution for the donut and «Resumen del área». With one area: students by their area level.
 * With every area: all the results (students × competencies × bimesters) by level.
 */
export function distribution(rows, area) {
  if (area) {
    const counts = tally(studentAreaLevels(rows).filter((item) => item.area === area).map((item) => item.level))
    return { counts, total: totalOf(counts), unit: 'estudiantes' }
  }
  const counts = tally(rows.map((row) => row[4]))
  return { counts, total: totalOf(counts), unit: 'resultados' }
}

/** Results of each competency: [{ area, competency, name, counts, total }]. */
export function perCompetency(rows, level, area) {
  const index = new Map(competencyList(level, area).map((item) => [`${item.area}|${item.competency}`, { ...item, counts: emptyCounts() }]))
  for (const [, , rowArea, competency, achievement] of rows) {
    const entry = index.get(`${rowArea}|${competency}`)
    if (entry) entry.counts[achievement] += 1
  }
  return [...index.values()].map((item) => ({ ...item, total: totalOf(item.counts) }))
}

/** Results of each area: [{ area, counts, total, achieved }], `achieved` = % at A or AD. */
export function perArea(rows, level) {
  return areasOf(level).map((item) => {
    const counts = tally(rows.filter((row) => row[2] === item.name).map((row) => row[4]))
    const total = totalOf(counts)
    return { area: item.name, counts, total, achieved: total ? percentOf(counts.A + counts.AD, total) : null }
  })
}

/**
 * «Planilla de Resultados»: one row per student. Columns depend on the selection:
 *  - one area and one bimester: each competency (C1, C2…) and the area level;
 *  - one area, every bimester: the area level of each bimester and of the year;
 *  - every area: the level of each area and the general level.
 */
export function planilla(data, { level, area, period }) {
  const rows = scoped(data, period)
  const byStudent = new Map()
  for (const row of rows) {
    if (!byStudent.has(row[0])) byStudent.set(row[0], [])
    byStudent.get(row[0]).push(row)
  }
  let columns
  let valuesOf
  if (area && period) {
    const definition = areaOf(level, area)
    columns = definition.competencies.map((name, index) => ({ key: `C${index + 1}`, label: `C${index + 1}`, title: name }))
    valuesOf = (list) => definition.competencies.map((_, index) => list.find((row) => row[2] === area && row[3] === index + 1)?.[4] || null)
  } else if (area) {
    columns = PERIODS.map((item) => ({ key: `P${item}`, label: PERIOD_SHORT[item], title: `Nivel del área en el ${PERIOD_SHORT[item]}` }))
    valuesOf = (list) => PERIODS.map((item) => combinedLevel(list.filter((row) => row[1] === item && row[2] === area).map((row) => row[4])))
  } else {
    columns = areasOf(level).map((item) => ({ key: item.name, label: areaShort(item.name), title: item.name }))
    valuesOf = (list) => areasOf(level).map((item) => combinedLevel(list.filter((row) => row[2] === item.name).map((row) => row[4])))
  }
  const finalLabel = area ? (period ? 'Nivel de logro del área' : 'Nivel del área (año)') : 'Nivel de logro general'
  const students = (data?.students || []).map((student) => {
    const list = byStudent.get(student.id) || []
    return { student, values: valuesOf(list), final: combinedLevel(list.filter((row) => !area || row[2] === area).map((row) => row[4])) }
  })
  return { columns, finalLabel, rows: students }
}

/**
 * «Evolución Bimestral»: each bimester on its own (never mixed), as the share of students at each level
 * (one area level per student and area). A bimester without results is `null`, shown as «Sin datos».
 */
export function evolution(data, level, area) {
  const rows = data?.results || []
  const areas = area ? [areaOf(level, area)].filter(Boolean) : areasOf(level)
  const byPeriod = Object.fromEntries(PERIODS.map((item) => [item, studentAreaLevels(rows.filter((row) => row[1] === item))]))
  const share = (levels) => (levels.length ? shares(tally(levels)) : null)
  return {
    periods: PERIODS.map((item) => ({ period: item, label: PERIOD_SHORT[item], values: share(byPeriod[item].map((entry) => entry.level)), students: new Set(byPeriod[item].map((entry) => entry.studentId)).size })),
    areas: areas.map((item) => ({
      area: item.name,
      periods: PERIODS.map((period) => share(byPeriod[period].filter((entry) => entry.area === item.name).map((entry) => entry.level))),
    })),
  }
}

/** Students with at least one result in the rows. */
export const evaluatedStudents = (rows) => new Set(rows.map((row) => row[0])).size
