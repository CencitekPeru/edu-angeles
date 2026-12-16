import { PERIOD_LABEL, areaOf, areasOf, findArea, gradeLabel, normalizeLevel, plain } from '../../lib/academic.js'
import { SCHOOL } from '../../lib/school.js'

/** Text of an ExcelJS cell (plain values, rich text, formulas, hyperlinks). */
export function cellText(cell) {
  const value = cell?.value
  if (value == null) return ''
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (typeof value === 'object') return String(value.text ?? value.result ?? value.richText?.map((part) => part.text).join('') ?? '')
  return String(value)
}

const NAVY = 'FF1E3A8A'
const LEVEL_FILL = { AD: 'FF16A34A', A: 'FFBBF7D0', B: 'FFFEF08A', C: 'FFFECACA' }

/**
 * Workbook in the shape of the SIAGIE consolidated: one sheet per curricular area, a row per student
 * (N.°, DNI, Apellidos y nombres) and a column per competency (C1, C2…) with AD, A, B or C.
 * `students` (optional) pre-fills the rows; `results` ({ studentId: { area: { competency: level } } }) pre-fills the levels.
 */
export function fillTemplate(workbook, { year, period, level, grade, section, modularCode = '', students = [], results = {} }) {
  workbook.creator = `${SCHOOL.name} · CIST`
  const info = workbook.addWorksheet('Instrucciones')
  info.columns = [{ width: 110 }]
  ;[
    `${SCHOOL.name} — Plantilla de resultados por competencias (formato consolidado SIAGIE)`,
    `Año ${year} · ${PERIOD_LABEL[period] || ''} · ${level}${grade ? ` · ${gradeLabel(level, grade)}` : ''}${section ? ` · Sección ${section}` : ''}${modularCode ? ` · Código modular ${modularCode}` : ''}`,
    '',
    '1. Cada hoja corresponde a un área curricular; no cambies el nombre de las hojas.',
    '2. Completa una fila por estudiante. El DNI se usa para identificarlo; si falta, se usa el nombre completo.',
    '3. En las columnas C1, C2… escribe el nivel de logro: AD, A, B o C. Deja la celda vacía si aún no hay resultado.',
    '4. También puedes importar directamente el Excel consolidado descargado del SIAGIE: se reconocen las áreas y las columnas de competencias.',
  ].forEach((text, index) => {
    const row = info.addRow([text])
    if (index === 0) row.font = { bold: true, size: 13, color: { argb: NAVY } }
  })

  for (const area of areasOf(level)) {
    const sheet = workbook.addWorksheet(sheetName(area.name))
    const columns = 3 + area.competencies.length
    sheet.columns = [{ width: 6 }, { width: 12 }, { width: 38 }, ...area.competencies.map(() => ({ width: 9 }))]
    sheet.mergeCells(1, 1, 1, columns)
    sheet.getCell(1, 1).value = `${area.name.toUpperCase()} — ${PERIOD_LABEL[period] || ''} ${year}`
    sheet.getCell(1, 1).font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } }
    sheet.getCell(1, 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }
    sheet.mergeCells(2, 1, 2, columns)
    sheet.getCell(2, 1).value = `${level}${grade ? ` · ${gradeLabel(level, grade)}` : ''}${section ? ` · Sección ${section}` : ''}`
    // Row 3: what each competency is; row 4: the header that the import reads.
    sheet.getRow(3).values = ['', '', 'Competencia →', ...area.competencies]
    sheet.getRow(3).height = 60
    sheet.getRow(3).eachCell((cell) => { cell.alignment = { wrapText: true, vertical: 'top' }; cell.font = { size: 8, color: { argb: 'FF475569' } } })
    const header = sheet.getRow(4)
    header.values = ['N.°', 'DNI', 'Apellidos y nombres', ...area.competencies.map((_, index) => `C${index + 1}`)]
    header.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }
      cell.alignment = { horizontal: 'center', vertical: 'middle' }
    })
    students.forEach((student, index) => {
      const levels = area.competencies.map((_, competency) => results[student.id]?.[area.name]?.[competency + 1] || '')
      const row = sheet.addRow([index + 1, student.dni || '', student.fullName.replace(',', ''), ...levels])
      levels.forEach((value, offset) => {
        const cell = row.getCell(4 + offset)
        cell.alignment = { horizontal: 'center' }
        if (LEVEL_FILL[value]) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: LEVEL_FILL[value] } }
      })
    })
    const last = Math.max(5, 4 + students.length + (students.length ? 0 : 40))
    for (let rowNumber = 5; rowNumber <= last; rowNumber += 1) {
      for (let column = 4; column <= columns; column += 1) {
        sheet.getCell(rowNumber, column).dataValidation = { type: 'list', allowBlank: true, formulae: ['"AD,A,B,C"'], showErrorMessage: true, errorTitle: 'Nivel de logro', error: 'Escribe AD, A, B o C.' }
      }
    }
    sheet.views = [{ state: 'frozen', ySplit: 4, xSplit: 3 }]
  }
  return workbook
}

