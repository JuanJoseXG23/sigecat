import { FileUp, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Alert, ErrorAlert } from '@/components/ui/feedback'
import { Field } from '@/components/ui/field'
import { useToast } from '@/components/ui/toast-context'
import { useRequestAnalysis } from '@/hooks/use-assistant'
import { getPdfError } from '@/services/assistant.service'
import type { Expedient } from '@/types/expedient'

interface AnalyzeDialogProps {
  expedient: Expedient
  onClose: () => void
  onAnalyzed: (analysisId: string) => void
}

const sizeLabel = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`

/** Pide el PDF de la petición y lo envía a analizar; no se guarda en ningún lado. */
export function AnalyzeDialog({ expedient, onClose, onAnalyzed }: AnalyzeDialogProps) {
  const toast = useToast()
  const [file, setFile] = useState<File | null>(null)
  const analyze = useRequestAnalysis(expedient.id)
  const fileError = file ? getPdfError(file) : null

  const submit = () => {
    if (!file || fileError || analyze.isPending) return
    analyze.mutate(file, {
      onSuccess: (analysisId) => {
        toast({ tone: 'success', title: 'Análisis listo' })
        onAnalyzed(analysisId)
      },
    })
  }

  return (
    <Dialog
      open
      onClose={onClose}
      busy={analyze.isPending}
      kicker={`Radicado ${expedient.numeroRadicado}`}
      title="Analizar petición"
      description="El asistente lee el derecho de petición y te sugiere cómo responderlo. El PDF no se guarda: solo queda el análisis en el expediente."
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={analyze.isPending}>
            Cancelar
          </Button>
          <Button disabled={!file || Boolean(fileError) || analyze.isPending} onClick={submit}>
            <Sparkles size={17} />
            {analyze.isPending ? 'Analizando…' : 'Analizar'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <ErrorAlert error={analyze.error} fallback="No fue posible analizar la petición." />
        {analyze.isPending ? (
          <Alert tone="info" title="Leyendo la petición…">
            Puede tardar hasta un minuto. No cierres esta ventana hasta que termine: si se
            interrumpe, el análisis no se guarda.
          </Alert>
        ) : (
          <Field
            label="PDF de la petición"
            required
            error={fileError ?? undefined}
            hint="Adjunta solo el escrito de la petición, sin anexos: cada página cuenta en el costo. Máximo 32 MB y 100 páginas; sirve también escaneado."
          >
            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-input bg-muted/40 px-4 py-5 text-sm hover:border-primary/60 hover:bg-primary/5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary">
              <FileUp size={20} className="shrink-0 text-primary" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                {file ? (
                  <>
                    <span className="block truncate font-medium text-slate-900">{file.name}</span>
                    <span className="text-muted-foreground">{sizeLabel(file.size)}</span>
                  </>
                ) : (
                  <span className="text-muted-foreground">
                    Elige el archivo desde tu computador
                  </span>
                )}
              </span>
              <input
                type="file"
                accept="application/pdf,.pdf"
                className="sr-only"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
            </label>
          </Field>
        )}
      </div>
    </Dialog>
  )
}
