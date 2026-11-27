import { zodResolver } from '@hookform/resolvers/zod'
import { CalendarCheck2, Plus, Trash2 } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { useFieldArray, useForm, useWatch, type SubmitHandler } from 'react-hook-form'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  createExpedientSchema,
  type expedientSchema,
} from '@/features/expedients/schemas/expedient-schema'
import {
  CORRESPONDENCE_CLASSES,
  suggestCorrespondenceClass,
  getCorrespondenceClass,
} from '@/lib/correspondence'
import { calculateExpedientTimeline, toDateKey } from '@/lib/expedient-deadline'
import { INTAKE_CHANNELS } from '@/lib/intake-channels'
import { describeRemainingDays, formatLongDate } from '@/lib/format'
import { useBusinessConfiguration } from '@/hooks/use-business-configuration'
import { useProcedureTypes } from '@/hooks/use-procedure-types'
import { useAuth } from '@/hooks/use-auth'
import {
  DEFAULT_DEPENDENCY,
  DEPENDENCIES,
  getDependencyName,
  getExpedientDependency,
  toDependencyId,
  type DependencyId,
} from '@/lib/dependencies'
import { isSupervisor } from '@/lib/permissions'
import type { Expedient, ExpedientFormData } from '@/types/expedient'
import { APPLICANT_TYPES, EXPEDIENT_PRIORITIES } from '@/types/expedient'

type FormInput = z.input<typeof expedientSchema>
type FormValues = z.output<typeof expedientSchema>

interface ExpedientFormProps {
  expedient?: Expedient
  /** Al editar, solo Administrador y Coordinador corrigen el radicado de entrada. */
  canEditEntryFiling?: boolean
  isSaving: boolean
  onCancel: () => void
  onSubmit: (values: ExpedientFormData) => Promise<void>
  /** Avisa si hay algo diligenciado, para pedir confirmación antes de cerrar la ventana. */
  onDirtyChange?: (dirty: boolean) => void
}

const emptyApplicant = {
  nombre: '',
  documento: '',
  telefono: '',
  correo: '',
  tipoSolicitante: undefined,
}
const emptyProperty = {
  municipio: 'Girardota',
  numeroPredial: '',
  matriculaInmobiliaria: '',
  direccion: '',
}

function toDateInput(value?: { toDate: () => Date }): string {
  if (!value) return ''
  return toDateKey(value.toDate())
}

function getDefaultValues(expedient: Expedient | undefined, dependency: DependencyId): FormInput {
  return {
    dependencia: expedient ? getExpedientDependency(expedient) : dependency,
    clase: expedient ? getCorrespondenceClass(expedient) : 'Externa',
    numeroRadicado: expedient?.numeroRadicado ?? '',
    fechaRadicado: expedient ? toDateInput(expedient.fechaRadicado) : toDateKey(new Date()),
    fechaRecibido: toDateInput(expedient?.fechaRecibido),
    medioIngreso: expedient?.medioIngreso ?? '',
    tipoTramiteId: expedient?.tipoTramiteId ?? '',
    tipoTramite: expedient?.tipoTramite ?? '',
    asunto: expedient?.asunto ?? '',
    solicitantes: expedient?.solicitantes.length ? expedient.solicitantes : [emptyApplicant],
    // Los nuevos empiezan sin predio; al editar se conservan tal como están guardados.
    predios: expedient?.predios ?? [],
    funcionarioAsignadoUid: expedient?.funcionarioAsignado?.uid ?? '',
    prioridad: expedient?.prioridad,
    observacionesIniciales: expedient?.observacionesIniciales ?? '',
  }
}

function FormSection({
  step,
  title,
  description,
  children,
}: {
  step: number
  title: string
  description?: string
  children: ReactNode
}) {
  return (
    <section className="grid gap-4 border-t border-border pt-6 first:border-t-0 first:pt-0 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-8">
      <div className="flex gap-3 lg:block">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary lg:mb-2">
          {step}
        </span>
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          {description && (
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{description}</p>
          )}
        </div>
      </div>
      <div className="min-w-0 space-y-4">{children}</div>
    </section>
  )
}

