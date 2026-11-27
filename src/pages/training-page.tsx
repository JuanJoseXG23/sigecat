import { Ban, ClipboardCheck, Pencil } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog } from '@/components/ui/dialog'
import { ErrorAlert, LoadingState } from '@/components/ui/feedback'
import { PageHeader } from '@/components/ui/page-header'
import { useToast } from '@/components/ui/toast-context'
import { AssistantSettingsPanel } from '@/features/training/assistant-settings'
import { ContributionForm } from '@/features/training/contribution-form'
import { ContributionList } from '@/features/training/contribution-list'
import { ReviewDialog } from '@/features/training/review-dialog'
import { useAuth } from '@/hooks/use-auth'
import {
  useApprovedContributions,
  useMyContributions,
  usePendingContributions,
  useReviewContribution,
} from '@/hooks/use-training'
import { canEditContribution, canReviewContributions } from '@/lib/training'
import { cn } from '@/lib/utils'
import type { Contribution, ContributionInput } from '@/types/assistant'

const TABS = [
  { id: 'aportar', label: 'Aportar', admin: false },
  { id: 'mios', label: 'Mis aportes', admin: false },
  { id: 'sabe', label: 'Lo que sabe el asistente', admin: false },
  { id: 'revisar', label: 'Por revisar', admin: true },
  { id: 'configuracion', label: 'Configuración', admin: true },
] as const
type Tab = (typeof TABS)[number]['id']

/**
 * Zona de entrenamiento: los funcionarios le enseñan al asistente con plantillas, ejemplos,
 * criterios y correcciones; el Administrador aprueba lo que el asistente usa.
 */
