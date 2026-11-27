import {
  Children,
  cloneElement,
  Fragment,
  isValidElement,
  useId,
  type ReactElement,
  type ReactNode,
} from 'react'
import { cn } from '@/lib/utils'

interface FieldProps {
  label: ReactNode
  required?: boolean
  hint?: ReactNode
  error?: string
  className?: string
  children: ReactNode
}

const NATIVE_CONTROLS = new Set(['input', 'select', 'textarea'])

type ControlProps = { 'aria-invalid'?: boolean; 'aria-describedby'?: string }

/**
 * El control recibe aria-invalid y aria-describedby (error o ayuda) cuando es el único hijo y
 * es un control nativo o un componente (Input, Select…); los envoltorios (div) se dejan igual.
 */
function describeControl(children: ReactNode, describedBy: string | undefined, invalid: boolean) {
  if (Children.count(children) !== 1 || !isValidElement(children)) return children
  const element = children as ReactElement<ControlProps>
  if (element.type === Fragment) return children
  if (typeof element.type === 'string' && !NATIVE_CONTROLS.has(element.type)) return children
  const current = element.props['aria-describedby']
  return cloneElement(element, {
    'aria-invalid': invalid || undefined,
    'aria-describedby': [current, describedBy].filter(Boolean).join(' ') || undefined,
  })
}

/** Etiqueta, control, ayuda y error con el mismo espaciado en todos los formularios. */
export function Field({ label, required, hint, error, className, children }: FieldProps) {
  const messageId = useId()
  const hasMessage = Boolean(error || hint)
  return (
    <label className={cn('block space-y-1.5', className)}>
      <span className="label">
        {label}
        {required && (
          <span className="ml-0.5 text-destructive" aria-hidden="true">
            *
          </span>
        )}
      </span>
      {describeControl(children, hasMessage ? messageId : undefined, Boolean(error))}
      {error ? (
        <span id={messageId} className="block text-xs font-medium text-destructive">
          {error}
        </span>
      ) : (
        hint && (
          <span id={messageId} className="block text-xs text-muted-foreground">
            {hint}
          </span>
        )
      )}
    </label>
  )
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50',
        checked ? 'bg-primary' : 'bg-slate-300',
      )}
    >
      <span
        className={cn(
          'inline-block size-5 rounded-full bg-white shadow transition-transform',
          checked ? 'translate-x-[22px]' : 'translate-x-0.5',
        )}
      />
    </button>
  )
}