function RepeatableCard({
  title,
  onRemove,
  children,
}: {
  title: string
  onRemove?: () => void
  children: ReactNode
}) {
  return (
    <div className="rounded-xl border border-border bg-muted/30 p-4">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm font-semibold text-slate-800">{title}</p>
        {onRemove && (
          <Button variant="ghost-destructive" size="sm" onClick={onRemove}>
            <Trash2 size={15} /> Quitar
          </Button>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </div>
  )
}

export function ExpedientForm({
  expedient,
  canEditEntryFiling = true,
  isSaving,
  onCancel,
  onSubmit,
  onDirtyChange,
}: ExpedientFormProps) {
  const entryFilingLocked = Boolean(expedient) && !canEditEntryFiling
  const { profile } = useAuth()
  // Cada quien registra en su área; solo Administración y Coordinación eligen o cambian el área.
  const ownDependency = toDependencyId(profile?.dependencia) ?? DEFAULT_DEPENDENCY
  const dependencyLocked = !isSupervisor(profile)
  const form = useForm<FormInput, unknown, FormValues>({
    resolver: zodResolver(
      createExpedientSchema(
        expedient && {
          numeroRadicado: expedient.numeroRadicado,
          clase: getCorrespondenceClass(expedient),
        },
      ),
    ),
    defaultValues: getDefaultValues(expedient, ownDependency),
    mode: 'onSubmit',
  })
  const errors = form.formState.errors
  const applicants = useFieldArray({ control: form.control, name: 'solicitantes' })
  const properties = useFieldArray({ control: form.control, name: 'predios' })
  const filingDate = useWatch({ control: form.control, name: 'fechaRadicado' })
  const procedureTypeId = useWatch({ control: form.control, name: 'tipoTramiteId' })
  const dependency = useWatch({ control: form.control, name: 'dependencia' })
  const internal = useWatch({ control: form.control, name: 'clase' }) === 'Interna'
  const { data: procedureTypes = [], isLoading: loadingTypes } = useProcedureTypes()
  const { data: configuration } = useBusinessConfiguration()
  const selectedType = procedureTypes.find((item) => item.id === procedureTypeId)
  // El tipo del expediente puede estar desactivado: se conserva como opción para poder editarlo.
  const keepsType =
    Boolean(expedient?.tipoTramiteId) && procedureTypeId === expedient?.tipoTramiteId
  const missingCurrentType =
    expedient?.tipoTramiteId && !procedureTypes.some((item) => item.id === expedient.tipoTramiteId)
      ? expedient
      : undefined
  const extensionDays = expedient?.diasAmpliacion ?? 0
  // Sin cambiar el tipo se respeta el término con que se registró (src/lib/expedient-edit.ts).
  const responseDays =
    keepsType && expedient?.diasTermino !== undefined
      ? expedient.diasTermino
      : selectedType?.diasRespuesta
  const keepsDeadline =
    keepsType &&
    Boolean(expedient?.fechaLimite) &&
    filingDate === (expedient && toDateKey(expedient.fechaRadicado.toDate()))
  const timeline =
    keepsDeadline && expedient?.fechaLimite
      ? {
          fechaLimite: expedient.fechaLimite.toDate(),
          diasRestantes: expedient.diasRestantes ?? 0,
        }
      : filingDate && responseDays !== undefined
        ? calculateExpedientTimeline(
            filingDate,
            responseDays + extensionDays,
            new Date(),
            configuration?.diasFestivos,
          )
        : undefined

  useEffect(() => {
    form.reset(getDefaultValues(expedient, ownDependency))
  }, [expedient, form, ownDependency])

  const isDirty = form.formState.isDirty
  useEffect(() => {
    onDirtyChange?.(isDirty)
  }, [isDirty, onDirtyChange])

  const submit: SubmitHandler<FormValues> = async (values) => {
    // La correspondencia interna no muestra documento ni calidad del solicitante: si quedaron
    // de cuando era externa, no se guardan.
    await onSubmit(
      // Solo al registrar: al editar no se borra nada que ya esté guardado.
      values.clase === 'Interna' && !expedient
        ? {
            ...values,
            solicitantes: values.solicitantes.map((applicant) => {
              const sender = { ...applicant }
              delete sender.documento
              delete sender.tipoSolicitante
              return sender
            }),
          }
        : values,
    )
  }

  return (
    <form className="space-y-6" onSubmit={form.handleSubmit(submit)} noValidate>
      <FormSection
        step={1}
        title="Radicación"
        description="Datos del radicado de entrada tal como aparecen en el sello o planilla."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Área"
            required
            className="sm:col-span-2"
            error={errors.dependencia?.message}
            hint={
              dependencyLocked
                ? 'Se registra en tu área. Solo Administración o Coordinación la cambian.'
                : 'Área de la Secretaría que atiende el expediente.'
            }
          >
            {dependencyLocked ? (
              <>
                <Input
                  readOnly
                  aria-readonly
                  className="cursor-not-allowed bg-muted text-slate-600"
                  value={getDependencyName(dependency)}
                />
                <input type="hidden" {...form.register('dependencia')} />
              </>
            ) : (
              <Select {...form.register('dependencia')}>
                {DEPENDENCIES.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.nombre}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label="Correspondencia"
            required
            error={errors.clase?.message}
            hint={
              internal
                ? 'De otra oficina de la Alcaldía, con radicado año-consecutivo.'
                : 'Radicada por Archivo (serie 100).'
            }
          >
            {entryFilingLocked ? (
              <>
                <Input
                  readOnly
                  aria-readonly
                  className="cursor-not-allowed bg-muted text-slate-600"
                  value={internal ? 'Interna' : 'Externa'}
                />
                <input type="hidden" {...form.register('clase')} />
              </>
            ) : (
              <Select {...form.register('clase')}>
                {CORRESPONDENCE_CLASSES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label="Radicado de entrada"
            required
            error={errors.numeroRadicado?.message}
            hint={
              expedient
                ? entryFilingLocked
                  ? 'Identifica el expediente y no cambia. Solo Administración o Coordinación lo corrigen.'
                  : 'Identifica el expediente. Las respuestas, traslados y ampliaciones se radican en cada paso y no lo reemplazan.'
                : undefined
            }
          >
            <Input
              placeholder={internal ? 'Ej. 2026-000125' : 'Ej. 20261000125'}
              readOnly={entryFilingLocked}
              aria-readonly={entryFilingLocked}
              className={
                entryFilingLocked ? 'cursor-not-allowed bg-muted text-slate-600' : undefined
              }
              {...form.register('numeroRadicado', {
                // El formato con guion es exclusivo de la interna: la clase se ajusta sola.
                onChange: (event) => {
                  const suggested = suggestCorrespondenceClass(event.target.value)
                  if (!entryFilingLocked && suggested && suggested !== form.getValues('clase'))
                    form.setValue('clase', suggested)
                },
              })}
            />
          </Field>
          <Field label="Fecha de radicado" required error={errors.fechaRadicado?.message}>
            <Input type="date" max={toDateKey(new Date())} {...form.register('fechaRadicado')} />
          </Field>
          <Field
            label="Fecha de recibido"
            hint="Informativa; no modifica el término."
            error={errors.fechaRecibido?.message}
          >
            <Input
              type="date"
              min={filingDate}
              max={toDateKey(new Date())}
              {...form.register('fechaRecibido')}
            />
          </Field>
          <Field label="Medio de ingreso">
            <Input
              list="intake-channels"
              placeholder="Selecciona o escribe"
              {...form.register('medioIngreso')}
            />
            <datalist id="intake-channels">
              {INTAKE_CHANNELS.map((channel) => (
                <option key={channel} value={channel} />
              ))}
            </datalist>
          </Field>
        </div>
      </FormSection>

      <FormSection
        step={2}
        title="Trámite y término"
        description="El tipo de trámite define los días hábiles de respuesta."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Tipo de trámite"
            required
            error={errors.tipoTramiteId?.message}
            hint={
              missingCurrentType && !loadingTypes
                ? 'Este tipo de trámite ya no está activo; el expediente lo conserva. Para nuevos expedientes elige otro.'
                : undefined
            }
          >
            <Select {...form.register('tipoTramiteId')}>
              <option value="">Selecciona el trámite</option>
              {missingCurrentType && (
                <option value={missingCurrentType.tipoTramiteId}>
                  {missingCurrentType.tipoTramite ?? 'Tipo de trámite actual'}
                  {loadingTypes ? '' : ' (inactivo)'}
                </option>
              )}
              {procedureTypes.map((type) => (
                <option key={type.id} value={type.id}>
                  {type.nombre} · {type.diasRespuesta} días hábiles
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Prioridad">
            <Select {...form.register('prioridad')}>
              <option value="">Sin prioridad</option>
              {EXPEDIENT_PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>
                  {priority}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Asunto"
            className="sm:col-span-2"
            hint="Resumen corto de lo que se solicita."
          >
            <Input
              placeholder="Ej. Rectificación de área del predio"
              {...form.register('asunto')}
            />
          </Field>
        </div>
        {timeline && (
          <div className="flex items-start gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4">
            <CalendarCheck2 size={20} className="mt-0.5 shrink-0 text-primary" />
            <div className="text-sm">
              <p className="font-semibold text-slate-900">
                Fecha límite: <span>{formatLongDate(timeline.fechaLimite)}</span>
              </p>
              <p className="mt-0.5 text-muted-foreground">
                {responseDays} días hábiles
                {extensionDays ? ` + ${extensionDays} de ampliación` : ''}, sin sábados, domingos ni
                festivos de Colombia. {describeRemainingDays(timeline.diasRestantes)}.
              </p>
            </div>
          </div>
        )}
      </FormSection>

      <FormSection
        step={3}
        title={internal ? 'Remitente' : 'Solicitantes'}
        description={
          internal
            ? 'Oficina o funcionario de la Alcaldía que envía la correspondencia.'
            : 'Personas que presentan la petición y a quienes se dirige la respuesta.'
        }
      >
        {applicants.fields.map((field, index) => (
          <RepeatableCard
            key={field.id}
            title={internal ? `Remitente ${index + 1}` : `Solicitante ${index + 1}`}
            onRemove={applicants.fields.length > 1 ? () => applicants.remove(index) : undefined}
          >
            <Field
              label={internal ? 'Dependencia o funcionario remitente' : 'Nombre completo'}
              required={internal && index === 0}
              className={internal ? 'sm:col-span-2' : undefined}
              error={errors.solicitantes?.[index]?.nombre?.message}
            >
              <Input {...form.register(`solicitantes.${index}.nombre`)} />
            </Field>
            {!internal && (
              <>
                <Field label="Calidad en que actúa">
                  <Select {...form.register(`solicitantes.${index}.tipoSolicitante`)}>
                    <option value="">Selecciona una opción</option>
                    {APPLICANT_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Documento de identidad">
                  <Input
                    inputMode="numeric"
                    {...form.register(`solicitantes.${index}.documento`)}
                  />
                </Field>
              </>
            )}
            <Field label="Teléfono">
              <Input type="tel" {...form.register(`solicitantes.${index}.telefono`)} />
            </Field>
            <Field
              label="Correo para notificaciones"
              className="sm:col-span-2"
              error={errors.solicitantes?.[index]?.correo?.message}
            >
              <Input type="email" {...form.register(`solicitantes.${index}.correo`)} />
            </Field>
          </RepeatableCard>
        ))}
        {!internal && (
          <Button variant="outline" size="sm" onClick={() => applicants.append(emptyApplicant)}>
            <Plus size={16} /> Agregar solicitante
          </Button>
        )}
      </FormSection>

      <FormSection
        step={4}
        title="Predios (opcional)"
        description="Solo si el trámite se refiere a un predio: identificación catastral y registral."
      >
        {properties.fields.map((field, index) => (
          <RepeatableCard
            key={field.id}
            title={`Predio ${index + 1}`}
            onRemove={() => properties.remove(index)}
          >
            <Field label="Número predial">
              <Input {...form.register(`predios.${index}.numeroPredial`)} />
            </Field>
            <Field label="Matrícula inmobiliaria">
              <Input
                placeholder="Ej. 012-34567"
                {...form.register(`predios.${index}.matriculaInmobiliaria`)}
              />
            </Field>
            <Field label="Dirección o vereda">
              <Input {...form.register(`predios.${index}.direccion`)} />
            </Field>
            <Field label="Municipio">
              <Input {...form.register(`predios.${index}.municipio`)} />
            </Field>
          </RepeatableCard>
        ))}
        <Button variant="outline" size="sm" onClick={() => properties.append(emptyProperty)}>
          <Plus size={16} /> Agregar predio
        </Button>
      </FormSection>

      <FormSection step={5} title="Observaciones">
        <Field label="Observaciones iniciales">
          <Textarea {...form.register('observacionesIniciales')} />
        </Field>
      </FormSection>

      <div className="sticky -bottom-5 -mx-5 flex flex-col-reverse gap-2 border-t border-border bg-card/95 px-5 py-4 backdrop-blur sm:-mx-6 sm:flex-row sm:justify-end sm:px-6">
        <Button variant="outline" onClick={onCancel} disabled={isSaving}>
          Cancelar
        </Button>
        <Button type="submit" disabled={isSaving}>
          {isSaving ? 'Guardando…' : expedient ? 'Guardar cambios' : 'Radicar expediente'}
        </Button>
      </div>
    </form>
  )
}
