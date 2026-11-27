/** Ventanas abiertas, de la más antigua a la más reciente: solo la de arriba atiende el teclado. */
export const dialogLayers: symbol[] = []

/** Si hay alguna ventana modal abierta (los menús no deben reaccionar a Escape debajo de ella). */
export function hasOpenDialog(): boolean {
  return dialogLayers.length > 0
}
