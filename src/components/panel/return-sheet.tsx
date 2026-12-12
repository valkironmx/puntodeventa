'use client'
import { useMemo, useState } from 'react'
import { registerReturnAction } from '@/app/actions/sales'
import type { PubOption, PubProduct } from '@/components/catalog/catalog-client'
import { Icon } from '@/components/icons'
import { OptionSheet } from '@/components/pos/pos'
import { Ph, Seg, Sheet, useAction } from '@/components/ui'
import { qtyLabel, storageUrl, unitSuffix } from '@/lib/format'
import { centsMoney, fromCents, money, toCents } from '@/lib/money'
import { RETURN_REASONS } from '@/lib/sale-schemas'
import { calcLine } from '@/lib/tax'

export interface ReturnItem { id: string; title: string; qty: string; returned: string; line_total: string; sale_unit: string; opts: string[] }
type Reason = keyof typeof RETURN_REASONS
type RefundMode = 'items' | 'other' | 'none'
type Method = 'cash' | 'card' | 'transfer'
interface XLine { key: string; p: PubProduct; opts: PubOption[]; qty: number }

const REASONS: [Reason, string, string, string][] = [
  ['damaged', 'Producto dañado', 'Merma: no regresa al inventario', 'alert'],
  ['wrong', 'Error al despachar / cambio', 'Regresa al inventario', 'refresh'],
  ['other', 'Otro motivo', 'Escribe el motivo', 'edit'],
]
const round3 = (n: number) => Math.round(n * 1000) / 1000
const unitOf = (l: XLine) => toCents(l.p.sale_price ?? l.p.price) + l.opts.reduce((a, o) => a + toCents(o.price_delta), 0)

