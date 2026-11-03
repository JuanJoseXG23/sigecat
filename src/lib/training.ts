// Rutas relativas: el Worker (worker/) también importa este archivo y su empaquetador no
// resuelve el alias @/.
import { isInstitutionalDocumentUrl } from './document-links'
import {
  CONTRIBUTION_TYPES,
  type AssistantModel,
  type Contribution,
  type ContributionInput,
} from '../types/assistant'
import type { UserProfile } from '../types/user'

/**
 * Zona de entrenamiento: los funcionarios aportan plantillas, ejemplos, criterios y
 * correcciones; el Administrador los aprueba y el asistente solo lee lo aprobado, compilado
 * en `manualIA/{parte}`. Las reglas (`isValidContribution` en firestore.rules) repiten estos
 * límites.
 */
export const TITLE_LIMITS = { min: 5, max: 120 } as const
export const WHEN_LIMITS = { min: 5, max: 500 } as const
export const CONTENT_LIMITS = { min: 20, max: 60_000 } as const

function lengthError(value: string, limits: { min: number; max: number }, field: string) {
  const length = value.trim().length
  if (length < limits.min) return `Escribe ${field} (al menos ${limits.min} caracteres).`
  if (length > limits.max)
    return `${field[0].toUpperCase()}${field.slice(1)} admite hasta ${limits.max} caracteres.`
  return null
}

/** Primer problema del aporte, o null si se puede enviar a revisión. */
export function getContributionError(input: ContributionInput): string | null {
  const error =
    lengthError(input.titulo, TITLE_LIMITS, 'el título') ??
    lengthError(input.cuandoSeUsa, WHEN_LIMITS, 'cuándo se usa') ??
    lengthError(input.contenido, CONTENT_LIMITS, 'el contenido')
  if (error) return error
  const link = input.enlaceOneDrive?.trim()
  if (link && !isInstitutionalDocumentUrl(link))
    return 'Usa un enlace HTTPS de OneDrive o SharePoint institucional.'
  if (input.tipo === 'Correccion' && (!input.expedienteId || !input.analisisId))
    return 'La corrección debe nacer de un análisis del expediente.'
  if ((input.tiposTramite?.length ?? 0) > MAX_PROCEDURE_TYPES)
    return `Elige hasta ${MAX_PROCEDURE_TYPES} tipos de trámite, o ninguno si aplica a todos.`
  return null
}

/** Las reglas (`isValidContribution`) repiten este límite. */
export const MAX_PROCEDURE_TYPES = 30
export const GENERAL_SECTION = 'general'

type Actor = Pick<UserProfile, 'uid' | 'rol'> | null

/** Solo el Administrador aprueba, devuelve o desactiva aportes. */
export function canReviewContributions(profile: Actor): boolean {
  return profile?.rol === 'Administrador'
}

export function canEditContribution(
  profile: Actor,
  contribution: Pick<Contribution, 'autor' | 'estado'>,
): boolean {
  if (canReviewContributions(profile)) return true
  return (
    profile?.uid === contribution.autor.uid &&
    (contribution.estado === 'Pendiente' || contribution.estado === 'Devuelto')
  )
}

/** Campos variables de una plantilla ("[NOMBRE DEL SOLICITANTE]"), sin repetir. */
export function extractPlaceholders(text: string): string[] {
  const found = [...text.matchAll(/\[([^[\]]+)\]/g)].map((match) => match[1].trim())
  return [...new Set(found.filter(Boolean))]
}

/** Aproximación para español: unos 3,5 caracteres por token. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5)
}

export const MANUAL_WARNING_TOKENS = 150_000
export const MANUAL_BLOCK_TOKENS = 300_000
/** Firestore admite hasta 1 MB por documento. */
export const MAX_MANUAL_PART_BYTES = 900_000

export function getManualStatus(tokens: number): 'ok' | 'aviso' | 'bloqueado' {
  if (tokens >= MANUAL_BLOCK_TOKENS) return 'bloqueado'
  if (tokens >= MANUAL_WARNING_TOKENS) return 'aviso'
  return 'ok'
}

const BLOCK_SEPARATOR = '\n\n---\n\n'

