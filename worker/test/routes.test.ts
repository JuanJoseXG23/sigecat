import assert from 'node:assert/strict'
import test from 'node:test'
import { HttpError } from '../src/errors'
import type { CommitWrite } from '../src/firestore'
import type { CounterStore } from '../src/limits'
import { createRoutes, type AssistantAI, type Deps } from '../src/routes'
import type { Env } from '../src/index'

const NOW = new Date('2026-11-03T15:00:00Z')
const analysisOutput = {
  resumen: 'Pide el paz y salvo predial.',
  tipoPeticion: 'Solicitud de documentos',
  pretensiones: ['Expedir paz y salvo'],
  terminoSugerido: { dias: 10, fundamento: 'Ley 1755 de 2015' },
  faltantes: [],
  alertas: [],
  borrador: 'Señor [NOMBRE]…',
  textoPeticion: 'Solicito el paz y salvo…',
}

/** Escenario: Ana gestiona e1; Luis lo tuvo antes. */
function setup(
  overrides: {
    profile?: Record<string, unknown>
    ai?: Partial<AssistantAI>
    /** KV sin cuota de escritura: `put` falla. */
    counterFails?: boolean
    /** Firestore rechaza el guardado. */
    commitFails?: boolean
    docs?: Record<string, Record<string, unknown>>
  } = {},
) {
  const docs = new Map<string, Record<string, unknown>>([
    [
      'usuarios/ana',
      { activo: true, rol: 'Funcionario', nombreCompleto: 'Ana', ...overrides.profile },
    ],
    ['usuarios/luis', { activo: true, rol: 'Funcionario', nombreCompleto: 'Luis' }],
    [
      'expedientes/e1',
      {
        activo: true,
        creadoPor: 'ana',
        funcionarioAsignado: { uid: 'ana', nombreCompleto: 'Ana' },
        participantes: ['luis', 'ana'],
        numeroRadicado: '20261000001',
        tipoTramite: 'Paz y salvo',
        diasTermino: 10,
      },
    ],
    ['expedientes/e1/analisisIA/a1', { ...analysisOutput, modelo: 'claude-sonnet-5-5' }],
    ...Object.entries(overrides.docs ?? {}),
  ])
  const commits: CommitWrite[][] = []
  const counters = new Map<string, string>()
  const limits: CounterStore = {
    get: async (key) => counters.get(key) ?? null,
    put: async (key, value) => {
      if (overrides.counterFails) throw new Error('KV put() limit exceeded for the day.')
      counters.set(key, value)
    },
  }
  const calls = { upload: 0, analyze: 0, deleted: [] as string[] }
  const ai: AssistantAI = {
    uploadPdf: async () => {
      calls.upload++
      return 'file-1'
    },
    deleteFile: async (id) => void calls.deleted.push(id),
    analyze: async () => {
      calls.analyze++
      return { analysis: analysisOutput, usage: { entrada: 1, salida: 1, cache: 0 } }
    },
    answer: async () => ({
      text: 'La Ley 1755 de 2015.',
      usage: { entrada: 1, salida: 1, cache: 0 },
    }),
    transcribe: async () => 'Texto',
    anonymize: async () => 'Texto [NOMBRE]',
    ...overrides.ai,
  }
  const deps: Deps = {
    verify: async (token) => {
      if (!token.startsWith('tok-')) throw new HttpError(401, 'Vuelve a iniciar sesión.')
      return { uid: token.slice(4) }
    },
    firestore: () => ({
      getDocument: async (path) => {
        // Como las reglas: una cuenta desactivada ni siquiera lee su propio perfil.
        if (path.startsWith('usuarios/') && docs.get(path)?.activo === false)
          throw new HttpError(403, 'No tienes acceso a este expediente.')
        return docs.get(path) ?? null
      },
      listDocuments: async () => [],
      commit: async (writes) => {
        if (overrides.commitFails) throw new HttpError(503, 'Firestore no responde.')
        commits.push(writes)
      },
    }),
    ai: () => ai,
    limits: () => limits,
    now: () => NOW,
    newId: () => 'nuevo',
  }
  const routes = createRoutes(deps)
  const env = { FIREBASE_PROJECT_ID: 'p' } as Env
  return { routes, env, commits, counters, calls }
}

const PDF = new TextEncoder().encode('%PDF-1.7 contenido')

function analyzeRequest(token: string | null, body: Uint8Array = PDF, type = 'application/pdf') {
  return new Request('https://w.dev/analizar?expedienteId=e1&nombre=peticion.pdf', {
    method: 'POST',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': type,
      'Content-Length': String(body.length),
    },
    body,
  })
}

