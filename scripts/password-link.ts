import { readFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'

/**
 * Enlace nuevo para que una persona ya creada defina su contraseña (el de user:create es de un
 * solo uso y vence). Nadie ve ni escoge la contraseña.
 *
 *   npm run user:password-link -- --correo persona@girardota.gov.co
 */
const { values } = parseArgs({ options: { correo: { type: 'string' } } })
const correo = values.correo?.trim().toLowerCase()
if (!correo) throw new Error('Indica el correo: --correo persona@girardota.gov.co')

const serviceAccountPath = path.resolve(
  process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_PATH?.trim().replace(/^["']|["']$/g, '') ||
    'secrets/firebase-admin.json',
)
const app =
  getApps()[0] ??
  initializeApp({ credential: cert(JSON.parse(readFileSync(serviceAccountPath, 'utf8'))) })
const auth = getAuth(app)

const user = await auth.getUserByEmail(correo).catch(() => {
  throw new Error(`No existe una cuenta con el correo ${correo}.`)
})
if (user.disabled) throw new Error(`La cuenta de ${correo} está desactivada.`)

const link = await auth.generatePasswordResetLink(correo)
console.log(`${user.displayName ?? correo} <${correo}>`)
console.log('Envía este enlace a la persona para que defina su contraseña (es de un solo uso):')
console.log(link)
