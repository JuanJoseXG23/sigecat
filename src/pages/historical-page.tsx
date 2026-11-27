import { Archive, Download, Search, X } from 'lucide-react'
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { EmptyState, ErrorAlert, TableSkeleton } from '@/components/ui/feedback'
import { Input } from '@/components/ui/input'
import { PageHeader } from '@/components/ui/page-header'
import { Select } from '@/components/ui/select'
import { CorrespondenceFilter } from '@/features/expedients/components/correspondence-filter'
import { DependencyFilter } from '@/features/expedients/components/dependency-filter'
import { CorrespondenceBadge } from '@/features/expedients/components/expedient-badges'
import { YearFilter } from '@/features/expedients/components/year-filter'
import { matchesExpedientSearch } from '@/features/expedients/expedient-filters'
import { useArchiveYear } from '@/hooks/use-archive-years'
import { useHistoricalExpedients } from '@/hooks/use-historical-expedients'
import { useProcedureTypes } from '@/hooks/use-procedure-types'
import { oneOf, useUrlFilters } from '@/hooks/use-url-filters'
import { downloadCsv } from '@/lib/csv'
import {
  CORRESPONDENCE_CLASSES,
  getCorrespondenceClass,
  matchesCorrespondence,
} from '@/lib/correspondence'
import { DEPENDENCIES, matchesDependency } from '@/lib/dependencies'
import { toDateKey } from '@/lib/expedient-deadline'
import { formatDate } from '@/lib/format'
import { ALL_YEARS } from '@/lib/periods'
import { getClosingDate, type Expedient } from '@/types/expedient'

interface Row {
  item: Expedient
  closing: Date
}

const responsibleOf = (item: Expedient) =>
  item.funcionarioAsignado?.nombreCompleto ?? item.responsableExterno ?? ''

function exportRows(rows: Row[]) {
  downloadCsv(
    `historico-sigecat-${toDateKey(new Date())}.csv`,
    [
      'Radicado',
      'Correspondencia',
      'Fecha de radicado',
      'Tipo de trámite',
      'Asunto',
      'Solicitante',
      'Responsable',
      'Estado',
      'Fecha de cierre',
      'Radicado de salida',
      'Folios',
      'Transferido a',
    ],
    rows.map(({ item, closing }) => [
      item.numeroRadicado,
      getCorrespondenceClass(item),
      formatDate(item.fechaRadicado),
      item.tipoTramite,
      item.asunto,
      item.solicitantes[0]?.nombre,
      responsibleOf(item),
      item.estado,
      formatDate(closing),
      item.numeroRadicadoActuacion,
      (item.documentosWorkflow ?? []).reduce(
        (total, document) => total + (document.folios ?? 0),
        0,
      ) || '',
      item.transferencia?.destino,
    ]),
  )
}

