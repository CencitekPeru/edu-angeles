import { useEffect, useState } from 'react'
import { BookMarked, Clock, Download, Eye, GraduationCap } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { api } from '../lib/api'
import { mallaTitle } from '../lib/documents'
import { Button } from '@/components/ui/button'
import { PageHeader, Panel } from './campus/kit'
import { fileSize, useFileActions } from './documents/shared'
import { LevelTag, PdfIcon } from './documents/Mallas'

const fileUrl = (malla) => `/api/my-mallas/${malla.id}/file`

/** The teacher's curriculum documents: one per assignment (level, grade, section). View and download only. */
export default function MyMallas() {
  const { toast } = useApp()
  const files = useFileActions()
  const [data, setData] = useState(null)

  useEffect(() => {
    let active = true
    api('/api/my-mallas').then((result) => {
      if (!active) return
      if (result.ok) setData(result)
      else { setData({ assignments: [] }); toast(result.error || 'No se pudieron cargar tus mallas curriculares.', 'bad') }
    })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const assignments = data?.assignments || []
  const ready = assignments.filter((item) => item.malla).length

  return (
    <div className="space-y-4">
      <PageHeader icon={BookMarked} title="Mis mallas curriculares"
        description={`Documentos de los grados y secciones que tienes asignados${data?.year ? ` en ${data.year}` : ''}. Se actualizan solos cuando Dirección cambia tus asignaciones o publica una nueva versión.`} />

      <Panel title={`Mis asignaciones (${assignments.length})`} icon={GraduationCap}
        action={assignments.length > 0 && <span className="text-xs text-muted-foreground">{ready} de {assignments.length} con malla registrada</span>}>
        {data === null && <p className="text-sm text-muted-foreground">Cargando…</p>}
        {data && !assignments.length && (
          <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            Aún no tienes grados ni secciones asignados. Dirección los registra en tu ficha de docente.
          </p>
        )}
        <ul className="grid gap-3 md:grid-cols-2">
          {assignments.map((item) => (
            <li key={item.id} className="flex flex-col gap-3 rounded-lg border border-border p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-semibold"><LevelTag level={item.level} /> {item.grade} grado · Sección {item.section}</span>
                {item.malla && <span className="rounded-md border border-border bg-slate-50 px-2 py-0.5 text-xs font-semibold tabular-nums dark:bg-muted">v{item.malla.version}.0</span>}
              </div>
              {item.malla ? (
                <>
                  <div className="flex items-center gap-2.5">
                    <PdfIcon />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{item.malla.title}</p>
                      <p className="text-xs text-muted-foreground">{item.malla.file.name} · {fileSize(item.malla.file.size)} · actualizado el {item.malla.updatedAt.slice(0, 10).split('-').reverse().join('/')}</p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => files.view(fileUrl(item.malla))}><Eye /> Ver</Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => files.save(fileUrl(item.malla), item.malla.file.name)}><Download /> Descargar</Button>
                  </div>
                </>
              ) : (
                <div className="flex items-center gap-2.5 rounded-md border border-[#ead9b8] bg-[#fbf6ec] px-3 py-2 text-sm text-[#8a5a12] dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                  <Clock className="size-4 shrink-0" />
                  <span><strong>Documento pendiente de registro.</strong> <span className="text-xs">({mallaTitle(item)})</span></span>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  )
}
