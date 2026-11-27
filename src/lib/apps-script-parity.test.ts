import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { getColombianHolidays } from './colombian-holidays'
import { fromDateKey, getRemainingBusinessDays } from './expedient-deadline'

/**
 * google-apps-script/Code.gs repite a mano el cálculo de festivos y días hábiles de src/lib (Apps
 * Script no puede importar el código de la aplicación). Estas pruebas cargan el Code.gs real en
 * una máquina virtual de Node, con imitaciones mínimas de los servicios de Google, y comprueban
 * que ambos den lo mismo. También cubren las salvaguardas de las colas de correo.
 */

// Apps Script corre con la zona del proyecto (appsscript.json): la aplicación, con la del equipo.
process.env.TZ = 'America/Bogota'

const SOURCE = readFileSync(new URL('../../google-apps-script/Code.gs', import.meta.url), 'utf8')

const formatters = new Map<string, Intl.DateTimeFormat>()

/** Utilities.formatDate con los patrones que usa Code.gs; como el real, solo acepta Date. */
function formatDate(date: unknown, timeZone: string, pattern: string): string {
  if (Object.prototype.toString.call(date) !== '[object Date]')
    throw new Error('Utilities.formatDate solo acepta Date')
  let formatter = formatters.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
    formatters.set(timeZone, formatter)
  }
  const parts = Object.fromEntries(
    formatter.formatToParts(date as Date).map((part) => [part.type, part.value]),
  )
  const tokens: Record<string, string> = {
    yyyy: parts.year,
    MM: parts.month,
    dd: parts.day,
    HH: parts.hour,
    H: String(Number(parts.hour)),
    mm: parts.minute,
  }
  return pattern.replace(/yyyy|MM|dd|HH|H|mm/g, (token) => tokens[token])
}

type Fields = Record<string, unknown>
interface FakeDocument {
  path: string
  data: Fields
}
interface Request {
  url: string
  method: string
  payload?: { structuredQuery?: { from: { collectionId: string }[]; where?: unknown } }
}

interface FieldFilter {
  fieldFilter: { field: { fieldPath: string }; value: { stringValue?: string } }
}

/** El primer filtro de igualdad de una consulta (simple o compuesta). */
function pendingFilter(where: unknown): { field: string; value?: string } | null {
  if (!where) return null
  const composite = (where as { compositeFilter?: { filters: FieldFilter[] } }).compositeFilter
  const filter = composite ? composite.filters[0] : (where as FieldFilter)
  return { field: filter.fieldFilter.field.fieldPath, value: filter.fieldFilter.value.stringValue }
}

function toRest(value: unknown): unknown {
  if (typeof value === 'boolean') return { booleanValue: value }
  if (typeof value === 'number') return { integerValue: String(value) }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(toRest) } }
  if (value && typeof value === 'object')
    return {
      mapValue: {
        fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toRest(v)])),
      },
    }
  return { stringValue: String(value) }
}

const restDocument = ({ path, data }: FakeDocument) => ({
  name: `projects/demo/databases/(default)/documents/${path}`,
  fields: (toRest(data) as { mapValue: { fields: unknown } }).mapValue.fields,
})

interface Options {
  /** Documentos que devuelve cada consulta, por colección. */
  queues?: Record<string, FakeDocument[]>
  /** Documentos que se leen uno por uno (expedientes, usuarios). */
  documents?: FakeDocument[]
  quota?: number
  lockAvailable?: boolean
  /** Hora "actual" del script. */
  now?: string
}

interface AppsScript {
  colombianHolidays_(year: number): Record<string, boolean>
  remainingBusinessDays_(
    deadline: unknown,
    today: Date,
    holidayMap: Record<string, boolean>,
  ): number
  queryPendingReminders_(field: string, today?: string): unknown[]
  processAssignmentNotifications(): void
  processEmailTestRequests(): void
}

