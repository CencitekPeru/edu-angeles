/**
 * Resultados académicos por competencias (Currículo Nacional de la Educación Básica).
 * Shared by the API and the pages: areas, competencies, achievement levels and how an area level is worked out.
 *
 * Flow of the module (see the module notes):
 *  1. Teachers register the grades in the official SIAGIE.
 *  2. Dirección reviews them and downloads the institutional consolidated Excel.
 *  3. Dirección / CIST uploads that Excel here (bulk import), or corrects a student by hand (manual record).
 *  4. Results are stored per student, area, competency, section and bimester.
 *  5. Dirección and CIST query statistics, charts, a heat map and downloadable reports.
 */

export const ACHIEVEMENT_LEVELS = ['AD', 'A', 'B', 'C']

export const LEVEL_META = {
  AD: { label: 'Logro destacado', color: '#16a34a', chip: 'bg-[#16a34a] text-white border-[#15803d]', soft: 'bg-[#dcfce7] text-[#166534] border-[#bbf7d0] dark:bg-emerald-500/15 dark:text-emerald-200 dark:border-emerald-500/30', head: 'bg-[#bbf7d0] text-[#14532d]' },
  A: { label: 'Logro esperado', color: '#2563eb', chip: 'bg-[#22c55e] text-white border-[#16a34a]', soft: 'bg-[#dcfce7] text-[#166534] border-[#bbf7d0] dark:bg-emerald-500/15 dark:text-emerald-200 dark:border-emerald-500/30', head: 'bg-[#bfdbfe] text-[#1e3a8a]' },
  B: { label: 'En proceso', color: '#eab308', chip: 'bg-[#facc15] text-[#422006] border-[#eab308]', soft: 'bg-[#fef9c3] text-[#854d0e] border-[#fde68a] dark:bg-amber-500/15 dark:text-amber-200 dark:border-amber-500/30', head: 'bg-[#fef08a] text-[#713f12]' },
  C: { label: 'En inicio', color: '#ef4444', chip: 'bg-[#ef4444] text-white border-[#dc2626]', soft: 'bg-[#fee2e2] text-[#991b1b] border-[#fecaca] dark:bg-red-500/15 dark:text-red-200 dark:border-red-500/30', head: 'bg-[#fecaca] text-[#7f1d1d]' },
}

export const PERIODS = [1, 2, 3, 4]
export const PERIOD_LABEL = { 1: 'I Bimestre', 2: 'II Bimestre', 3: 'III Bimestre', 4: 'IV Bimestre' }
export const PERIOD_SHORT = { 1: 'I Bim.', 2: 'II Bim.', 3: 'III Bim.', 4: 'IV Bim.' }

export const EDU_LEVELS = ['Primaria', 'Secundaria']
export const GRADES_OF = { Primaria: ['1°', '2°', '3°', '4°', '5°', '6°'], Secundaria: ['1°', '2°', '3°', '4°', '5°'] }

const COMMUNICATION = [
  'Se comunica oralmente en su lengua materna.',
  'Lee diversos tipos de textos escritos en su lengua materna.',
  'Escribe diversos tipos de textos en su lengua materna.',
]
const MATH = [
  'Resuelve problemas de cantidad.',
  'Resuelve problemas de regularidad, equivalencia y cambio.',
  'Resuelve problemas de forma, movimiento y localización.',
  'Resuelve problemas de gestión de datos e incertidumbre.',
]
const SCIENCE = [
  'Indaga mediante métodos científicos para construir sus conocimientos.',
  'Explica el mundo físico basándose en conocimientos sobre los seres vivos, materia y energía, biodiversidad, Tierra y universo.',
  'Diseña y construye soluciones tecnológicas para resolver problemas de su entorno.',
]
const PE = [
  'Se desenvuelve de manera autónoma a través de su motricidad.',
  'Asume una vida saludable.',
  'Interactúa a través de sus habilidades sociomotrices.',
]
const ART = [
  'Aprecia de manera crítica manifestaciones artístico-culturales.',
  'Crea proyectos desde los lenguajes artísticos.',
]
const ENGLISH = [
  'Se comunica oralmente en inglés como lengua extranjera.',
  'Lee diversos tipos de textos escritos en inglés como lengua extranjera.',
  'Escribe diversos tipos de textos en inglés como lengua extranjera.',
]
const RELIGION = [
  'Construye su identidad como persona humana, amada por Dios, digna, libre y trascendente.',
  'Asume la experiencia del encuentro personal y comunitario con Dios en su proyecto de vida.',
]
const TRANSVERSAL = [
  'Se desenvuelve en entornos virtuales generados por las TIC.',
  'Gestiona su aprendizaje de manera autónoma.',
]

