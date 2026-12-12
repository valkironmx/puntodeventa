import Link from 'next/link'
import { Icon } from '@/components/icons'
import { SaleRow, SALE_FILTERS } from '@/components/panel/sale-row'
import { AppBar } from '@/components/ui'
import { getManageCtx } from '@/lib/auth'
import { money } from '@/lib/money'

export default async function Sales({ searchParams }: { searchParams: Promise<{ f?: string; q?: string }> }) {
  const ctx = await getManageCtx()
  const { f: rawF = 'hoy', q: rawQ = '' } = await searchParams
  const f = SALE_FILTERS.some(([k]) => k === rawF) ? rawF : 'hoy'
  const q = rawQ.trim().slice(0, 60)
  // "V-0012", "12" o "0012" buscan el folio; cualquier otro texto, el nombre del cliente
  const num = /^\s*(v-?)?0*(\d{1,7})\s*$/i.exec(q)?.[2] ?? null
  const rows = await ctx.db((tx) => tx`select id, folio, source, customer_name, status, total, balance, created_at, delivery_at, returned_total, returns_count from public.sales
    where business_id = ${ctx.business.id}
      and (${q} = '' or folio = ${num ? Number(num) : -1} or customer_name ilike ${'%' + q.replace(/[%_\\]/g, '') + '%'})
      and (${q} <> '' or ${f} = 'todas'
        or (${f} = 'hoy' and (created_at at time zone 'America/Mexico_City')::date = (now() at time zone 'America/Mexico_City')::date)
        or (${f} = 'saldo' and status in ('partial','pending'))
        or (${f} = 'devoluciones' and returns_count > 0))
    order by created_at desc limit 200`)
  const live = rows.filter((r) => r.status !== 'cancelled')
  const sum = live.reduce((a, r) => a + Number(r.total) - Number(r.returned_total), 0)
  const owed = live.reduce((a, r) => a + Number(r.balance), 0)
  return (
    <>
      <AppBar title={<>Ven<span>tas</span></>} />
      <div className="scroll">
        <div className="pad">
          <form className="search" action="/app/ventas" role="search">
            <Icon name="search" size={18} />
            <input name="q" defaultValue={q} placeholder="Buscar folio o cliente" aria-label="Buscar ticket por folio o cliente" />
            {f !== 'hoy' ? <input type="hidden" name="f" value={f} /> : null}
          </form>
        </div>
        {q ? (
          <div className="pad rt-found"><span>{rows.length ? `${rows.length} resultado${rows.length === 1 ? '' : 's'}` : 'Sin resultados'} para “{q}”</span><Link href={`/app/ventas?f=${f}`} className="lk">Limpiar</Link></div>
        ) : (
          <div className="chips">{SALE_FILTERS.map(([k, l]) => <Link key={k} href={`/app/ventas?f=${k}`} className={`chip ${f === k ? 'on' : ''}`}>{l}</Link>)}</div>
        )}
        <div className="pad">
          {!q && rows.length ? (
            <div className="sl-sum">
              <span>{f === 'saldo' ? 'Por cobrar' : f === 'hoy' ? 'Vendido hoy' : 'Total'}</span>
              <b>{money(f === 'saldo' ? owed : sum)}</b>
              <small>{live.length} {live.length === 1 ? 'venta' : 'ventas'}</small>
            </div>
          ) : null}
          {rows.length ? (
            <div className="sl">{rows.map((s) => (
              <SaleRow key={s.id} href={`/app/ventas/${s.id}`} s={{ folio: s.folio, source: s.source, customer: s.customer_name, status: s.status, total: String(s.total), balance: String(s.balance), date: new Date(s.created_at).toISOString(), returned: String(s.returned_total), returns: s.returns_count }} />
            ))}</div>
          ) : !q ? <div className="empty">{f === 'hoy' ? 'Aún no hay ventas hoy.' : 'No hay ventas aquí.'}</div> : null}
        </div>
      </div>
    </>
  )
}
