/**
 * Traduce los errores de Firebase (FirebaseError/FirestoreError traen `code`) a mensajes en
 * español que el usuario puede entender. Los errores propios de la aplicación (Error sin
 * código) ya traen un mensaje pensado para mostrarse y se respetan.
 */
const MESSAGES: Record<string, string> = {
  'permission-denied': 'No tienes permiso para ver o cambiar esta información.',
  unavailable: 'Sin conexión con el servidor; revisa tu red y vuelve a intentar.',
  'deadline-exceeded': 'Sin conexión con el servidor; revisa tu red y vuelve a intentar.',
  'resource-exhausted':
    'Se alcanzó el límite diario de consultas de la base de datos; intenta más tarde.',
  'failed-precondition': 'Falta configurar un índice de la base de datos; avisa al administrador.',
  unauthenticated: 'La sesión expiró. Vuelve a iniciar sesión.',
}

/** Código del error ('permission-denied', …) sin el prefijo de servicio, si lo tiene. */
export function getErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined
  const { code } = error as { code: unknown }
  return typeof code === 'string' ? code.replace(/^firestore\//, '') : undefined
}

export function describeError(error: unknown, fallback: string): string {
  const code = getErrorCode(error)
  if (code && code in MESSAGES) return MESSAGES[code]
  if (error instanceof Error && !code && error.message) return error.message
  return fallback
}
