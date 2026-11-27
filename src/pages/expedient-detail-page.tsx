import { useQuery } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  CalendarPlus,
  FileSearch,
  Handshake,
  History,
  MessageCircleQuestion,
  Pencil,
  StickyNote,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Badge } from '@/components/ui/badge'
import { ActionMenu } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { buttonVariants } from '@/components/ui/button-variants'
import { Alert, EmptyState, ErrorAlert, LoadingState } from '@/components/ui/feedback'
import { useToast } from '@/components/ui/toast-context'
import { ActuationDialog } from '@/features/expedients/components/actuation-dialog'
import {
  EditDocumentDialog,
  EditExpedientDialog,
  EditFilingDialog,
} from '@/features/expedients/components/correction-dialogs'
import {
  CorrespondenceBadge,
  DeadlineBadge,
  StatusBadge,
} from '@/features/expedients/components/expedient-badges'
import { ExpedientDocuments } from '@/features/expedients/components/expedient-documents'
import { ExpedientHistory } from '@/features/expedients/components/expedient-history'
import { ExpedientSummary } from '@/features/expedients/components/expedient-summary'
import { ExtensionDialog } from '@/features/expedients/components/extension-dialog'
import { SupportDialog } from '@/features/expedients/components/support-dialog'
import { NoteDialog } from '@/features/expedients/components/note-dialog'
import { InquiryDialog } from '@/features/expedients/components/inquiry-dialog'
import { LateRegistrationDialog } from '@/features/expedients/components/late-registration-dialog'
import { TransferDialog } from '@/features/expedients/components/transfer-dialog'
import { WorkflowStepper } from '@/features/expedients/components/workflow-stepper'
import { AssistantPanel } from '@/features/assistant/assistant-panel'
import { useAuth } from '@/hooks/use-auth'
import { useExpedientDetail, useExpedientHistory } from '@/hooks/use-expedient-detail'
import { getDependencyName, getExpedientDependency } from '@/lib/dependencies'
import { hasReplacedEntryFiling, suggestEntryFiling } from '@/lib/entry-filing'
import { canAddNote } from '@/lib/expedient-notes'
import { getFlow, getStepDefinition, type Actuation } from '@/lib/expedient-workflow'
import { getErrorCode } from '@/lib/firebase-errors'
import { describeRemainingDays, formatDate, formatLongDate } from '@/lib/format'
import { getLateRegistrationScope, type LateRegistrationPlan } from '@/lib/late-registration'
import { canAskAboutExpedients, canCorrectRecords, canManageExpedient } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { listExpedientFilings, type FilingRecord } from '@/services/filing.service'
import {
  getClosingDate,
  isFinalizedExpedient,
  type Expedient,
  type WorkflowDocument,
} from '@/types/expedient'
import type { UserProfile } from '@/types/user'

const tabs = [
  { id: 'resumen', label: 'Resumen' },
  { id: 'documentos', label: 'Documentos' },
  { id: 'historial', label: 'Historial' },
  { id: 'asistente', label: 'Asistente IA' },
] as const
type Tab = (typeof tabs)[number]['id']

/** Puede subir actuaciones ya radicadas fuera de la aplicación (registro tardío). */
function canRegisterLateFor(profile: UserProfile | null, item: Expedient): boolean {
  return (
    !isFinalizedExpedient(item) &&
    canManageExpedient(profile, item) &&
    Boolean(item.fechaLimite) &&
    Boolean(getLateRegistrationScope(item.estado))
  )
}

function describeActuation(actuation: Actuation): { title: string; description?: string } {
  if (actuation.kind === 'assign')
    return {
      title: `Expediente ${actuation.advanceTo ? 'asignado' : 'reasignado'} a ${actuation.assignee.nombreCompleto}`,
      description: 'El correo de notificación llegará en máximo cinco minutos.',
    }
  if (actuation.kind === 'transfer')
    return {
      title: `Trasladado a ${actuation.destination}`,
      description: 'Genera el radicado de traslado.',
    }
  if (actuation.nextStatus === 'Sin actuación')
    return {
      title: 'Cerrado sin actuación',
      description: 'Quedó en el Histórico como correspondencia recibida sin actuación.',
    }
  return actuation.nextStatus === 'Archivo (Finalizado)'
    ? { title: 'Expediente finalizado', description: 'Quedó en el Histórico para consulta.' }
    : { title: actuation.action, description: `Siguiente paso: ${actuation.nextStatus}.` }
}

