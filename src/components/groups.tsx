import type { ReactNode } from 'react'

/** Encabezado de grupo por fecha: "HOY · 16 DIC" y el total del grupo a la derecha */
export function dayLabel(iso: string): string {
  const d = new Date(iso)
  const t = new Date()
  const y = new Date(t); y.setDate(t.getDate() - 1)
  const m = new Date(t); m.setDate(t.getDate() + 1)
  const dm = d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }).replace('.', '').replace(' de ', ' ')
  if (d.toDateString() === t.toDateString()) return `Hoy · ${dm}`
  if (d.toDateString() === y.toDateString()) return `Ayer · ${dm}`
  if (d.toDateString() === m.toDateString()) return `Mañana · ${dm}`
  return d.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== t.getFullYear() ? { year: 'numeric' } : {}) }).replace(/\./g, '').replace(/ de /g, ' ')
}
export function GroupHead({ label, total }: { label: ReactNode; total?: ReactNode }) {
  return <div className="gh"><span>{label}</span>{total !== undefined ? <b>{total}</b> : null}</div>
}
