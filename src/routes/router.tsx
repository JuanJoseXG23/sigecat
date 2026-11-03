import { createHashRouter } from 'react-router-dom'
import { lazy, type ReactNode } from 'react'
import {
  HomeRedirect,
  ProtectedRoute,
  PublicOnlyRoute,
  RoleRoute,
} from '@/features/auth/auth-guards'
import { AuthLayout } from '@/layouts/auth-layout'
import { MainLayout } from '@/layouts/main-layout'
import { appNavigation } from '@/routes/navigation'
import { AccessDeniedPage } from '@/pages/access-denied-page'
import { RouteError } from '@/components/route-error'

// Cada página se descarga al visitarla por primera vez. Así la sesión ya iniciada no carga
// el formulario de login, y nadie descarga las páginas que su rol no puede ver.
const LoginPage = lazy(() =>
  import('@/pages/login-page').then((module) => ({ default: module.LoginPage })),
)
const ManagementPanelPage = lazy(() =>
  import('@/pages/management-panel-page').then((module) => ({
    default: module.ManagementPanelPage,
  })),
)
const DashboardPage = lazy(() =>
  import('@/pages/dashboard-page').then((module) => ({ default: module.DashboardPage })),
)
const AgendaPage = lazy(() =>
  import('@/pages/agenda-page').then((module) => ({ default: module.AgendaPage })),
)
const ExpedientsPage = lazy(() =>
  import('@/pages/expedients-page').then((module) => ({ default: module.ExpedientsPage })),
)
const ExpedientDetailPage = lazy(() =>
  import('@/pages/expedient-detail-page').then((module) => ({
    default: module.ExpedientDetailPage,
  })),
)
const CalendarPage = lazy(() =>
  import('@/pages/calendar-page').then((module) => ({ default: module.CalendarPage })),
)
const HistoricalPage = lazy(() =>
  import('@/pages/historical-page').then((module) => ({ default: module.HistoricalPage })),
)
const FilingPage = lazy(() =>
  import('@/pages/filing-page').then((module) => ({ default: module.FilingPage })),
)
const ReportsPage = lazy(() =>
  import('@/pages/reports-page').then((module) => ({ default: module.ReportsPage })),
)
const ProcedureTypesPage = lazy(() =>
  import('@/pages/procedure-types-page').then((module) => ({ default: module.ProcedureTypesPage })),
)
const SettingsPage = lazy(() =>
  import('@/pages/settings-page').then((module) => ({ default: module.SettingsPage })),
)
const UsersPage = lazy(() =>
  import('@/pages/users-page').then((module) => ({ default: module.UsersPage })),
)
const HelpPage = lazy(() =>
  import('@/pages/help-page').then((module) => ({ default: module.HelpPage })),
)
const DocumentsLibraryPage = lazy(() =>
  import('@/pages/documents-library-page').then((module) => ({
    default: module.DocumentsLibraryPage,
  })),
)
const TrainingPage = lazy(() =>
  import('@/pages/training-page').then((module) => ({ default: module.TrainingPage })),
)

const navigationByPath = Object.fromEntries(appNavigation.map((item) => [item.path, item]))

function withRole(path: keyof typeof navigationByPath, page: ReactNode) {
  return <RoleRoute roles={navigationByPath[path].roles}>{page}</RoleRoute>
}

// Hash routing avoids server-side rewrite requirements on GitHub Pages.
export const router = createHashRouter([
  {
    // Un error al mostrar cualquier página (por ejemplo, tras publicar una versión nueva) se
    // explica en español en lugar del mensaje técnico.
    errorElement: <RouteError />,
    children: [
      {
        element: <PublicOnlyRoute />,
        children: [
          {
            path: '/login',
            element: <AuthLayout />,
            children: [{ index: true, element: <LoginPage /> }],
          },
        ],
      },
      {
        element: <ProtectedRoute />,
        children: [
          {
            path: '/',
            element: <MainLayout />,
            children: [
              { index: true, element: <HomeRedirect /> },
              { path: 'direccion', element: withRole('/direccion', <ManagementPanelPage />) },
              { path: 'dashboard', element: withRole('/dashboard', <DashboardPage />) },
              { path: 'agenda', element: withRole('/agenda', <AgendaPage />) },
              { path: 'entrenamiento', element: withRole('/entrenamiento', <TrainingPage />) },
              { path: 'calendario', element: withRole('/calendario', <CalendarPage />) },
              { path: 'expedientes', element: withRole('/expedientes', <ExpedientsPage />) },
              {
                path: 'expedientes/:id',
                element: withRole('/expedientes', <ExpedientDetailPage />),
              },
              { path: 'documentos', element: withRole('/documentos', <DocumentsLibraryPage />) },
              { path: 'historico', element: withRole('/historico', <HistoricalPage />) },
              { path: 'radicacion', element: withRole('/radicacion', <FilingPage />) },
              { path: 'usuarios', element: withRole('/usuarios', <UsersPage />) },
              { path: 'reportes', element: withRole('/reportes', <ReportsPage />) },
              {
                path: 'tipos-tramite',
                element: withRole('/tipos-tramite', <ProcedureTypesPage />),
              },
              { path: 'configuracion', element: withRole('/configuracion', <SettingsPage />) },
              { path: 'ayuda', element: withRole('/ayuda', <HelpPage />) },
              { path: 'acceso-denegado', element: <AccessDeniedPage /> },
              { path: '*', element: <HomeRedirect /> },
            ],
          },
        ],
      },
    ],
  },
])