/** Excel sheet names: at most 31 characters and none of \ / ? * [ ] : */
export function sheetName(name) {
  const short = { 'Desarrollo Personal, Ciudadanía y Cívica': 'DPCC', 'Competencias transversales': 'Transversales' }
  return (short[name] || name).replace(/[\\/?*[\]:]/g, '-').slice(0, 31)
}

const isIdHeader = (text) => /^(n(ro|um)?\.? ?)?(dni|documento|doc|num(ero)? de documento|codigo( del)? estudiante|codigo)$/.test(text) || /\bdni\b|documento/.test(text)
const isNameHeader = (text) => /apellidos? y nombres?|nombres? y apellidos?|estudiante|alumno|apellidos?|nombres?/.test(text)

/**
 * Reads results from a workbook: our template or the consolidated Excel downloaded from SIAGIE.
 * For each sheet it looks for the header row (a DNI / code column and a name column), the curricular area
 * (sheet name, a title above the table, or the merged area header over each group of competency columns)
 * and the competency columns («C1», «Comp. 1» or the competency text). Returns
 * { entries: [{ dni, name, area, competency, level }], sheets: [{ name, area, students, competencies, values }], warnings }.
 */
export function readResults(workbook, level) {
  const entries = []
  const sheets = []
  const warnings = []
  for (const sheet of workbook.worksheets) {
    if (/instruc/i.test(sheet.name)) continue
    const parsed = readSheet(sheet, level)
    if (!parsed) continue
    if (parsed.warning) { warnings.push(parsed.warning); continue }
    entries.push(...parsed.entries)
    sheets.push(parsed.summary)
  }
  if (!sheets.length && !warnings.length) warnings.push('No se encontró ninguna hoja con columnas de DNI o estudiante y de competencias (C1, C2…).')
  return { entries, sheets, warnings }
}

