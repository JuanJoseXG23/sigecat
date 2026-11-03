import type Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'
import type { AssistantEffort, AssistantModel, TokenUsage } from '../../src/types/assistant'
import { HttpError } from './errors'
import { ANALYSIS_REQUEST } from './prompts'

/** Mismo contenido que PetitionAnalysis (src/types/assistant.ts) más la transcripción. */
export const PetitionAnalysisSchema = z.object({
  resumen: z.string(),
  tipoPeticion: z.string(),
  pretensiones: z.array(z.string()),
  terminoSugerido: z.object({ dias: z.number().int(), fundamento: z.string() }),
  dependenciaSugerida: z.string().optional(),
  faltantes: z.array(z.string()),
  alertas: z.array(z.string()),
  borrador: z.string(),
  textoPeticion: z.string(),
})
export type AnalysisOutput = z.infer<typeof PetitionAnalysisSchema>

// Si el modelo declina una consulta por sus filtros de seguridad, la API la repite sola con
// el modelo de respaldo adecuado.
const FALLBACK: { betas: Anthropic.Beta.AnthropicBeta[]; fallbacks: 'default' } = {
  betas: ['server-side-fallback-2026-07-01'],
  fallbacks: 'default',
}

const FAILED = 'No se pudo analizar; intenta de nuevo.'

type Message = Anthropic.Beta.BetaMessage

/**
 * Una respuesta cortada por largo no se arregla reintentando (se cobraría igual): `tooLong`
 * dice qué hacer distinto. Una negativa del modelo sí puede reintentarse.
 */
function ensureComplete(message: Message, tooLong: string): void {
  if (message.stop_reason === 'max_tokens') {
    console.error('Respuesta cortada por largo', message.usage)
    throw new HttpError(422, tooLong)
  }
  if (message.stop_reason === 'refusal') {
    console.error('Respuesta rechazada', message.stop_details)
    throw new HttpError(502, FAILED)
  }
}

const TOO_LONG = {
  analysis:
    'La petición es muy extensa para analizarla completa. Si trae anexos largos, adjunta solo el escrito de la petición.',
  answer:
    'La respuesta salió demasiado larga. Haz una pregunta más corta o pide la respuesta por partes.',
  transcription: 'El documento es muy extenso para transcribirlo: pega el texto directamente.',
  anonymized: 'El texto es muy extenso: divídelo en partes.',
}

function textOf(message: Message, tooLong: string): string {
  ensureComplete(message, tooLong)
  const text = message.content
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('')
    .trim()
  if (!text) throw new HttpError(502, FAILED)
  return text
}

export function toUsage(usage: Message['usage']): TokenUsage {
  return {
    entrada: usage.input_tokens,
    salida: usage.output_tokens,
    cache: (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0),
  }
}

interface ModelOptions {
  model: AssistantModel
  effort: AssistantEffort
  system: Anthropic.Beta.BetaTextBlockParam[]
}

export async function analyzePetition(
  client: Anthropic,
  options: ModelOptions & { expedientContext: string; fileId: string },
): Promise<{ analysis: AnalysisOutput; usage: TokenUsage }> {
  const message = await client.beta.messages.parse({
    ...FALLBACK,
    model: options.model,
    max_tokens: 16000,
    system: options.system,
    output_config: {
      effort: options.effort,
      format: betaZodOutputFormat(PetitionAnalysisSchema),
    },
    messages: [
      {
        role: 'user',
        content: [
          { type: 'document', source: { type: 'file', file_id: options.fileId } },
          {
            type: 'text',
            text: `Expediente:\n${options.expedientContext}\n\n${ANALYSIS_REQUEST}`,
          },
        ],
      },
    ],
  })
  ensureComplete(message, TOO_LONG.analysis)
  if (!message.parsed_output) throw new HttpError(502, FAILED)
  return { analysis: message.parsed_output, usage: toUsage(message.usage) }
}

export async function answerQuestion(
  client: Anthropic,
  options: ModelOptions & { messages: Anthropic.Beta.BetaMessageParam[] },
): Promise<{ text: string; usage: TokenUsage }> {
  const message = await client.beta.messages.create({
    ...FALLBACK,
    model: options.model,
    max_tokens: 8000,
    system: options.system,
    output_config: { effort: options.effort },
    messages: options.messages,
  })
  return { text: textOf(message, TOO_LONG.answer), usage: toUsage(message.usage) }
}

/** Texto literal de una plantilla en PDF; los espacios para rellenar quedan entre corchetes. */
export async function transcribePdf(
  client: Anthropic,
  options: { model: AssistantModel; fileId: string },
): Promise<string> {
  const message = await client.beta.messages.create({
    ...FALLBACK,
    model: options.model,
    max_tokens: 16000,
    output_config: { effort: 'low' },
    messages: [
      {
        role: 'user',
        content: [
          { type: 'document', source: { type: 'file', file_id: options.fileId } },
          {
            type: 'text',
            text: 'Transcribe este documento tal como está, sin resumir ni corregir. Donde haya espacios en blanco o líneas para rellenar, escribe entre corchetes qué va ahí, por ejemplo [NOMBRE DEL SOLICITANTE]. Responde solo con la transcripción.',
          },
        ],
      },
    ],
  })
  return textOf(message, TOO_LONG.transcription)
}

/** El mismo texto, con los datos personales reemplazados por campos entre corchetes. */
export async function anonymizeText(
  client: Anthropic,
  options: { model: AssistantModel; text: string },
): Promise<string> {
  const message = await client.beta.messages.create({
    ...FALLBACK,
    model: options.model,
    max_tokens: 16000,
    output_config: { effort: 'low' },
    messages: [
      {
        role: 'user',
        content: `Reemplaza en el texto los datos personales por campos entre corchetes: nombres de personas por [NOMBRE], cédulas y NIT por [DOCUMENTO], direcciones por [DIRECCIÓN], teléfonos por [TELÉFONO], correos por [CORREO], matrículas inmobiliarias por [MATRÍCULA] y números prediales por [NÚMERO PREDIAL]. No cambies nada más: ni redacción, ni normas, ni nombres de entidades. Responde solo con el texto.\n\n<texto>\n${options.text}\n</texto>`,
      },
    ],
  })
  return textOf(message, TOO_LONG.anonymized)
}
