import { useQuery } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ErrorAlert } from '@/components/ui/feedback'
import { Select } from '@/components/ui/select'
import { downloadCsv } from '@/lib/csv'
import { getDependencyName, getExpedientDependency } from '@/lib/dependencies'
import { formatDate } from '@/lib/format'
import { listExpedientsFiledInYear } from '@/services/expedient.service'
import { listTransferFilings, type FilingRecord } from '@/services/filing.service'
import type { Expedient } from '@/types/expedient'

/**
 * Reporte de todo lo que ha salido hacia otras dependencias o entidades, en todo el archivo:
 * transferencias (cerradas aquí, con traza en `transferencia`) y traslados por competencia
 * (el destino queda en `responsableExterno`). Se elige un destino y se ven todos los suyos.
 */

interface TransferRow {
  expedient: Expedient
  kind: 'Transferencia' | 'Traslado por competencia'
  destination: string
  date?: string
  reason?: string
  /** Radicado de salida con que se envió el traslado. */
  filing?: string
  filingDate?: string
}

/** "Área Metropolitana " y "area metropolitana" son el mismo destino. */
const destinationKey = (value: string) =>
  value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()

/** Radicado del traslado: el del libro de radicados o, si no está, el del documento de traslado. */
function transferFiling(item: Expedient, filings: Map<string, FilingRecord>) {
  const filing = filings.get(item.id)
  if (filing) return { filing: filing.numero, filingDate: filing.fecha }
  const document = [...(item.documentosWorkflow ?? [])]
    .filter((entry) => entry.tipo === 'TRASLADO' && entry.radicadoNumero)
    .sort((a, b) => b.fecha.toMillis() - a.fecha.toMillis())[0]
  return document
    ? {
        filing: document.radicadoNumero,
        filingDate: document.radicadoFecha?.toDate().toISOString().slice(0, 10),
      }
    : {}
}

function toRow(item: Expedient, filings: Map<string, FilingRecord>): TransferRow | null {
  if (item.transferencia)
    return {
      expedient: item,
      kind: 'Transferencia',
      destination: item.transferencia.destino,
      date: item.transferencia.fecha,
      reason: item.transferencia.motivo,
      filing: item.transferencia.numeroRadicado,
      filingDate: item.transferencia.fechaRadicado,
    }
  if (item.trasladoPorCompetencia) {
    // Sin fecha propia: se toma la del radicado con que salió el traslado.
    const filing = transferFiling(item, filings)
    return {
      expedient: item,
      kind: 'Traslado por competencia',
      destination: item.responsableExterno?.trim() || 'Sin destino registrado',
      ...filing,
      date: filing.filingDate,
    }
  }
  return null
}