function readSheet(sheet, level) {
  const maxRow = Math.min(sheet.rowCount, 40)
  let headerRow = 0
  const header = []
  for (let rowNumber = 1; rowNumber <= maxRow && !headerRow; rowNumber += 1) {
    const texts = []
    sheet.getRow(rowNumber).eachCell({ includeEmpty: false }, (cell, column) => { texts[column] = plain(cellText(cell)) })
    if (texts.some((text) => text && isIdHeader(text)) && texts.some((text) => text && isNameHeader(text))) {
      headerRow = rowNumber
      texts.forEach((text, column) => { header[column] = text })
    }
  }
  if (!headerRow) return null

  const idColumn = header.findIndex((text) => text && isIdHeader(text))
  const fullNameColumn = header.findIndex((text) => text && !isIdHeader(text) && /apellidos? y nombres?|nombres? y apellidos?|estudiante|alumno/.test(text))
  const lastNamesColumn = header.findIndex((text) => text && /^apellidos?( paterno y materno)?$/.test(text))
  const firstNamesColumn = header.findIndex((text) => text && /^nombres?$/.test(text))
  const firstDataColumn = Math.max(idColumn, fullNameColumn, lastNamesColumn, firstNamesColumn) + 1

  // Area of the whole sheet: its name, or a title above the table (left of the competency columns;
  // area names over the competency columns are group headers, read per column below).
  let sheetArea = findArea(level, sheet.name)
  for (let rowNumber = 1; rowNumber < headerRow && !sheetArea; rowNumber += 1) {
    sheet.getRow(rowNumber).eachCell((cell, column) => { if (!sheetArea && column < firstDataColumn) sheetArea = areaFromTitle(level, cellText(cell)) })
  }

  // Competency columns: each one with its area (merged header above, or the sheet's) and its number.
  const competencyColumns = []
  const counters = {}
  header.forEach((text, column) => {
    if (!text || column < firstDataColumn) return
    // One area for the whole sheet, or (SIAGIE consolidated with every area in one sheet) the merged area header over the column.
    let area = sheetArea
    const grouped = !area
    for (let rowNumber = headerRow - 1; rowNumber >= Math.max(1, headerRow - 3) && !area; rowNumber -= 1) {
      const above = cellText(sheet.getRow(rowNumber).getCell(column))
      if (above) area = findArea(level, above)
    }
    if (!area) return
    // Columns such as «Nivel de logro del área» or «Conclusión descriptiva» are not competencies.
    if (/^(nl|nivel|logro|calificativo|conclusion|observ|promedio|final|sexo|fecha|edad)/.test(text)) return
    const number = /^(c|comp|competencia)\s*(\d{1,2})$/.exec(text)?.[2] || /^(\d{1,2})$/.exec(text)?.[1]
    let competency = number ? Number(number) : 0
    if (!competency && text.length >= 12) {
      const index = area.competencies.findIndex((name) => plain(name).startsWith(text.slice(0, 25)) || text.startsWith(plain(name).slice(0, 25)))
      competency = index >= 0 ? index + 1 : 0
    }
    if (!competency && grouped) {
      // Unnamed column inside an area group: competencies in order.
      counters[area.name] = (counters[area.name] || 0) + 1
      competency = counters[area.name]
    }
    if (!competency || competency > area.competencies.length) return
    competencyColumns.push({ column, area: area.name, competency })
  })
  if (!competencyColumns.length) {
    return sheetArea || header.some((text) => /^c\d$/.test(text || ''))
      ? { warning: `Hoja «${sheet.name}»: no se reconocieron columnas de competencias${sheetArea ? '' : ' ni el área curricular'}.` }
      : null
  }

  const entries = []
  let students = 0
  let values = 0
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber <= headerRow) return
    const dni = idColumn > 0 ? cellText(row.getCell(idColumn)).replace(/\D/g, '') : ''
    const name = fullNameColumn > 0
      ? cellText(row.getCell(fullNameColumn)).replace(/,/g, ' ').replace(/\s+/g, ' ').trim()
      : [lastNamesColumn, firstNamesColumn].filter((column) => column > 0).map((column) => cellText(row.getCell(column)).trim()).join(' ')
    if (!dni && !name) return
    let found = false
    for (const { column, area, competency } of competencyColumns) {
      const achievement = normalizeLevel(cellText(row.getCell(column)))
      if (!achievement) continue
      entries.push({ dni: dni.length === 8 ? dni : '', name, area, competency, level: achievement })
      values += 1
      found = true
    }
    if (found) students += 1
  })
  const areas = [...new Set(competencyColumns.map((item) => item.area))]
  return {
    entries,
    summary: { name: sheet.name, area: areas.join(', '), students, competencies: competencyColumns.length, values },
  }
}

function areaFromTitle(level, text) {
  const value = plain(text)
  if (!value || value.length > 120) return null
  // Titles such as «ÁREA: MATEMÁTICA» or «Consolidado – Comunicación».
  const area = findArea(level, value.replace(/^area\s*/, ''))
  return area && areaOf(level, area.name) ? area : null
}