async function status(promise: Promise<Response>): Promise<number> {
  try {
    return (await promise).status
  } catch (error) {
    if (error instanceof HttpError) return error.status
    throw error
  }
}

test('sin sesión no se llama a Claude', async () => {
  const { routes, env, calls } = setup()
  assert.equal(await status(routes['/analizar'](analyzeRequest(null), env)), 401)
  assert.equal(await status(routes['/analizar'](analyzeRequest('malo'), env)), 401)
  assert.equal(calls.upload, 0)
})

test('una cuenta desactivada no analiza', async () => {
  const { routes, env, calls } = setup({ profile: { activo: false } })
  assert.equal(await status(routes['/analizar'](analyzeRequest('tok-ana'), env)), 401)
  assert.equal(calls.upload, 0)
})

test('un archivo que no es PDF se rechaza sin gastar cupo', async () => {
  const { routes, env, calls, counters } = setup()
  const text = new TextEncoder().encode('hola, no soy un PDF')
  assert.equal(await status(routes['/analizar'](analyzeRequest('tok-ana', text), env)), 400)
  assert.equal(
    await status(routes['/analizar'](analyzeRequest('tok-ana', PDF, 'text/plain'), env)),
    400,
  )
  assert.equal(calls.upload, 0)
  assert.equal(counters.size, 0)
})

test('quien ya no gestiona el expediente no analiza', async () => {
  const { routes, env, calls } = setup()
  assert.equal(await status(routes['/analizar'](analyzeRequest('tok-luis'), env)), 403)
  assert.equal(calls.upload, 0)
})

test('con el cupo agotado se responde 429', async () => {
  const { routes, env, counters, calls } = setup()
  counters.set('analisis:ana:2026-11-03', '20')
  assert.equal(await status(routes['/analizar'](analyzeRequest('tok-ana'), env)), 429)
  assert.equal(calls.upload, 0)
})

test('si el modelo no entrega un análisis válido no se guarda ni se cobra el cupo', async () => {
  const { routes, env, commits, counters, calls } = setup({
    ai: {
      analyze: async () => {
        throw new HttpError(502, 'No se pudo analizar; intenta de nuevo.')
      },
    },
  })
  assert.equal(await status(routes['/analizar'](analyzeRequest('tok-ana'), env)), 502)
  assert.equal(commits.length, 0)
  // El uso se apartó antes de llamar a Claude y se devolvió al fallar.
  assert.equal(counters.get('analisis:ana:2026-11-03'), '0')
  assert.deepEqual(calls.deleted, ['file-1'])
})

test('si Claude falla en una pregunta se devuelve el cupo', async () => {
  const { routes, env, commits, counters } = setup({
    ai: {
      answer: async () => {
        throw new HttpError(502, 'No se pudo responder; intenta de nuevo.')
      },
    },
  })
  counters.set('pregunta:ana:2026-11-03', '5')
  const ask = routes['/preguntar'](askRequest('tok-ana', '¿Qué norma aplica?'), env)
  assert.equal(await status(ask), 502)
  assert.equal(commits.length, 0)
  assert.equal(counters.get('pregunta:ana:2026-11-03'), '5')
})

test('si el guardado en Firestore falla se devuelve el cupo', async () => {
  const { routes, env, counters } = setup({ commitFails: true })
  assert.equal(await status(routes['/analizar'](analyzeRequest('tok-ana'), env)), 503)
  assert.equal(counters.get('analisis:ana:2026-11-03'), '0')
})

test('el cupo se aparta antes de llamar a Claude', async () => {
  let duringCall: string | undefined
  const { routes, env, counters } = setup({
    ai: {
      answer: async () => {
        duringCall = counters.get('pregunta:ana:2026-11-03')
        return { text: 'Listo.', usage: { entrada: 1, salida: 1, cache: 0 } }
      },
    },
  })
  const response = await routes['/preguntar'](askRequest('tok-ana', '¿Qué norma aplica?'), env)
  assert.equal(response.status, 200)
  assert.equal(duringCall, '1')
  assert.equal(counters.get('pregunta:ana:2026-11-03'), '1')
})

