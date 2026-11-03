import { Eraser, FileText, FileUp, Send } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Alert, ErrorAlert } from '@/components/ui/feedback'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/components/ui/toast-context'
import { useAuth } from '@/hooks/use-auth'
import { useProcedureTypes } from '@/hooks/use-procedure-types'
import { useSaveContribution } from '@/hooks/use-training'
import { CONTENT_LIMITS, extractPlaceholders, getContributionError } from '@/lib/training'
import { anonymizeExample, transcribeTemplate } from '@/services/assistant.service'
import { CONTRIBUTION_TYPES, type ContributionInput } from '@/types/assistant'
import { TYPE_HELP, TYPE_LABELS } from './contribution-labels'
import { extractDocxText } from './docx-text'

const EMPTY: ContributionInput = { tipo: 'Plantilla', titulo: '', cuandoSeUsa: '', contenido: '' }

interface ContributionFormProps {
  initial?: Partial<ContributionInput>
  /** Al editar un aporte propio pendiente o devuelto. */
  editingId?: string
  onSaved: () => void
  onCancel?: () => void
}

/** Formulario para enseñarle algo al asistente; queda Pendiente hasta que se apruebe. */
export function ContributionForm({ initial, editingId, onSaved, onCancel }: ContributionFormProps) {
  const toast = useToast()
  const { profile } = useAuth()
  const procedureTypes = useProcedureTypes()
  const [input, setInput] = useState<ContributionInput>({ ...EMPTY, ...initial })
  const [reviewed, setReviewed] = useState(false)
  const [reading, setReading] = useState<string>()
  const [readError, setReadError] = useState<string>()
  const save = useSaveContribution(
    profile ? { uid: profile.uid, nombreCompleto: profile.nombreCompleto } : undefined,
  )
  const set = (patch: Partial<ContributionInput>) =>
    setInput((current) => ({ ...current, ...patch }))
  const missing =
    getContributionError(input) ??
    (input.tipo === 'Ejemplo' && !reviewed ? 'Confirma que no quedan datos personales.' : null)
  const placeholders = extractPlaceholders(input.contenido)
  const isCorrection = input.tipo === 'Correccion'

  /** Llena el contenido con lo que devuelve `read`, mostrando el progreso. */
  const fill = async (label: string, read: () => Promise<string>) => {
    setReading(label)
    setReadError(undefined)
    try {
      set({ contenido: await read() })
      setReviewed(false)
    } catch (error) {
      setReadError(error instanceof Error ? error.message : 'No fue posible leer el archivo.')
    } finally {
      setReading(undefined)
    }
  }

  const pickFile = (accept: string, read: (file: File) => Promise<string>, label: string) => {
    const picker = document.createElement('input')
    picker.type = 'file'
    picker.accept = accept
    picker.onchange = () => {
      const file = picker.files?.[0]
      if (file) void fill(label, () => read(file))
    }
    picker.click()
  }

  const submit = () => {
    if (missing || save.isPending) return
    save.mutate(
      { id: editingId, input },
      {
        onSuccess: () => {
          toast({
            tone: 'success',
            title: 'Aporte enviado',
            description: 'El Administrador lo revisará antes de que el asistente lo use.',
          })
          onSaved()
        },
      },
    )
  }

  const busy = Boolean(reading) || save.isPending

  return (
    <div className="space-y-4">
      <ErrorAlert error={save.error} fallback="No fue posible guardar el aporte." />
      {readError && <Alert tone="error">{readError}</Alert>}

      <Field label="Qué vas a enseñar" required hint={TYPE_HELP[input.tipo]}>
        <Select
          value={input.tipo}
          disabled={Boolean(editingId) || isCorrection}
          onChange={(event) => set({ tipo: event.target.value as ContributionInput['tipo'] })}
        >
          {CONTRIBUTION_TYPES.filter((type) => type !== 'Correccion' || isCorrection).map(
            (type) => (
              <option key={type} value={type}>
                {TYPE_LABELS[type]}
              </option>
            ),
          )}
        </Select>
      </Field>

      {isCorrection && (
        <Alert tone="info">
          Corrección del análisis de un expediente. Escribe lo que el asistente debió decir; el
          Administrador lo revisará.
        </Alert>
      )}

      <Field label="Título" required>
        <Input
          value={input.titulo}
          maxLength={120}
          onChange={(event) => set({ titulo: event.target.value })}
          placeholder="Ej. Respuesta a solicitud de paz y salvo predial"
        />
      </Field>

      <Field label="Cuándo se usa" required>
        <Textarea
          rows={2}
          value={input.cuandoSeUsa}
          maxLength={500}
          onChange={(event) => set({ cuandoSeUsa: event.target.value })}
          placeholder="Ej. Cuando el ciudadano pide el paz y salvo del impuesto predial de su predio."
        />
      </Field>

      {(input.tipo === 'Plantilla' || input.tipo === 'Ejemplo') && (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => pickFile('.docx', extractDocxText, 'Leyendo el Word…')}
          >
            <FileText size={15} /> Subir Word
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              pickFile('application/pdf,.pdf', transcribeTemplate, 'Transcribiendo el PDF…')
            }
          >
            <FileUp size={15} /> Subir PDF
          </Button>
          <p className="self-center text-xs text-muted-foreground">
            o pega el texto abajo. El archivo no se guarda: solo el texto.
          </p>
        </div>
      )}

      <Field
        label="Contenido"
        required
        hint={reading ?? `${input.contenido.trim().length}/${CONTENT_LIMITS.max} caracteres.`}
      >
        <Textarea
          rows={12}
          value={input.contenido}
          disabled={busy}
          maxLength={CONTENT_LIMITS.max}
          onChange={(event) => {
            set({ contenido: event.target.value })
            setReviewed(false)
          }}
          placeholder="Escribe o pega aquí el texto. Marca los datos que cambian entre corchetes: [NOMBRE DEL SOLICITANTE]."
        />
      </Field>

      {placeholders.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          Campos variables:
          {placeholders.map((item) => (
            <Badge key={item} variant="info">
              [{item}]
            </Badge>
          ))}
        </div>
      )}

      {input.tipo === 'Ejemplo' && (
        <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !input.contenido.trim()}
            onClick={() =>
              void fill('Quitando datos personales…', () => anonymizeExample(input.contenido))
            }
          >
            <Eraser size={15} /> Quitar datos personales
          </Button>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={reviewed}
              onChange={(event) => setReviewed(event.target.checked)}
            />
            Revisé el texto y no quedan nombres, documentos, direcciones ni otros datos personales.
          </label>
        </div>
      )}

      <Field
        label="Tipos de trámite a los que aplica"
        hint="Si no marcas ninguno, el asistente lo tiene en cuenta en todos los análisis. Marcarlos ahorra costo: solo se usa en esos trámites."
      >
        <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto rounded-xl border border-input p-3">
          {procedureTypes.data
            ?.filter((type) => type.activo || input.tiposTramite?.includes(type.id))
            .map((type) => {
              const checked = input.tiposTramite?.includes(type.id) ?? false
              return (
                <label key={type.id} className="flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      set({
                        tiposTramite: checked
                          ? input.tiposTramite?.filter((id) => id !== type.id)
                          : [...(input.tiposTramite ?? []), type.id],
                      })
                    }
                  />
                  {type.nombre}
                </label>
              )
            }) ?? <span className="text-sm text-muted-foreground">Cargando tipos de trámite…</span>}
        </div>
      </Field>

      <Field label="Enlace del original en OneDrive" hint="Opcional, para dejar la referencia.">
        <Input
          value={input.enlaceOneDrive ?? ''}
          onChange={(event) => set({ enlaceOneDrive: event.target.value })}
          placeholder="https://girardotaa-my.sharepoint.com/…"
        />
      </Field>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {missing && (input.titulo || input.contenido) && (
          <p className="mr-auto text-sm text-muted-foreground">
            <span className="font-medium text-amber-700">Falta:</span> {missing}
          </p>
        )}
        {onCancel && (
          <Button variant="outline" onClick={onCancel} disabled={save.isPending}>
            Cancelar
          </Button>
        )}
        <Button disabled={busy || Boolean(missing)} onClick={submit}>
          <Send size={16} />
          {save.isPending ? 'Enviando…' : 'Enviar a revisión'}
        </Button>
      </div>
    </div>
  )
}
