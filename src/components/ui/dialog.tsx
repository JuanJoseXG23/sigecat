import { X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'
import { dialogLayers } from './dialog-layers'

interface DialogProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  /** Texto pequeño sobre el título (por ejemplo, el estado actual). */
  kicker?: ReactNode
  children: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
  /** Impide cerrar con Escape o clic afuera mientras se guarda. */
  busy?: boolean
  /**
   * Hay datos diligenciados sin guardar: Escape, el clic afuera y la X piden confirmar antes de
   * descartarlos. Los botones propios del formulario (Cancelar) cierran sin preguntar.
   */
  dirty?: boolean
}

const sizes = { sm: 'sm:max-w-md', md: 'sm:max-w-xl', lg: 'sm:max-w-3xl', xl: 'sm:max-w-5xl' }

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const layers = dialogLayers

/**
 * Ventana modal accesible: se cierra con Escape o clic afuera, mantiene el foco adentro,
 * bloquea el desplazamiento de la página y lo devuelve al elemento que la abrió.
 * En pantallas pequeñas se muestra como hoja inferior.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  kicker,
  children,
  footer,
  size = 'md',
  busy = false,
  dirty = false,
}: DialogProps) {
  const titleId = useId()
  const descriptionId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)
  const requestClose = () => {
    if (busy) return
    if (dirty) setConfirmingDiscard(true)
    else onClose()
  }
  const requestCloseRef = useRef(requestClose)
  useEffect(() => {
    requestCloseRef.current = requestClose
  })

  useEffect(() => {
    if (!open) return
    const layer = Symbol('dialog')
    layers.push(layer)
    const previous = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const first = panel.current?.querySelector<HTMLElement>(
      'input:not([type=hidden]):not([disabled]), select, textarea',
    )
    ;(first ?? panel.current)?.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      if (layers[layers.length - 1] !== layer) return
      if (event.key === 'Escape') {
        // Ni los menús ni otra ventana debajo deben cerrarse con la misma tecla.
        event.stopImmediatePropagation()
        event.preventDefault()
        requestCloseRef.current()
        return
      }
      if (event.key !== 'Tab' || !panel.current) return
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
      if (!items.length) return
      const firstItem = items[0]
      const lastItem = items[items.length - 1]
      if (event.shiftKey && document.activeElement === firstItem) {
        event.preventDefault()
        lastItem.focus()
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault()
        firstItem.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      layers.splice(layers.indexOf(layer), 1)
      document.body.style.overflow = overflow
      previous?.focus?.()
    }
  }, [open])

  if (!open) return null

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-6">
      <div
        className="animate-fade-in absolute inset-0 bg-slate-950/50 backdrop-blur-[2px]"
        onClick={requestClose}
        aria-hidden="true"
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={cn(
          'animate-slide-up relative flex max-h-[94vh] w-full flex-col overflow-hidden rounded-t-2xl bg-card shadow-2xl outline-none sm:rounded-2xl',
          sizes[size],
        )}
      >
        <div className="flag-stripe h-1 shrink-0" aria-hidden="true" />
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
          <div className="min-w-0">
            {kicker && (
              <p className="text-xs font-semibold uppercase tracking-wide text-primary">{kicker}</p>
            )}
            <h2 id={titleId} className="text-lg font-semibold tracking-tight text-slate-900">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="mt-0.5 text-sm text-muted-foreground">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={busy}
            className="-mr-2 grid size-9 shrink-0 place-items-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
            aria-label="Cerrar"
          >
            <X size={20} />
          </button>
        </header>
        {confirmingDiscard && (
          <div
            role="alertdialog"
            aria-label="Descartar lo diligenciado"
            className="flex shrink-0 flex-col gap-3 border-b border-amber-200 bg-amber-50 px-5 py-3 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6"
          >
            <p className="font-medium text-amber-900">
              Tienes datos sin guardar. ¿Quieres descartarlos y cerrar?
            </p>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setConfirmingDiscard(false)}
                className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-medium text-amber-900 transition hover:bg-amber-100"
              >
                Seguir editando
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmingDiscard(false)
                  onClose()
                }}
                className="rounded-lg bg-amber-700 px-3 py-1.5 font-medium text-white transition hover:bg-amber-800"
              >
                Descartar
              </button>
            </div>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
        {footer && (
          <footer className="flex shrink-0 flex-col-reverse gap-2 border-t border-border bg-muted/40 px-5 py-4 sm:flex-row sm:items-center sm:justify-end sm:px-6">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  )
}
