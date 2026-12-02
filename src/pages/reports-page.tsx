import { useQuery } from '@tanstack/react-query'
import { Download, Printer } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ErrorAlert } from '@/components/ui/feedback'
import { PageHeader } from '@/components/ui/page-header'
import { Select } from '@/components/ui/select'
import { CorrespondenceFilter } from '@/features/expedients/components/correspondence-filter'
import { DependencyFilter } from '@/features/expedients/components/dependency-filter'
import { YearFilter } from '@/features/expedients/components/year-filter'
import { useArchiveYear } from '@/hooks/use-archive-years'
import { downloadCsv } from '@/lib/csv'
import {
  getCorrespondenceClass,
  matchesCorrespondence,
  type CorrespondenceClass,
} from '@/lib/correspondence'
import { getDependencyName, getExpedientDependency, matchesDependency } from '@/lib/dependencies'
import { formatDate } from '@/lib/format'
import { listExpedientsFiledInYear } from '@/services/expedient.service'
import { answeredOnTime } from '@/lib/management-panel'
import { getClosingDate, type Expedient } from '@/types/expedient'
import { normalizeIntakeChannel } from '@/lib/intake-channels'

function group(items: Expedient[], label: (item: Expedient) => string): [string, number][] {
  const counts = new Map<string, number>()
  for (const item of items) counts.set(label(item), (counts.get(label(item)) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])
}

const responsibleOf = (item: Expedient) =>
  item.funcionarioAsignado?.nombreCompleto ?? item.responsableExterno ?? 'Sin asignar'

/**
 * Respondido a tiempo (answeredOnTime): la fecha del radicado de respuesta no supera la fecha
 * límite, incluida la ampliación. Archivados y transferidos no se respondieron aquí: no cuentan.
 */
const closedOnTime = answeredOnTime

function BarList({
  title,
  values,
  total,
}: {
  title: string
  values: [string, number][]
  total: number
}) {
  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <h2 className="font-semibold text-slate-900">{title}</h2>
      {values.length ? (
        <ul className="mt-4 space-y-3">
          {values.slice(0, 8).map(([label, count]) => (
            <li key={label} title={`${label}: ${count} expediente${count === 1 ? '' : 's'}`}>
              <div className="flex justify-between gap-3 text-sm">
                <span className="truncate text-slate-700">{label}</span>
                <span className="shrink-0 font-semibold tabular-nums text-slate-900">
                  {count}
                  <span className="ml-1 font-normal text-muted-foreground">
                    ({Math.round((count * 100) / Math.max(1, total))}%)
                  </span>
                </span>
              </div>
              <div className="mt-1.5 h-2 rounded-full bg-muted">
                <div
                  className="h-full rounded-r bg-primary"
                  style={{ width: `${Math.max(2, (count * 100) / Math.max(1, values[0][1]))}%` }}
                />
              </div>
            </li>
          ))}
          {values.length > 8 && (
            <li className="text-xs text-muted-foreground">
              Y {values.length - 8} más con menos expedientes.
            </li>
          )}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">Sin datos para los filtros.</p>
      )}
    </section>
  )
}