export function HistoricalPage() {
  // Búsqueda, año y filtros viven en la URL (p. ej. el enlace desde Expedientes trae ?q=).
  const { params, setFilters } = useUrlFilters()
  const yearParam = params.get('anio')
  const archiveYear = useArchiveYear('fechaCierre', {
    value: yearParam === ALL_YEARS || /^\d{4}$/.test(yearParam ?? '') ? yearParam : null,
    setValue: (value) => setFilters({ anio: value }),
  })
  const year = archiveYear.year
  const { data = [], isLoading, error, refetch } = useHistoricalExpedients(year)
  const { data: types = [] } = useProcedureTypes()
  const search = params.get('q') ?? ''
  const type = params.get('tramite') ?? ''
  const dependency = oneOf(
    params.get('area'),
    DEPENDENCIES.map((item) => item.id),
  )
  const correspondence = oneOf(params.get('correspondencia'), CORRESPONDENCE_CLASSES)

  const all = useMemo(() => data.map((item) => ({ item, closing: getClosingDate(item) })), [data])
  const years = archiveYear.yearsFor(all.map((row) => row.closing.getFullYear()))
  const rows = useMemo(
    () =>
      all
        .filter(
          ({ item, closing }) =>
            matchesExpedientSearch(item, search) &&
            matchesDependency(item, dependency) &&
            matchesCorrespondence(item, correspondence) &&
            (!type || item.tipoTramiteId === type) &&
            (year === undefined || closing.getFullYear() === year),
        )
        .sort((first, second) => second.closing.getTime() - first.closing.getTime()),
    [all, correspondence, dependency, search, type, year],
  )
  const hasFilters = Boolean(search || dependency || correspondence || type)

  return (
    <section className="mx-auto max-w-[1400px] space-y-6">
      <PageHeader
        kicker="Archivo"
        title="Histórico"
        description="Expedientes finalizados o archivados, disponibles para consulta."
        actions={
          <Button variant="outline" onClick={() => exportRows(rows)} disabled={!rows.length}>
            <Download size={16} /> Exportar a Excel
          </Button>
        }
      />

      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-sm lg:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(event) => setFilters({ q: event.target.value })}
            className="pl-9"
            placeholder="Radicado, solicitante, documento o predio"
            aria-label="Buscar en el histórico"
          />
        </div>
        <DependencyFilter
          className="lg:w-48"
          value={dependency}
          onChange={(value) => setFilters({ area: value })}
        />
        <CorrespondenceFilter
          className="lg:w-52"
          value={correspondence}
          onChange={(value) => setFilters({ correspondencia: value })}
        />
        <Select
          className="lg:w-56"
          value={type}
          onChange={(event) => setFilters({ tramite: event.target.value })}
          aria-label="Tipo de trámite"
        >
          <option value="">Todos los trámites</option>
          {types.map((value) => (
            <option key={value.id} value={value.id}>
              {value.nombre}
            </option>
          ))}
        </Select>
        <YearFilter
          className="lg:w-52"
          label="Año de cierre"
          value={archiveYear.value}
          onChange={archiveYear.setValue}
          years={years}
        />
        {hasFilters && (
          <Button
            variant="ghost"
            onClick={() =>
              setFilters({ q: null, area: null, correspondencia: null, tramite: null })
            }
          >
            <X size={16} /> Limpiar
          </Button>
        )}
      </div>

      <ErrorAlert
        error={error}
        fallback="No fue posible cargar el histórico."
        onRetry={() => void refetch()}
      />

      <div className="table-shell overflow-x-auto">
        <table className="data-table min-w-[820px]">
          <thead>
            <tr>
              <th>Radicado</th>
              <th>Solicitante</th>
              <th>Responsable</th>
              <th>Cierre</th>
              <th>
                <span className="sr-only">Consultar</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {isLoading && <TableSkeleton columns={5} />}
            {!isLoading &&
              rows.map(({ item, closing }) => (
                <tr key={item.id}>
                  <td>
                    <p className="font-semibold text-slate-900">
                      {item.numeroRadicado} <CorrespondenceBadge clase={item.clase} />
                    </p>
                    <p className="max-w-80 truncate text-xs text-muted-foreground">
                      {item.tipoTramite ?? 'Sin tipo'}
                      {item.asunto ? ` · ${item.asunto}` : ''}
                    </p>
                  </td>
                  <td className="max-w-72 truncate">{item.solicitantes[0]?.nombre ?? '—'}</td>
                  <td>{responsibleOf(item) || '—'}</td>
                  <td className="whitespace-nowrap">
                    <p>{formatDate(closing)}</p>
                    <p className="text-xs text-muted-foreground">
                      {item.estado === 'Archivado' ||
                      item.estado === 'Transferido' ||
                      item.estado === 'Sin actuación'
                        ? item.estado
                        : 'Finalizado'}
                    </p>
                    {item.transferencia && (
                      <p className="max-w-48 truncate text-xs text-muted-foreground">
                        a {item.transferencia.destino}
                      </p>
                    )}
                  </td>
                  <td className="text-right">
                    <Link className="link" to={`/expedientes/${item.id}`}>
                      Consultar
                    </Link>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
        {!isLoading && !error && !rows.length && (
          <EmptyState
            icon={Archive}
            title={
              hasFilters
                ? 'Nada coincide con los filtros'
                : year !== undefined
                  ? `No hay expedientes cerrados en ${year}`
                  : 'Aún no hay expedientes cerrados'
            }
            description={
              hasFilters
                ? undefined
                : year !== undefined
                  ? 'Elige otro año de cierre para consultar más expedientes.'
                  : 'Al finalizar o archivar un expediente aparecerá aquí.'
            }
          />
        )}
        {rows.length > 0 && (
          <p className="border-t border-border px-5 py-3 text-sm text-muted-foreground">
            {rows.length} expediente{rows.length === 1 ? '' : 's'}
          </p>
        )}
      </div>
    </section>
  )
}
