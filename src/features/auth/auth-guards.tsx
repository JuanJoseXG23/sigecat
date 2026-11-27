import { RotateCw, LogOut } from 'lucide-react'
import { Navigate, Outlet, useLocation, type Location } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/hooks/use-auth'
import { describeError } from '@/lib/firebase-errors'
import { getHomePath } from '@/lib/permissions'
import type { UserRole } from '@/types/user'

function FullPageLoader() {
  return (
    <div className="grid min-h-screen place-items-center bg-background">
      <div className="flex flex-col items-center gap-4 text-sm text-muted-foreground">
        <span className="size-8 animate-spin rounded-full border-[3px] border-primary/20 border-t-primary" />
        Cargando sesión…
      </div>
    </div>
  )
}

/** Hay sesión pero el perfil no se pudo leer (red, cuota…): se ofrece reintentar. */
function ProfileErrorScreen() {
  const { profileError, retryProfile, signOut } = useAuth()
  return (
    <div className="grid min-h-screen place-items-center bg-background px-4">
      <div
        role="alert"
        className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-center shadow-lg"
      >
        <h1 className="text-lg font-bold text-slate-900">No pudimos cargar tu perfil</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {describeError(profileError, 'Ocurrió un error inesperado al leer tu perfil.')}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <Button onClick={retryProfile}>
            <RotateCw size={16} aria-hidden="true" /> Reintentar
          </Button>
          <Button variant="outline" onClick={() => void signOut()}>
            <LogOut size={16} aria-hidden="true" /> Cerrar sesión
          </Button>
        </div>
      </div>
    </div>
  )
}

/** Página a la que se quería entrar antes de iniciar sesión, si es una ruta interna válida. */
function getReturnPath(state: unknown): string | undefined {
  const from = (state as { from?: Partial<Location> } | null)?.from
  if (!from?.pathname) return undefined
  const path = `${from.pathname}${from.search ?? ''}`
  if (!path.startsWith('/') || path.startsWith('//') || from.pathname === '/login') return undefined
  return path
}

export function ProtectedRoute() {
  const { status } = useAuth()
  const location = useLocation()

  if (status === 'loading') return <FullPageLoader />
  if (status === 'error') return <ProfileErrorScreen />
  return status === 'authenticated' ? (
    <Outlet />
  ) : (
    <Navigate to="/login" replace state={{ from: location }} />
  )
}

export function PublicOnlyRoute() {
  const { status, profile } = useAuth()
  const location = useLocation()

  if (status === 'loading') return <FullPageLoader />
  if (status === 'error') return <ProfileErrorScreen />
  return status === 'authenticated' ? (
    <Navigate to={getReturnPath(location.state) ?? getHomePath(profile)} replace />
  ) : (
    <Outlet />
  )
}

/** Lleva a cada rol a su página de inicio. */
export function HomeRedirect() {
  const { profile } = useAuth()
  return <Navigate to={getHomePath(profile)} replace />
}

export function RoleRoute({
  roles,
  children,
}: {
  roles: readonly UserRole[]
  children: React.ReactNode
}) {
  const { hasRole } = useAuth()
  return hasRole(roles) ? children : <Navigate to="/acceso-denegado" replace />
}
