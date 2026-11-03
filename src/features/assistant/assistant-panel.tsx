import { GraduationCap, RefreshCw, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { EmptyState, ErrorAlert, LoadingState } from '@/components/ui/feedback'
import { useAuth } from '@/hooks/use-auth'
import { useAnalyses } from '@/hooks/use-assistant'
import { canRateAnalysis, canUseAssistant } from '@/lib/assistant'
import { formatDateTime } from '@/lib/format'
import type { Expedient } from '@/types/expedient'
import { AnalysisView } from './analysis-view'
import { AnalyzeDialog } from './analyze-dialog'
import { AssistantChat } from './assistant-chat'
import { RatingBar } from './rating-bar'

interface AssistantPanelProps {
  expedient: Expedient
  /** Lleva a la Zona de entrenamiento con una Corrección de este análisis. */
  onTeach?: (analysisId: string) => void
  /** Lleva a la Zona de entrenamiento para aportar la respuesta final como Ejemplo. */
  onContributeExample?: () => void
}

/**
 * Pestaña "Asistente IA" del expediente. Quien lo gestiona analiza, pregunta y califica;
 * quien solo lo consulta ve lo que ya se hizo.
 */
export function AssistantPanel({ expedient, onTeach, onContributeExample }: AssistantPanelProps) {
  const { profile } = useAuth()
  const analyses = useAnalyses(expedient.id)
  const [selectedId, setSelectedId] = useState<string>()
  const [analyzing, setAnalyzing] = useState(false)
  const canUse = canUseAssistant(profile, expedient)
  const list = analyses.data ?? []
  const current = list.find((item) => item.id === selectedId) ?? list[0]

  const dialog = analyzing && (
    <AnalyzeDialog
      expedient={expedient}
      onClose={() => setAnalyzing(false)}
      onAnalyzed={(analysisId) => {
        setAnalyzing(false)
        setSelectedId(analysisId)
      }}
    />
  )

  if (analyses.isLoading) return <LoadingState label="Cargando análisis…" />
  if (analyses.error)
    return <ErrorAlert error={analyses.error} fallback="No fue posible cargar los análisis." />

  if (!current)
    return (
      <Card>
        <EmptyState
          icon={Sparkles}
          title="Asistente IA"
          description={
            canUse
              ? 'Lee la petición y te sugiere cómo responderla: resumen, término, faltantes y un borrador.'
              : 'Todavía nadie ha analizado esta petición con el asistente.'
          }
          action={
            canUse && (
              <div className="flex flex-wrap justify-center gap-2">
                <Button onClick={() => setAnalyzing(true)}>
                  <Sparkles size={17} /> Analizar petición
                </Button>
                {onContributeExample && (
                  <Button variant="outline" onClick={onContributeExample}>
                    <GraduationCap size={17} /> Aportar la respuesta como ejemplo
                  </Button>
                )}
              </div>
            )
          }
        />
        {dialog}
      </Card>
    )

  return (
    <Card className="space-y-5 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="mr-auto flex items-center gap-2 font-semibold text-slate-900">
          <Sparkles size={18} className="text-primary" aria-hidden="true" /> Asistente IA
        </h2>
        {list.length > 1 && (
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            Versión
            <select
              className="h-9 rounded-lg border border-input bg-white px-2 text-sm text-slate-900"
              value={current.id}
              onChange={(event) => setSelectedId(event.target.value)}
            >
              {list.map((item, index) => (
                <option key={item.id} value={item.id}>
                  {index === 0 ? 'Más reciente' : `Anterior ${list.length - index}`} ·{' '}
                  {formatDateTime(item.fecha)}
                </option>
              ))}
            </select>
          </label>
        )}
        {canUse && onContributeExample && (
          <Button size="sm" variant="ghost" onClick={onContributeExample}>
            <GraduationCap size={15} /> Aportar la respuesta como ejemplo
          </Button>
        )}
        {canUse && (
          <Button size="sm" variant="outline" onClick={() => setAnalyzing(true)}>
            <RefreshCw size={15} /> Analizar de nuevo
          </Button>
        )}
      </div>

      <AnalysisView analysis={current} expedient={expedient} />
      <RatingBar
        expedientId={expedient.id}
        analysis={current}
        uid={profile?.uid}
        canRate={canRateAnalysis(profile, expedient, current)}
        onTeach={onTeach && canUse ? () => onTeach(current.id) : undefined}
      />
      <AssistantChat expedientId={expedient.id} analysisId={current.id} canAsk={canUse} />
      {dialog}
    </Card>
  )
}
