import type { KeyboardEvent } from 'react'

/**
 * Teclado de un menú desplegable (role="menu"): flechas arriba/abajo recorren las opciones,
 * Inicio/Fin van a la primera y la última. Escape lo maneja quien abre el menú, para devolver
 * el foco al botón.
 */
export function handleMenuKeyDown(event: KeyboardEvent<HTMLElement>): void {
  const items = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'),
  )
  if (!items.length) return
  const index = items.indexOf(document.activeElement as HTMLElement)
  const target =
    event.key === 'ArrowDown'
      ? (index + 1) % items.length
      : event.key === 'ArrowUp'
        ? (index - 1 + items.length) % items.length
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? items.length - 1
            : undefined
  if (target === undefined) return
  event.preventDefault()
  items[target].focus()
}

/** Lleva el foco a la primera opción del menú recién abierto. */
export function focusFirstMenuItem(menu: HTMLElement | null): void {
  menu?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus()
}
