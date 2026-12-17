'use client'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { deleteDealAction, saveDealAction, toggleDealAction } from '@/app/actions/business'
import { Icon } from '@/components/icons'
import { Field, Seg, Sheet, Sw, SwRow, useAction, useToast } from '@/components/ui'
import { dealStatus, dealTag, scheduleText, type Deal } from '@/lib/deals'
import { moneyShort, toCents } from '@/lib/money'
import { storageUrl } from '@/lib/format'
import { norm } from '@/lib/search'
import { GridTile } from '@/components/pos/grid-tile'
import { markSaved } from '@/components/leave-guard'

interface Prod { id: string; name: string; price: string; unit: string; emoji: string | null; img?: string | null; cat?: string | null }
interface Cat { id: string; name: string }
interface Ed {
  id?: string; name: string; kind: 'nxm' | 'combo'; buy: number; pay: number; price: string; description: string
  when: 'always' | 'sched'; starts_on: string; ends_on: string; days: number[]; from: string; to: string
  active: boolean; catalog: boolean; items: Record<string, number>
}
const DAYS: [number, string][] = [[1, 'Lun'], [2, 'Mar'], [3, 'Mié'], [4, 'Jue'], [5, 'Vie'], [6, 'Sáb'], [0, 'Dom']]
const PRESETS: [number, number][] = [[2, 1], [3, 2], [4, 3]]
const EMPTY: Ed = { name: '', kind: 'nxm', buy: 2, pay: 1, price: '', description: '', when: 'always', starts_on: '', ends_on: '', days: [], from: '', to: '', active: true, catalog: true, items: {} }

const toEd = (d: Deal): Ed => ({
  id: d.id, name: d.name, kind: d.kind, buy: d.buy ?? 2, pay: d.pay ?? 1, price: d.price ? String(Number(d.price)) : '', description: d.description ?? '',
  when: d.starts_on || d.ends_on || d.days.length || d.from ? 'sched' : 'always',
  starts_on: d.starts_on ?? '', ends_on: d.ends_on ?? '', days: d.days ?? [], from: d.from ?? '', to: d.to ?? '',
  active: d.active !== false, catalog: d.catalog !== false, items: Object.fromEntries(d.items.map((i) => [i.product_id, Number(i.qty)])),
})

/** Precio real del combo (suma de lo que incluye) */
const realOf = (items: Record<string, number>, products: Prod[]) => Object.entries(items).reduce((a, [id, q]) => a + toCents(products.find((p) => p.id === id)?.price) * q, 0)

