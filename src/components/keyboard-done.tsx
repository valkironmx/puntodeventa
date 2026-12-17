'use client'
import { useEffect, useState } from 'react'
import { Icon } from './icons'
import { useToast } from './ui'

// Con el teclado abierto en el teléfono se esconden los botones grandes de abajo (Cobrar, Guardar…)
// y aparece un botoncito verde "Aplicar": cierra el teclado y, si la pantalla tiene un botón de guardar, guarda
// (el aviso de "Guardado" o de lo que falta sale arriba). En el cobro solo aplica el dato y deja seguir cobrando.
const TYPING = /^(text|search|email|tel|url|number|password|)$/
const isField = (el: Element | null): el is HTMLInputElement | HTMLTextAreaElement =>
  !!el && ((el.tagName === 'INPUT' && TYPING.test((el as HTMLInputElement).type) && !(el as HTMLInputElement).readOnly) || el.tagName === 'TEXTAREA' || (el as HTMLElement).isContentEditable)
// Botón principal escondido de la pantalla que sirve para guardar (no se usa para cobrar ni pagar)
const SAVE = /^(guardar|crear|aplicar|agendar|actualizar)/i
function saveButton(): HTMLButtonElement | null {
  // En ventanas emergentes (cobro, pedido, cotización) no se guarda solo: se sigue llenando
  if (document.querySelector('.sheet')) return null
  const pool = document.querySelectorAll('.sticky .btn:not(.ghost)')
  for (const b of Array.from(pool)) if (b instanceof HTMLButtonElement && SAVE.test((b.textContent ?? '').trim())) return b
  return null
}
const touch = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches && window.innerWidth < 900

export function KeyboardDone() {
  const toast = useToast()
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
  const apply = () => {
    const target = saveButton()
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    if (!target) return
    // Espera a que el último dato escrito se registre y a que vuelva a aparecer el botón
    setTimeout(() => {
      if (target.disabled) { toast('Falta completar datos obligatorios', true); return }
      ;(window as { __kbApply?: number }).__kbApply = Date.now()
      target.click()
    }, 160)
  }
  return (
    <button type="button" className="kb-done" style={lift ? { bottom: lift + 10 } : undefined}
      onPointerDown={(e) => e.preventDefault()} onClick={apply} aria-label="Aplicar">
      <Icon name="check" size={18} stroke={3} /> Aplicar
    </button>
  )
}
