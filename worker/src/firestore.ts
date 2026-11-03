import { HttpError } from './errors'

/**
 * Cliente mínimo de la API REST de Firestore que actúa **como el usuario**: cada solicitud
 * lleva su token de sesión, así que las reglas de firestore.rules deciden qué puede leer y
 * escribir, igual que en el navegador. El Worker no tiene credenciales propias de Firebase.
 */
export type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { timestampValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } }

function toValue(value: unknown): FirestoreValue {
  if (value === null || value === undefined) return { nullValue: null }
  if (typeof value === 'string') return { stringValue: value }
  if (typeof value === 'boolean') return { booleanValue: value }
  if (typeof value === 'number')
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value }
  if (value instanceof Date) return { timestampValue: value.toISOString() }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(toValue) } }
  if (typeof value === 'object')
    return { mapValue: { fields: toFirestoreFields(value as Record<string, unknown>) } }
  throw new Error(`Tipo no admitido en Firestore: ${typeof value}`)
}

/** Omite los `undefined`, como hace el SDK web con ignoreUndefinedProperties. */
export function toFirestoreFields(data: Record<string, unknown>): Record<string, FirestoreValue> {
  return Object.fromEntries(
    Object.entries(data)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, toValue(value)]),
  )
}

function fromValue(value: FirestoreValue): unknown {
  if ('stringValue' in value) return value.stringValue
  if ('integerValue' in value) return Number(value.integerValue)
  if ('doubleValue' in value) return value.doubleValue
  if ('booleanValue' in value) return value.booleanValue
  if ('timestampValue' in value) return new Date(value.timestampValue)
  if ('arrayValue' in value) return (value.arrayValue.values ?? []).map(fromValue)
  if ('mapValue' in value) return fromFirestoreFields(value.mapValue.fields ?? {})
  return null
}

export function fromFirestoreFields(
  fields: Record<string, FirestoreValue>,
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, fromValue(value)]))
}

/** Crea un documento que no existe; `serverTimestampFields` reciben la hora del servidor. */
export type CommitWrite = {
  create: { path: string; data: Record<string, unknown>; serverTimestampFields: string[] }
}

interface RestDocument {
  name: string
  fields?: Record<string, FirestoreValue>
}

export class FirestoreClient {
  private readonly root: string

  constructor(
    private readonly projectId: string,
    private readonly idToken: string,
    // Se envuelve: en Workers, fetch guardado en un objeto y llamado desde él falla.
    private readonly fetchFn: typeof fetch = (input, init) => fetch(input, init),
  ) {
    this.root = `projects/${projectId}/databases/(default)/documents`
  }

  private async request(
    url: string,
    init: RequestInit = {},
    deniedMessage = 'No tienes acceso a este expediente.',
  ): Promise<Response> {
    const response = await this.fetchFn(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.idToken}`,
        'Content-Type': 'application/json',
      },
    })
    if (response.ok || response.status === 404) return response
    if (response.status === 401 || response.status === 403) throw new HttpError(403, deniedMessage)
    console.error('Firestore', response.status, await response.text())
    throw new HttpError(502, 'No fue posible comunicarse con la base de datos.')
  }

  async getDocument(path: string): Promise<Record<string, unknown> | null> {
    const response = await this.request(`https://firestore.googleapis.com/v1/${this.root}/${path}`)
    if (response.status === 404) return null
    const document = (await response.json()) as RestDocument
    return fromFirestoreFields(document.fields ?? {})
  }

  async listDocuments(
    collectionPath: string,
    pageSize = 300,
  ): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
    const result: Array<{ id: string; data: Record<string, unknown> }> = []
    let pageToken = ''
    do {
      const query = new URLSearchParams({ pageSize: String(pageSize) })
      if (pageToken) query.set('pageToken', pageToken)
      const response = await this.request(
        `https://firestore.googleapis.com/v1/${this.root}/${collectionPath}?${query}`,
      )
      if (response.status === 404) break
      const page = (await response.json()) as { documents?: RestDocument[]; nextPageToken?: string }
      for (const document of page.documents ?? [])
        result.push({
          id: document.name.split('/').pop()!,
          data: fromFirestoreFields(document.fields ?? {}),
        })
      pageToken = page.nextPageToken ?? ''
    } while (pageToken)
    return result
  }

  /**
   * Todas las escrituras se aplican juntas o ninguna, como un writeBatch. Si las reglas lo
   * rechazan (por ejemplo, el expediente cambió de responsable mientras Claude respondía), se
   * dice que no se guardó, no que falta acceso.
   */
  async commit(writes: CommitWrite[]): Promise<void> {
    const denied =
      'No se pudo guardar el resultado: puede que el expediente ya no esté a tu cargo. Recarga e intenta de nuevo.'
    await this.request(
      `https://firestore.googleapis.com/v1/${this.root}:commit`,
      {
        method: 'POST',
        body: JSON.stringify({
          writes: writes.map(({ create }) => ({
            update: { name: `${this.root}/${create.path}`, fields: toFirestoreFields(create.data) },
            currentDocument: { exists: false },
            updateTransforms: create.serverTimestampFields.map((fieldPath) => ({
              fieldPath,
              setToServerValue: 'REQUEST_TIME',
            })),
          })),
        }),
      },
      denied,
    )
  }
}
