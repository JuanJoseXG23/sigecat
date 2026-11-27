import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { User } from 'firebase/auth'
import {
  AuthenticationError,
  signIn,
  signOutUser,
  subscribeToAuthState,
} from '@/services/auth.service'
import { getUserProfile, updateLastLogin } from '@/services/user-profile.service'
import {
  AuthContext,
  type AuthContextValue,
  type AuthStatus,
  type Credentials,
} from '@/features/auth/auth-context-value'
import { getErrorCode } from '@/lib/firebase-errors'
import type { UserProfile } from '@/types/user'

/** Perfil inexistente, inactivo o sin permiso de lectura: la cuenta no puede usar SIGECAT. */
function isUnauthorizedProfileError(error: unknown): boolean {
  return getErrorCode(error) === 'permission-denied'
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [profileError, setProfileError] = useState<unknown>(null)
  const mounted = useRef(true)

  const loadProfile = useCallback(async (authenticatedUser: User): Promise<UserProfile | null> => {
    const userProfile = await getUserProfile(authenticatedUser.uid)

    if (!userProfile?.activo) {
      return null
    }

    return userProfile
  }, [])

  /**
   * Carga el perfil de la sesión. Si no existe, está inactivo o las reglas lo niegan, se cierra
   * la sesión; si falla por otra causa (red, cuota), se conserva y se ofrece reintentar.
   */
  const resolveSession = useCallback(
    async (authenticatedUser: User) => {
      try {
        const userProfile = await loadProfile(authenticatedUser)

        if (!userProfile) {
          await signOutUser()
          return
        }

        if (mounted.current) {
          setUser(authenticatedUser)
          setProfile(userProfile)
          setProfileError(null)
          setStatus('authenticated')
        }
      } catch (error) {
        if (isUnauthorizedProfileError(error)) {
          await signOutUser()
          return
        }
        if (mounted.current) {
          setUser(authenticatedUser)
          setProfile(null)
          setProfileError(error)
          setStatus('error')
        }
      }
    },
    [loadProfile],
  )

  useEffect(() => {
    mounted.current = true
    const unsubscribe = subscribeToAuthState((authenticatedUser) => {
      if (!authenticatedUser) {
        if (mounted.current) {
          // Lo leído con la sesión anterior no debe verlo quien entre después.
          queryClient.clear()
          setUser(null)
          setProfile(null)
          setProfileError(null)
          setStatus('unauthenticated')
        }
        return
      }
      void resolveSession(authenticatedUser)
    })

    return () => {
      mounted.current = false
      unsubscribe()
    }
  }, [queryClient, resolveSession])

  const retryProfile = useCallback(() => {
    if (!user) return
    setStatus('loading')
    void resolveSession(user)
  }, [resolveSession, user])

  const signInWithCredentials = useCallback(
    async ({ email, password }: Credentials) => {
      const authenticatedUser = await signIn(email, password)
      let userProfile: UserProfile | null
      try {
        userProfile = await loadProfile(authenticatedUser)
      } catch (error) {
        if (!isUnauthorizedProfileError(error)) throw error
        userProfile = null
      }

      if (!userProfile) {
        await signOutUser()
        throw new AuthenticationError('Tu cuenta no está activa o no tiene un perfil autorizado.')
      }

      await updateLastLogin(authenticatedUser.uid)
      setUser(authenticatedUser)
      setProfile(userProfile)
      setProfileError(null)
      setStatus('authenticated')
    },
    [loadProfile],
  )

  const signOut = useCallback(async () => {
    await signOutUser()
    queryClient.clear()
  }, [queryClient])

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      profile,
      status,
      profileError,
      retryProfile,
      signInWithCredentials,
      signOut,
      hasRole: (roles) => profile !== null && roles.includes(profile.rol),
    }),
    [profile, profileError, retryProfile, signInWithCredentials, signOut, status, user],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
