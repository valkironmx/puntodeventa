'use client'
import type { ReactNode } from 'react'
import { Icon } from '@/components/icons'

/** Tarjeta de producto en cuadrícula: foto completa con velo, etiquetas arriba y todo lo demás centrado. Solo apariencia. */
export interface TileSize { k: string; p: string }
export function GridTile({ img, name, price, unit, sizes, sub, subTone = 'ok', tags = [], qty, sel, out, icon = 'box', onClick, label, className }: {
  img?: string | null; name: string; price?: string | null; unit?: string; sizes?: TileSize[]; sub?: ReactNode; subTone?: 'ok' | 'n' | 'low' | 'out'
  tags?: { t: string; w?: boolean }[]; qty?: ReactNode; sel?: boolean; out?: boolean; icon?: string; onClick?: () => void; label?: string; className?: string
}) {
  const more = sizes && sizes.length > 3 ? sizes.length - 2 : 0
  const shown = sizes ? (more ? sizes.slice(0, 2) : sizes) : null
  return (
    <button type="button" className={`gt ${img ? '' : 'np'} ${sel ? 'on' : ''} ${out ? 'out' : ''} ${className ?? ''}`} onClick={onClick} aria-label={label}>
      {img ? <img src={img} alt="" loading="lazy" /> : <span className="gt-ico" aria-hidden><Icon name={icon} size={96} /></span>}
      <span className="gt-sh" aria-hidden />
      {tags.length ? <span className="gt-tz">{tags.map((x, i) => <span key={i} className={`gt-tag ${x.w ? 'w' : ''}`}>{x.t}</span>)}</span> : null}
      {qty ? <span className="gt-q">{qty}</span> : null}
      <span className="gt-in">
        <span className={`gt-nm ${name.length > 22 ? 'lg' : ''}`}>{name}</span>
        {shown && shown.length > 1 ? (
          <span className="gt-szs">{shown.map((s, i) => <span key={i}><b>{s.k}</b>{s.p}</span>)}{more ? <span className="mo">+{more}</span> : null}</span>
        ) : price ? <span className="gt-pr">{price}{unit ? <small>{unit}</small> : null}</span> : null}
        {sub ? <span className={`gt-sub ${subTone}`}>{sub}</span> : null}
      </span>
    </button>
  )
}

/** Abreviatura corta para el tamaño: "250 g" se queda; "Chico" → "C" (o "CH" si se repite la inicial) */
export function sizeKeys(names: string[]): string[] {
  const ini = names.map((n) => n.trim().charAt(0).toUpperCase())
  return names.map((n, i) => {
    const t = n.trim()
    if (/\d/.test(t) || t.length <= 3) return t.toUpperCase()
    return ini.filter((x) => x === ini[i]).length > 1 ? t.slice(0, 2).toUpperCase() : ini[i]
  })
}