/** Devolución sobre un ticket: qué productos, por qué, y si se regresa dinero o se cambian por otros */
export function ReturnSheet({ saleId, items, refundable, products = [], rate = 16, onClose }: {
  saleId: string; items: ReturnItem[]; refundable: string; products?: PubProduct[]; rate?: number; onClose: () => void
}) {
  const { run, busy } = useAction()
  const left = useMemo(() => Object.fromEntries(items.map((i) => [i.id, round3(Number(i.qty) - Number(i.returned))])), [items])
  const avail = items.filter((i) => left[i.id] > 0)
  const [kind, setKind] = useState<'refund' | 'exchange'>('refund')
  const [qty, setQty] = useState<Record<string, number>>({})
  const [reason, setReason] = useState<Reason | null>(null)
  const [text, setText] = useState('')
  const [restock, setRestock] = useState(false)
  const [mode, setMode] = useState<RefundMode>('items')
  const [other, setOther] = useState('')
  const [method, setMethod] = useState<Method>('cash')
  const [lines, setLines] = useState<XLine[]>([])
  const [picking, setPicking] = useState(false)
  const exchange = kind === 'exchange'

  // Valor de lo que se devuelve (proporcional a lo que se cobró por cada producto)
  const itemsCents = avail.reduce((a, i) => a + Math.round((toCents(i.line_total) * (qty[i.id] ?? 0)) / Number(i.qty)), 0)
  const maxCents = toCents(refundable)
  const creditCents = Math.min(itemsCents, maxCents)
  // Producto nuevo: mismo cálculo que el punto de venta
  const newCents = lines.reduce((a, l) => a + calcLine(unitOf(l), l.qty, l.p.tax_mode, rate).total, 0)
  const diff = newCents - creditCents                 // > 0 paga el cliente · < 0 se le regresa
  const refundCents = exchange ? Math.max(0, -diff) : mode === 'none' ? 0 : mode === 'items' ? creditCents : toCents(other || '0')
  const moneyMoves = exchange ? diff !== 0 && lines.length > 0 : refundCents > 0
  const chosen = avail.some((i) => (qty[i.id] ?? 0) > 0)
  const all = avail.every((i) => (qty[i.id] ?? 0) === left[i.id])

  const pickReason = (r: Reason) => { setReason(r); setRestock(r !== 'damaged') }
  const switchKind = (k: 'refund' | 'exchange') => { setKind(k); if (k === 'exchange' && !reason) pickReason('wrong') }
  const set = (id: string, q: number) => setQty((c) => ({ ...c, [id]: Math.max(0, Math.min(left[id], round3(q))) }))
  const add = (p: PubProduct, opts: PubOption[]) => {
    const key = `${p.id}|${opts.map((o) => o.id).sort().join(',')}`
    setLines((c) => (c.some((l) => l.key === key) ? c.map((l) => (l.key === key ? { ...l, qty: l.qty + 1 } : l)) : [...c, { key, p, opts, qty: 1 }]))
    setPicking(false)
  }
  const setLine = (key: string, q: number) => setLines((c) => (q <= 0 ? c.filter((l) => l.key !== key) : c.map((l) => (l.key === key ? { ...l, qty: round3(q) } : l))))

  const problem = !chosen ? 'Elige qué se devuelve'
    : !reason ? 'Elige el motivo'
    : reason === 'other' && text.trim().length < 3 ? 'Escribe el motivo'
    : exchange && lines.length === 0 ? 'Elige el producto nuevo'
    : !exchange && mode === 'other' && (!other || refundCents <= 0) ? 'Escribe cuánto se devuelve'
    : !exchange && refundCents > maxCents ? `Solo puedes devolver hasta ${money(refundable)}`
    : null

  const save = async () => {
    if (problem || !reason) return
    const base = {
      sale_id: saleId, reason, reason_text: reason === 'other' ? text.trim() : '', restock,
      // Venta hecha sin conexión: el servidor la reconoce por nombre y precio al subirla
      items: avail.filter((i) => (qty[i.id] ?? 0) > 0).map((i) => ({ sale_item_id: i.id, qty: String(qty[i.id]), ...(i.id.startsWith('local:') ? { title: i.title, line_total: i.line_total, of: i.qty } : {}) })),
    }
    const msg = exchange
      ? diff > 0 ? `Cambio registrado · cobra ${centsMoney(diff)}` : diff < 0 ? `Cambio registrado · regresa ${centsMoney(-diff)}` : 'Cambio registrado'
      : refundCents > 0 ? `Devolución registrada · regresa ${centsMoney(refundCents)}` : 'Devolución registrada'
    const r = await run(registerReturnAction(exchange
      ? { ...base, refund: null, method: diff !== 0 ? method : null,
          exchange: { total: fromCents(newCents), cash_received: null,
            items: lines.map((l) => ({ product_id: l.p.id, option_ids: l.opts.map((o) => o.id), qty: String(l.qty) })) } }
      : { ...base, refund: mode === 'items' ? (itemsCents > maxCents ? fromCents(maxCents) : null) : mode === 'none' ? '0' : fromCents(refundCents), method: refundCents > 0 ? method : null }), msg)
    if (r) onClose()
  }

  const footLabel = exchange ? (lines.length === 0 ? 'Diferencia' : diff > 0 ? 'Cliente paga' : diff < 0 ? 'Se le regresa' : 'Sin diferencia') : 'Se le regresa'
  const footValue = exchange ? Math.abs(diff) * (lines.length ? 1 : 0) : refundCents

  return (
    <>
      <Sheet title={exchange ? 'Cambio de producto' : 'Devolución'} onClose={onClose} tall
        footer={
          <>
            <div className="rt-foot"><span>{footLabel}</span><b>{centsMoney(footValue)}</b></div>
            <button className="btn" disabled={busy || !!problem} onClick={save}>
              <Icon name="check" /> {busy ? 'Guardando…' : problem ?? (exchange ? 'Registrar cambio' : 'Registrar devolución')}
            </button>
          </>
        }>
        {products.length ? (
          <Seg value={kind} onChange={switchKind} options={[['refund', 'Devuelve'], ['exchange', 'Cambia por otro']]} />
        ) : null}

        <div className="rt-h">
          <span>{exchange ? '1. Lo que regresa' : '1. ¿Qué se devuelve?'}</span>
          {avail.length > 1 ? <button type="button" className="lk" onClick={() => setQty(all ? {} : { ...left })}>{all ? 'Quitar todo' : 'Todo'}</button> : null}
        </div>
        {avail.length === 0 ? <div className="empty">Ya se devolvió todo este ticket.</div> : null}
        <div className="rt-items">
          {avail.map((i) => {
            const q = qty[i.id] ?? 0
            const pieza = i.sale_unit === 'pieza'
            return (
              <div key={i.id} className={`rt-item ${q > 0 ? 'on' : ''}`}>
                <button type="button" className="rt-chk" aria-pressed={q > 0} aria-label={`Devolver ${i.title}`} onClick={() => set(i.id, q > 0 ? 0 : left[i.id])}>
                  {q > 0 ? <Icon name="check" size={15} /> : null}
                </button>
                <button type="button" className="rt-n" onClick={() => set(i.id, q > 0 ? 0 : left[i.id])}>
                  <b>{i.title}</b>
                  <small>{qtyLabel(left[i.id], i.sale_unit)}{i.opts.length ? ` · ${i.opts.join(', ')}` : ''}</small>
                </button>
                {q > 0 ? (
                  <div className="stp">
                    <button type="button" onClick={() => set(i.id, pieza ? q - 1 : 0)} aria-label="Menos"><Icon name={pieza && q > 1 ? 'minus' : 'trash'} size={14} /></button>
                    <RetQty qty={q} unit={i.sale_unit} label={i.title} onSet={(n) => set(i.id, n)} />
                    {pieza ? <button type="button" disabled={q >= left[i.id]} onClick={() => set(i.id, q + 1)} aria-label="Más"><Icon name="plus" size={14} /></button> : null}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>

        <div className="rt-h"><span>2. Motivo</span></div>
        <div className="rt-reasons">
          {REASONS.map(([k, t, sub, icon]) => (
            <button type="button" key={k} className={`rt-reason ${reason === k ? 'on' : ''}`} onClick={() => pickReason(k)}>
              <span className="rt-ic"><Icon name={icon} size={18} /></span>
              <span className="rt-t"><b>{t}</b><small>{sub}</small></span>
            </button>
          ))}
        </div>
        {reason === 'other' ? (
          <textarea className="inp" style={{ marginTop: 10 }} autoFocus maxLength={200} placeholder="Ej.: el cliente ya no lo quiso" value={text} onChange={(e) => setText(e.target.value)} />
        ) : null}
        {reason ? (
          <label className="rt-stock">
            <span><b>Regresa al inventario</b></span>
            <button type="button" className={`sw ${restock ? 'on' : ''}`} aria-pressed={restock} aria-label="Regresa al inventario" onClick={() => setRestock(!restock)} />
          </label>
        ) : null}

        {exchange ? (
          <>
            <div className="rt-h"><span>3. Se lleva</span>{lines.length ? <button type="button" className="lk" onClick={() => setPicking(true)}>+ Agregar</button> : null}</div>
            {lines.length === 0 ? (
              <button type="button" className="rt-add" onClick={() => setPicking(true)}><Icon name="plus" size={20} /> Elegir producto nuevo</button>
            ) : (
              <div className="rt-items">
                {lines.map((l) => {
                  const pieza = l.p.sale_unit === 'pieza'
                  return (
                    <div key={l.key} className="rt-item on new">
                      <Ph src={storageUrl(l.p.images[0])} name={l.p.name} className="rt-ph" />
                      <div className="rt-n">
                        <b>{l.p.name}</b>
                        <small>{centsMoney(unitOf(l), true)}{unitSuffix(l.p.sale_unit)}{l.opts.length ? ` · ${l.opts.map((o) => o.label).join(', ')}` : ''}</small>
                      </div>
                      <div className="stp">
                        <button type="button" onClick={() => setLine(l.key, pieza ? l.qty - 1 : 0)} aria-label="Menos"><Icon name={pieza && l.qty > 1 ? 'minus' : 'trash'} size={14} /></button>
                        <RetQty qty={l.qty} unit={l.p.sale_unit} label={l.p.name} onSet={(n) => setLine(l.key, n)} />
                        {pieza ? <button type="button" onClick={() => setLine(l.key, l.qty + 1)} aria-label="Más"><Icon name="plus" size={14} /></button> : null}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
            {lines.length && chosen ? (
              <div className="rt-sum">
                <div><span>Saldo a favor</span><b>{centsMoney(creditCents)}</b></div>
                <div><span>Producto nuevo</span><b>{centsMoney(newCents)}</b></div>
                <div className="t"><span>{diff > 0 ? 'Cliente paga' : diff < 0 ? 'Se le regresa' : 'Sin diferencia'}</span><b>{centsMoney(Math.abs(diff))}</b></div>
              </div>
            ) : null}
            {moneyMoves ? (
              <>
                <div className="rt-h"><span>{diff > 0 ? '¿Cómo paga?' : '¿Cómo se le regresa?'}</span></div>
                <Seg value={method} onChange={setMethod} options={[['cash', 'Efectivo'], ['card', 'Tarjeta'], ['transfer', 'Transferencia']]} />
              </>
            ) : null}
          </>
        ) : (
          <>
            <div className="rt-h"><span>3. Dinero al cliente</span></div>
            <Seg value={mode} onChange={setMode} options={[['items', 'Lo pagado'], ['other', 'Otra cantidad'], ['none', 'Nada']]} />
            {mode === 'other' ? (
              <div className="money" style={{ marginTop: 10 }}>
                <input className="inp" inputMode="decimal" autoFocus placeholder="0.00" aria-label="Cantidad que se devuelve" value={other}
                  onChange={(e) => /^\d{0,7}(\.\d{0,2})?$/.test(e.target.value) && setOther(e.target.value)} />
              </div>
            ) : null}
            {mode === 'items' && itemsCents > maxCents ? <div className="hint">El cliente solo pagó {money(refundable)} de este ticket.</div> : null}
            {refundCents > 0 ? (
              <>
                <div className="rt-h"><span>¿Cómo se le regresa?</span></div>
                <Seg value={method} onChange={setMethod} options={[['cash', 'Efectivo'], ['card', 'Tarjeta'], ['transfer', 'Transferencia']]} />
              </>
            ) : null}
          </>
        )}
      </Sheet>
      {picking ? <ProductPicker products={products} onClose={() => setPicking(false)} onPick={add} /> : null}
    </>
  )
}

/** Buscador de productos para el cambio (mismas reglas de opciones que el punto de venta) */
function ProductPicker({ products, onClose, onPick }: { products: PubProduct[]; onClose: () => void; onPick: (p: PubProduct, o: PubOption[]) => void }) {
  const [q, setQ] = useState('')
  const [opt, setOpt] = useState<PubProduct | null>(null)
  const term = q.trim().toLowerCase()
  const list = products.filter((p) => p.active !== false && (!term || p.name.toLowerCase().includes(term))).slice(0, 80)
  if (opt) return <OptionSheet p={opt} onClose={() => setOpt(null)} onPick={(o) => onPick(opt, o)} />
  return (
    <Sheet title="Producto nuevo" onClose={onClose} tall>
      <label className="search" style={{ marginBottom: 12 }}>
        <Icon name="search" size={18} />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar producto" aria-label="Buscar producto" />
      </label>
      <div className="rt-pick">
        {list.map((p) => (
          <button type="button" key={p.id} className="rt-pick-i" disabled={p.sold_out} onClick={() => (p.groups.length ? setOpt(p) : onPick(p, []))}>
            <Ph src={storageUrl(p.images[0])} name={p.name} className="rt-ph" />
            <span className="rt-n"><b>{p.name}</b><small>{p.sold_out ? 'Agotado' : `${centsMoney(toCents(p.sale_price ?? p.price), true)}${unitSuffix(p.sale_unit)}`}</small></span>
            <Icon name="plus" size={18} />
          </button>
        ))}
        {list.length === 0 ? <div className="empty">Sin resultados.</div> : null}
      </div>
    </Sheet>
  )
}

/** Cantidad editable: se escribe libre (0.5, 1.25) y se aplica al salir del campo */
function RetQty({ qty, unit, label, onSet }: { qty: number; unit: string; label: string; onSet: (q: number) => void }) {
  const [v, setV] = useState<string | null>(null)
  const pieza = unit === 'pieza'
  const shown = String(+qty.toFixed(3))
  const commit = () => {
    if (v === null) return
    const n = Number(v.replace(',', '.'))
    if (n > 0) onSet(pieza ? Math.max(1, Math.round(n)) : n)
    setV(null)
  }
  return (
    <label className="stp-q">
      <input inputMode={pieza ? 'numeric' : 'decimal'} aria-label={`Cantidad de ${label}`} value={v ?? shown}
        style={{ width: `${Math.max(2, (v ?? shown).length) + 1}ch` }}
        onFocus={(e) => { setV(shown); e.currentTarget.select() }}
        onChange={(e) => (pieza ? /^\d{0,4}$/ : /^\d{0,4}([.,]\d{0,3})?$/).test(e.target.value) && setV(e.target.value)}
        onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
      {pieza ? null : <small>{unit === 'l' ? 'L' : unit}</small>}
    </label>
  )
}

export interface ReturnRow {
  id: string; folio: number; reason: Reason; reasonText: string | null; restock: boolean; refund: string; method: string | null; by: string; date: string
  items: { title: string; qty: string; amount: string }[]; exchange?: { saleId: string; folio: number; total: string; credit: string } | null
}

/** Devoluciones y cambios ya hechos en un ticket */
export function ReturnList({ returns }: { returns: ReturnRow[] }) {
  const M: Record<string, string> = { cash: 'efectivo', card: 'tarjeta', transfer: 'transferencia' }
  return (
    <div className="box">
      {returns.map((r) => (
        <div className="rt-row" key={r.id}>
          <div className="rt-row-h">
            <b>{r.exchange ? 'Cambio de producto' : 'Devolución'}</b>
            <span className="rt-amt">{Number(r.refund) > 0 ? `−${money(r.refund)}` : ''}</span>
          </div>
          <small>{r.items.map((x) => `${+Number(x.qty).toFixed(3)} × ${x.title}`).join(', ')}{r.exchange ? ` → venta V-${String(r.exchange.folio).padStart(4, '0')} (${money(r.exchange.total)})` : ''}</small>
          <small>{r.reason === 'other' ? r.reasonText : RETURN_REASONS[r.reason]} · {r.restock ? 'regresó al inventario' : 'merma'}{Number(r.refund) > 0 && r.method ? ` · en ${M[r.method]}` : ''}</small>
          <small>{new Date(r.date).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })} · {r.by}</small>
        </div>
      ))}
    </div>
  )
}