export function ReportsPage() {
  const archiveYear = useArchiveYear('fechaRadicado')
  const year = archiveYear.year
  // Solo los radicados del año elegido, activos y cerrados: no todo el archivo.
  const filed = useQuery({
    queryKey: ['expedients', 'radicados-en', year ?? 'todos'],
    queryFn: () => listExpedientsFiledInYear(year),
  })
  const [status, setStatus] = useState('')
  const [type, setType] = useState('')
  const [dependency, setDependency] = useState('')
  const [correspondence, setCorrespondence] = useState<'' | CorrespondenceClass>('')
  const all = useMemo(() => filed.data ?? [], [filed.data])
  const years = archiveYear.yearsFor([])
  const rows = useMemo(
    () =>
      all.filter(
        (item) =>
          (year === undefined || item.fechaRadicado.toDate().getFullYear() === year) &&
          matchesDependency(item, dependency) &&
          matchesCorrespondence(item, correspondence) &&
          (!status || item.estado === status) &&
          (!type || item.tipoTramite === type),
      ),
    [all, correspondence, dependency, status, type, year],
  )
  const evaluated = rows.map(closedOnTime).filter((value) => value !== null)
  const onTime = evaluated.filter(Boolean).length
  const timeliness = evaluated.length ? Math.round((onTime * 100) / evaluated.length) : null

  const kpis: { label: string; value: string | number; hint?: string }[] = [
    { label: 'Radicados', value: rows.length },
    { label: 'Activos', value: rows.filter((item) => item.activo).length },
    { label: 'Cerrados', value: rows.filter((item) => !item.activo).length },
    {
      label: 'Vencidos hoy',
      value: rows.filter((item) => item.activo && item.estadoTermino === 'Vencido').length,
    },
    {
      label: 'Con ampliación',
      value: rows.filter((item) => item.diasAmpliacion).length,
    },
    {
      label: 'Transferidos',
      value: rows.filter((item) => item.estado === 'Transferido').length,
      hint: 'Cerrados aquí y enviados a otra dependencia',
    },
    {
      label: 'Sin actuación',
      value: rows.filter((item) => item.estado === 'Sin actuación').length,
      hint: 'Correspondencia recibida que no requería respuesta',
    },
    {
      label: 'Respuesta oportuna',
      value: timeliness === null ? '—' : `${timeliness}%`,
      hint: evaluated.length ? `${onTime} de ${evaluated.length} cerrados a tiempo` : undefined,
    },
  ]

  const exportExcel = () =>
    downloadCsv(
      `reporte-sigecat-${archiveYear.value}.csv`,
      [
        'Radicado',
        'Correspondencia',
        'Área',
        'Fecha radicado',
        'Tipo de trámite',
        'Estado',
        'Responsable',
        'Fecha límite',
        'Días ampliados',
        'Fecha de cierre',
        'Respondido a tiempo',
        'Registro tardío',
        'Apoyo de otras áreas',
        'Transferido a',
      ],
      rows.map((item) => {
        const timely = closedOnTime(item)
        return [
          item.numeroRadicado,
          getCorrespondenceClass(item),
          getDependencyName(getExpedientDependency(item)),
          formatDate(item.fechaRadicado),
          item.tipoTramite,
          item.estado,
          responsibleOf(item),
          formatDate(item.fechaLimite),
          item.diasAmpliacion ?? 0,
          item.activo ? '' : formatDate(getClosingDate(item)),
          timely === null ? '' : timely ? 'Sí' : 'No',
          item.registrosTardios?.length ? 'Sí' : 'No',
          (item.apoyosRespuesta ?? [])
            .map((support) => `${support.persona} (${getDependencyName(support.dependencia)})`)
            .join('; '),
          item.transferencia?.destino,
        ]
      }),
    )

  // Traslados a otras dependencias: expedientes cerrados aquí con traza en `transferencia`.
  const transfers = rows
    .filter((item) => item.transferencia)
    .sort((a, b) => (b.transferencia!.fecha > a.transferencia!.fecha ? 1 : -1))

  const exportTransfers = () =>
    downloadCsv(
      `traslados-sigecat-${archiveYear.value}.csv`,
      [
        'Radicado',
        'Área de origen',
        'Destino',
        'Fecha del traslado',
        'Motivo',
        'Radicado del oficio',
        'Fecha del oficio',
        'Registrado por',
      ],
      transfers.map((item) => {
        const transfer = item.transferencia!
        return [
          item.numeroRadicado,
          getDependencyName(getExpedientDependency(item)),
          transfer.destino,
          formatDate(transfer.fecha),
          transfer.motivo,
          transfer.numeroRadicado ?? '',
          transfer.fechaRadicado ? formatDate(transfer.fechaRadicado) : '',
          transfer.usuario,
        ]
      }),
    )

  return (
    <section className="mx-auto max-w-[1400px] space-y-6">
      <PageHeader
        kicker="Análisis"
        title="Reportes"
        description="Indicadores de gestión de los expedientes radicados en el periodo."
        actions={
          <>
            <Button variant="outline" onClick={() => window.print()}>
              <Printer size={16} /> Imprimir / PDF
            </Button>
            <Button onClick={exportExcel} disabled={!rows.length}>
              <Download size={16} /> Excel
            </Button>
          </>
        }
      />
      <ErrorAlert
        error={filed.error}
        fallback="No fue posible cargar los expedientes del periodo."
        onRetry={() => void filed.refetch()}
        className="no-print"
      />
      <div className="no-print grid gap-3 rounded-xl border border-border bg-card p-3 shadow-sm md:grid-cols-5">
        <DependencyFilter value={dependency} onChange={setDependency} />
        <CorrespondenceFilter value={correspondence} onChange={setCorrespondence} />
        <YearFilter
          label="Año de radicación"
          value={archiveYear.value}
          onChange={archiveYear.setValue}
          years={years}
        />
        <Select
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          aria-label="Estado"
        >
          <option value="">Todos los estados</option>
          {[...new Set(all.map((item) => item.estado))].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </Select>
        <Select
          value={type}
          onChange={(event) => setType(event.target.value)}
          aria-label="Tipo de trámite"
        >
          <option value="">Todos los trámites</option>
          {[...new Set(all.map((item) => item.tipoTramite).filter(Boolean))].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </Select>
      </div>
      <div className="grid gap-3 sm:grid-cols-4 lg:grid-cols-8">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="rounded-xl border border-border bg-card p-4 shadow-sm">
            <p className="text-xs font-medium text-muted-foreground">{kpi.label}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
              {filed.isLoading ? '–' : kpi.value}
            </p>
            {kpi.hint && <p className="mt-0.5 text-xs text-muted-foreground">{kpi.hint}</p>}
          </div>
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <BarList
          title="Por estado"
          values={group(rows, (item) => item.estado)}
          total={rows.length}
        />
        <BarList
          title="Por tipo de trámite"
          values={group(rows, (item) => item.tipoTramite ?? 'Sin tipo')}
          total={rows.length}
        />
        <BarList
          title="Carga por responsable (activos)"
          values={group(
            rows.filter((item) => item.activo),
            responsibleOf,
          )}
          total={rows.filter((item) => item.activo).length}
        />
        <BarList
          title="Por medio de ingreso"
          values={group(
            rows,
            (item) => normalizeIntakeChannel(item.medioIngreso) ?? 'No registrado',
          )}
          total={rows.length}
        />
      </div>
      <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold text-slate-900">Traslados a otras dependencias</h2>
            <p className="text-sm text-muted-foreground">
              {transfers.length} expediente{transfers.length === 1 ? '' : 's'} trasladado
              {transfers.length === 1 ? '' : 's'} con los filtros actuales.
            </p>
          </div>
          <Button
            variant="outline"
            className="no-print"
            onClick={exportTransfers}
            disabled={!transfers.length}
          >
            <Download size={16} /> Excel de traslados
          </Button>
        </div>
        {transfers.length ? (
          <div className="mt-4 grid gap-5 lg:grid-cols-[1fr_2fr]">
            <BarList
              title="Por destino"
              values={group(transfers, (item) => item.transferencia!.destino)}
              total={transfers.length}
            />
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="py-2 pr-3 font-medium">Radicado</th>
                    <th className="py-2 pr-3 font-medium">Origen</th>
                    <th className="py-2 pr-3 font-medium">Destino</th>
                    <th className="py-2 pr-3 font-medium">Fecha</th>
                    <th className="py-2 pr-3 font-medium">Motivo</th>
                    <th className="py-2 font-medium">Oficio</th>
                  </tr>
                </thead>
                <tbody>
                  {transfers.map((item) => {
                    const transfer = item.transferencia!
                    return (
                      <tr key={item.id} className="border-b border-border/60 align-top">
                        <td className="py-2 pr-3 font-medium">
                          <Link
                            to={`/expedientes/${item.id}`}
                            className="text-primary hover:underline"
                          >
                            {item.numeroRadicado}
                          </Link>
                        </td>
                        <td className="py-2 pr-3">
                          {getDependencyName(getExpedientDependency(item))}
                        </td>
                        <td className="py-2 pr-3">{transfer.destino}</td>
                        <td className="whitespace-nowrap py-2 pr-3 tabular-nums">
                          {formatDate(transfer.fecha)}
                        </td>
                        <td className="max-w-xs py-2 pr-3 text-slate-700">{transfer.motivo}</td>
                        <td className="whitespace-nowrap py-2 tabular-nums">
                          {transfer.numeroRadicado ?? '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">
            {filed.isLoading ? 'Cargando…' : 'No hay traslados para los filtros.'}
          </p>
        )}
      </section>
    </section>
  )
}
