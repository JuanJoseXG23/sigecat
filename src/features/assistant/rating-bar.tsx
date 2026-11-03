import { GraduationCap, ThumbsDown, ThumbsUp } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ErrorAlert } from '@/components/ui/feedback'
import { Input } from '@/components/ui/input'
import { useRateAnalysis } from '@/hooks/use-assistant'
import type { AnalysisRecord } from '@/types/assistant'

interface RatingBarProps {
  expedientId: string
  analysis: AnalysisRecord
  uid?: string
  canRate: boolean
  /** Abre un aporte de Corrección para enseñarle al asistente la forma correcta. */
  onTeach?: () => void
}

/** Me sirvió / no me sirvió: una sola calificación por análisis. */
export function RatingBar({ expedientId, analysis, uid, canRate, onTeach }: RatingBarProps) {
  const [comment, setComment] = useState('')
  const rate = useRateAnalysis(expedientId)
  const rating = analysis.calificacion
  const teach = onTeach && rating?.util === false && (
    <Button size="sm" variant="outline" onClick={onTeach}>
      <GraduationCap size={15} /> Enseñar la forma correcta
    </Button>
  )

  if (rating)
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-muted/60 px-4 py-3 text-sm">
        {rating.util ? (
          <ThumbsUp size={16} className="text-emerald-700" aria-hidden="true" />
        ) : (
          <ThumbsDown size={16} className="text-amber-700" aria-hidden="true" />
        )}
        <span>
          {rating.util ? 'Este análisis sirvió.' : 'Este análisis no sirvió.'}
          {rating.comentario && ` «${rating.comentario}»`}
        </span>
        {teach}
      </div>
    )
  if (!canRate || !uid) return null

  const submit = (util: boolean) =>
    rate.mutate({ analysisId: analysis.id, util, comentario: comment, uid })

  return (
    <div className="space-y-2 rounded-xl bg-muted/60 px-4 py-3">
      <p className="text-sm font-medium text-slate-900">¿Te sirvió este análisis?</p>
      <ErrorAlert error={rate.error} fallback="No fue posible guardar la calificación." />
      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="min-w-48 flex-1"
          value={comment}
          maxLength={500}
          onChange={(event) => setComment(event.target.value)}
          placeholder="Comentario opcional: qué faltó o qué estuvo bien"
          aria-label="Comentario de la calificación"
        />
        <Button size="sm" variant="outline" disabled={rate.isPending} onClick={() => submit(true)}>
          <ThumbsUp size={15} /> Me sirvió
        </Button>
        <Button size="sm" variant="outline" disabled={rate.isPending} onClick={() => submit(false)}>
          <ThumbsDown size={15} /> No me sirvió
        </Button>
      </div>
    </div>
  )
}