export function DealManager({ deals, products, cats = [], canDelete }: { deals: Deal[]; products: Prod[]; cats?: Cat[]; canDelete: boolean }) {
  const [ed, setEd] = useState<Ed | null>(null)
  const { run, busy } = useAction()
  return (
    <>
      <p className="mut" style={{ marginTop: 0 }}>Crea 2x1, 3x2 o combos. Se activan solas en el día y horario que elijas, y la caja las aplica al cobrar.</p>
      <div className="dl-list">
        {deals.map((d) => {
          const st = dealStatus(d)
          const real = d.kind === 'combo' ? d.items.reduce((a, i) => a + toCents(i.price) * Number(i.qty), 0) : 0
          return (
            <div key={d.id} className={`dl-card ${st.key} ${d.kind}`}>
              <button className="dl-main" onClick={() => setEd(toEd(d))} aria-label={`Editar ${d.name}`}>
                <span className="dl-tag">{dealTag(d)}</span>
                <span className="dl-txt">
                  <b>{d.name}</b>
                  <small>{d.items.map((i) => (d.kind === 'combo' && Number(i.qty) > 1 ? `${Number(i.qty)} × ${i.name}` : i.name)).join(', ') || 'Sin productos'}</small>
                  {d.kind === 'combo' ? (
                    <span className="dl-price">{real > toCents(d.price) ? <s>{moneyShort(real / 100)}</s> : null}<b>{moneyShort(d.price)}</b>{real > toCents(d.price) ? <em>Ahorra {moneyShort((real - toCents(d.price)) / 100)}</em> : null}</span>
                  ) : null}
                  <small className="dl-when"><Icon name="clock" size={13} /> {scheduleText(d)}</small>
                </span>
              </button>
              <div className="dl-side">
                <span className={`dl-st ${st.key}`}>{st.label}</span>
                <Sw on={d.active !== false} label="Activa" onChange={(v) => run(toggleDealAction(d.id, v), v ? 'Promoción activada' : 'Promoción pausada')} />
              </div>
              <div className="dl-acts">
                <button type="button" className="btn ghost sm" onClick={() => setEd(toEd(d))}><Icon name="edit" size={16} /> Editar</button>
                {canDelete ? <button type="button" className="btn ghost sm dl-del" disabled={busy}
                  onClick={() => confirm(`¿Borrar la promoción "${d.name}"? Las ventas que ya la usaron no cambian.`) && run(deleteDealAction(d.id), 'Promoción borrada')}><Icon name="trash" size={16} /> Borrar</button> : null}
              </div>
            </div>
          )
        })}
      </div>
      {deals.length === 0 ? <div className="empty">Aún no tienes promociones. Prueba con un 2x1 o un combo.</div> : null}
      <button className="btn" onClick={() => setEd({ ...EMPTY })}><Icon name="plus" /> Nueva promoción</button>
      {ed ? <DealEditor ed={ed} setEd={setEd} products={products} cats={cats} canDelete={canDelete} /> : null}
    </>
  )
}