test('con las preguntas agotadas se responde 429 con el mensaje de siempre', async () => {
  const { routes, env, counters, commits } = setup()
  counters.set('pregunta:ana:2026-11-03', '60')
  const error = await routes['/preguntar'](askRequest('tok-ana', '¿Qué norma aplica?'), env).then(
    () => undefined,
    (reason: unknown) => reason,
  )
  assert.ok(error instanceof HttpError)
  assert.equal(error.status, 429)
  assert.match(
    error.message,
    /^Llegaste al límite de \d+ preguntas de hoy\. Se reinicia a medianoche\.$/,
  )
  assert.equal(counters.get('pregunta:ana:2026-11-03'), '60')
  assert.equal(commits.length, 0)
})

test('el análisis queda guardado con su historial y el archivo se borra', async () => {
  const { routes, env, commits, counters, calls } = setup()
  const response = await routes['/analizar'](analyzeRequest('tok-ana'), env)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { analisisId: 'nuevo' })
  assert.equal(commits.length, 1)
  const [analysis, history] = commits[0]
  assert.equal(analysis.create.path, 'expedientes/e1/analisisIA/nuevo')
  assert.equal(analysis.create.data.documentoNombre, 'peticion.pdf')
  assert.deepEqual(analysis.create.data.solicitadoPor, { uid: 'ana', nombreCompleto: 'Ana' })
  assert.deepEqual(analysis.create.serverTimestampFields, ['fecha'])
  assert.match(history.create.path, /^expedientes\/e1\/historial\//)
  assert.equal(history.create.data.accion, 'Análisis IA')
  assert.equal(history.create.data.usuario, 'ana')
  assert.equal(counters.get('analisis:ana:2026-11-03'), '1')
  assert.deepEqual(calls.deleted, ['file-1'])
})

const askRequest = (token: string, pregunta: string) =>
  new Request('https://w.dev/preguntar', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ expedienteId: 'e1', analisisId: 'a1', pregunta }),
  })

test('una pregunta demasiado corta se rechaza', async () => {
  const { routes, env } = setup()
  assert.equal(await status(routes['/preguntar'](askRequest('tok-ana', 'ok'), env)), 400)
})

test('la pregunta y la respuesta quedan juntas con su historial', async () => {
  const { routes, env, commits, counters } = setup()
  const response = await routes['/preguntar'](askRequest('tok-ana', '¿Qué norma aplica?'), env)
  assert.equal(response.status, 200)
  const [question, answer, history] = commits[0]
  assert.equal(question.create.data.autor, 'Funcionario')
  assert.equal(answer.create.data.autor, 'Asistente')
  assert.equal(answer.create.data.uid, 'ana')
  assert.equal(history.create.data.accion, 'Pregunta al asistente IA')
  assert.equal(counters.get('pregunta:ana:2026-11-03'), '1')
})

test('si el contador falla, el análisis guardado igual se entrega', async () => {
  const { routes, env, commits } = setup({ counterFails: true })
  const response = await routes['/analizar'](analyzeRequest('tok-ana'), env)
  assert.equal(response.status, 200)
  assert.equal(commits.length, 1)
})

test('quitar datos personales admite hasta 40.000 caracteres', async () => {
  const { routes, env } = setup()
  const anonymize = (texto: string) =>
    routes['/anonimizar'](
      new Request('https://w.dev/anonimizar', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok-ana', 'Content-Type': 'application/json' },
        body: JSON.stringify({ texto }),
      }),
      env,
    )
  assert.equal(await status(anonymize('x'.repeat(40_000))), 200)
  assert.equal(await status(anonymize('x'.repeat(40_001))), 400)
})

test('el análisis recibe lo general y lo de su tipo de trámite, no lo de otros', async () => {
  let manual = ''
  const { routes, env } = setup({
    docs: {
      'expedientes/e1': {
        activo: true,
        creadoPor: 'ana',
        funcionarioAsignado: { uid: 'ana', nombreCompleto: 'Ana' },
        participantes: ['ana'],
        tipoTramiteId: 't1',
      },
      'configuracion/asistenteIA': { partesManual: { general: 1, t1: 1, t2: 1 } },
      'manualIA/general-0': { texto: 'GENERAL' },
      'manualIA/t1-0': { texto: 'SOLO-T1' },
      'manualIA/t2-0': { texto: 'SOLO-T2' },
    },
    ai: {
      analyze: async (options) => {
        manual = options.system[1].text
        return { analysis: analysisOutput, usage: { entrada: 1, salida: 1, cache: 0 } }
      },
    },
  })
  assert.equal((await routes['/analizar'](analyzeRequest('tok-ana'), env)).status, 200)
  assert.match(manual, /GENERAL/)
  assert.match(manual, /SOLO-T1/)
  assert.doesNotMatch(manual, /SOLO-T2/)
})
