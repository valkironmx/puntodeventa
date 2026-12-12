import Link from 'next/link'
import { Icon } from '@/components/icons'
import { folio } from '@/lib/format'
import { money } from '@/lib/money'

export const SALE_FILTERS: [string, string][] = [['hoy', 'Hoy'], ['saldo', 'Por cobrar'], ['devoluciones', 'Devoluciones'], ['todas', 'Todas']]

export interface SaleRowData { folio: number; source: string; customer: string | null; status: string; total: string; balance: string; date: string; returned: string; returns: number; pending?: boolean }

/** Una venta en una sola línea: quién, folio y hora, y el total. La etiqueta solo aparece si algo requiere atención. */
export function SaleRow({ s, href }: { s: SaleRowData; href: string }) {
  const cancelled = s.status === 'cancelled'
  const owes = !cancelled && Number(s.balance) > 0
  const tag = s.pending ? ['wait', 'Por subir'] : cancelled ? ['x', 'Cancelada'] : owes ? ['owe', `Debe ${money(s.balance)}`] : s.returns > 0 ? ['ret', `Devolución −${money(s.returned)}`] : null
  const d = new Date(s.date)
  const today = d.toDateString() === new Date().toDateString()
  const when = d.toLocaleString('es-MX', today ? { hour: 'numeric', minute: '2-digit' } : { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  return (
    <Link href={href} className={`sl-row ${cancelled ? 'is-x' : ''}`}>
      <span className="sl-ic"><Icon name={s.source === 'encargo' ? 'bag' : s.source === 'quote' ? 'doc' : 'receipt'} size={18} /></span>
      <span className="sl-n">
        <b>{s.customer || 'Mostrador'}</b>
        <small>{folio('V', s.folio)} · {when}</small>
      </span>
      <span className="sl-r">
        <b>{money(s.total)}</b>
        {tag ? <i className={`sl-t ${tag[0]}`}>{tag[1]}</i> : null}
      </span>
    </Link>
  )
}
