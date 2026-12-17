// Navegación de la app del teléfono (usa el hash para que funcione el botón "atrás" de Android)
type Route = { path: string; query: URLSearchParams }
const subs = new Set<() => void>()
const parse = (): Route => {
  const h = location.hash.replace(/^#/, '') || '/app/pos'
  const [path, q = ''] = h.split('?')
  return { path, query: new URLSearchParams(q) }
}
let current = parse()
let key = location.hash
window.addEventListener('hashchange', () => { current = parse(); key = location.hash; subs.forEach((f) => f()) })
export const subscribeRoute = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export const getRoute = () => current
export const getRouteKey = () => key
export function go(href: string, replace = false) {
  const h = `#${href.startsWith('/') ? href : `/${href}`}`
  if (replace) { history.replaceState(null, '', h); current = parse(); key = h; subs.forEach((f) => f()) } else location.hash = h
  window.scrollTo(0, 0)
}

/**
 * Botón "atrás" de Android (lo llama MainActivity). Orden:
 * 1) cierra la ventana emergente abierta, 2) cierra el menú lateral, 3) regresa a la pantalla anterior.
 * En la pantalla principal responde "exit" y la app se manda al fondo (no se cierra ni pierde lo que tenías).
 */
const HOME = new Set(['/app', '/app/pos'])
let depth = 0
window.addEventListener('hashchange', () => { if (!backing) depth++; backing = false })
let backing = false
;(window as unknown as { __appBack: () => string }).__appBack = () => {
  // Primero cierra el teclado si hay un campo escribiéndose
  const el = document.activeElement as HTMLElement | null
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) { el.blur(); return 'handled' }
  const sheet = document.querySelector('.sheet')
  if (sheet) { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return 'handled' }
  const scrim = document.querySelector('.open-d .scrim') as HTMLElement | null
  if (scrim) { scrim.click(); return 'handled' }
  // Avisos de confirmación y menús desplegables (se cierran con Escape o tocando fuera)
  if (document.querySelector('.cdlg-back, .cash-pop, [role="menu"], [role="listbox"]')) { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); document.body.click(); return 'handled' }
  // Si estás editando algo sin guardar, pregunta antes de regresar
  const guard = (window as unknown as { __guardBack?: (go: () => void) => boolean }).__guardBack
  if (guard && guard(() => { (window as unknown as { __appBack: () => string }).__appBack() })) return 'handled'
  if (depth > 0) { depth--; backing = true; history.back(); return 'handled' }
  if (!HOME.has(current.path)) { go(current.path.startsWith('/app/') && current.path.split('/').length > 3 ? current.path.split('/').slice(0, 3).join('/') : '/app', true); return 'handled' }
  return 'exit'
}
