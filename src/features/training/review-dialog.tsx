import { Check, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorAlert } from '@/components/ui/feedback'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/components/ui/toast-context'
import { useAuth } from '@/hooks/use-auth'
import { useReviewContribution } from '@/hooks/use-training'
import { CONTENT_LIMITS, getContributionError } from '@/lib/training'
import type { Contribution, ContributionInput } from '@/types/assistant'
import { TYPE_LABELS } from './contribution-labels'

/** El Administrador revisa un aporte: puede ajustarlo, aprobarlo o devolverlo con comentario. */
export function ReviewDialog({
  contribution,
  onClose,
}: {
  contribution: Contribution
  onClose: () => void
}) {
  const toast = useToast()
  const { profile } = useAuth()
  const review = useReviewContribution(
    profile ? { uid: profile.uid, nombreCompleto: profile.nombreCompleto } : undefined,
  )
  const [edited, setEdited] = useState<ContributionInput>({
    tipo: contribution.tipo,
    titulo: contribution.titulo,
    cuandoSeUsa: contribution.cuandoSeUsa,
    contenido: contribution.contenido,
    enlaceOneDrive: contribution.enlaceOneDrive,
    expedienteId: contribution.expedienteId,
    analisisId: contribution.analisisId,
    tiposTramite: contribution.tiposTramite,
  })
  const [comment, setComment] = useState('')
  const invalid = getContributionError(edited)

  const decide = (decision: 'Aprobado' | 'Devuelto') =>
    review.mutate(
      { id: contribution.id, decision, comentario: comment, edited },
      {
        onSuccess: () => {
          toast({
            tone: 'success',
            title: decision === 'Aprobado' ? 'Aporte aprobado' : 'Aporte devuelto',
            description:
              decision === 'Aprobado'
                ? 'El asistente lo usa desde el próximo análisis.'
                : `${contribution.autor.nombreCompleto} verá tu comentario.`,
          })
          onClose()
        },
      },
    )

  return (
    <Dialog
      open
      size="lg"
      onClose={onClose}
      busy={review.isPending}
      kicker={`${TYPE_LABELS[contribution.tipo]} de ${contribution.autor.nombreCompleto}`}
      title="Revisar aporte"
      description="Lo que apruebes lo usará el asistente en todos los análisis. Revisa que sea correcto y que no tenga datos personales."
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={review.isPending}>
            Cancelar
          </Button>
          <Button
            variant="outline"
            disabled={review.isPending || !comment.trim()}
            onClick={() => decide('Devuelto')}
          >
            <Undo2 size={16} /> Devolver
          </Button>
          <Button
            disabled={review.isPending || Boolean(invalid)}
            onClick={() => decide('Aprobado')}
          >
            <Check size={16} /> {review.isPending ? 'Guardando…' : 'Aprobar'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <ErrorAlert error={review.error} fallback="No fue posible guardar la revisión." />
        <Field label="Título" required error={invalid ?? undefined}>
          <Input
            value={edited.titulo}
            maxLength={120}
            onChange={(event) => setEdited({ ...edited, titulo: event.target.value })}
          />
        </Field>
        <Field label="Cuándo se usa" required>
          <Textarea
            rows={2}
            value={edited.cuandoSeUsa}
            maxLength={500}
            onChange={(event) => setEdited({ ...edited, cuandoSeUsa: event.target.value })}
          />
        </Field>
        <Field label="Contenido" required>
          <Textarea
            rows={12}
            value={edited.contenido}
            maxLength={CONTENT_LIMITS.max}
            onChange={(event) => setEdited({ ...edited, contenido: event.target.value })}
          />
        </Field>
        <Field label="Comentario" hint="Obligatorio para devolver: qué debe corregir.">
          <Textarea rows={2} value={comment} onChange={(event) => setComment(event.target.value)} />
        </Field>
      </div>
    </Dialog>
  )
}
