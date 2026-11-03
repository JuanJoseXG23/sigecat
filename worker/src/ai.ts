import Anthropic, { toFile } from '@anthropic-ai/sdk'
import { analyzePetition, anonymizeText, answerQuestion, transcribePdf } from './claude'
import { HttpError } from './errors'
import type { AssistantAI } from './routes'

const UNREADABLE_PDF =
  'El PDF no se pudo leer: revisa que no tenga contraseña y tenga máximo 100 páginas.'

/** Traduce los errores de la API a mensajes para el funcionario; el detalle va al registro. */
async function translated<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof HttpError) throw error
    console.error('Anthropic', error)
    if (error instanceof Anthropic.BadRequestError) throw new HttpError(400, UNREADABLE_PDF)
    if (error instanceof Anthropic.RateLimitError)
      throw new HttpError(503, 'El asistente está ocupado. Intenta en un minuto.')
    if (
      error instanceof Anthropic.AuthenticationError ||
      error instanceof Anthropic.PermissionDeniedError
    )
      throw new HttpError(503, 'El asistente no está configurado. Avisa al Administrador.')
    throw new HttpError(502, 'No se pudo analizar; intenta de nuevo.')
  }
}

export function createAnthropicAI(apiKey: string): AssistantAI {
  const client = new Anthropic({ apiKey })
  return {
    uploadPdf: (body, name) =>
      translated(async () => {
        const file = await client.files.upload({
          file: await toFile(body, name, { type: 'application/pdf' }),
        })
        return file.id
      }),
    deleteFile: async (fileId) => {
      await client.files.delete(fileId)
    },
    analyze: (options) => translated(() => analyzePetition(client, options)),
    answer: (options) => translated(() => answerQuestion(client, options)),
    transcribe: (options) => translated(() => transcribePdf(client, options)),
    anonymize: (options) => translated(() => anonymizeText(client, options)),
  }
}
