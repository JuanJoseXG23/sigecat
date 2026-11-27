import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Archive, FilePlus2, FolderOpen, Pencil, Search, X } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog } from '@/components/ui/dialog'
import { EmptyState, ErrorAlert } from '@/components/ui/feedback'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PageHeader } from '@/components/ui/page-header'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/components/ui/toast-context'
import { CorrespondenceFilter } from '@/features/expedients/components/correspondence-filter'
import { DependencyFilter } from '@/features/expedients/components/dependency-filter'
import { ExpedientForm } from '@/features/expedients/components/expedient-form'
import { ExpedientTable } from '@/features/expedients/components/expedient-table'
import { StatusFilter } from '@/features/expedients/components/status-filter'
import { byUrgency, matchesExpedientSearch } from '@/features/expedients/expedient-filters'
import { useAuth } from '@/hooks/use-auth'
import { useAssignableOfficials } from '@/hooks/use-assignable-officials'
import { useExpedients } from '@/hooks/use-expedients'
import { oneOf, useUrlFilters } from '@/hooks/use-url-filters'
import { CORRESPONDENCE_CLASSES, matchesCorrespondence } from '@/lib/correspondence'
import { DEPENDENCIES, matchesDependency } from '@/lib/dependencies'
import { ALL_YEARS } from '@/lib/periods'
import { canManageExpedient, isSupervisor } from '@/lib/permissions'
import { archiveExpedient, createExpedient, updateExpedient } from '@/services/expedient.service'
import { invalidateExpedientQueries } from '@/features/expedients/expedient-queries'
import type { Expedient, ExpedientFormData } from '@/types/expedient'
import { EXPEDIENT_PRIORITIES, EXPEDIENT_STATUSES } from '@/types/expedient'