/** Curricular areas of each level with their competencies (C1, C2… in this order). */
export const AREAS = {
  Primaria: [
    { name: 'Matemática', competencies: MATH },
    { name: 'Comunicación', competencies: COMMUNICATION },
    { name: 'Personal Social', competencies: [
      'Construye su identidad.',
      'Convive y participa democráticamente en la búsqueda del bien común.',
      'Construye interpretaciones históricas.',
      'Gestiona responsablemente el espacio y el ambiente.',
      'Gestiona responsablemente los recursos económicos.',
    ] },
    { name: 'Ciencia y Tecnología', competencies: SCIENCE },
    { name: 'Arte y Cultura', competencies: ART },
    { name: 'Educación Física', competencies: PE },
    { name: 'Inglés', competencies: ENGLISH },
    { name: 'Educación Religiosa', competencies: RELIGION },
    { name: 'Competencias transversales', competencies: TRANSVERSAL },
  ],
  Secundaria: [
    { name: 'Matemática', competencies: MATH },
    { name: 'Comunicación', competencies: COMMUNICATION },
    { name: 'Inglés', competencies: ENGLISH },
    { name: 'Ciencias Sociales', competencies: [
      'Construye interpretaciones históricas.',
      'Gestiona responsablemente el espacio y el ambiente.',
      'Gestiona responsablemente los recursos económicos.',
    ] },
    { name: 'Desarrollo Personal, Ciudadanía y Cívica', competencies: [
      'Construye su identidad.',
      'Convive y participa democráticamente en la búsqueda del bien común.',
    ] },
    { name: 'Ciencia y Tecnología', competencies: SCIENCE },
    { name: 'Educación para el Trabajo', competencies: ['Gestiona proyectos de emprendimiento económico o social.'] },
    { name: 'Arte y Cultura', competencies: ART },
    { name: 'Educación Física', competencies: PE },
    { name: 'Educación Religiosa', competencies: RELIGION },
    { name: 'Competencias transversales', competencies: TRANSVERSAL },
  ],
}

export const areasOf = (level) => AREAS[level] || []
export const areaOf = (level, name) => areasOf(level).find((area) => area.name === name) || null
/** Every area name of both levels, without repeats, in menu order. */
export const ALL_AREA_NAMES = [...new Set([...AREAS.Secundaria, ...AREAS.Primaria].map((area) => area.name))]

/** Text without accents, in lower case and with single spaces (to compare names coming from Excel). */
export const plain = (text) => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Area of a level from a free text (a sheet name, a title in the file…), or null. Accepts usual abbreviations. */
export function findArea(level, text) {
  const value = plain(text)
  if (!value) return null
  const aliases = {
    'Matemática': ['matematica', 'mat'],
    'Comunicación': ['comunicacion', 'com'],
    'Inglés': ['ingles', 'ingles como lengua extranjera', 'ing'],
    'Personal Social': ['personal social', 'ps'],
    'Ciencias Sociales': ['ciencias sociales', 'cc ss', 'ccss', 'cs'],
    'Desarrollo Personal, Ciudadanía y Cívica': ['desarrollo personal ciudadania y civica', 'dpcc'],
    'Ciencia y Tecnología': ['ciencia y tecnologia', 'cyt', 'ct', 'ciencia tecnologia'],
    'Educación para el Trabajo': ['educacion para el trabajo', 'ept'],
    'Arte y Cultura': ['arte y cultura', 'arte', 'ayc'],
    'Educación Física': ['educacion fisica', 'ef', 'edufis'],
    'Educación Religiosa': ['educacion religiosa', 'religion', 'er'],
    'Competencias transversales': ['competencias transversales', 'transversales', 'tic'],
  }
  const areas = areasOf(level)
  // Exact name or alias first, then a name contained in the text (longest first, so «Ciencias Sociales» wins over «Ciencia…»).
  for (const area of areas) if ((aliases[area.name] || [plain(area.name)]).includes(value)) return area
  const byLength = [...areas].sort((a, b) => plain(b.name).length - plain(a.name).length)
  for (const area of byLength) if (value.includes(plain(area.name))) return area
  for (const area of byLength) if ((aliases[area.name] || []).some((alias) => alias.length > 3 && value.includes(alias))) return area
  return null
}

/** «AD», «a», « b »… → the level; anything else → null. */
export function normalizeLevel(value) {
  const text = String(value ?? '').trim().toUpperCase()
  return ACHIEVEMENT_LEVELS.includes(text) ? text : null
}

const SCORE = { AD: 4, A: 3, B: 2, C: 1 }
const FROM_SCORE = { 4: 'AD', 3: 'A', 2: 'B', 1: 'C' }

/**
 * Level of a set of competency results (the area level of a student, or a student's overall level):
 * the average of AD = 4, A = 3, B = 2, C = 1, rounded to the nearest level (a tie of .5 goes up).
 * Returns null when there are no results.
 */
export function combinedLevel(levels) {
  const valid = levels.filter((level) => SCORE[level])
  if (!valid.length) return null
  const average = valid.reduce((sum, level) => sum + SCORE[level], 0) / valid.length
  return FROM_SCORE[Math.min(4, Math.max(1, Math.floor(average + 0.5)))]
}

/** Grade options that combine level and grade: «1.° Secundaria» → value 'Secundaria|1°'. */
export const gradeKey = (level, grade) => `${level}|${grade}`
export function splitGradeKey(value) {
  const [level, grade] = String(value || '').split('|')
  return EDU_LEVELS.includes(level) && (GRADES_OF[level] || []).includes(grade) ? { level, grade } : { level: EDU_LEVELS.includes(level) ? level : '', grade: '' }
}
export const gradeLabel = (level, grade) => `${String(grade).replace('°', '.°')} ${level}`
export const gradeOptionsFor = (level) => (level ? [level] : EDU_LEVELS).flatMap((item) => GRADES_OF[item].map((grade) => ({ value: gradeKey(item, grade), label: gradeLabel(item, grade) })))

export const emptyCounts = () => ({ AD: 0, A: 0, B: 0, C: 0 })
export const percentOf = (part, total) => (total ? (part / total) * 100 : 0)
