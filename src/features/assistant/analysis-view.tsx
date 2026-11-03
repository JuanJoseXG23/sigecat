import { AlertTriangle, Copy } from 'lucide-react'
import type { ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Alert } from '@/components/ui/feedback'
import { useToast } from '@/components/ui/toast-context'
import { AI_DISCLAIMER, compareSuggestedTerm, MODEL_NAMES } from '@/lib/assistant'
import { formatDateTime } from '@/lib/format'
import type { AnalysisRecord } from '@/types/assistant'
import type { Expedient } from '@/types/expedient'

function Section({
  title,
  open = false,
  children,
}: {
  title: string
  open?: boolean
  children: ReactNode
}) {
  return (
    <details open={open} className="group rounded-xl border border-border bg-white">
      <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold text-slate-900 marker:text-primary">
        {title}
      </summary>
      <div className="border-t border-border px-4 py-3 text-sm leading-6 text-slate-700">
        {children}
      </div>
    </details>
  )
}

function List({ items, empty }: { items: string[]; empty: string }) {
  if (!items.length) return <p className="text-muted-foreground">{empty}</p>
  return (
    <ul className="list-disc space-y-1 pl-5">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  )
}

/** Un análisis del asistente, por secciones; el borrador se copia para pegarlo en Word. */
export function AnalysisView({
  analysis,
  expedient,
}: {
  analysis: AnalysisRecord
  expedient: Expedient
}) {
  const toast = useToast()
  const term = compareSuggestedTerm(analysis.terminoSugerido.dias, expedient.diasTermino)

  const copyDraft = async () => {
    try {
      await navigator.clipboard.writeText(analysis.borrador)
      toast({ tone: 'success', title: 'Borrador copiado' })
    } catch {
      toast({ tone: 'error', title: 'No se pudo copiar: selecciona el texto y cópialo a mano.' })
    }
  }

  return (
    <div className="space-y-3">
      <Alert tone="warning">{AI_DISCLAIMER}</Alert>

      <Section title="Resumen" open>
        <p>{analysis.resumen}</p>
      </Section>

      <Section title="Tipo de petición y lo que pide" open>
        <p className="mb-2">
          <Badge variant="brand">{analysis.tipoPeticion}</Badge>
        </p>
        <List items={analysis.pretensiones} empty="No identificó pretensiones." />
      </Section>

      <Section title="Término sugerido" open={term === 'distinto'}>
        <p>
          <span className="font-semibold">{analysis.terminoSugerido.dias} días hábiles.</span>{' '}
          {analysis.terminoSugerido.fundamento}
        </p>
        {term === 'distinto' && (
          <p className="mt-2 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
            <AlertTriangle size={16} className="mt-1 shrink-0" aria-hidden="true" />
            El tipo de trámite del expediente tiene {expedient.diasTermino} días hábiles. Revisa
            cuál aplica antes de ampliar o responder.
          </p>
        )}
      </Section>

      {analysis.dependenciaSugerida && (
        <Section title="Dependencia sugerida">
          <p>{analysis.dependenciaSugerida}</p>
        </Section>
      )}

      <Section title={`Faltantes (${analysis.faltantes.length})`}>
        <List items={analysis.faltantes} empty="No falta nada para responder." />
      </Section>

      <Section title={`Alertas (${analysis.alertas.length})`} open={analysis.alertas.length > 0}>
        <List items={analysis.alertas} empty="Sin alertas." />
      </Section>

      <Section title="Borrador de respuesta" open>
        <div className="mb-3 flex justify-end">
          <Button size="sm" variant="outline" onClick={copyDraft}>
            <Copy size={15} /> Copiar borrador
          </Button>
        </div>
        <p className="whitespace-pre-wrap">{analysis.borrador}</p>
      </Section>

      <p className="text-xs text-muted-foreground">
        {MODEL_NAMES[analysis.modelo]} · Pedido por {analysis.solicitadoPor.nombreCompleto} ·{' '}
        {formatDateTime(analysis.fecha)} · Documento: {analysis.documentoNombre}
      </p>
    </div>
  )
}