export function ExpedientsPage() {
  const { user, profile, hasRole } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { params, update: updateParams, setFilters, page, setPage } = useUrlFilters()
  const {
    data: expedients = [],
    isLoading,
    isError,
    error: expedientsError,
    refetch,
  } = useExpedients()
  const { data: officials = [] } = useAssignableOfficials()
  // Los filtros viven en la URL: se conservan al volver de un expediente o al recargar.
  const status = oneOf(params.get('estado'), EXPEDIENT_STATUSES)
  const priority = oneOf(params.get('prioridad'), EXPEDIENT_PRIORITIES)
  const dependency = oneOf(
    params.get('area'),
    DEPENDENCIES.map((item) => item.id),
  )
  const correspondence = oneOf(params.get('correspondencia'), CORRESPONDENCE_CLASSES)
  const [formDirty, setFormDirty] = useState(false)
  const handleDirtyChange = useCallback((dirty: boolean) => setFormDirty(dirty), [])
  const [editing, setEditing] = useState<Expedient | undefined>()
  const [archiving, setArchiving] = useState<Expedient | undefined>()
  const [archiveReason, setArchiveReason] = useState('')
  const canCreate = hasRole(['Administrador', 'Coordinador', 'Funcionario'])
  const canArchive = isSupervisor(profile)

  const search = params.get('q') ?? ''
  const creating = params.get('nuevo') === '1' && canCreate
  const formOpen = creating || Boolean(editing)

  const refresh = () => invalidateExpedientQueries(queryClient)

  const closeForm = () => {
    saveMutation.reset()
    setFormDirty(false)
    setEditing(undefined)
    if (creating) updateParams({ nuevo: null })
  }

  const saveMutation = useMutation({
    mutationFn: async (values: ExpedientFormData) => {
      if (!user) throw new Error('La sesión expiró. Vuelve a iniciar sesión.')
      const official = officials.find((item) => item.uid === values.funcionarioAsignadoUid)
      const assignedOfficial = official
        ? { uid: official.uid, nombreCompleto: official.nombreCompleto }
        : editing?.funcionarioAsignado
      if (editing) {
        await updateExpedient(editing.id, values, user.uid, assignedOfficial)
        return { id: undefined, assignedOfficialName: assignedOfficial?.nombreCompleto }
      }
      const id = await createExpedient(values, user.uid, assignedOfficial)
      return { id, assignedOfficialName: assignedOfficial?.nombreCompleto }
    },
    onSuccess: async (result, values) => {
      await refresh()
      closeForm()
      toast({
        title: result.id ? `Expediente ${values.numeroRadicado} radicado` : 'Cambios guardados',
        description: result.assignedOfficialName
          ? `Se notificará por correo a ${result.assignedOfficialName} en máximo cinco minutos.`
          : result.id
            ? 'Continúa con la confirmación de recepción.'
            : undefined,
      })
      if (result.id) navigate(`/expedientes/${result.id}`)
    },
  })

  const archiveMutation = useMutation({
    mutationFn: (item: Expedient) => archiveExpedient(item.id, user!.uid, archiveReason.trim()),
    onSuccess: async (_, item) => {
      await refresh()
      closeArchive()
      toast({
        title: `Expediente ${item.numeroRadicado} archivado`,
        description: 'Lo encuentras en el Histórico.',
      })
    },
  })

  const openArchive = (item: Expedient) => {
    archiveMutation.reset()
    setArchiving(item)
  }
  const closeArchive = () => {
    archiveMutation.reset()
    setArchiving(undefined)
    setArchiveReason('')
  }

  const rows = useMemo(
    () =>
      expedients
        .filter(
          (item) =>
            matchesExpedientSearch(item, search) &&
            matchesDependency(item, dependency) &&
            matchesCorrespondence(item, correspondence) &&
            (!status || item.estado === status) &&
            (!priority || item.prioridad === priority),
        )
        .sort(byUrgency),
    [correspondence, dependency, expedients, priority, search, status],
  )
  const hasFilters = Boolean(search || dependency || correspondence || status || priority)

  return (
    <section className="mx-auto max-w-[1400px] space-y-6">
      <PageHeader
        kicker="Gestión documental"
        title="Expedientes"
        description="Expedientes activos, ordenados por urgencia del término de respuesta."
        actions={
          canCreate && (
            <Button onClick={() => updateParams({ nuevo: '1' })}>
              <FilePlus2 size={17} /> Radicar expediente
            </Button>
          )
        }
      />

      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-sm md:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(event) => setFilters({ q: event.target.value || null })}
            className="pl-9"
            placeholder="Buscar en trámite: radicado, solicitante, documento, predio, matrícula o asunto"
            aria-label="Buscar expedientes"
          />
        </div>
        <DependencyFilter
          className="md:w-48"
          value={dependency}
          onChange={(value) => setFilters({ area: value })}
        />
        <CorrespondenceFilter
          className="md:w-52"
          value={correspondence}
          onChange={(value) => setFilters({ correspondencia: value })}
        />
        <StatusFilter
          className="md:w-56"
          value={status}
          onChange={(value) => setFilters({ estado: value })}
        />
        <Select
          className="md:w-44"
          value={priority}
          onChange={(event) => setFilters({ prioridad: event.target.value })}
          aria-label="Prioridad"
        >
          <option value="">Toda prioridad</option>
          {EXPEDIENT_PRIORITIES.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </Select>
        {hasFilters && (
          <Button
            variant="ghost"
            onClick={() =>
              setFilters({
                q: null,
                area: null,
                correspondencia: null,
                estado: null,
                prioridad: null,
              })
            }
          >
            <X size={16} /> Limpiar
          </Button>
        )}
      </div>

      <ExpedientTable
        rows={rows}
        isLoading={isLoading}
        isError={isError}
        error={expedientsError}
        onRetry={() => void refetch()}
        page={page}
        onPageChange={setPage}
        empty={
          hasFilters ? (
            <EmptyState
              icon={Search}
              title="No hay expedientes activos que coincidan"
              description={
                <>
                  Si el expediente ya fue cerrado, búscalo en{' '}
                  <Link
                    to={
                      search
                        ? `/historico?${new URLSearchParams({ q: search, anio: ALL_YEARS })}`
                        : '/historico'
                    }
                    className="link"
                  >
                    el Histórico
                  </Link>
                  .
                </>
              }
            />
          ) : (
            <EmptyState
              icon={FolderOpen}
              title="Aún no hay expedientes activos"
              description="Radica el primero para empezar a controlar sus términos."
              action={
                canCreate && (
                  <Button onClick={() => updateParams({ nuevo: '1' })}>
                    <FilePlus2 size={17} /> Radicar expediente
                  </Button>
                )
              }
            />
          )
        }
        actions={(item) => (
          <>
            {canManageExpedient(profile, item) && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setEditing(item)}
                aria-label={`Editar ${item.numeroRadicado}`}
                title="Editar datos"
              >
                <Pencil size={16} />
              </Button>
            )}
            {canArchive && (
              <Button
                variant="ghost-destructive"
                size="icon"
                onClick={() => openArchive(item)}
                aria-label={`Archivar ${item.numeroRadicado}`}
                title="Archivar fuera del flujo"
              >
                <Archive size={16} />
              </Button>
            )}
          </>
        )}
      />

      <Dialog
        open={formOpen}
        onClose={closeForm}
        dirty={formDirty}
        size="xl"
        busy={saveMutation.isPending}
        kicker={editing ? `Radicado ${editing.numeroRadicado}` : 'Ventanilla de radicación'}
        title={editing ? 'Editar expediente' : 'Radicar nuevo expediente'}
        description="Los campos marcados con * son obligatorios. El término se calcula en días hábiles."
      >
        <ErrorAlert error={saveMutation.error} fallback="No fue posible guardar el expediente." />
        <ExpedientForm
          expedient={editing}
          canEditEntryFiling={isSupervisor(profile)}
          isSaving={saveMutation.isPending}
          onCancel={closeForm}
          onDirtyChange={handleDirtyChange}
          onSubmit={async (values) => {
            await saveMutation.mutateAsync(values).catch(() => undefined)
          }}
        />
      </Dialog>

      <ConfirmDialog
        open={Boolean(archiving)}
        title={`Archivar expediente ${archiving?.numeroRadicado ?? ''}`}
        confirmLabel="Archivar"
        tone="destructive"
        pending={archiveMutation.isPending}
        disabled={!archiveReason.trim()}
        error={archiveMutation.error}
        onCancel={closeArchive}
        onConfirm={() => archiving && archiveMutation.mutate(archiving)}
      >
        <p>
          El expediente sale de la bandeja sin completar el flujo y pasa al Histórico. Su historial
          y documentos se conservan.
        </p>
        <Field label="Motivo del archivo" required className="mt-4" hint="Queda en el historial.">
          <Textarea
            value={archiveReason}
            onChange={(event) => setArchiveReason(event.target.value)}
            placeholder="Ej. Desistimiento expreso del peticionario"
            className="min-h-20"
          />
        </Field>
      </ConfirmDialog>
    </section>
  )
}
