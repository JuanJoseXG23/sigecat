import { createAnthropicAI } from './ai'
import { verifyFirebaseToken } from './auth'
import { HttpError } from './errors'
import { FirestoreClient } from './firestore'
import { createRoutes } from './routes'

export interface Env {
  ANTHROPIC_API_KEY: string
  FIREBASE_PROJECT_ID: string
  ALLOWED_ORIGINS: string
  LIMITS: KVNamespace
}

export type Route = (request: Request, env: Env) => Promise<Response>

/** Cabeceras CORS solo para los orígenes permitidos; vacío para los demás. */
export function corsHeaders(origin: string | null, allowed: string[]): Record<string, string> {
  if (!origin || !allowed.includes(origin)) return {}
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
}

function json(status: number, body: unknown, headers: Record<string, string>): Response {
  return Response.json(body, { status, headers })
}

export async function handle(
  request: Request,
  env: Env,
  routes: Record<string, Route>,
): Promise<Response> {
  const allowed = env.ALLOWED_ORIGINS.split(',').map((item) => item.trim())
  const cors = corsHeaders(request.headers.get('Origin'), allowed)
  if (!cors['Access-Control-Allow-Origin']) return json(403, { error: 'Origen no permitido.' }, {})
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })

  const route = request.method === 'POST' ? routes[new URL(request.url).pathname] : undefined
  if (!route) return json(404, { error: 'Ruta no encontrada.' }, cors)
  try {
    const response = await route(request, env)
    for (const [name, value] of Object.entries(cors)) response.headers.set(name, value)
    return response
  } catch (error) {
    if (error instanceof HttpError) return json(error.status, { error: error.message }, cors)
    console.error(error)
    return json(500, { error: 'Error inesperado del asistente. Intenta de nuevo.' }, cors)
  }
}

const routes = createRoutes({
  verify: (token, projectId) => verifyFirebaseToken(token, projectId),
  firestore: (projectId, idToken) => new FirestoreClient(projectId, idToken),
  ai: (env) => createAnthropicAI(env.ANTHROPIC_API_KEY),
  limits: (env) => env.LIMITS,
  now: () => new Date(),
  newId: () => crypto.randomUUID().replaceAll('-', '').slice(0, 20),
})

export default {
  fetch: (request: Request, env: Env) => handle(request, env, routes),
} satisfies ExportedHandler<Env>
