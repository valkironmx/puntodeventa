'use client'
import { Icon } from '@/components/icons'

/** Barra que pliega la lista de productos (con más de 2) para que lo importante quede a la vista */
export function CartSummary({ n, titles, open, onToggle, label }: { n: number; titles: string[]; open: boolean; onToggle: () => void; label?: string }) {
  return (
    <button type="button" className={`co-sum ${open ? 'open' : ''}`} onClick={onToggle} aria-expanded={open}>
      <span className="co-sum-n">{n}</span>
      <span className="co-sum-t"><b>{label ?? (n === 1 ? 'producto' : 'productos')}</b><small>{titles.join(', ')}</small></span>
      <span className="co-sum-a">{open ? 'Ocultar' : 'Ver'} <Icon name="chevD" size={14} /></span>
    </button>
  )
}
