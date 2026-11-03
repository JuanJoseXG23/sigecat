import { collection, doc, getDocs, serverTimestamp, updateDoc } from 'firebase/firestore'
import { auth, firestore } from '@/services/firebase'
import type { AnalysisRecord, AssistantMessage } from '@/types/assistant'

/**
 * El asistente corre en un Worker de Cloudflare (`worker/`), que guarda la clave de Anthropic
 * y escribe los resultados en Firestore con la sesión del usuario. Aquí solo se le envía la
 * solicitud con el token de Firebase y se leen los resultados como cualquier otro dato.
 */
const ASSISTANT_URL = import.meta.env.VITE_ASSISTANT_URL as string | undefined
export const MAX_PDF_BYTES = 32 * 1024 * 1024

async function callAssistant(path: string, init: RequestInit): Promise<Record<string, unknown>> {
  if (!ASSISTANT_URL) throw new Error('El asistente no está configurado en esta versión.')
  const user = auth.currentUser
  if (!user) throw new Error('Vuelve a iniciar sesión.')
  let response: Response
  try {
    response = await fetch(`${ASSISTANT_URL}${path}`, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${await user.getIdToken()}` },
    })
  } catch {
    throw new Error('No hay conexión con el asistente. Revisa tu internet e intenta de nuevo.')
  }
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) throw new Error(String(body.error ?? 'El asistente no respondió.'))
  return body
}

/** Error del archivo antes de enviarlo, o null si se puede analizar. */
export function getPdfError(file: File): string | null {
  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'))
    return 'Elige un archivo PDF.'
  if (file.size > MAX_PDF_BYTES) return 'El PDF debe pesar máximo 32 MB.'
  return null
}

async function sendPdf(path: string, file: File): Promise<Record<string, unknown>> {
  const error = getPdfError(file)
  if (error) throw new Error(error)
  return callAssistant(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf' },
    body: file,
  })
}

/** Analiza la petición; devuelve el id del análisis ya guardado en el expediente. */
export async function requestAnalysis(expedientId: string, file: File): Promise<string> {
  const query = new URLSearchParams({ expedienteId: expedientId, nombre: file.name })
  const body = await sendPdf(`/analizar?${query}`, file)
  return String(body.analisisId)
}

export async function askAssistant(
  expedientId: string,
  analysisId: string,
  question: string,
): Promise<void> {
  await callAssistant('/preguntar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expedienteId: expedientId, analisisId: analysisId, pregunta: question }),
  })
}

/** Texto de una plantilla en PDF (también escaneada). No se guarda en ningún lado. */
export async function transcribeTemplate(file: File): Promise<string> {
  const body = await sendPdf(`/transcribir?${new URLSearchParams({ nombre: file.name })}`, file)
  return String(body.texto)
}

export async function anonymizeExample(text: string): Promise<string> {
  const body = await callAssistant('/anonimizar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ texto: text }),
  })
  return String(body.texto)
}

const analysesOf = (expedientId: string) =>
  collection(firestore, 'expedientes', expedientId, 'analisisIA')

/** Análisis del expediente, del más reciente al más antiguo. */
export async function listAnalyses(expedientId: string): Promise<AnalysisRecord[]> {
  const snapshot = await getDocs(analysesOf(expedientId))
  return snapshot.docs
    .map((item) => ({ ...(item.data() as Omit<AnalysisRecord, 'id'>), id: item.id }))
    .sort((a, b) => (b.fecha?.toMillis() ?? 0) - (a.fecha?.toMillis() ?? 0))
}

/** Conversación de un análisis en orden; pregunta y respuesta comparten la hora. */
export async function listMessages(
  expedientId: string,
  analysisId: string,
): Promise<AssistantMessage[]> {
  const snapshot = await getDocs(collection(analysesOf(expedientId), analysisId, 'mensajes'))
  const rank = (message: AssistantMessage) => (message.autor === 'Funcionario' ? 0 : 1)
  return snapshot.docs
    .map((item) => ({ ...(item.data() as Omit<AssistantMessage, 'id'>), id: item.id }))
    .sort(
      (a, b) =>
        (a.fecha?.toMillis() ?? Infinity) - (b.fecha?.toMillis() ?? Infinity) || rank(a) - rank(b),
    )
}

export async function rateAnalysis(
  expedientId: string,
  analysisId: string,
  rating: { util: boolean; comentario?: string },
  uid: string,
): Promise<void> {
  const comment = rating.comentario?.trim()
  await updateDoc(doc(analysesOf(expedientId), analysisId), {
    calificacion: {
      util: rating.util,
      ...(comment ? { comentario: comment.slice(0, 500) } : {}),
      uid,
      fecha: serverTimestamp(),
    },
  })
}
