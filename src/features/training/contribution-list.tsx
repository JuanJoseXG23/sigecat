import type { ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { EmptyState } from '@/components/ui/feedback'
import { formatDateTime } from '@/lib/format'
import type { Contribution } from '@/types/assistant'
import { GraduationCap } from 'lucide-react'
import { STATUS_VARIANTS, TYPE_LABELS } from './contribution-labels'

interface ContributionListProps {
  items: Contribution[]
  empty: string
  actions?: (item: Contribution) => ReactNode
}

/** Aportes con su estado, autor y, si fue devuelto, el comentario de la revisión. */
export function ContributionList({ items, empty, actions }: ContributionListProps) {
  if (!items.length) return <EmptyState icon={GraduationCap} title={empty} />
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item.id} className="rounded-xl border border-border bg-white p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="brand">{TYPE_LABELS[item.tipo]}</Badge>
            <Badge variant={STATUS_VARIANTS[item.estado]}>{item.estado}</Badge>
            <p className="mr-auto font-semibold text-slate-900">{item.titulo}</p>
            {actions?.(item)}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{item.cuandoSeUsa}</p>
          {item.estado === 'Devuelto' && item.revision?.comentario && (
            <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
              <span className="font-medium">Por corregir:</span> {item.revision.comentario}
            </p>
          )}
          <details className="mt-2 text-sm">
            <summary className="cursor-pointer text-primary">Ver contenido</summary>
            <p className="mt-2 whitespace-pre-wrap rounded-lg bg-muted/60 px-3 py-2 text-slate-700">
              {item.contenido}
            </p>
          </details>
          <p className="mt-2 text-xs text-muted-foreground">
            {item.autor.nombreCompleto} · {formatDateTime(item.fecha)}
            {item.revision &&
              ` · Revisó ${item.revision.nombreCompleto} el ${formatDateTime(item.revision.fecha)}`}
          </p>
        </li>
      ))}
    </ul>
  )
}
