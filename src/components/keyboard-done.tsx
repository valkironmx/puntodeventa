'use client'
import { useEffect, useState } from 'react'
import { Icon } from './icons'

// Con el teclado abierto en el teléfono se esconden los botones grandes de abajo (Cobrar, Guardar…)
// y aparece un botoncito verde "Listo" que cierra el teclado para seguir editando o cobrando.
const TYPING = /^(text|search|email|tel|url|number|password|)$/
const isField = (el: Element | null): el is HTMLInputElement | HTMLTextAreaElement =>
  !!el && ((el.tagName === 'INPUT' && TYPING.test((el as HTMLInputElement).type) && !(el as HTMLInputElement).readOnly) || el.tagName === 'TEXTAREA' || (el as HTMLElement).isContentEditable)
const touch = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches && window.innerWidth < 900

export function KeyboardDone() {
  const [open, setOpen] = useState(false)
  const [lift, setLift] = useState(0)
  useEffect(() => {
    let base = window.innerHeight
    let t: ReturnType<typeof setTimeout> | null = null
    const set = (v: boolean) => { document.documentElement.classList.toggle('kb-open', v); setOpen(v) }
    const onIn = (e: FocusEvent) => { if (!touch() || !isField(e.target as Element)) return; if (t) clearTimeout(t); base = Math.max(base, window.innerHeight); set(true) }
    const onOut = () => { if (t) clearTimeout(t); t = setTimeout(() => { if (!isField(document.activeElement)) set(false) }, 120) }
    // Si el teclado se cierra con el botón del sistema, el campo sigue enfocado: se suelta para que regresen los botones
    const vv = window.visualViewport
    const onResize = () => {
      const h = vv ? vv.height : window.innerHeight
      setLift(vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0)
      if (!document.documentElement.classList.contains('kb-open')) { base = Math.max(base, window.innerHeight); return }
      if (h >= base - 80) (document.activeElement as HTMLElement | null)?.blur?.()
    }
    document.addEventListener('focusin', onIn)
    document.addEventListener('focusout', onOut)
    ;(vv ?? window).addEventListener('resize', onResize)
    const onRot = () => { base = window.innerHeight }
    window.addEventListener('orientationchange', onRot)
    return () => {
      document.removeEventListener('focusin', onIn); document.removeEventListener('focusout', onOut)
      ;(vv ?? window).removeEventListener('resize', onResize); window.removeEventListener('orientationchange', onRot)
      document.documentElement.classList.remove('kb-open')
    }
  }, [])
  if (!open) return null
  return (
    <button type="button" className="kb-done" style={lift ? { bottom: lift + 10 } : undefined}
      onPointerDown={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur?.() }}
      onClick={() => (document.activeElement as HTMLElement | null)?.blur?.()} aria-label="Listo, cerrar teclado">
      <Icon name="check" size={18} stroke={3} /> Listo
    </button>
  )
}
