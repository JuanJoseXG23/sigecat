import {
  addDoc,
  collection,
  collectionGroup,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  increment,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore'
import { DEFAULT_ASSISTANT_CONFIG } from '@/lib/assistant'
import {
  compileManualSections,
  getContributionError,
  getManualStatus,
  manualPartIds,
} from '@/lib/training'
import { firestore } from '@/services/firebase'
import type {
  AssistantConfig,
  Contribution,
  ContributionInput,
  ContributionStatus,
} from '@/types/assistant'

const CONTRIBUTIONS = 'aportesIA'
const MANUAL = 'manualIA'
const CONFIG_PATH = ['configuracion', 'asistenteIA'] as const

type Person = { uid: string; nombreCompleto: string }

/** Campos del aporte listos para guardar: sin espacios de más y sin opcionales vacíos. */
function toFields(input: ContributionInput) {
  const error = getContributionError(input)
  if (error) throw new Error(error)
  const link = input.enlaceOneDrive?.trim()
  return {
    tipo: input.tipo,
    titulo: input.titulo.trim(),
    cuandoSeUsa: input.cuandoSeUsa.trim(),
    contenido: input.contenido.trim(),
    ...(link ? { enlaceOneDrive: link } : {}),
    ...(input.expedienteId ? { expedienteId: input.expedienteId } : {}),
    ...(input.analisisId ? { analisisId: input.analisisId } : {}),
    ...(input.tiposTramite?.length ? { tiposTramite: input.tiposTramite } : {}),
  }
}

export async function createContribution(
  input: ContributionInput,
  author: Person,
): Promise<string> {
  const ref = await addDoc(collection(firestore, CONTRIBUTIONS), {
    ...toFields(input),
    estado: 'Pendiente',
    autor: author,
    fecha: serverTimestamp(),
  })
  return ref.id
}

/** El autor corrige su aporte pendiente o devuelto; vuelve a quedar Pendiente. */
export async function updateOwnContribution(id: string, input: ContributionInput): Promise<void> {
  // El autor no cambia el tipo: las reglas lo impiden.
  const fields: Partial<ReturnType<typeof toFields>> = toFields(input)
  delete fields.tipo
  await updateDoc(doc(firestore, CONTRIBUTIONS, id), { ...fields, estado: 'Pendiente' })
}

async function listWhere(...conditions: Parameters<typeof where>[]): Promise<Contribution[]> {
  const snapshot = await getDocs(
    query(
      collection(firestore, CONTRIBUTIONS),
      ...conditions.map((condition) => where(...condition)),
    ),
  )
  return snapshot.docs
    .map((item) => ({ ...(item.data() as Omit<Contribution, 'id'>), id: item.id }))
    .sort((a, b) => (b.fecha?.toMillis() ?? 0) - (a.fecha?.toMillis() ?? 0))
}

export const listMyContributions = (uid: string) => listWhere(['autor.uid', '==', uid])
/** Solo el Administrador: las reglas no dejan a nadie más listar lo pendiente. */
export const listPendingContributions = () => listWhere(['estado', '==', 'Pendiente'])
export const listApprovedContributions = () => listWhere(['estado', '==', 'Aprobado'])

/**
 * Aprueba, devuelve o desactiva un aporte. Al aprobar o desactivar, el manual se recompila
 * con todos los aprobados y se guarda en el mismo lote que el aporte, junto con su nueva
 * versión: o cambia todo o nada.
 */
export async function reviewContribution(
  id: string,
  decision: Extract<ContributionStatus, 'Aprobado' | 'Devuelto' | 'Desactivado'>,
  reviewer: Person,
  comentario?: string,
  edited?: ContributionInput,
): Promise<void> {
  const ref = doc(firestore, CONTRIBUTIONS, id)
  const comment = comentario?.trim()
  if (decision === 'Devuelto' && !comment)
    throw new Error('Escribe qué debe corregir quien hizo el aporte.')
  const update = {
    ...(edited ? toFields(edited) : {}),
    estado: decision,
    revision: {
      ...reviewer,
      fecha: serverTimestamp(),
      ...(comment ? { comentario: comment } : {}),
    },
  }
  if (decision === 'Devuelto') return updateDoc(ref, update)

  const snapshot = await getDoc(ref)
  if (!snapshot.exists()) throw new Error('El aporte ya no existe.')
  const current = { ...(snapshot.data() as Omit<Contribution, 'id'>), id, ...update }
  const others = (await listApprovedContributions()).filter((item) => item.id !== id)
  const approved = decision === 'Aprobado' ? [...others, current as Contribution] : others
  const manual = compileManualSections(approved)
  if (decision === 'Aprobado' && getManualStatus(manual.maxTokens) === 'bloqueado')
    throw new Error('El manual llegó a su tamaño máximo: desactiva aportes antes de aprobar más.')

  const batch = writeBatch(firestore)
  batch.update(ref, update)
  const partesManual: Record<string, number> = {}
  for (const [key, parts] of Object.entries(manual.sections)) {
    partesManual[key] = parts.length
    parts.forEach((texto, index) => batch.set(doc(firestore, MANUAL, `${key}-${index}`), { texto }))
  }
  // Sin merge: así desaparecen las secciones que quedaron vacías al desactivar.
  batch.set(doc(firestore, ...CONFIG_PATH), { partesManual }, { mergeFields: ['partesManual'] })
  batch.set(
    doc(firestore, ...CONFIG_PATH),
    {
      versionManual: increment(1),
      tokensManual: manual.maxTokens,
      fechaActualizacion: serverTimestamp(),
    },
    { merge: true },
  )
  await batch.commit()
}

export async function getAssistantConfig(): Promise<AssistantConfig> {
  const snapshot = await getDoc(doc(firestore, ...CONFIG_PATH))
  return {
    ...DEFAULT_ASSISTANT_CONFIG,
    fechaActualizacion: null,
    ...(snapshot.data() as Partial<AssistantConfig> | undefined),
  }
}

export type AssistantSettings = Pick<
  AssistantConfig,
  'modelo' | 'esfuerzo' | 'limiteAnalisisDiario' | 'limitePreguntasDiario' | 'instruccionesBase'
>

const MAX_DAILY_LIMIT = 500

export async function saveAssistantConfig(patch: AssistantSettings): Promise<void> {
  for (const limit of [patch.limiteAnalisisDiario, patch.limitePreguntasDiario])
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_DAILY_LIMIT)
      throw new Error(`Los límites diarios van de 1 a ${MAX_DAILY_LIMIT}.`)
  await setDoc(
    doc(firestore, ...CONFIG_PATH),
    {
      ...patch,
      instruccionesBase: patch.instruccionesBase.trim(),
      fechaActualizacion: serverTimestamp(),
    },
    { merge: true },
  )
}

/** Unos 20 KB por análisis con su conversación (docs/superpowers/specs, Restricciones). */
const BYTES_PER_ANALYSIS = 20_000

/** Espacio aproximado del asistente en Firestore: el manual más los análisis registrados. */
export async function estimateAssistantStorageBytes(
  config: Pick<AssistantConfig, 'partesManual'>,
): Promise<{ bytes: number; analyses: number }> {
  const encoder = new TextEncoder()
  const parts = await Promise.all(
    manualPartIds(config.partesManual).map((id) => getDoc(doc(firestore, MANUAL, id))),
  )
  const manualBytes = parts.reduce(
    (total, part) => total + encoder.encode(String(part.data()?.texto ?? '')).length,
    0,
  )
  const analyses = (await getCountFromServer(collectionGroup(firestore, 'analisisIA'))).data().count
  return { bytes: manualBytes + analyses * BYTES_PER_ANALYSIS, analyses }
}