export function TransfersReport() {
  // Todo el archivo; se guarda 10 minutos para no releerlo en cada visita.
  const all = useQuery({
    queryKey: ['expedients', 'radicados-en', 'todos'],
    queryFn: () => listExpedientsFiledInYear(undefined),
    staleTime: 10 * 60 * 1000,
  })
  const filings = useQuery({
    queryKey: ['radicados', 'traslados'],
    queryFn: listTransferFilings,
    staleTime: 10 * 60 * 1000,
  })
  const [destination, setDestination] = useState('')

  const transfers = useMemo(() => {
    // El más reciente de cada expediente, si tuvo más de un radicado de traslado.
    const byExpedient = new Map<string, FilingRecord>()
    for (const filing of filings.data ?? [])
      if (!byExpedient.has(filing.expedienteId)) byExpedient.set(filing.expedienteId, filing)
    return (all.data ?? [])
      .map((item) => toRow(item, byExpedient))
      .filter((row): row is TransferRow => row !== null)
      .sort((a, b) =>
        (b.date ?? b.expedient.fechaRadicado.toDate().toISOString()).localeCompare(
          a.date ?? a.expedient.fechaRadicado.toDate().toISOString(),
        ),
      )
  }, [all.data, filings.data])

  // Destinos con su cantidad; el nombre que se muestra es el más usado de cada grupo.
  const destinations = useMemo(() => {
    const groups = new Map<string, { names: Map<string, number>; count: number }>()
    for (const row of transfers) {
      const key = destinationKey(row.destination)
      const group = groups.get(key) ?? { names: new Map(), count: 0 }
      group.count += 1
      group.names.set(row.destination, (group.names.get(row.destination) ?? 0) + 1)
      groups.set(key, group)
    }
    return [...groups]
      .map(([key, group]) => ({
        key,
        label: [...group.names].sort((a, b) => b[1] - a[1])[0][0],
        count: group.count,
      }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
  }, [transfers])

  const rows = destination
    ? transfers.filter((row) => destinationKey(row.destination) === destination)
    : transfers
  const destinationLabel = destinations.find((item) => item.key === destination)?.label

  const exportExcel = () =>
    downloadCsv(
      `traslados-${destinationLabel ? destinationKey(destinationLabel).replace(/ /g, '-') : 'todos'}.csv`,
      [
        'Radicado de entrada',
        'Fecha radicado de entrada',
        'Tipo',
        'Área de origen',
        'Destino',
        'Fecha del traslado',
        'Motivo',
        'Radicado de salida del traslado',
        'Fecha radicado de salida',
        'Estado actual',
      ],
      rows.map((row) => [
        row.expedient.numeroRadicado,
        formatDate(row.expedient.fechaRadicado),
        row.kind,
        getDependencyName(getExpedientDependency(row.expedient)),
        row.destination,
        row.date ? formatDate(row.date) : '',
        row.reason ?? '',
        row.filing ?? '',
        row.filingDate ? formatDate(row.filingDate) : '',
        row.expedient.estado,
      ]),
    )

  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-slate-900">Reporte de traslados</h2>
          <p className="text-sm text-muted-foreground">
            Todo lo que hemos enviado a otras dependencias o entidades, en todos los años.
          </p>
        </div>
      </div>
      <>
        <ErrorAlert
          error={all.error}
          fallback="No fue posible cargar los traslados."
          onRetry={() => void all.refetch()}
          className="no-print mt-4"
        />
        <ErrorAlert
          error={filings.error}
          fallback="No fue posible cargar los radicados de salida de los traslados."
          onRetry={() => void filings.refetch()}
          className="no-print mt-4"
        />
        <div className="no-print mt-4 flex flex-wrap items-center gap-3">
          <Select
            value={destination}
            onChange={(event) => setDestination(event.target.value)}
            aria-label="Destino"
            className="max-w-md"
            disabled={all.isLoading}
          >
            <option value="">Todos los destinos ({transfers.length})</option>
            {destinations.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label} ({item.count})
              </option>
            ))}
          </Select>
          <Button variant="outline" onClick={exportExcel} disabled={!rows.length}>
            <Download size={16} /> Excel
          </Button>
        </div>
        {!all.isLoading && destinations.length > 0 && (
          <div className="mt-4">
            <h3 className="text-sm font-semibold text-slate-900">A dónde hemos trasladado</h3>
            <ul className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {destinations.map((item) => (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => setDestination(destination === item.key ? '' : item.key)}
                    aria-pressed={destination === item.key}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                      destination === item.key
                        ? 'border-primary bg-primary/10'
                        : 'border-border hover:bg-muted'
                    }`}
                  >
                    <span className="truncate text-slate-800">{item.label}</span>
                    <span className="shrink-0 font-semibold tabular-nums text-slate-900">
                      {item.count}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {all.isLoading ? (
          <p className="mt-4 text-sm text-muted-foreground">Cargando…</p>
        ) : rows.length ? (
          <>
            <p className="mt-4 text-sm text-slate-700">
              <span className="font-semibold">{rows.length}</span> expediente
              {rows.length === 1 ? '' : 's'} trasladado{rows.length === 1 ? '' : 's'}
              {destinationLabel ? ` a ${destinationLabel}` : ''}.
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="py-2 pr-3 font-medium">Radicado de entrada</th>
                    <th className="py-2 pr-3 font-medium">Radicado de salida</th>
                    <th className="py-2 pr-3 font-medium">Tipo</th>
                    <th className="py-2 pr-3 font-medium">Origen</th>
                    <th className="py-2 pr-3 font-medium">Destino</th>
                    <th className="py-2 pr-3 font-medium">Fecha</th>
                    <th className="py-2 pr-3 font-medium">Motivo</th>
                    <th className="py-2 font-medium">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.expedient.id} className="border-b border-border/60 align-top">
                      <td className="whitespace-nowrap py-2 pr-3 font-medium">
                        <Link
                          to={`/expedientes/${row.expedient.id}`}
                          className="text-primary hover:underline"
                        >
                          {row.expedient.numeroRadicado}
                        </Link>
                        <span className="block text-xs font-normal text-muted-foreground">
                          Radicado {formatDate(row.expedient.fechaRadicado)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap py-2 pr-3 font-medium tabular-nums">
                        {row.filing ?? (
                          <span className="font-normal text-muted-foreground">Sin radicado</span>
                        )}
                        {row.filingDate && (
                          <span className="block text-xs font-normal text-muted-foreground">
                            {formatDate(row.filingDate)}
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-3">{row.kind}</td>
                      <td className="py-2 pr-3">
                        {getDependencyName(getExpedientDependency(row.expedient))}
                      </td>
                      <td className="py-2 pr-3">{row.destination}</td>
                      <td className="whitespace-nowrap py-2 pr-3 tabular-nums">
                        {row.date ? formatDate(row.date) : '—'}
                      </td>
                      <td className="max-w-xs py-2 pr-3 text-slate-700">{row.reason ?? '—'}</td>
                      <td className="py-2">{row.expedient.estado}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">No hay traslados registrados.</p>
        )}
      </>
    </section>
  )
}
