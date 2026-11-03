import { readFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { FieldValue, getFirestore } from 'firebase-admin/firestore'
import {
  compileManualSections,
  getContributionError,
  getManualStatus,
} from '../src/lib/training.js'
import type { Contribution, ContributionInput } from '../src/types/assistant.js'

/**
 * Carga aportes aprobados en la Zona de entrenamiento y recompila el manual del asistente.
 * Los aportes llevan id fijo: volver a ejecutar el comando los actualiza, no los duplica.
 *
 *   npm run training:import -- --dry-run     # valida y muestra tamaños, sin escribir
 *   npm run training:import                  # usa scripts/data/aportes-iniciales.json
 *   npm run training:import -- --file otro.json
 */
const { values } = parseArgs({
  options: {
    file: { type: 'string', default: 'scripts/data/aportes-iniciales.json' },
    'dry-run': { type: 'boolean', default: false },
  },
})

type Entry = ContributionInput & { id: string }
const entries = JSON.parse(readFileSync(path.resolve(values.file!), 'utf8')) as Entry[]

for (const entry of entries) {
  const error = getContributionError(entry)
  if (!entry.id || error) throw new Error(`Aporte «${entry.titulo}» inválido: ${error ?? 'sin id'}`)
}

const LOADER = { uid: 'carga-inicial', nombreCompleto: 'Carga inicial (Administrador)' }

if (values['dry-run']) {
  const preview = compileManualSections(
    entries.map((entry) => ({ ...entry, estado: 'Aprobado', autor: LOADER, fecha: null })),
  )
  console.log(`${entries.length} aportes válidos.`)
  console.log('Tokens por sección:', preview.tokens, '· máximo por análisis:', preview.maxTokens)
  process.exit(0)
}

const serviceAccountPath = path.resolve(
  process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_PATH?.trim().replace(/^["']|["']$/g, '') ||
    'secrets/firebase-admin.json',
)
const app =
  getApps()[0] ??
  initializeApp({ credential: cert(JSON.parse(readFileSync(serviceAccountPath, 'utf8'))) })
const db = getFirestore(app)

const writes = db.batch()
for (const { id, ...input } of entries)
  writes.set(db.doc(`aportesIA/${id}`), {
    ...input,
    estado: 'Aprobado',
    autor: LOADER,
    fecha: FieldValue.serverTimestamp(),
    revision: { ...LOADER, fecha: FieldValue.serverTimestamp() },
  })
await writes.commit()

// El manual se arma con todos los aprobados, también los que se hayan aprobado en la app.
const approved = (
  await db.collection('aportesIA').where('estado', '==', 'Aprobado').get()
).docs.map((item) => ({ ...(item.data() as Omit<Contribution, 'id'>), id: item.id }))
const manual = compileManualSections(approved)
if (getManualStatus(manual.maxTokens) === 'bloqueado')
  throw new Error('El manual supera el tamaño máximo: no se recompiló. Desactiva aportes.')

const batch = db.batch()
const partesManual: Record<string, number> = {}
for (const [key, parts] of Object.entries(manual.sections)) {
  partesManual[key] = parts.length
  parts.forEach((texto, index) => batch.set(db.doc(`manualIA/${key}-${index}`), { texto }))
}
const config = db.doc('configuracion/asistenteIA')
batch.set(config, { partesManual }, { mergeFields: ['partesManual'] })
batch.set(
  config,
  {
    versionManual: FieldValue.increment(1),
    tokensManual: manual.maxTokens,
    fechaActualizacion: FieldValue.serverTimestamp(),
  },
  { merge: true },
)
await batch.commit()

console.log(`Cargados ${entries.length} aportes; el manual tiene ${approved.length} aprobados.`)
console.log('Secciones:', partesManual, '· tokens máximos por análisis:', manual.maxTokens)
