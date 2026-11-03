import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { HttpError } from './errors'

const GOOGLE_KEYS = new URL(
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
)

// Se conserva entre solicitudes: jose guarda en caché las claves públicas de Google.
let googleKeys: JWTVerifyGetKey | undefined

/**
 * Valida el token de sesión de Firebase que envía el navegador. Los permisos no se deciden
 * aquí: el Worker lee y escribe Firestore con este mismo token y las reglas mandan.
 */
export async function verifyFirebaseToken(
  token: string,
  projectId: string,
  jwks: JWTVerifyGetKey = (googleKeys ??= createRemoteJWKSet(GOOGLE_KEYS)),
): Promise<{ uid: string }> {
  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
    })
    if (typeof payload.sub === 'string' && payload.sub) return { uid: payload.sub }
  } catch {
    // Vencido, mal firmado o de otro proyecto: todos se responden igual.
  }
  throw new HttpError(401, 'Vuelve a iniciar sesión.')
}

/** Token del encabezado `Authorization: Bearer …`. */
export function bearerToken(request: Request): string {
  const header = request.headers.get('Authorization') ?? ''
  if (!header.startsWith('Bearer ')) throw new HttpError(401, 'Vuelve a iniciar sesión.')
  return header.slice('Bearer '.length)
}