function toBlock(item: Contribution): string {
  return `### ${item.tipo}: ${item.titulo.trim()}\nCuándo se usa: ${item.cuandoSeUsa.trim()}\n\n${item.contenido.trim()}`
}

/** Corta un bloque que solo no cabe: cada unidad UTF-16 ocupa a lo sumo 3 bytes. */
function splitOversized(block: string): string[] {
  const size = Math.floor(MAX_MANUAL_PART_BYTES / 3)
  const pieces: string[] = []
  for (let start = 0; start < block.length; start += size)
    pieces.push(block.slice(start, start + size))
  return pieces
}

/**
 * Texto del manual a partir de los aportes aprobados, por tipo (en el orden de
 * CONTRIBUTION_TYPES) y título, en partes que caben en un documento de Firestore.
 */
export function compileManual(approved: Contribution[]): { parts: string[]; tokens: number } {
  const encoder = new TextEncoder()
  const bytes = (text: string) => encoder.encode(text).length
  const blocks = [...approved]
    .sort(
      (a, b) =>
        CONTRIBUTION_TYPES.indexOf(a.tipo) - CONTRIBUTION_TYPES.indexOf(b.tipo) ||
        a.titulo.localeCompare(b.titulo, 'es'),
    )
    .map(toBlock)
    .flatMap((block) => (bytes(block) > MAX_MANUAL_PART_BYTES ? splitOversized(block) : [block]))

  const parts: string[] = []
  let current = ''
  for (const block of blocks) {
    const next = current ? `${current}${BLOCK_SEPARATOR}${block}` : block
    if (current && bytes(next) > MAX_MANUAL_PART_BYTES) {
      parts.push(current)
      current = block
    } else current = next
  }
  if (current) parts.push(current)
  return { parts, tokens: estimateTokens(parts.join('')) }
}

/**
 * El manual por secciones: `general` (aportes sin tipo de trámite) y una por cada tipo de
 * trámite. Cada análisis recibe solo lo general más la sección del tipo de su expediente, así
 * que subir muchas respuestas de un trámite no encarece los análisis de los demás.
 */
export function compileManualSections(approved: Contribution[]): {
  sections: Record<string, string[]>
  tokens: Record<string, number>
  maxTokens: number
} {
  const groups = new Map<string, Contribution[]>()
  for (const item of approved) {
    const keys = item.tiposTramite?.length ? item.tiposTramite : [GENERAL_SECTION]
    for (const key of keys) groups.set(key, [...(groups.get(key) ?? []), item])
  }
  const sections: Record<string, string[]> = {}
  const tokens: Record<string, number> = {}
  for (const [key, items] of groups) {
    const compiled = compileManual(items)
    sections[key] = compiled.parts
    tokens[key] = compiled.tokens
  }
  const general = tokens[GENERAL_SECTION] ?? 0
  const largestType = Math.max(
    0,
    ...Object.entries(tokens)
      .filter(([key]) => key !== GENERAL_SECTION)
      .map(([, value]) => value),
  )
  return { sections, tokens, maxTokens: general + largestType }
}

/** USD por millón de tokens (tabla de Anthropic, octubre de 2026). */
const PRICES: Record<AssistantModel, { input: number; output: number }> = {
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-opus-5-5': { input: 4, output: 20 },
}
const PETITION_TOKENS = 3_000
const OUTPUT_TOKENS = 3_000

/**
 * Costo aproximado de un análisis. Supone el peor caso de uso bajo: el manual se escribe en
 * la caché de una hora (el doble del precio de entrada) en cada análisis.
 */
export function estimateAnalysisCostUsd(manualTokens: number, model: AssistantModel): number {
  const price = PRICES[model]
  return (
    (manualTokens * price.input * 2 +
      PETITION_TOKENS * price.input +
      OUTPUT_TOKENS * price.output) /
    1_000_000
  )
}

/** Ids de `manualIA` para unas partes por sección: `general-0`, `general-1`, `t1-0`… */
export function manualPartIds(parts: Record<string, number>): string[] {
  return Object.entries(parts).flatMap(([key, count]) =>
    Array.from({ length: count }, (_, index) => `${key}-${index}`),
  )
}