function loadCodeGs(options: Options = {}) {
  const requests: Request[] = []
  const emails: Fields[] = []
  const lock = { acquired: false, released: false }
  const fixedNow = options.now ? new Date(options.now).getTime() : Date.now()
  class ScriptDate extends Date {
    constructor(...args: ConstructorParameters<typeof Date> | []) {
      if (args.length === 0) super(fixedNow)
      else super(...(args as ConstructorParameters<typeof Date>))
    }
  }
  const respond = (status: number, body: unknown) => ({
    getResponseCode: () => status,
    getContentText: () => (body === undefined ? '' : JSON.stringify(body)),
  })
  const context = vm.createContext({
    Date: ScriptDate,
    Logger: { log: () => undefined },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key: string) => (key === 'FIREBASE_PROJECT_ID' ? 'demo' : null),
      }),
    },
    ScriptApp: { getOAuthToken: () => 'token' },
    Utilities: { formatDate },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => (lock.acquired = options.lockAvailable !== false),
        releaseLock: () => (lock.released = true),
      }),
    },
    MailApp: {
      getRemainingDailyQuota: () => options.quota ?? 100,
      sendEmail: (email: Fields) => emails.push(email),
    },
    UrlFetchApp: {
      fetch: (url: string, init: { method: string; payload?: string }) => {
        const request: Request = {
          url,
          method: init.method,
          payload: init.payload ? JSON.parse(init.payload) : undefined,
        }
        requests.push(request)
        if (url.endsWith(':runQuery')) {
          const { from, where } = request.payload!.structuredQuery!
          // Solo se imita el filtro de igualdad (campo == 'Pendiente'); el de fecha lo prueba
          // la consulta misma.
          const equality = pendingFilter(where)
          const rows = (options.queues?.[from[0].collectionId] ?? []).filter(
            (document) =>
              !equality || document.data[equality.field] === (equality.value ?? 'Pendiente'),
          )
          return respond(
            200,
            rows.map((document) => ({ document: restDocument(document) })),
          )
        }
        if (init.method === 'get') {
          const path = url.split('/documents/')[1]
          const document = options.documents?.find((item) => item.path === path)
          return document ? respond(200, restDocument(document)) : respond(404, {})
        }
        return respond(200, {})
      },
    },
  })
  vm.runInContext(SOURCE, context, { filename: 'Code.gs' })
  const patches = () =>
    requests
      .filter((request) => request.method === 'patch')
      .map((request) => request.url.split('/documents/')[1].split('?')[0])
  return { gs: context as unknown as AppsScript, requests, emails, lock, patches }
}

test('los festivos de Code.gs coinciden con los de la aplicación (2025-2030)', () => {
  const { gs } = loadCodeGs()
  for (let year = 2025; year <= 2030; year += 1) {
    const app = getColombianHolidays(year).map((holiday) => holiday.date)
    assert.deepEqual(Object.keys(gs.colombianHolidays_(year)).sort(), app, `año ${year}`)
  }
})

test('los días hábiles restantes de Code.gs coinciden con los de la aplicación', () => {
  const { gs } = loadCodeGs()
  // Momentos del día en Bogotá, incluida la noche (en UTC ya es el día siguiente).
  const todays = [
    '2025-12-24T08:00:00-05:00',
    '2026-01-09T23:30:00-05:00',
    '2026-03-20T13:00:00-05:00',
    '2026-04-01T23:30:00-05:00',
    '2026-06-26T00:05:00-05:00',
    '2026-11-27T19:45:00-05:00',
    '2026-12-31T22:00:00-05:00',
  ]
  const deadlines = [
    '2025-12-15',
    '2026-01-02',
    '2026-01-13',
    '2026-03-24',
    '2026-04-06',
    '2026-04-10',
    '2026-06-30',
    '2026-11-27',
    '2026-12-07',
    '2027-01-12',
    '2027-03-26',
  ]
  const extraSets = [[], ['2026-04-06', '2026-12-07', '2026-12-24']]
  for (const extra of extraSets) {
    const holidayMap = Object.fromEntries(extra.map((key) => [key, true]))
    for (const todayIso of todays) {
      for (const deadlineKey of deadlines) {
        const deadline = fromDateKey(deadlineKey)
        const today = new Date(todayIso)
        const expected = getRemainingBusinessDays(deadline, today, extra)
        // fechaLimite llega de la API REST como texto (timestampValue).
        const actual = gs.remainingBusinessDays_(deadline.toISOString(), today, holidayMap)
        assert.equal(actual, expected, `hoy ${todayIso}, límite ${deadlineKey}, extra ${extra}`)
      }
    }
  }
})

