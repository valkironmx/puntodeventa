import Link from 'next/link'
import { GroupHead, dayLabel } from '@/components/groups'
import { folio } from '@/lib/format'
import { money } from '@/lib/money'

export const SALE_FILTERS: [string, string][] = [['hoy', 'Hoy'], ['saldo', 'Por cobrar'], ['devoluciones', 'Devoluciones'], ['todas', 'Todas']]

export interface SaleRowData { folio: number; source: string; customer: string | null; status: string; total: string; balance: string; date: string; returned: string; returns: number; pending?: boolean }

/** Una venta en dos líneas: folio y total con el estado a la derecha; abajo cliente y hora. */
export function SaleRow({ s, href, timeOnly }: { s: SaleRowData; href: string; timeOnly?: boolean }) {
  const cancelled = s.status === 'cancelled'
  const owes = !cancelled && Number(s.balance) > 0
  const tag: [string, string] = s.pending ? ['c-w', 'Por subir'] : cancelled ? ['c-m', 'Cancelada'] : owes ? ['c-w', `Debe ${money(s.balance)}`] : s.returns > 0 ? ['c-b', `Devolvió ${money(s.returned)}`] : ['c-ok', 'Liquidada']
  const d = new Date(s.date)
  const today = d.toDateString() === new Date().toDateString()
  const when = d.toLocaleString('es-MX', today || timeOnly ? { hour: 'numeric', minute: '2-digit' } : { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  return (
    <Link href={href} className={`vr2 ${cancelled ? 'is-x' : ''}`}>
      <span className="l1"><i>{folio('V', s.folio)}</i><b>{money(s.total)}</b><em className={tag[0]}>{tag[1]}</em></span>
      <span className="l2"><span>{s.customer || 'Mostrador'} · {when}{s.source === 'encargo' ? ' · Pedido' : s.source === 'quote' ? ' · Cotización' : ''}</span></span>
    </Link>
  )
}

/** Ventas agrupadas por día, con el total de cada día */
export function SaleGroups({ rows, hrefOf }: { rows: (SaleRowData & { id: string })[]; hrefOf: (id: string) => string }) {
  const groups: { key: string; label: string; total: number; rows: (SaleRowData & { id: string })[] }[] = []
  for (const r of rows) {
    const key = new Date(r.date).toDateString()
    let g = groups.find((x) => x.key === key)
    if (!g) { g = { key, label: dayLabel(r.date), total: 0, rows: [] }; groups.push(g) }
    g.rows.push(r)
    if (r.status !== 'cancelled') g.total += Number(r.total) - Number(r.returned || 0)
  }
  return (
    <>
      {groups.map((g) => (
        <div key={g.key} className="vgrp">
          <GroupHead label={g.label} total={money(g.total)} />
          {g.rows.map((r) => <SaleRow key={r.id} href={hrefOf(r.id)} s={r} timeOnly />)}
        </div>
      ))}
    </>
  )
}