function DealEditor({ ed, setEd, products, cats, canDelete }: { ed: Ed; setEd: (e: Ed | null) => void; products: Prod[]; cats: Cat[]; canDelete: boolean }) {
  const { run, busy } = useAction()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const set = (p: Partial<Ed>) => setEd({ ...ed, ...p })
  const chosen = Object.keys(ed.items).length
  const real = realOf(ed.items, products)
  const promo = Math.round(Number(ed.price || 0) * 100)
  const qty = (id: string, d: number) => {
    const n = Math.max(0, (ed.items[id] ?? 0) + d)
    const items = { ...ed.items }
    if (n === 0) delete items[id]; else items[id] = ed.kind === 'nxm' ? 1 : n
    set({ items })
  }
  const auto = ed.kind === 'nxm' ? `${ed.buy}x${ed.pay}` : 'Combo'
  const save = async () => {
    if (ed.when === 'sched' && !ed.starts_on && !ed.ends_on && !ed.days.length && !ed.from) return toast('Elige días, horas o fechas, o marca "Siempre"', true)
    const sc = ed.when === 'sched'
    const r = await run(saveDealAction({
      id: ed.id || undefined, name: ed.name.trim() || `${auto} ${products.find((p) => ed.items[p.id])?.name ?? ''}`.trim(), kind: ed.kind,
      buy: ed.kind === 'nxm' ? ed.buy : null, pay: ed.kind === 'nxm' ? ed.pay : null, price: ed.kind === 'combo' ? Number(ed.price) || null : null,
      description: ed.description.trim() || null,
      starts_on: sc ? ed.starts_on || null : null, ends_on: sc ? ed.ends_on || null : null, days: sc ? ed.days : [],
      from: sc ? ed.from || null : null, to: sc ? ed.to || null : null, active: ed.active, catalog: ed.catalog,
      items: Object.entries(ed.items).map(([product_id, q]) => ({ product_id, qty: q })),
    }), 'Promoción guardada')
    if (r) setEd(null)
  }
  return (
    <>
    <Sheet title={ed.id ? 'Editar promoción' : 'Nueva promoción'} onClose={() => setEd(null)} top={30}
      footer={<button className="btn" disabled={busy} onClick={save}><Icon name="check" /> Guardar promoción</button>}>
      <div className="dl-step"><span>1</span> ¿Qué tipo de promoción?</div>
      <Seg value={ed.kind} options={[['nxm', 'Lleva más, paga menos'], ['combo', 'Combo a un precio']]} onChange={(k) => set({ kind: k, items: k === 'nxm' ? Object.fromEntries(Object.keys(ed.items).map((i) => [i, 1])) : ed.items })} />
      {ed.kind === 'nxm' ? (
        <>
          <div className="chips" style={{ padding: '12px 0 4px', flexWrap: 'wrap' }}>
            {PRESETS.map(([b, p]) => <button key={b} className={`chip ${ed.buy === b && ed.pay === p ? 'on' : ''}`} onClick={() => set({ buy: b, pay: p })}>{b}x{p}</button>)}
          </div>
          <div className="dl-nm">
            <label>Lleva <input className="inp" type="number" inputMode="numeric" min={2} max={20} value={ed.buy} onChange={(e) => set({ buy: Math.max(2, Math.min(20, Number(e.target.value) || 2)) })} /></label>
            <label>Paga <input className="inp" type="number" inputMode="numeric" min={1} max={19} value={ed.pay} onChange={(e) => set({ pay: Math.max(1, Math.min(19, Number(e.target.value) || 1)) })} /></label>
          </div>
          <p className="hint" style={{ margin: '6px 0 0' }}>{ed.pay < ed.buy ? `De cada ${ed.buy} piezas, ${ed.buy - ed.pay === 1 ? 'la más barata va gratis' : `las ${ed.buy - ed.pay} más baratas van gratis`}. Se pueden mezclar los productos que elijas.` : 'Lo que se paga debe ser menos de lo que se lleva.'}</p>
        </>
      ) : <p className="hint" style={{ margin: '10px 0 0' }}>Varios productos juntos a un precio especial. El cliente ve el precio real y el de promoción.</p>}

      <div className="dl-step"><span>2</span> {ed.kind === 'nxm' ? '¿Qué productos participan?' : '¿Qué incluye el combo?'} {chosen ? <em>{chosen} elegido{chosen === 1 ? '' : 's'}</em> : null}</div>
      <button type="button" className="btn ghost dl-open" onClick={() => setOpen(true)}>
        <Icon name="plus" size={18} /> {chosen ? 'Agregar o quitar productos' : 'Elegir productos'}
      </button>
      {chosen ? (
        <div className="dl-picks">
          {products.filter((p) => ed.items[p.id]).map((p) => {
            const n = ed.items[p.id] ?? 0
            return (
              <div key={p.id} className="dl-pick on">
                <span className="dl-pn" style={{ cursor: 'default' }}>
                  <span>{p.emoji ? `${p.emoji} ` : ''}{p.name}<small>{moneyShort(p.price)}</small></span>
                </span>
                {ed.kind === 'combo' ? (
                  <span className="dl-q"><button type="button" onClick={() => qty(p.id, -1)} aria-label="Menos">−</button><b>{n}</b><button type="button" onClick={() => qty(p.id, 1)} aria-label="Más">+</button></span>
                ) : <button type="button" className="ibtn sm" aria-label={`Quitar ${p.name}`} onClick={() => qty(p.id, -n)}><Icon name="x" size={15} /></button>}
              </div>
            )
          })}
        </div>
      ) : <p className="hint" style={{ margin: '8px 0 0' }}>{products.length ? 'Aún no eliges productos.' : 'Primero agrega productos en tu catálogo.'}</p>}

      {ed.kind === 'combo' ? (
        <>
          <div className="dl-step"><span>3</span> Precio del combo</div>
          <div className="dl-cmp">
            <div><small>Precio real</small><s>{moneyShort(real / 100)}</s></div>
            <div><small>Precio de promoción</small><span className="dl-money">$<input className="inp" type="number" inputMode="decimal" min={1} value={ed.price} onChange={(e) => set({ price: e.target.value })} placeholder="0" /></span></div>
            <div><small>El cliente ahorra</small><b className={promo && promo < real ? 'ok' : ''}>{promo && promo < real ? moneyShort((real - promo) / 100) : '—'}</b></div>
          </div>
        </>
      ) : null}

      <div className="dl-step"><span>{ed.kind === 'combo' ? 4 : 3}</span> ¿Cuándo aplica?</div>
      <Seg value={ed.when} options={[['always', 'Siempre'], ['sched', 'Programar']]} onChange={(w) => set({ when: w })} />
      {ed.when === 'sched' ? (
        <div className="dl-sched">
          <Field label="Días">
            <div className="chips" style={{ padding: 0, flexWrap: 'wrap' }}>
              {DAYS.map(([v, l]) => <button key={v} className={`chip ${ed.days.includes(v) ? 'on' : ''}`} onClick={() => set({ days: ed.days.includes(v) ? ed.days.filter((x) => x !== v) : [...ed.days, v] })}>{l}</button>)}
            </div>
          </Field>
          <p className="hint" style={{ margin: '-6px 0 10px' }}>Sin días marcados aplica todos los días.</p>
          <div className="dl-2">
            <Field label="Desde las"><input className="inp" type="time" value={ed.from} onChange={(e) => set({ from: e.target.value })} /></Field>
            <Field label="Hasta las"><input className="inp" type="time" value={ed.to} onChange={(e) => set({ to: e.target.value })} /></Field>
          </div>
          <div className="dl-2">
            <Field label="Empieza el"><input className="inp" type="date" value={ed.starts_on} onChange={(e) => set({ starts_on: e.target.value })} /></Field>
            <Field label="Termina el"><input className="inp" type="date" value={ed.ends_on} onChange={(e) => set({ ends_on: e.target.value })} /></Field>
          </div>
          {ed.from || ed.to || ed.starts_on || ed.ends_on ? <button className="btn ghost sm" onClick={() => set({ from: '', to: '', starts_on: '', ends_on: '' })}>Borrar horas y fechas</button> : null}
          <p className="dl-sum"><Icon name="clock" size={14} /> {scheduleText({ days: ed.days, from: ed.from || null, to: ed.to || null, starts_on: ed.starts_on || null, ends_on: ed.ends_on || null })}</p>
        </div>
      ) : null}

      <div className="dl-step"><span>{ed.kind === 'combo' ? 5 : 4}</span> Nombre y detalles</div>
      <Field label="Nombre"><input className="inp" value={ed.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} placeholder={`Ej. ${ed.kind === 'nxm' ? `${auto} en cafés` : 'Combo desayuno'}`} /></Field>
      <Field label="Descripción (opcional)"><input className="inp" value={ed.description} maxLength={200} onChange={(e) => set({ description: e.target.value })} placeholder="Ej. Válido en sucursal" /></Field>
      <SwRow title="Activa" hint="Apágala para pausarla sin borrarla." on={ed.active} onChange={(v) => set({ active: v })} />
      <SwRow title="Mostrar en mi página" hint="Tus clientes la ven en el catálogo." on={ed.catalog} onChange={(v) => set({ catalog: v })} />
      {ed.id && canDelete ? (
        <button type="button" className="btn ghost dl-del dl-del-full" disabled={busy}
          onClick={async () => { if (confirm(`¿Borrar la promoción "${ed.name || 'sin nombre'}"? Las ventas que ya la usaron no cambian.`) && await run(deleteDealAction(ed.id!), 'Promoción borrada')) { markSaved(); setEd(null) } }}>
          <Icon name="trash" size={17} /> Borrar promoción
        </button>
      ) : null}
    </Sheet>
    {open ? <DealPicker products={products} cats={cats} items={ed.items} combo={ed.kind === 'combo'} onTap={(id) => qty(id, ed.kind === 'combo' ? 1 : (ed.items[id] ? -ed.items[id] : 1))} onLess={(id) => qty(id, -1)} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

/** Ventana para elegir productos como en el punto de venta: fotos, buscador y categorías. Toca para agregar. */
function DealPicker({ products, cats, items, combo, onTap, onLess, onClose }: {
  products: Prod[]; cats: Cat[]; items: Record<string, number>; combo: boolean; onTap: (id: string) => void; onLess: (id: string) => void; onClose: () => void
}) {
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('all')
  // Escape / atrás cierra solo esta ventana, no la promoción de atrás
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose() } }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [onClose])
  const usable = products.filter((p) => p.unit === 'pieza' || items[p.id])
  const usedCats = cats.filter((c) => usable.some((p) => p.cat === c.id))
  const term = norm(q.trim())
  const list = usable.filter((p) => (cat === 'all' || (cat === 'on' ? !!items[p.id] : p.cat === cat)) && (!term || norm(p.name).includes(term)))
  const chosen = Object.keys(items).length
  return (
    <Sheet tall className="pick-sheet" title={combo ? '¿Qué incluye el combo?' : '¿Qué productos participan?'} onClose={onClose}
      footer={<button type="button" className="btn" onClick={onClose}><Icon name="check" /> Listo{chosen ? ` · ${chosen} elegido${chosen === 1 ? '' : 's'}` : ''}</button>}
      head={
        <>
          <label className="search">
            <Icon name="search" size={18} />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar producto" aria-label="Buscar producto" enterKeyHint="search" />
            {q ? <button type="button" className="ibtn sm srch-x" aria-label="Limpiar búsqueda" onClick={() => setQ('')}><Icon name="x" size={14} /></button> : null}
          </label>
          <div className="chips pick-cats">
            <button type="button" className={`chip ${cat === 'all' ? 'on' : ''}`} onClick={() => setCat('all')}>Todos</button>
            {chosen ? <button type="button" className={`chip ${cat === 'on' ? 'on' : ''}`} onClick={() => setCat('on')}>Elegidos · {chosen}</button> : null}
            {usedCats.map((c) => <button type="button" key={c.id} className={`chip ${cat === c.id ? 'on' : ''}`} onClick={() => setCat(c.id)}>{c.name}</button>)}
          </div>
        </>
      }>
      <p className="hint" style={{ margin: '0 0 10px' }}>{combo ? 'Toca un producto para agregarlo; tócalo otra vez para sumar otra pieza.' : 'Toca un producto para marcarlo; tócalo otra vez para quitarlo.'}</p>
      <div className="tiles gtiles pick-grid">
        {list.map((p) => {
          const n = items[p.id] ?? 0
          return (
            <div key={p.id} className="pick-cell">
              <GridTile img={storageUrl(p.img ?? null)} name={`${p.emoji ? `${p.emoji} ` : ''}${p.name}`} price={moneyShort(p.price)} sel={!!n} qty={n ? (combo ? n : <Icon name="check" size={14} />) : null}
                onClick={() => onTap(p.id)} label={n ? (combo ? `${p.name}: ${n}. Agregar otra` : `Quitar ${p.name}`) : `Agregar ${p.name}`} />
              {combo && n ? <button type="button" className="pick-less" aria-label={`Quitar una pieza de ${p.name}`} onClick={() => onLess(p.id)}><Icon name="minus" size={16} /></button> : null}
            </div>
          )
        })}
      </div>
      {list.length === 0 ? <div className="empty">{usable.length ? 'Sin resultados. Prueba con otra palabra o categoría.' : 'Aún no hay productos por pieza en tu catálogo.'}</div> : null}
    </Sheet>
  )
}

/** Pestañas de la página Promociones: ofertas (2x1, combos) y banners del catálogo */
export function PromoTabs({ deals, banners }: { deals: ReactNode; banners: ReactNode }) {
  const [t, setT] = useState<'deals' | 'banners'>('deals')
  return (
    <>
      <div style={{ marginBottom: 14 }}><Seg value={t} options={[['deals', '2x1 y combos'], ['banners', 'Banners']]} onChange={setT} /></div>
      {t === 'deals' ? deals : banners}
    </>
  )
}