const users: FakeDocument[] = [
  { path: 'usuarios/u1', data: { nombreCompleto: 'Ana', correo: 'ana@x.co', activo: true } },
]
const reminder = (id: string, data: Fields): FakeDocument => ({
  path: `recordatorios/${id}`,
  data: {
    fecha: '2026-11-27',
    titulo: 'Revisar',
    destinatarioUid: 'u1',
    creadoPor: 'u1',
    correo: 'Pendiente',
    ...data,
  },
})

test('el recordatorio del día pide solo los que ya llegaron a su fecha', () => {
  const { gs, requests } = loadCodeGs()
  gs.queryPendingReminders_('correo', '2026-11-27')
  gs.queryPendingReminders_('correoAviso')
  assert.deepEqual(JSON.parse(JSON.stringify(requests[0].payload!.structuredQuery!.where)), {
    compositeFilter: {
      op: 'AND',
      filters: [
        {
          fieldFilter: {
            field: { fieldPath: 'correo' },
            op: 'EQUAL',
            value: { stringValue: 'Pendiente' },
          },
        },
        {
          fieldFilter: {
            field: { fieldPath: 'fecha' },
            op: 'LESS_THAN_OR_EQUAL',
            value: { stringValue: '2026-11-27' },
          },
        },
      ],
    },
  })
  assert.deepEqual(JSON.parse(JSON.stringify(requests[1].payload!.structuredQuery!.where)), {
    fieldFilter: {
      field: { fieldPath: 'correoAviso' },
      op: 'EQUAL',
      value: { stringValue: 'Pendiente' },
    },
  })
})

test('un recordatorio marcado como hecho no se envía y queda Omitido', () => {
  const { gs, emails, requests, lock } = loadCodeGs({
    now: '2026-11-27T09:00:00-05:00',
    documents: users,
    queues: { recordatorios: [reminder('r1', { hecho: true }), reminder('r2', { hecho: false })] },
  })
  gs.processAssignmentNotifications()
  assert.equal(emails.length, 1)
  const patch = requests.find((request) => request.url.includes('recordatorios/r1?'))!
  assert.deepEqual((patch.payload as unknown as { fields: Fields }).fields.detalleCorreo, {
    stringValue: 'Marcado como hecho antes de su día.',
  })
  assert.deepEqual((patch.payload as unknown as { fields: Fields }).fields.correo, {
    stringValue: 'Omitido',
  })
  assert.ok(lock.released)
})

test('sin cupo de correos no se envía nada y las solicitudes siguen Pendientes', () => {
  const { gs, emails, patches } = loadCodeGs({
    now: '2026-11-27T09:00:00-05:00',
    quota: 0,
    documents: [
      ...users,
      { path: 'expedientes/e1', data: { numeroRadicado: '1', funcionarioAsignado: { uid: 'u1' } } },
    ],
    queues: {
      recordatorios: [reminder('r1', {})],
      notificacionesAsignacion: [
        {
          path: 'notificacionesAsignacion/n1',
          data: { expedienteId: 'e1', destinatarioUid: 'u1', estado: 'Pendiente' },
        },
      ],
    },
  })
  gs.processAssignmentNotifications()
  assert.equal(emails.length, 0)
  assert.deepEqual(patches(), [])
})

test('si otra ejecución tiene el candado, la cola no se toca', () => {
  const { gs, requests, lock } = loadCodeGs({
    lockAvailable: false,
    queues: {
      solicitudesPruebaCorreo: [
        { path: 'solicitudesPruebaCorreo/s1', data: { destinatarioCorreo: 'ana@x.co' } },
      ],
    },
  })
  gs.processEmailTestRequests()
  assert.equal(requests.length, 0)
  assert.equal(lock.released, false)
})
