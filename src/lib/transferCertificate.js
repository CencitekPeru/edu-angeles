import { SCHOOL } from './school'
import schoolLogo from '../assets/logo-colegio.jpg'

/**
 * «Constancia de traslado de bienes» (PDF, A4 vertical) of a completed transfer: transfer data, responsible
 * people, the items with their patrimonial codes, the conformity of reception and the signatures.
 */

const TYPE_LABEL = { interno: 'Traslado interno', sedes: 'Traslado entre sedes' }
const dmy = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—')
const dateTime = (value) => (value ? `${dmy(value)} ${value.slice(11, 16)}` : '—')
const placeText = (sede, place) => [sede, place].filter(Boolean).join(' · ') || '—'
const NAVY = [11, 23, 48]
const GREY = [71, 85, 105]

function loadImage(src) {
  return new Promise((resolve) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => resolve(null)
    image.src = src
  })
}

async function buildCertificate(item) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const width = doc.internal.pageSize.getWidth()
  const height = doc.internal.pageSize.getHeight()
  const margin = 15

  // Header
  const logo = await loadImage(schoolLogo)
  if (logo) doc.addImage(logo, 'JPEG', margin, 11, 16, 16)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.setTextColor(...NAVY)
  doc.text(SCHOOL.name.toUpperCase(), margin + 20, 17)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(...GREY)
  doc.text('Gestión Tecnológica · Traslados y movimientos de bienes', margin + 20, 22.5)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(...NAVY)
  doc.text(`N.° ${item.code}`, width - margin, 17, { align: 'right' })
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(...GREY)
  doc.text(`Emitida: ${new Intl.DateTimeFormat('es-PE').format(new Date())}`, width - margin, 22.5, { align: 'right' })
  doc.setDrawColor(...NAVY)
  doc.setLineWidth(0.6)
  doc.line(margin, 30, width - margin, 30)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(15)
  doc.setTextColor(...NAVY)
  doc.text('CONSTANCIA DE TRASLADO DE BIENES', width / 2, 40, { align: 'center' })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9.5)
  doc.setTextColor(...GREY)
  doc.text('Se deja constancia de que los bienes detallados fueron trasladados y recepcionados en el destino indicado,', width / 2, 46, { align: 'center' })
  doc.text('y que su ubicación fue actualizada en el inventario institucional.', width / 2, 50.5, { align: 'center' })

  const section = (title, y) => {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10)
    doc.setTextColor(...NAVY)
    doc.text(title, margin, y)
    return y + 2
  }
  const keyValues = (rows, startY) => {
    autoTable(doc, {
      startY,
      margin: { left: margin, right: margin },
      body: rows,
      theme: 'grid',
      styles: { fontSize: 8.5, cellPadding: 1.8, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
      columnStyles: { 0: { cellWidth: 42, fontStyle: 'bold', fillColor: [241, 245, 249] }, 2: { cellWidth: 42, fontStyle: 'bold', fillColor: [241, 245, 249] } },
    })
    return doc.lastAutoTable.finalY
  }

  // 1. Transfer
  let y = section('1. Datos del traslado', 60)
  y = keyValues([
    ['Tipo de traslado', TYPE_LABEL[item.type] || item.type, 'Estado', 'Completado'],
    ['Origen', placeText(item.originSede, item.originPlace), 'Destino', placeText(item.destSede, item.destPlace)],
    ['Fecha del traslado', dmy(item.date), 'Fecha de recepción', dateTime(item.completedAt)],
    [{ content: 'Motivo', styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } }, { content: item.reason || '—', colSpan: 3 }],
    ...(item.notes ? [[{ content: 'Observaciones', styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } }, { content: item.notes, colSpan: 3 }]] : []),
  ], y)

  // 2. Responsible people
  y = section('2. Responsables', y + 8)
  y = keyValues([
    ['Registrado por', item.createdBy || '—', 'Fecha de registro', dateTime(item.createdAt)],
    ['Aprobado por', item.approvedBy || '—', 'Fecha de aprobación', dateTime(item.approvedAt)],
    ['Responsable del traslado', item.responsible || '—', 'Recepción registrada por', item.completedBy || '—'],
    ['Recibido por', item.receivedName || '—', 'Cargo', item.receivedRole || '—'],
  ], y)

  // 3. Items
  y = section(`3. Bienes trasladados (${item.items.reduce((total, entry) => total + entry.quantity, 0)})`, y + 8)
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['N.°', 'Código patrimonial', 'Código interno', 'Denominación', 'Tipo', 'Cant.']],
    body: item.items.map((entry, index) => [String(index + 1).padStart(2, '0'), entry.patrimonial || '—', entry.kind === 'equipo' ? entry.code : '—', entry.name, entry.type || '—', entry.quantity]),
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: 255, fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 1.8, textColor: [30, 41, 59], lineColor: [203, 213, 225] },
    columnStyles: { 0: { cellWidth: 10, halign: 'center' }, 1: { cellWidth: 34 }, 2: { cellWidth: 24 }, 5: { cellWidth: 12, halign: 'center' } },
  })
  y = doc.lastAutoTable.finalY

  // 4. Conformity
  if (y > height - 80) { doc.addPage(); y = 20 }
  y = section('4. Conformidad de recepción', y + 8)
  y = keyValues([
    ['Conformidad', item.conformity || 'Conforme', 'Recepcionado el', dateTime(item.completedAt)],
    [{ content: 'Observaciones de la recepción', styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } }, { content: item.receptionNote || 'Sin observaciones.', colSpan: 3 }],
  ], y)

  // Signatures
  if (y > height - 50) { doc.addPage(); y = 20 }
  const signY = Math.max(y + 32, height - 45)
  const slots = [['Entregado por', item.responsible || item.createdBy], ['Recibido por', item.receivedName], ['V.° B.° Dirección', '']]
  const slotWidth = (width - margin * 2) / slots.length
  doc.setDrawColor(100, 116, 139)
  doc.setLineWidth(0.3)
  slots.forEach(([label, name], index) => {
    const x = margin + slotWidth * index
    doc.line(x + 6, signY, x + slotWidth - 6, signY)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.5)
    doc.setTextColor(30, 41, 59)
    doc.text(label, x + slotWidth / 2, signY + 5, { align: 'center' })
    if (name) {
      doc.setFont('helvetica', 'normal')
      doc.setTextColor(...GREY)
      doc.text(doc.splitTextToSize(name, slotWidth - 12)[0], x + slotWidth / 2, signY + 9.5, { align: 'center' })
    }
  })

  // Footer on every page
  const pages = doc.getNumberOfPages()
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(148, 163, 184)
    doc.text(`${SCHOOL.name} · Constancia de traslado ${item.code}`, margin, height - 8)
    doc.text(`Página ${page} de ${pages}`, width - margin, height - 8, { align: 'right' })
  }
  return doc
}

/** Downloads the certificate as «constancia-TR-2026-001.pdf». */
export async function downloadCertificate(item) {
  const doc = await buildCertificate(item)
  doc.save(`constancia-${item.code}.pdf`)
}

/** Opens the certificate in a new tab with the print dialog. */
export async function printCertificate(item) {
  const tab = window.open('', '_blank')
  const doc = await buildCertificate(item)
  doc.autoPrint()
  const url = doc.output('bloburl')
  if (tab) tab.location.href = url
  else window.open(url, '_blank')
}