export function TrainingPage() {
  const toast = useToast()
  const { profile } = useAuth()
  const isAdmin = canReviewContributions(profile)
  const [params, setParams] = useSearchParams()
  const tabs = TABS.filter((entry) => !entry.admin || isAdmin)
  const requested = params.get('tab') ?? (params.get('tipo') ? 'aportar' : undefined)
  const tab: Tab = tabs.some((entry) => entry.id === requested) ? (requested as Tab) : 'aportar'

  // Una Corrección o un Ejemplo llegan desde la pestaña del asistente del expediente.
  const procedureType = params.get('tipoTramite')
  const correction: Partial<ContributionInput> | undefined =
    params.get('tipo') === 'Correccion' && params.get('expedienteId') && params.get('analisisId')
      ? {
          tipo: 'Correccion',
          expedienteId: params.get('expedienteId')!,
          analisisId: params.get('analisisId')!,
          ...(procedureType ? { tiposTramite: [procedureType] } : {}),
        }
      : params.get('tipo') === 'Ejemplo'
        ? { tipo: 'Ejemplo', ...(procedureType ? { tiposTramite: [procedureType] } : {}) }
        : undefined

  const mine = useMyContributions(profile?.uid)
  const approved = useApprovedContributions()
  const pending = usePendingContributions(isAdmin)
  const deactivate = useReviewContribution(
    profile ? { uid: profile.uid, nombreCompleto: profile.nombreCompleto } : undefined,
  )
  const [editing, setEditing] = useState<Contribution>()
  const [reviewing, setReviewing] = useState<Contribution>()
  const [disabling, setDisabling] = useState<Contribution>()
  const [formKey, setFormKey] = useState(0)

  const goTo = (id: Tab) => setParams({ tab: id }, { replace: true })

  return (
    <section className="mx-auto max-w-[1100px] space-y-5">
      <PageHeader
        kicker="Asistente IA"
        title="Entrenamiento IA"
        description="Enséñale al asistente cómo responde la Alcaldía. Lo que aportes lo revisa el Administrador y, al aprobarlo, el asistente lo usa en todos los análisis."
      />

      <div role="tablist" className="flex flex-wrap gap-1 border-b border-border">
        {tabs.map((entry) => (
          <button
            key={entry.id}
            role="tab"
            aria-selected={tab === entry.id}
            onClick={() => goTo(entry.id)}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-sm font-medium',
              tab === entry.id
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-slate-900',
            )}
          >
            {entry.label}
            {entry.id === 'revisar' && pending.data?.length ? ` (${pending.data.length})` : ''}
          </button>
        ))}
      </div>

      <Card className="p-5" role="tabpanel">
        {tab === 'aportar' && (
          <ContributionForm
            key={formKey}
            initial={correction}
            onSaved={() => {
              setFormKey((key) => key + 1)
              goTo('mios')
            }}
          />
        )}

        {tab === 'mios' &&
          (mine.isLoading ? (
            <LoadingState />
          ) : (
            <>
              <ErrorAlert
                error={mine.error}
                fallback="No fue posible cargar tus aportes."
                onRetry={() => void mine.refetch()}
              />
              <ContributionList
                items={mine.data ?? []}
                empty="Todavía no has hecho aportes."
                actions={(item) =>
                  canEditContribution(profile, item) &&
                  item.estado !== 'Aprobado' &&
                  item.estado !== 'Desactivado' && (
                    <Button size="sm" variant="outline" onClick={() => setEditing(item)}>
                      <Pencil size={15} /> Corregir
                    </Button>
                  )
                }
              />
            </>
          ))}

        {tab === 'sabe' &&
          (approved.isLoading ? (
            <LoadingState />
          ) : (
            <>
              <ErrorAlert
                error={approved.error}
                fallback="No fue posible cargar el manual."
                onRetry={() => void approved.refetch()}
              />
              <ContributionList
                items={approved.data ?? []}
                empty="El asistente aún no tiene aportes aprobados."
                actions={(item) =>
                  isAdmin && (
                    <Button
                      size="sm"
                      variant="ghost-destructive"
                      onClick={() => {
                        deactivate.reset()
                        setDisabling(item)
                      }}
                    >
                      <Ban size={15} /> Desactivar
                    </Button>
                  )
                }
              />
            </>
          ))}

        {tab === 'revisar' &&
          (pending.isLoading ? (
            <LoadingState />
          ) : (
            <>
              <ErrorAlert
                error={pending.error}
                fallback="No fue posible cargar lo pendiente."
                onRetry={() => void pending.refetch()}
              />
              <ContributionList
                items={pending.data ?? []}
                empty="No hay aportes por revisar."
                actions={(item) => (
                  <Button size="sm" onClick={() => setReviewing(item)}>
                    <ClipboardCheck size={15} /> Revisar
                  </Button>
                )}
              />
            </>
          ))}

        {tab === 'configuracion' && <AssistantSettingsPanel />}
      </Card>

      {editing && (
        <Dialog
          open
          size="lg"
          onClose={() => setEditing(undefined)}
          title="Corregir aporte"
          description="Al guardarlo vuelve a quedar pendiente de revisión."
        >
          <ContributionForm
            editingId={editing.id}
            initial={editing}
            onSaved={() => setEditing(undefined)}
            onCancel={() => setEditing(undefined)}
          />
        </Dialog>
      )}
      {reviewing && (
        <ReviewDialog contribution={reviewing} onClose={() => setReviewing(undefined)} />
      )}
      <ConfirmDialog
        open={Boolean(disabling)}
        title="Desactivar aporte"
        confirmLabel="Desactivar"
        tone="destructive"
        pending={deactivate.isPending}
        error={deactivate.error}
        onCancel={() => {
          deactivate.reset()
          setDisabling(undefined)
        }}
        onConfirm={() =>
          disabling &&
          deactivate.mutate(
            { id: disabling.id, decision: 'Desactivado' },
            {
              onSuccess: () => {
                toast({ tone: 'success', title: 'Aporte desactivado' })
                setDisabling(undefined)
              },
            },
          )
        }
      >
        El asistente dejará de usar «{disabling?.titulo}» desde el próximo análisis. No se borra:
        queda en el registro.
      </ConfirmDialog>
    </section>
  )
}
