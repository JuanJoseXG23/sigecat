import { createContext } from 'react'
import type { User } from 'firebase/auth'
import type { UserProfile, UserRole } from '@/types/user'

/**
 * 'error': hay sesión, pero el perfil no se pudo leer por un fallo pasajero (red, cuota…). No
 * se cierra la sesión: se ofrece reintentar.
 */
export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'error'

export interface Credentials {
  email: string
  password: string
}

export interface AuthContextValue {
  user: User | null
  profile: UserProfile | null
  status: AuthStatus
  signInWithCredentials: (credentials: Credentials) => Promise<void>
  signOut: () => Promise<void>
  /** Error al cargar el perfil cuando status es 'error'. */
  profileError: unknown
  /** Vuelve a intentar cargar el perfil tras un error pasajero. */
  retryProfile: () => void
  hasRole: (roles: readonly UserRole[]) => boolean
}

export const AuthContext = createContext<AuthContextValue | null>(null)
