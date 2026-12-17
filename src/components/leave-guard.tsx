'use client'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { Icon } from './icons'

/*
 * Aviso de "cambios sin guardar" para todo el panel (web y app del teléfono).
 * - Al escribir o cambiar algo en un formulario de página o en una ventana, se marca como "editando".
 * - Si intentas salir (menú, regresar, cerrar la ventana o el botón atrás de Android) pregunta antes.
 * - Al guardar con éxito, al enviar el formulario o al cambiar de pantalla se limpia la marca.
 * El punto de venta tiene su propio aviso, así que aquí se ignora.
 */
let pageDirty = false
let asking: Promise<boolean> | null = null
let openAsk: ((resolve: (ok: boolean) => void) => void) | null = null

const sheetsOpen = () => Array.from(document.querySelectorAll<HTMLElement>('.sheet'))

/** Limpia la marca después de guardar: la ventana abierta si hay una; si no, la página. */
// Mientras se repite el toque en el enlace tras confirmar, no se vuelve a preguntar
let passLink = false
export function markSaved() {
  if (typeof document === 'undefined') return
  const s = sheetsOpen()
  if (s.length) s.forEach((x) => x.removeAttribute('data-dirty'))
  else pageDirty = false
}
export function markAllClean() {
  pageDirty = false
  if (typeof document !== 'undefined') sheetsOpen().forEach((x) => x.removeAttribute('data-dirty'))
}

/** Pregunta "¿Salir sin guardar?". Si ya está abierta la pregunta, regresa la misma respuesta. */
export function confirmLeave(): Promise<boolean> {
  if (asking) return asking
  if (!openAsk) return Promise.resolve(window.confirm('¿Salir sin guardar? Se perderán los cambios.'))
  const fn = openAsk
  asking = new Promise<boolean>((res) => fn(res)).finally(() => { asking = null })
  return asking
}

/** Para cerrar una ventana: si tiene cambios sin guardar, pregunta primero. */
export function guardedClose(sheet: HTMLElement | null, close: () => void) {
  if (sheet?.dataset.dirty) void confirmLeave().then((ok) => { if (ok) { sheet.removeAttribute('data-dirty'); close() } })
  else close()
}

const inPanel = (path: string) => path.startsWith('/app') && !path.startsWith('/app/pos')
const ignored = (t: Element) =>
  !!t.closest('.search, .srow:not(.dl-dd), [data-noguard], .cdlg-back, .drawer, .appbar, .numpad') ||
  (t as HTMLInputElement).type === 'search'
/** Contenedor que se edita: una ventana con botón de guardar o una página con barra fija de guardar */
const editorOf = (t: Element): HTMLElement | null => {
  const sheet = t.closest<HTMLElement>('.sheet')
  if (sheet) return sheet.querySelector('.sfoot') ? sheet : null
  const page = t.closest<HTMLElement>('.scroll')
  return page && page.querySelector('.sticky') ? page : null
}

export function LeaveGuardHost() {
  const path = usePathname() ?? ''
  const pathRef = useRef(path)
  pathRef.current = path
  const [res, setRes] = useState<((ok: boolean) => void) | null>(null)

  // Cambió la pantalla: empieza limpia y desde arriba (cerrar una ventana no cambia la pantalla, así que ahí te quedas)
  useEffect(() => {
    markAllClean()
    const top = () => {
      window.scrollTo(0, 0)
      document.querySelectorAll<HTMLElement>('.screen .scroll, .m-app .scroll').forEach((e) => { if (!e.closest('.drawer, .sheet')) e.scrollTop = 0 })
    }
    top()
    const r = requestAnimationFrame(top)
    const t = setTimeout(top, 150)
    return () => { cancelAnimationFrame(r); clearTimeout(t) }
  }, [path])

  useEffect(() => {
    openAsk = (r) => setRes(() => r)
    const mark = (t: Element) => {
      const sheet = t.closest<HTMLElement>('.sheet')
      if (sheet) sheet.dataset.dirty = '1'
      else pageDirty = true
    }
    const onInput = (e: Event) => {
      const t = e.target as Element | null
      if (!t || !inPanel(pathRef.current) || ignored(t)) return
      if (!t.closest('.sheet') && !t.closest('.scroll')) return
      mark(t)
    }
    // Interruptores, opciones y fichas de un editor con botón Guardar
    const onToggle = (e: MouseEvent) => {
      const t = (e.target as Element | null)?.closest('.sw, .seg button, .chip, .cl, .dl-q button, .pill-opt')
      if (!t || !inPanel(pathRef.current) || ignored(t) && !t.closest('.dl-dd')) return
      const ed = editorOf(t)
      if (ed) mark(t)
    }
    // Enlaces (menú, regresar, accesos): pregunta si la página tiene cambios
    const onLink = (e: MouseEvent) => {
      if (!pageDirty || passLink || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as Element | null)?.closest('a[href]') as HTMLAnchorElement | null
      if (!a || a.target === '_blank' || a.closest('.sheet, .cdlg-back')) return
      e.preventDefault(); e.stopPropagation()
      void confirmLeave().then((ok) => { if (ok) { markAllClean(); passLink = true; try { a.click() } finally { passLink = false } } })
    }
    const onSubmit = () => markSaved()
    const onUnload = (e: BeforeUnloadEvent) => { if (pageDirty && inPanel(pathRef.current)) e.preventDefault() }
    // Botón atrás de Android: lo consulta el enrutador de la app antes de regresar
    const w = window as unknown as { __guardBack?: (go: () => void) => boolean }
    w.__guardBack = (go) => {
      if (!pageDirty || !inPanel(pathRef.current)) return false
      void confirmLeave().then((ok) => { if (ok) { markAllClean(); go() } })
      return true
    }
    document.addEventListener('input', onInput, true)
    document.addEventListener('change', onInput, true)
    document.addEventListener('click', onToggle, true)
    document.addEventListener('click', onLink, true)
    document.addEventListener('submit', onSubmit, true)
    window.addEventListener('beforeunload', onUnload)
    return () => {
      openAsk = null; delete w.__guardBack
      document.removeEventListener('input', onInput, true)
      document.removeEventListener('change', onInput, true)
      document.removeEventListener('click', onToggle, true)
      document.removeEventListener('click', onLink, true)
      document.removeEventListener('submit', onSubmit, true)
      window.removeEventListener('beforeunload', onUnload)
    }
  }, [])

  useEffect(() => {
    if (!res) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); res(false); setRes(null) } }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [res])

  if (!res) return null
  const answer = (ok: boolean) => { res(ok); setRes(null) }
  return (
    <div className="cdlg-back leave-dlg" onClick={() => answer(false)}>
      <div className="cdlg" role="alertdialog" aria-modal aria-labelledby="leave-t" onClick={(e) => e.stopPropagation()}>
        <span className="cdlg-ic"><Icon name="edit" size={22} /></span>
        <b id="leave-t">¿Salir sin guardar?</b>
        <p>Tienes cambios que no has guardado. Si sales, se perderán.</p>
        <div className="cdlg-b">
          <button type="button" className="btn ghost" autoFocus onClick={() => answer(false)}>Seguir editando</button>
          <button type="button" className="btn red" onClick={() => answer(true)}>Salir</button>
        </div>
      </div>
    </div>
  )
}
