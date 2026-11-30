/** Options of the «Gestión documental» module, shared by the API and the pages. */

export const DOC_KINDS = ['instrumento', 'externo', 'administrativo']

/* 1. Instrumentos de gestión */
export const INSTRUMENT_TYPES = ['PEI', 'PCI', 'PAT', 'RI']
export const INSTRUMENT_NAMES = {
  PEI: 'Proyecto Educativo Institucional',
  PCI: 'Proyecto Curricular Institucional',
  PAT: 'Plan Anual de Trabajo',
  RI: 'Reglamento Interno',
}
export const INSTRUMENT_STATUS = ['Vigente', 'En elaboración', 'En actualización', 'No vigente']
export const APPROVAL_TYPES = ['Resolución Directoral', 'Acta de aprobación', 'Otro documento']

/* 2. Organización institucional */
export const ORG_STATUS = ['Activo', 'Inactivo']
export const ORG_SCOPES = ['Toda la institución', 'Primaria', 'Secundaria']
export const MEMBER_POSITIONS = ['Presidente', 'Coordinador', 'Secretario', 'Tesorero', 'Vocal', 'Miembro']
export const MEMBER_CONDITIONS = ['Titular', 'Suplente']
export const MEMBER_LEVELS = ['Secundaria', 'Primaria', 'Ambos niveles']
export const CONFORMATION_TYPES = ['Resolución directoral', 'Acta de conformación', 'Documento de designación']

/* 3. Documentos de entidades externas */
export const ENTITIES = ['UGEL', 'DRE', 'MINEDU', 'Municipalidad', 'Otras entidades']
export const EXTERNAL_DOC_TYPES = ['Oficio', 'Oficio múltiple', 'Resolución Ministerial', 'Resolución Directoral', 'Memorándum', 'Informe', 'Circular', 'Invitación', 'Otro']
export const EXTERNAL_DOC_STATUS = ['Recibido', 'En seguimiento', 'Atendido', 'Archivado']

/* 4. Documentos administrativos */
export const ADMIN_DOC_TYPES = ['Informe', 'Oficio', 'Memorándum', 'Plan', 'Solicitud', 'Acta', 'Constancia', 'Otro']
export const ADMIN_DOC_STATUS = ['En trámite', 'Atendido', 'Archivado', 'Anulado']

/** Areas of the school, used as owner of administrative documents and as related area of instruments. */
export const AREAS = ['Dirección', 'Subdirección', 'Coordinación CIST', 'Coordinación Académica', 'Coordinación de TOE', 'Secretaría', 'Administración', 'Psicología', 'Biblioteca', 'Otra área']

/* 5. Mesa de Partes: physical documents received at the school, sent to Dirección and derived to an area. */
/** Usual document types, offered as suggestions: Mesa de Partes can register any other type. */
export const MP_DOC_TYPES = ['Solicitud', 'Oficio', 'Informe', 'Carta', 'Memorándum', 'Resolución', 'Reclamo', 'Constancia', 'Expediente', 'Otro']
export const MP_SENDER_TYPES = ['Persona natural', 'Padre de familia', 'Docente', 'Personal administrativo', 'Entidad pública', 'Entidad privada']
/**
 * Route of an expediente: Registrado (Mesa de Partes) → Remitido a Dirección → En revisión (Dirección)
 * → En trámite (derivado a un área) → Atendido, or Archivado at any point after Dirección receives it.
 */
export const MP_STATUS = ['Registrado', 'Remitido a Dirección', 'En revisión', 'En trámite', 'En seguimiento', 'Atendido', 'Archivado']
/** Statuses Dirección can move an expediente to, once it has been sent there. */
export const MP_DIRECTION_STATUS = ['En revisión', 'En trámite', 'En seguimiento', 'Atendido', 'Archivado']

/** Where an expediente comes from: received at Mesa de Partes, or issued by Dirección. */
export const MP_ORIGINS = { mesa: 'Mesa de Partes', direccion: 'Dirección' }
/** Names Dirección uses for the statuses in «Expedientes documentales». */
export const MP_DIRECTION_LABEL = { 'Remitido a Dirección': 'Por revisar', 'En trámite': 'En atención' }
/** Progress shown for each status when no attention has been recorded yet. */
export const MP_STATUS_PROGRESS = { Registrado: 0, 'Remitido a Dirección': 10, 'En revisión': 20, 'En trámite': 30, 'En seguimiento': 50, Atendido: 100, Archivado: 100 }

/* Mallas curriculares: one PDF per level, grade and section and school year, with its version history. */
export const CURRICULUM_LEVELS = ['Primaria', 'Secundaria']
export const CURRICULUM_GRADES = { Primaria: ['1°', '2°', '3°', '4°', '5°', '6°'], Secundaria: ['1°', '2°', '3°', '4°', '5°'] }
export const CURRICULUM_SECTIONS = ['A', 'B', 'C', 'D', 'E', 'Única']
export const CURRICULUM_STATUS = ['Activo', 'Inactivo']
/** «Malla Curricular – 1.° A (Primaria)». */
export const mallaTitle = ({ level, grade, section }) => `Malla Curricular – ${String(grade).replace('°', '.°')} ${section} (${level})`
