import { Save } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Alert, ErrorAlert, LoadingState } from '@/components/ui/feedback'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/components/ui/toast-context'
import {
  useAssistantConfig,
  useAssistantStorage,
  useSaveAssistantConfig,
} from '@/hooks/use-training'
import { MODEL_NAMES } from '@/lib/assistant'
import {
  estimateAnalysisCostUsd,
  getManualStatus,
  MANUAL_BLOCK_TOKENS,
  MANUAL_WARNING_TOKENS,
} from '@/lib/training'
import type { AssistantSettings } from '@/services/training.service'
import { ASSISTANT_EFFORTS, ASSISTANT_MODELS, type AssistantConfig } from '@/types/assistant'

const EFFORT_LABELS = { low: 'Bajo (más rápido)', medium: 'Medio', high: 'Alto (más detallado)' }
const FIRESTORE_FREE_BYTES = 1024 ** 3
const number = new Intl.NumberFormat('es-CO')

function SettingsForm({ config }: { config: AssistantConfig }) {
  const toast = useToast()
  const save = useSaveAssistantConfig()
  const storage = useAssistantStorage(config.partesManual, true)
  const [form, setForm] = useState<AssistantSettings>({
    modelo: config.modelo,
    esfuerzo: config.esfuerzo,
    limiteAnalisisDiario: config.limiteAnalisisDiario,
    limitePreguntasDiario: config.limitePreguntasDiario,
    instruccionesBase: config.instruccionesBase,
  })
  const status = getManualStatus(config.tokensManual)
  const cost = estimateAnalysisCostUsd(config.tokensManual, form.modelo)

  return (
    <div className="space-y-5">
      <ErrorAlert error={save.error} fallback="No fue posible guardar la configuración." />

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-white p-4">
          <p className="text-xs text-muted-foreground">Tamaño del manual</p>
          <p className="text-lg font-semibold text-slate-900">
            {number.format(config.tokensManual)} tokens
          </p>
          <p className="text-xs text-muted-foreground">Versión {config.versionManual}</p>
        </div>
        <div className="rounded-xl border border-border bg-white p-4">
          <p className="text-xs text-muted-foreground">Costo estimado por análisis</p>
          <p className="text-lg font-semibold text-slate-900">hasta {cost.toFixed(3)} USD</p>
          <p className="text-xs text-muted-foreground">Con {MODEL_NAMES[form.modelo]}</p>
        </div>
        <div className="rounded-xl border border-border bg-white p-4">
          <p className="text-xs text-muted-foreground">Espacio en Firestore</p>
          <p className="text-lg font-semibold text-slate-900">
            {storage.data
              ? `${(storage.data.bytes / 1024 / 1024).toFixed(1)} MB`
              : storage.isLoading
                ? '…'
                : '—'}
          </p>
          <p className="text-xs text-muted-foreground">
            {storage.data
              ? `${number.format(storage.data.analyses)} análisis · ${((storage.data.bytes / FIRESTORE_FREE_BYTES) * 100).toFixed(2)} % del gratuito`
              : 'De 1 GB gratuito'}
          </p>
        </div>
      </div>

      {status === 'aviso' && (
        <Alert tone="warning" title="El manual está creciendo">
          Pasó de {number.format(MANUAL_WARNING_TOKENS)} tokens: cada análisis cuesta más. Considera
          desactivar aportes repetidos o que ya no apliquen.
        </Alert>
      )}
      {status === 'bloqueado' && (
        <Alert tone="error" title="El manual llegó a su tamaño máximo">
          Con {number.format(MANUAL_BLOCK_TOKENS)} tokens o más no se pueden aprobar aportes nuevos.
          Desactiva algunos en «Lo que sabe el asistente».
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Modelo" hint="Opus razona mejor y cuesta el doble que Sonnet.">
          <Select
            value={form.modelo}
            onChange={(event) =>
              setForm({ ...form, modelo: event.target.value as AssistantSettings['modelo'] })
            }
          >
            {ASSISTANT_MODELS.map((model) => (
              <option key={model} value={model}>
                {MODEL_NAMES[model]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Esfuerzo" hint="Más esfuerzo, respuestas más cuidadosas y algo más caras.">
          <Select
            value={form.esfuerzo}
            onChange={(event) =>
              setForm({ ...form, esfuerzo: event.target.value as AssistantSettings['esfuerzo'] })
            }
          >
            {ASSISTANT_EFFORTS.map((effort) => (
              <option key={effort} value={effort}>
                {EFFORT_LABELS[effort]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Análisis por persona al día">
          <Input
            type="number"
            min={1}
            max={500}
            value={form.limiteAnalisisDiario}
            onChange={(event) =>
              setForm({ ...form, limiteAnalisisDiario: Number(event.target.value) })
            }
          />
        </Field>
        <Field label="Preguntas por persona al día">
          <Input
            type="number"
            min={1}
            max={500}
            value={form.limitePreguntasDiario}
            onChange={(event) =>
              setForm({ ...form, limitePreguntasDiario: Number(event.target.value) })
            }
          />
        </Field>
      </div>

      <Field
        label="Instrucciones base"
        hint="Vacío usa las instrucciones por defecto (rol, Ley 1755 de 2015 y reglas de redacción). Cámbialas solo si sabes lo que quieres ajustar."
      >
        <Textarea
          rows={8}
          value={form.instruccionesBase}
          onChange={(event) => setForm({ ...form, instruccionesBase: event.target.value })}
        />
      </Field>

      <div className="flex justify-end">
        <Button
          disabled={save.isPending}
          onClick={() =>
            save.mutate(form, {
              onSuccess: () => toast({ tone: 'success', title: 'Configuración guardada' }),
            })
          }
        >
          <Save size={16} /> {save.isPending ? 'Guardando…' : 'Guardar'}
        </Button>
      </div>
    </div>
  )
}

/** Configuración del asistente: solo el Administrador. */
export function AssistantSettingsPanel() {
  const config = useAssistantConfig()
  if (config.isLoading) return <LoadingState />
  if (!config.data)
    return <ErrorAlert error={config.error} fallback="No fue posible cargar la configuración." />
  return <SettingsForm config={config.data} />
}
