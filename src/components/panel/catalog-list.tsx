'use client'
import Link from 'next/link'
import { useState } from 'react'
import { toggleProductAction } from '@/app/actions/catalog'
import { Icon } from '@/components/icons'
import { GridTile } from '@/components/pos/grid-tile'
import { FilterMenu, Ph, Sw, useAction } from '@/components/ui'
import { qtyLabel, storageUrl, unitSuffix } from '@/lib/format'
import { moneyShort } from '@/lib/money'
import type { Terms } from '@/lib/terms'

interface Row { id: string; name: string; emoji: string | null; price: string; sale_price: string | null; unit: string; cat: string | null; track: boolean; stock: string; pub: boolean; active: boolean; img: string | null }

export function CatalogList({ cats, products, terms }: { cats: { id: string; name: string }[]; products: Row[]; terms: Terms }) {
  const [cat, setCat] = useState('all')
  const [q, setQ] = useState('')
  const [pick, setPick] = useState<string | null>(null)
  const { run } = useAction()
  const list = products.filter((p) => (cat === 'all' || p.cat === cat) && p.name.toLowerCase().includes(q.toLowerCase()))
  const cur = products.find((p) => p.id === pick) ?? null
  const catName = (id: string | null) => cats.find((c) => c.id === id)?.name
  return (
    <>
      <div className="srow">
        <FilterMenu label={cat === 'all' ? 'Todos' : catName(cat) ?? 'Todos'} set={cat !== 'all'} title="Categoría"
          items={[{ key: 'all', label: 'Todos', n: products.length, on: cat === 'all', onClick: () => setCat('all') },
            ...cats.map((c) => ({ key: c.id, label: c.name, n: products.filter((p) => p.cat === c.id).length, on: cat === c.id, onClick: () => setCat(c.id) }))]} />
        <label className="search"><Icon name="search" size={18} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={terms.searchPh} />
          {q ? <button type="button" className="sx" onClick={() => setQ('')} aria-label="Borrar búsqueda"><Icon name="x" size={16} /></button> : null}
        </label>
      </div>
      <div className="tiles gtiles">
        {list.map((p) => {
          const out = p.track && Number(p.stock) <= 0
          const tags = [...(!p.active ? [{ t: 'Desactivado', w: true }] : []), ...(!p.pub ? [{ t: 'Oculto', w: true }] : []), ...(out ? [{ t: 'Agotado', w: true }] : [])]
          return (
            <GridTile key={p.id} img={storageUrl(p.img)} name={p.name} price={moneyShort(p.sale_price ?? p.price)} unit={unitSuffix(p.unit)}
              sub={p.track && !out ? `Quedan ${qtyLabel(p.stock, p.unit)}` : p.sale_price ? `Antes ${moneyShort(p.price)}` : undefined}
              tags={tags} out={!p.active} sel={pick === p.id} onClick={() => setPick(p.id)} label={`Opciones de ${p.name}`} />
          )
        })}
      </div>
      {list.length === 0 ? <div className="empty">Aún no hay {terms.items}. Toca + para agregar el primero.</div> : null}
      {cur ? (
        <div className="qs-back" onClick={() => setPick(null)}>
          <div className="qs" role="dialog" aria-label={cur.name} onClick={(e) => e.stopPropagation()}>
            <div className="qs-h">
              <Ph src={storageUrl(cur.img)} name={cur.name} />
              <div><b>{cur.name}</b><small>{[catName(cur.cat), `${moneyShort(cur.sale_price ?? cur.price)}${unitSuffix(cur.unit)}`, cur.track ? `Existencias: ${qtyLabel(cur.stock, cur.unit)}` : null].filter(Boolean).join(' · ')}</small></div>
              <button type="button" className="ibtn" onClick={() => setPick(null)} aria-label="Cerrar"><Icon name="x" size={18} /></button>
            </div>
            <div className="qs-r"><div><b>Visible en la página</b><small>Tus clientes lo ven en el catálogo público</small></div>
              <Sw on={cur.pub} label="Mostrar en el catálogo público" onChange={(v) => run(toggleProductAction(cur.id, 'show_in_catalog', v), v ? 'Visible al público' : 'Oculto al público')} /></div>
            <div className="qs-r"><div><b>Disponible para vender</b><small>Apágalo si ya no lo vendes por ahora</small></div>
              <Sw on={cur.active} label="Disponible para vender" onChange={(v) => run(toggleProductAction(cur.id, 'active', v), v ? 'Activado' : 'Desactivado')} /></div>
            <Link href={`/app/catalogo/${cur.id}`} className="btn"><Icon name="edit" size={17} /> Editar</Link>
          </div>
        </div>
      ) : null}
    </>
  )
}
