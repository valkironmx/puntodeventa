import Link from 'next/link'
import { Icon } from '@/components/icons'
import { SaleGroups, SALE_FILTERS } from '@/components/panel/sale-row'
import { AppBar, FilterMenu } from '@/components/ui'
import { getManageCtx } from '@/lib/auth'
import { money } from '@/lib/money'
import { amountOf, folioOf } from '@/lib/search'
import { LiveSearch } from '@/components/panel/live-search'

export default async function Sales({ searchParams }: { searchParams: Promise<{ f?: string; q?: string }> }) {
  const ctx = await getManageCtx()
  const { f: rawF = 'hoy', q: rawQ = '' } = await searchParams
  const f = SALE_FILTERS.some(([k]) => k === rawF) ? rawF : 'hoy'
  const q = rawQ.trim().slice(0, 60)
  // Folio ("V-0012", "12"), importe ("$450") o cualquier dato: cliente, teléfono, notas, productos del ticket o quién cobró
  const num = folioOf(q)
  const amt = amountOf(q)
  const like = '%' + q.replace(/[%_\\]/g, '') + '%'
  const rows = await ctx.db((tx) => tx`select id, folio, source, customer_name, status, total, balance, created_at, delivery_at, returned_total, returns_count from public.sales
    where business_id = ${ctx.business.id}
      and (${q} = '' or folio = ${num ?? -1} or total = ${amt ?? -1} or customer_name ilike ${like} or customer_phone ilike ${like} or notes ilike ${like}
        or table_label ilike ${like} or custom_fields::text ilike ${like}
        or exists (select 1 from public.sale_items i where i.sale_id = sales.id and i.title ilike ${like})
        or exists (select 1 from public.memberships m where m.business_id = sales.business_id and m.user_id = sales.created_by and m.display_name ilike ${like}))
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
      <AppBar title="Ventas" />
      <div className="scroll">
        <div className="srow pad">
          <FilterMenu label={SALE_FILTERS.find(([k]) => k === f)?.[1] ?? 'Hoy'} set={f !== 'hoy'}
            items={SALE_FILTERS.map(([k, l]) => ({ key: k, label: l, on: f === k && !q, href: `/app/ventas?f=${k}` }))} />
          <LiveSearch q={q} placeholder="Folio, cliente, producto…" label="Buscar venta por folio, cliente, producto, teléfono o importe" />
        </div>
        {q ? (
          <div className="pad rt-found"><span>{rows.length ? `${rows.length} resultado${rows.length === 1 ? '' : 's'}` : 'Sin resultados'} para “{q}”</span><Link href={`/app/ventas?f=${f}`} className="lk">Limpiar</Link></div>
        ) : null}
        <div className="pad">
          {!q && rows.length ? (
            <div className="sum-line">
              <span>{f === 'saldo' ? 'Por cobrar' : f === 'hoy' ? 'Vendido hoy' : 'Total'} · {live.length} {live.length === 1 ? 'venta' : 'ventas'}</span>
              <b>{money(f === 'saldo' ? owed : sum)}</b>
            </div>
          ) : null}
          {rows.length ? (
            <SaleGroups hrefOf={(id) => `/app/ventas/${id}`} rows={rows.map((s) => ({ id: s.id, folio: s.folio, source: s.source, customer: s.customer_name, status: s.status, total: String(s.total), balance: String(s.balance), date: new Date(s.created_at).toISOString(), returned: String(s.returned_total), returns: s.returns_count }))} />
          ) : !q ? <div className="empty">{f === 'hoy' ? 'Aún no hay ventas hoy.' : 'No hay ventas aquí.'}</div> : null}
        </div>
      </div>
    </>
  )
}