function describeLateRegistration(plan: LateRegistrationPlan): {
  title: string
  description: string
} {
  if (!plan.finalized)
    return { title: 'Expediente al día', description: `Paso actual: ${plan.finalStatus}.` }
  return plan.timeliness?.onTime
    ? {
        title: 'Expediente finalizado dentro del término',
        description: 'Se tomó la fecha real de la respuesta. Quedó en el Histórico.',
      }
    : {
        title: 'Expediente finalizado fuera del término',
        description: `La respuesta se radicó ${plan.timeliness?.businessDaysLate} días hábiles después del vencimiento.`,
      }
}

export function ExpedientDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const { profile } = useAuth()
  const { data: item, isLoading, error, refetch } = useExpedientDetail(id)
  const {
    data: history = [],
    error: historyError,
    refetch: refetchHistory,
  } = useExpedientHistory(id)
  const {
    data: filings = [],
    error: filingsError,
    refetch: refetchFilings,
  } = useQuery({
    queryKey: ['filings', id],
    queryFn: () => listExpedientFilings(id!),
    enabled: Boolean(id),
  })
  const [dialog, setDialog] = useState<
    'actuation' | 'extension' | 'edit' | 'late' | 'inquiry' | 'support' | 'note' | 'transfer' | null
  >(null)
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({})
  const [editingFiling, setEditingFiling] = useState<FilingRecord | null>(null)
  const [editingDocument, setEditingDocument] = useState<WorkflowDocument | null>(null)
  const associatedFilings = useMemo(
    () =>
      Array.from(
        new Map(filings.map((filing) => [`${filing.numero}-${filing.fecha}`, filing])).values(),
      ),
    [filings],
  )
  const tabParam = params.get('tab')
  const tab: Tab = tabs.some((entry) => entry.id === tabParam) ? (tabParam as Tab) : 'resumen'

  // ?registro=tardio (enlace desde la bandeja) abre el registro tardío solo si aplica, y el
  // parámetro se quita para que recargar o volver no lo abra otra vez.
  const lateRequested = params.get('registro') === 'tardio'
  useEffect(() => {
    if (!lateRequested || !item) return
    if (canRegisterLateFor(profile, item)) setDialog('late')
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.delete('registro')
        return next
      },
      { replace: true },
    )
  }, [item, lateRequested, profile, setParams])

  const selectTab = (next: Tab) =>
    setParams(
      (current) => {
        const updated = new URLSearchParams(current)
        updated.set('tab', next)
        return updated
      },
      { replace: true },
    )
  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = tabs.findIndex((entry) => entry.id === tab)
    const target =
      event.key === 'ArrowRight'
        ? (index + 1) % tabs.length
        : event.key === 'ArrowLeft'
          ? (index - 1 + tabs.length) % tabs.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? tabs.length - 1
              : undefined
    if (target === undefined) return
    event.preventDefault()
    const next = tabs[target].id
    selectTab(next)
    tabRefs.current[next]?.focus()
  }

  if (isLoading) return <LoadingState label="Cargando expediente…" />
  if (error && getErrorCode(error) !== 'permission-denied')
    return (
      <ErrorAlert
        error={error}
        fallback="No fue posible cargar el expediente."
        onRetry={() => void refetch()}
      />
    )
  if (!item)
    return (
      <EmptyState
        icon={FileSearch}
        title="No encontramos este expediente"
        description="Puede que el enlace esté incompleto, que el expediente no exista o que no haya pasado por ti: cada funcionario ve los expedientes que registró, tiene o tuvo asignados."
        action={
          <Link to="/expedientes" className={buttonVariants({ variant: 'outline' })}>
            Ir a expedientes
          </Link>
        }
      />
    )

  const finalized = isFinalizedExpedient(item)
  const canManage = !finalized && canManageExpedient(profile, item)
  const canEditData = canManageExpedient(profile, item)
  const canCorrect = canCorrectRecords(profile)
  const flow = getFlow(item)
  const currentIndex = flow.indexOf(item.estado)
  const step = getStepDefinition(item.estado)
  const canExtend = canManage && Boolean(item.fechaLimite) && (item.diasRestantes ?? 0) >= 0
  const canRegisterLate = canRegisterLateFor(profile, item)
  const canNote = canAddNote(profile, item)
  const canAsk = !finalized && canAskAboutExpedients(profile) && Boolean(item.funcionarioAsignado)
  const entryFilingReplaced = hasReplacedEntryFiling(item)
  const suggestedEntryFiling = entryFilingReplaced ? suggestEntryFiling(item) : undefined
  const counts: Record<Tab, number | undefined> = {
    resumen: undefined,
    documentos: item.documentosWorkflow?.length ?? 0,
    historial: history.length,
    asistente: undefined,
  }

  // Si se entró directo (enlace o pestaña nueva) no hay a dónde volver dentro de la aplicación.
  const goBack = () => (location.key !== 'default' ? navigate(-1) : navigate('/expedientes'))

  return (
    <section className="mx-auto max-w-[1400px] space-y-5">
      <button
        type="button"
        onClick={goBack}
        className="no-print inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-primary"
      >
        <ArrowLeft size={16} /> Volver
      </button>

      {/* Sin overflow-hidden: el menú Más acciones debe poder salir de la tarjeta. */}
      <div className="rounded-2xl border border-border bg-card shadow-sm">
        <div className="flag-stripe h-1 rounded-t-2xl" aria-hidden="true" />
        <div className="space-y-4 p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={item.estado} />
                <CorrespondenceBadge clase={item.clase} />
                {!finalized && <DeadlineBadge status={item.estadoTermino} />}
                {Boolean(item.diasAmpliacion) && (
                  <Badge variant="info">Plazo ampliado +{item.diasAmpliacion}</Badge>
                )}
              </div>
              <h1 className="break-words text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                Radicado {item.numeroRadicado}
              </h1>
              <p className="text-sm text-muted-foreground">
                {[
                  getDependencyName(getExpedientDependency(item)),
                  item.tipoTramite,
                  item.asunto,
                  item.solicitantes[0]?.nombre,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>

            {finalized ? (
              <div className="shrink-0 rounded-xl bg-muted/60 px-4 py-3 text-sm">
                <p className="font-semibold text-slate-900">
                  Expediente cerrado · {canEditData ? 'corrección habilitada' : 'solo consulta'}
                </p>
                <p className="text-muted-foreground">Cierre: {formatDate(getClosingDate(item))}</p>
              </div>
            ) : (
              <div className="shrink-0 space-y-1 text-sm text-muted-foreground sm:text-right">
                {item.fechaLimite && (
                  <p>
                    Vence el <b className="text-slate-900">{formatLongDate(item.fechaLimite)}</b>
                  </p>
                )}
                <p>
                  Gestiona:{' '}
                  <span className="font-medium text-slate-900">
                    {item.funcionarioAsignado?.nombreCompleto ?? 'sin responsable'}
                  </span>
                </p>
              </div>
            )}
          </div>

          {(canManage || (finalized && canEditData) || canAsk || canNote) && (
            <div className="no-print flex flex-wrap items-center gap-2 border-t border-border pt-4">
              {canManage && (
                <Button onClick={() => setDialog('actuation')}>
                  {step.title === 'Completar actuación' ? `Completar: ${item.estado}` : step.title}
                  <ArrowRight size={17} />
                </Button>
              )}
              {(canManage || (finalized && canEditData)) && (
                <Button variant="outline" onClick={() => setDialog('edit')}>
                  <Pencil size={16} /> Editar datos
                </Button>
              )}
              <ActionMenu
                label="Más acciones"
                actions={[
                  ...(canExtend
                    ? [
                        {
                          label: 'Ampliar plazo',
                          description: 'Radicar la ampliación del término antes del vencimiento.',
                          icon: CalendarPlus,
                          onSelect: () => setDialog('extension'),
                        },
                      ]
                    : []),
                  ...(canManage
                    ? [
                        {
                          label: 'Apoyo en respuesta',
                          description: 'Otra área o persona respondió parte de la petición.',
                          icon: Handshake,
                          onSelect: () => setDialog('support'),
                        },
                      ]
                    : []),
                  ...(canManage
                    ? [
                        {
                          label: 'Transferir a otra dependencia',
                          description: 'Cerrar aquí y dejar constancia de a dónde se envió.',
                          icon: ArrowRightLeft,
                          onSelect: () => setDialog('transfer'),
                        },
                      ]
                    : []),
                  ...(canRegisterLate
                    ? [
                        {
                          label: 'Registrar atrasado',
                          description:
                            'Subir respuestas, traslados o ampliaciones ya radicados, con sus fechas reales.',
                          icon: History,
                          onSelect: () => setDialog('late'),
                        },
                      ]
                    : []),
                  ...(canNote
                    ? [
                        {
                          label: 'Agregar nota',
                          description: 'Aclarar algo en el historial, sin cambiar el expediente.',
                          icon: StickyNote,
                          onSelect: () => setDialog('note'),
                        },
                      ]
                    : []),
                ]}
              />
              {canAsk && (
                <Button variant="outline" className="ml-auto" onClick={() => setDialog('inquiry')}>
                  <MessageCircleQuestion size={17} /> Preguntar al responsable
                </Button>
              )}
            </div>
          )}
        </div>
        <div className="rounded-b-2xl border-t border-border bg-muted/30 px-5 py-5 sm:px-6">
          <WorkflowStepper flow={flow} currentIndex={currentIndex} />
        </div>
      </div>

      {canRegisterLate && item.estadoTermino === 'Vencido' && (
        <Alert
          tone="warning"
          title={`Aparece vencido: ${describeRemainingDays(item.diasRestantes).toLocaleLowerCase('es-CO')}`}
          className="no-print"
        >
          <p>
            Si ya se respondió, se trasladó o se amplió el plazo a tiempo y no se subió a la
            aplicación, regístralo con las fechas reales: el término se calculará con ellas.
          </p>
          <Button variant="outline" size="sm" className="mt-2" onClick={() => setDialog('late')}>
            <History size={15} /> Registrar actuaciones atrasadas
          </Button>
        </Alert>
      )}

      {item.estado === 'Transferido' && item.transferencia && (
        <Alert
          tone="info"
          title={`Transferido a ${item.transferencia.destino} el ${formatLongDate(item.transferencia.fecha)}`}
        >
          <p>
            Lo registró {item.transferencia.usuario}. Motivo: {item.transferencia.motivo}
          </p>
          {item.transferencia.numeroRadicado && (
            <p>
              Oficio radicado {item.transferencia.numeroRadicado} del{' '}
              {formatDate(item.transferencia.fechaRadicado)}.
            </p>
          )}
          {item.documentosWorkflow
            ?.filter((document) => document.tipo === 'TRANSFERENCIA')
            .map((document) => (
              <a
                key={document.id}
                href={document.url}
                target="_blank"
                rel="noopener noreferrer"
                className="link"
              >
                {document.nombre}
              </a>
            ))}
        </Alert>
      )}

      {entryFilingReplaced && (
        <Alert tone="warning" title="El radicado de entrada fue reemplazado" className="no-print">
          <p>
            {item.numeroRadicado} es un radicado de respuesta, traslado o ampliación de este
            expediente.{' '}
            {suggestedEntryFiling
              ? `El radicado de entrada parece ser ${suggestedEntryFiling} (documento recibido).`
              : 'Revisa el documento recibido para encontrar el radicado de entrada.'}
          </p>
          {canCorrect ? (
            <Button variant="outline" size="sm" className="mt-2" onClick={() => setDialog('edit')}>
              <Pencil size={15} /> Corregir radicado de entrada
            </Button>
          ) : (
            <p>Pide a Administración o Coordinación que lo corrijan.</p>
          )}
        </Alert>
      )}

      <div
        className="no-print flex gap-1 overflow-x-auto border-b border-border"
        role="tablist"
        aria-label="Secciones del expediente"
      >
        {tabs.map((entry) => (
          <button
            key={entry.id}
            ref={(element) => {
              tabRefs.current[entry.id] = element
            }}
            type="button"
            role="tab"
            id={`tab-${entry.id}`}
            aria-controls={`panel-${entry.id}`}
            aria-selected={tab === entry.id}
            tabIndex={tab === entry.id ? 0 : -1}
            onClick={() => selectTab(entry.id)}
            onKeyDown={onTabKeyDown}
            className={cn(
              '-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-3 text-sm font-medium transition',
              tab === entry.id
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-slate-900',
            )}
          >
            {entry.label}
            {counts[entry.id] !== undefined && (
              <span
                className={cn(
                  'rounded-full px-1.5 text-xs tabular-nums',
                  tab === entry.id ? 'bg-primary/10' : 'bg-muted',
                )}
              >
                {counts[entry.id]}
              </span>
            )}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id={`panel-${tab}`}
        aria-labelledby={`tab-${tab}`}
        tabIndex={0}
        className="space-y-4 focus-visible:outline-none"
      >
        {tab === 'resumen' && (
          <ErrorAlert
            error={filingsError}
            fallback="No fue posible cargar los radicados del expediente."
            onRetry={() => void refetchFilings()}
          />
        )}
        {tab === 'historial' && (
          <ErrorAlert
            error={historyError}
            fallback="No fue posible cargar el historial."
            onRetry={() => void refetchHistory()}
          />
        )}
        {tab === 'resumen' && (
          <ExpedientSummary
            expedient={item}
            filings={associatedFilings}
            onEditFiling={canCorrect ? setEditingFiling : undefined}
          />
        )}
        {tab === 'documentos' && (
          <ExpedientDocuments
            expedient={item}
            onEditDocument={canCorrect ? setEditingDocument : undefined}
          />
        )}
        {tab === 'historial' && (
          <ExpedientHistory
            entries={history}
            filingNumber={item.numeroRadicado}
            onAddNote={canNote ? () => setDialog('note') : undefined}
          />
        )}
        {tab === 'asistente' && (
          <AssistantPanel
            expedient={item}
            onTeach={(analysisId) =>
              navigate(
                `/entrenamiento?${new URLSearchParams({ tipo: 'Correccion', expedienteId: item.id, analisisId: analysisId, tipoTramite: item.tipoTramiteId ?? '' })}`,
              )
            }
            onContributeExample={() =>
              navigate(
                `/entrenamiento?${new URLSearchParams({ tipo: 'Ejemplo', tipoTramite: item.tipoTramiteId ?? '' })}`,
              )
            }
          />
        )}
      </div>

      {dialog === 'actuation' && (
        <ActuationDialog
          expedient={item}
          onClose={() => setDialog(null)}
          onCompleted={(actuation) => {
            setDialog(null)
            toast(describeActuation(actuation))
          }}
        />
      )}
      {dialog === 'inquiry' && <InquiryDialog expedient={item} onClose={() => setDialog(null)} />}
      {dialog === 'late' && (
        <LateRegistrationDialog
          expedient={item}
          onClose={() => setDialog(null)}
          onCompleted={(plan) => {
            setDialog(null)
            toast(describeLateRegistration(plan))
          }}
        />
      )}
      {dialog === 'edit' && (
        <EditExpedientDialog expedient={item} onClose={() => setDialog(null)} />
      )}
      {editingFiling && (
        <EditFilingDialog filing={editingFiling} onClose={() => setEditingFiling(null)} />
      )}
      {editingDocument && (
        <EditDocumentDialog
          expedientId={item.id}
          document={editingDocument}
          onClose={() => setEditingDocument(null)}
        />
      )}
      {dialog === 'support' && (
        <SupportDialog
          expedient={item}
          onClose={() => setDialog(null)}
          onCompleted={() => {
            setDialog(null)
            toast({
              title: 'Apoyo registrado',
              description: 'Quedó en el resumen y en el historial.',
            })
          }}
        />
      )}
      {dialog === 'note' && (
        <NoteDialog
          expedient={item}
          onClose={() => setDialog(null)}
          onCompleted={() => {
            setDialog(null)
            selectTab('historial')
            toast({ title: 'Nota agregada', description: 'Quedó en el historial.' })
          }}
        />
      )}
      {dialog === 'transfer' && (
        <TransferDialog
          expedient={item}
          onClose={() => setDialog(null)}
          onCompleted={(destination) => {
            setDialog(null)
            toast({
              title: `Transferido a ${destination}`,
              description: 'El expediente quedó cerrado y en el Histórico.',
            })
          }}
        />
      )}
      {dialog === 'extension' && (
        <ExtensionDialog
          expedient={item}
          onClose={() => setDialog(null)}
          onCompleted={(newDeadline) => {
            setDialog(null)
            toast({
              title: 'Plazo ampliado',
              description: `Nueva fecha límite: ${formatLongDate(newDeadline)}.`,
            })
          }}
        />
      )}
    </section>
  )
}
