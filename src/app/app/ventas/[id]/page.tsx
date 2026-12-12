import { notFound } from 'next/navigation'
import { getManageCtx } from '@/lib/auth'
import { loadSale } from '@/lib/sections'
import { SaleView } from '@/sections/views'

export default async function SalePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const p = await loadSale(await getManageCtx(), id)
  if (!p) notFound()
  const ctx = await getManageCtx()
  // Productos para "Cambia por otro" en la devolución
  const products = p.canReturn ? (await ctx.db((tx) => tx`select public.product_json(id, false) as p from public.products where business_id = ${ctx.business.id} and active and deleted_at is null order by position, name`)).map((r) => r.p) : []
  return <SaleView {...p} products={products} />
}
