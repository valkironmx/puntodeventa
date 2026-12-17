'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CartSummary } from './cart-summary'
import { GridTile, sizeKeys } from './grid-tile'
import { openCashAction, registerSaleAction, saveQuoteAction, type SaleResult } from '@/app/actions/sales'
import type { PubGroup, PubOption, PubProduct } from '@/components/catalog/catalog-client'
import { Icon } from '@/components/icons'
import { DateField, FieldsEditor, PhoneInput, longDate, longTime } from '@/components/inputs'
import { Ticket, type TicketSale, type TicketSettings } from '@/components/ticket/ticket'
import { AppBar, Field, Fold, NumPad, Ph, Seg, Sheet, Sw, useAction, useIsDesktop, useToast } from '@/components/ui'
import { exportJpg } from '@/lib/export-image'
import { fmtDateTime, folio, qtyLabel, storageUrl, unitSuffix, waLink } from '@/lib/format'
import { ORDER_TYPE_LABELS } from '@/lib/mode-defaults'
import { centsMoney, fromCents, toCents } from '@/lib/money'
import { calcLine, sumLines, type TaxMode } from '@/lib/tax'
import { applyNxm, dealStatus, dealTag, isLive, scheduleText, type Deal } from '@/lib/deals'
import { printTicketBt, savedPrinter } from '@/lib/printer'

interface Line { key: string; product_id: string | null; option_ids: string[]; title: string; unit: number; list?: number; qty: number; saleUnit: string; mode: TaxMode; opts: string[]; notes: string
  /** Combo: oferta y opciones de cada producto que incluye */
  deal_id?: string; components?: Record<string, string[]>; disc?: boolean; promo?: boolean }
/** Promociones aplicadas a la cuenta: piezas gratis por partida (2x1, 3x2), combos y avisos */
interface Promo { free: Record<string, { n: number; name: string }>; saving: number; warn: ReactNode }
type Method = 'cash' | 'card' | 'transfer' | 'mixed'
interface Disc { type: 'amount' | 'pct'; value: string }
const KIND_LABEL = { sale: 'la venta', pre: 'el pedido', quote: 'la cotización' } as const
const KIND_TO = { sale: 'Venta', pre: 'Pedido', quote: 'Cotización' } as const

interface TicketInfo { settings: TicketSettings; business: { name: string; logo: string | null }; qrUrl: string; qrLabel: string; taxRate: number }

const optOut = (p: PubProduct, o: PubOption) => p.track_stock && o.track_stock && Number(o.stock) <= 0
/** Grupos donde se elige uno solo (tamaño, talla, variante) */
const isSingle = (g: PubGroup) => g.type === 'variant' || /tama|talla|opci/i.test(g.name)
/** Opciones con las que entra un producto al tocarlo: la primera disponible de cada grupo de elegir uno, sin extras */
const defaultOptions = (p: PubProduct) => p.groups.filter(isSingle).flatMap((g) => { const f = g.options.find((o) => !optOut(p, o)); return f ? [f] : [] })

/** Cuántas promociones: − número + */
function PromoStep({ n, name, onLess, onMore }: { n: number; name: string; onLess: () => void; onMore: () => void }) {
  return (
    <div className="pp-step">
      <button type="button" disabled={!n} onClick={onLess} aria-label={`Quitar una ${name}`}><Icon name="minus" size={18} /></button>
      <b aria-live="polite">{n}</b>
      <button type="button" onClick={onMore} aria-label={`Agregar una ${name}`}><Icon name="plus" size={18} /></button>
    </div>
  )
}

export function Pos({ products, cats, hasSession, rate, orderTypes, mode, cashier, device, searchPh, ticket, autoPrint, appointment, whatsapp, globalMode, fieldSuggestions, canQuote, draftKey, deals = [] }: {
  products: PubProduct[]; cats: { id: string; name: string }[]; hasSession: boolean; rate: number; orderTypes: string[]; mode: string
  cashier: string; device: string; searchPh: string; ticket: TicketInfo; autoPrint: boolean
  appointment: { id: string; productId: string | null; customer: string } | null; whatsapp: string | null; globalMode: TaxMode; fieldSuggestions: string[]; canQuote: boolean
  /** Dónde guardar la captura a medias de esta persona (carrito y datos del cobro) para no perderla al cambiar de perfil o cerrar la app. */
  draftKey?: string | null
  /** Promociones 2x1/3x2 y combos (se activan solas según su horario) */
  deals?: Deal[]
}) {
  const router = useRouter()
  const toast = useToast()
  const { run, busy } = useAction()
  const [cat, setCat] = useState('all')
  const [q, setQ] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [optFor, setOptFor] = useState<PubProduct | null>(null)
  const [qtyFor, setQtyFor] = useState<{ p: PubProduct; option_ids: string[]; opts: string[]; unit: number } | null>(null)
  const [free, setFree] = useState(false)
  const [paying, setPaying] = useState(false)
  const [done, setDone] = useState<{ r: SaleResult; sale: TicketSale } | null>(null)
  const [opening, setOpening] = useState('')
  const [preorder, setPreorder] = useState(false)
  // Cotización o pedido con "Precios + IVA" (apagado = precios con IVA incluido)
  const [plusTax, setPlusTax] = useState(false)
  const [quote, setQuote] = useState(false)
  const [quoteDone, setQuoteDone] = useState<string | null>(null)
  const [hold, setHold] = useState(false)
  const tkRef = useRef<HTMLDivElement>(null)
  const canPreorder = (mode === 'food' || mode === 'retail') && !appointment
  const showQuote = canQuote && !appointment
  const applyKind = (k: 'sale' | 'pre' | 'quote') => { setPreorder(k === 'pre'); setQuote(k === 'quote'); setQuoteDone(null) }
  const current: 'sale' | 'pre' | 'quote' = preorder ? 'pre' : quote ? 'quote' : 'sale'
  const setKind = (k: 'sale' | 'pre' | 'quote') => {
    if (k === current) return
    if (lines.length > 0 && !done && !quoteDone) return setConfirmLeave({ kind: k })
    clearAll(); applyKind(k)
  }
  const desktop = useIsDesktop()

  const list = useMemo(() => products.filter((p) => (cat === 'all' || cat === 'promos' || p.category_id === cat) && p.name.toLowerCase().includes(q.toLowerCase())), [products, cat, q])
  const [disc, setDisc] = useState<Disc>({ type: 'pct', value: '' })
  // Reloj de las promociones: cada 20 s revisa cuáles siguen activas
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 20000); return () => clearInterval(t) }, [])
  const at = useMemo(() => new Date(now), [now])
  // Las creadas en el teléfono que aún no se suben no se cobran todavía (el servidor no las conoce)
  const liveIds = useMemo(() => new Set(deals.filter((d) => !d.id.startsWith('local-') && isLive(d, at)).map((d) => d.id)), [deals, at])
  // 2x1 / 3x2: piezas gratis por partida (también en cotizaciones)
  const nxm = useMemo(() => (applyNxm(lines.map((l) => ({ key: l.key, product_id: l.product_id, unit: l.unit, qty: l.qty, saleUnit: l.saleUnit, list: l.list, deal_id: l.deal_id })), deals.filter((d) => !d.id.startsWith('local-')), at)), [lines, deals, at, quote])
  /** Separa las piezas gratis en su propia partida (precio 0) */
  const split = (ls: Line[]): Line[] => ls.flatMap((l) => {
    const f = nxm.free[l.key] ?? 0
    if (!f) return [l]
    const name = nxm.applied.find((a) => a.deal.items.some((i) => i.product_id === l.product_id))?.deal.name ?? 'Promoción'
    const paid = l.qty - f
    return [...(paid > 0 ? [{ ...l, qty: paid }] : []), { ...l, key: `${l.key}|free`, qty: f, unit: 0, list: l.list ?? l.unit, promo: true, notes: [l.notes, name].filter(Boolean).join(' · ') }]
  })
  const tm = (m: TaxMode): TaxMode => (!plusTax ? m : quote ? 'plus' : preorder && m === 'included' ? 'plus' : m)
  const gross = sumLines(split(lines).map((l) => calcLine(l.unit, l.qty, tm(l.mode), rate)))
  const discWanted = disc.type === 'amount' ? toCents(disc.value) : Math.round(gross.total * Math.min(100, Number(disc.value) || 0) / 100)
  const discCents = Math.max(0, Math.min(discWanted, gross.total))
  const factor = gross.total > 0 ? (gross.total - discCents) / gross.total : 1
  // Descuento general: se reparte en el precio de cada producto (queda como precio especial en el ticket)
  const discLines: Line[] = discCents > 0 ? lines.map((l) => ({ ...l, unit: Math.round(l.unit * factor), list: l.list ?? l.unit, disc: l.list === undefined || !!l.deal_id })) : lines
  const effLines: Line[] = split(discLines)
  const doc = sumLines(effLines.map((l) => calcLine(l.unit, l.qty, tm(l.mode), rate)))
  // Combos en la cuenta cuya promoción ya terminó
  const expired = useMemo(() => [...new Set(lines.filter((l) => l.deal_id && !liveIds.has(l.deal_id)).map((l) => l.title))], [lines, liveIds])
  const removeExpired = () => setLines((c) => c.filter((l) => !l.deal_id || liveIds.has(l.deal_id)))
  // Aviso cuando una promoción que se estaba aplicando deja de estar activa
  const prevApplied = useRef<string[]>([])
  useEffect(() => {
    const cur = nxm.applied.map((a) => a.deal.id)
    const gone = prevApplied.current.filter((id) => !cur.includes(id) && !liveIds.has(id))
    for (const id of gone) toast(`La promo "${deals.find((d) => d.id === id)?.name ?? ''}" ya no está activa`, true)
    prevApplied.current = cur
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nxm])
  const promo: Promo = {
    free: Object.fromEntries(Object.entries(nxm.free).map(([k, n]) => [k, { n, name: nxm.applied.find((a) => a.deal.items.some((i) => i.product_id === lines.find((l) => l.key === k)?.product_id))?.deal.name ?? '' }])),
    saving: nxm.applied.reduce((a, x) => a + x.saving, 0),
    warn: expired.length ? (
      <div className="pos-warn" role="alert"><Icon name="alert" size={18} /><span>{expired.length === 1 ? `La promo "${expired[0]}" ya no está activa.` : `Las promos ${expired.map((x) => `"${x}"`).join(', ')} ya no están activas.`}</span>
        <button type="button" className="btn sm" onClick={removeExpired}>Quitar</button></div>
    ) : null,
  }
  const liveCombos = useMemo(() => deals.filter((d) => d.kind === 'combo' && liveIds.has(d.id) && d.items.length > 0 && d.items.every((i) => products.some((p) => p.id === i.product_id))), [deals, liveIds, products])
  const nxmTag = useMemo(() => {
    const m = new Map<string, string>()
    for (const d of deals) if (d.kind === 'nxm' && liveIds.has(d.id)) for (const i of d.items) if (!m.has(i.product_id)) m.set(i.product_id, dealTag(d))
    return m
  }, [deals, liveIds])
  const comboLine = (d: Deal): Line | null => {
    let real = 0
    const components: Record<string, string[]> = {}
    const opts: string[] = []
    for (const i of d.items) {
      const p = products.find((x) => x.id === i.product_id)
      if (!p) return null
      const ch = defaultOptions(p)
      components[p.id] = ch.map((o) => o.id)
      real += (toCents(p.sale_price ?? p.price) + ch.reduce((a, o) => a + toCents(o.price_delta), 0)) * Number(i.qty)
      opts.push(`${Number(i.qty)} × ${p.name}${ch.length ? ` (${ch.map((o) => o.label).join(', ')})` : ''}`)
    }
    return { key: `deal|${d.id}`, product_id: null, deal_id: d.id, components, option_ids: [], title: d.name, unit: toCents(d.price), list: real, qty: 1, saleUnit: 'pieza', mode: globalMode, opts, notes: '' }
  }
  const extraDisc = gross.total - doc.total
  // Vista de productos: cuadrícula con foto o lista con foto chica (se recuerda en este dispositivo)
  const [view, setViewState] = useState<'grid' | 'list'>('grid')
  useEffect(() => { try { if (localStorage.getItem('pos-view') === 'list') setViewState('list') } catch { /* sin almacenamiento */ } }, [])
  const setView = (v: 'grid' | 'list') => { setViewState(v); try { localStorage.setItem('pos-view', v) } catch { /* sin almacenamiento */ } }
  const dirty = lines.length > 0 && !done && !quoteDone
  const [confirmLeave, setConfirmLeave] = useState<{ kind?: 'sale' | 'pre' | 'quote'; href?: string } | null>(null)
  const clearAll = () => { setPlusTax(false); setLines([]); setDisc({ type: 'pct', value: '' }); setPaying(false); setForm({}) }

  // Captura a medias por persona: se guarda en el dispositivo y se recupera al volver a entrar
  const [form, setForm] = useState<DraftForm>({})
  const [ready, setReady] = useState(false)
  const keep = !!draftKey && !appointment
  useEffect(() => {
    if (keep) {
      try {
        const d = JSON.parse(localStorage.getItem(draftKey!) ?? 'null') as { lines?: Line[]; disc?: Disc; kind?: string; form?: DraftForm } | null
        if (d?.lines?.length) {
          setLines(d.lines); if (d.disc) setDisc(d.disc); setForm(d.form ?? {})
          if (d.kind === 'pre' && canPreorder) setPreorder(true); else if (d.kind === 'quote' && showQuote) setQuote(true)
        }
      } catch { /* borrador dañado: se ignora */ }
    }
    setReady(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (!keep || !ready) return
    try {
      if (lines.length === 0 || done || quoteDone) localStorage.removeItem(draftKey!)
      else localStorage.setItem(draftKey!, JSON.stringify({ lines, disc, kind: current, form }))
    } catch { /* sin espacio: no bloquea la venta */ }
  }, [keep, ready, draftKey, lines, disc, current, form, done, quoteDone])

  // Si hay una captura a medias, avisa antes de salir del punto de venta
  const leaveLink = useRef<{ a: HTMLAnchorElement; pass: boolean } | null>(null)
  useEffect(() => {
    if (!dirty) return
    const onClick = (e: MouseEvent) => {
      if (leaveLink.current?.pass) return
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as HTMLElement).closest('a[href]') as HTMLAnchorElement | null
      if (!a || a.target === '_blank' || a.closest('.cdlg')) return
      const url = new URL(a.href, location.href)
      if (url.origin !== location.origin || url.pathname === location.pathname) return
      e.preventDefault(); e.stopPropagation()
      leaveLink.current = { a, pass: false }
      setConfirmLeave({ href: url.pathname + url.search })
    }
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault() }
    document.addEventListener('click', onClick, true)
    window.addEventListener('beforeunload', onUnload)
    return () => { document.removeEventListener('click', onClick, true); window.removeEventListener('beforeunload', onUnload) }
  }, [dirty])
  const count = lines.reduce((a, l) => a + (l.saleUnit === 'pieza' ? l.qty : 1), 0)
  const qtyOf = (id: string) => lines.filter((l) => l.product_id === id).reduce((a, l) => a + l.qty, 0)
  // ----- Existencias: cuántas quedan disponibles conforme se agregan a la cuenta (no aplica a cotizaciones) -----
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])
  const inCart = (ls: Line[], pid: string, oid?: string) => ls.filter((l) => l.product_id === pid && (!oid || l.option_ids.includes(oid))).reduce((a, l) => a + l.qty, 0)
  const optStock = (p: PubProduct) => p.track_stock ? p.groups.flatMap((g) => g.options).filter((o) => o.track_stock) : []
  /** Cuántas quedan del producto (o de la opción) restando lo que ya está en la cuenta; null si no lleva existencias */
  const leftOf = (p: PubProduct, ls: Line[] = lines, o?: PubOption): number | null => {
    if (!p.track_stock || quote) return null
    if (o) return o.track_stock ? +(Number(o.stock) - inCart(ls, p.id, o.id)).toFixed(3) : null
    const os = optStock(p)
    if (os.length) return +os.reduce((a, x) => a + Math.max(0, Number(x.stock) - inCart(ls, p.id, x.id)), 0).toFixed(3)
    return +(Number(p.stock) - inCart(ls, p.id)).toFixed(3)
  }
  /** Mensaje si la cuenta nueva pide más de lo que hay (solo cuando aumentó) */
  const overStock = (next: Line[], prev: Line[]): string | null => {
    if (quote) return null
    for (const pid of new Set(next.map((l) => l.product_id).filter(Boolean) as string[])) {
      const p = byId.get(pid)
      if (!p?.track_stock) continue
      const os = optStock(p)
      if (os.length) {
        for (const o of os) {
          const n = inCart(next, pid, o.id)
          if (n > Number(o.stock) && n > inCart(prev, pid, o.id)) return Number(o.stock) > 0 ? `Solo quedan ${Number(o.stock)} de ${p.name} ${o.label}` : `${p.name} ${o.label} está agotado`
        }
      } else {
        const n = inCart(next, pid)
        if (n > Number(p.stock) && n > inCart(prev, pid)) return Number(p.stock) > 0 ? `Solo quedan ${Number(p.stock)} de ${p.name}` : `${p.name} está agotado`
      }
    }
    return null
  }
  const linesRef = useRef(lines)
  linesRef.current = lines
  const setLinesSafe = (u: Line[] | ((c: Line[]) => Line[])) => {
    const prev = linesRef.current
    const next = typeof u === 'function' ? u(prev) : u
    const msg = overStock(next, prev)
    if (msg) { toast(msg, true); return }
    linesRef.current = next
    setLines(next)
  }

  const push = (l: Line) => setLinesSafe((c) => {
    const i = c.findIndex((x) => x.key === l.key)
    if (i >= 0) { const n = [...c]; n[i] = { ...n[i], qty: +(n[i].qty + l.qty).toFixed(3) }; return n }
    return [...c, l]
  })
  const addProduct = (p: PubProduct, chosen: PubOption[] = [], qty = 1) => {
    const unit = toCents(p.sale_price ?? p.price) + chosen.reduce((a, o) => a + toCents(o.price_delta), 0)
    if (p.sale_unit !== 'pieza' && qty === 1 && !qtyFor) return setQtyFor({ p, option_ids: chosen.map((o) => o.id), opts: chosen.map((o) => o.label), unit })
    push({ key: `${p.id}|${chosen.map((o) => o.id).join(',')}`, product_id: p.id, option_ids: chosen.map((o) => o.id), title: p.name, unit, qty, saleUnit: p.sale_unit, mode: p.tax_mode, opts: chosen.map((o) => o.label), notes: '' })
  }
  // Un toque agrega el producto. Si tiene variantes u opciones, cada toque pregunta cuál y cuántas.
  // Los productos por kilo/metro piden la cantidad.
  const tap = (p: PubProduct) => {
    if (p.sold_out) return toast(`${p.name} está agotado`, true)
    const left = leftOf(p)
    if (left !== null && left <= 0) return toast(`Ya no quedan ${p.name}`, true)
    if (p.groups.length) return setOptFor(p)
    const chosen: PubOption[] = []
    const unit = toCents(p.sale_price ?? p.price) + chosen.reduce((a, o) => a + toCents(o.price_delta), 0)
    push({ key: `${p.id}|${chosen.map((o) => o.id).join(',')}`, product_id: p.id, option_ids: chosen.map((o) => o.id), title: p.name, unit, qty: 1, saleUnit: p.sale_unit, mode: p.tax_mode, opts: chosen.map((o) => o.label), notes: '' })
  }
  // Promociones: cada "una" agrega el combo o las piezas que pide (2x1 = 2 piezas) con sus productos
  const promoCount = (d: Deal, p?: PubProduct) => d.kind === 'combo'
    ? lines.filter((x) => x.deal_id === d.id).reduce((a, x) => a + x.qty, 0)
    : p ? Math.floor(qtyOf(p.id) / Math.max(1, d.buy ?? 1)) : 0
  const addPromo = (d: Deal, p?: PubProduct) => {
    if (d.kind === 'combo') { const l = comboLine(d); if (l) push({ ...l }); return }
    if (!p) return
    if (p.sold_out) return toast(`${p.name} está agotado`, true)
    addProduct(p, defaultOptions(p), Math.max(1, d.buy ?? 1))
  }
  const removePromo = (d: Deal, p?: PubProduct) => setLinesSafe((c) => {
    let left = d.kind === 'combo' ? 1 : Math.max(1, d.buy ?? 1)
    const out = [...c]
    for (let i = out.length - 1; i >= 0 && left > 0; i--) {
      const l = out[i]
      if (d.kind === 'combo' ? l.deal_id !== d.id : l.product_id !== p?.id || !!l.deal_id) continue
      const take = Math.min(left, l.qty)
      left -= take
      if (l.qty - take <= 0) out.splice(i, 1); else out[i] = { ...l, qty: +(l.qty - take).toFixed(3) }
    }
    return out
  })
  // Cambiar tamaño o extras de una partida ya agregada
  const [optEdit, setOptEdit] = useState<{ p: PubProduct; key: string } | null>(null)
  const optionable = useMemo(() => new Set(products.filter((p) => p.groups.length).map((p) => p.id)), [products])
  const editOptions = (key: string) => {
    const l = lines.find((x) => x.key === key)
    const p = l?.product_id ? products.find((x) => x.id === l.product_id) : null
    if (p) setOptEdit({ p, key })
  }
  const replaceOptions = (key: string, p: PubProduct, chosen: PubOption[]) => setLinesSafe((c) => {
    const old = c.find((x) => x.key === key)
    if (!old) return c
    const unit = toCents(p.sale_price ?? p.price) + chosen.reduce((a, o) => a + toCents(o.price_delta), 0)
    const nk = `${p.id}|${chosen.map((o) => o.id).join(',')}`
    const rest = c.filter((x) => x.key !== key)
    const same = rest.find((x) => x.key === nk)
    if (same) return rest.map((x) => (x.key === nk ? { ...x, qty: +(x.qty + old.qty).toFixed(3) } : x))
    return c.map((x) => (x.key === key ? { ...x, key: nk, option_ids: chosen.map((o) => o.id), opts: chosen.map((o) => o.label), unit, list: undefined } : x))
  })

  // Cita confirmada → abre el POS con el servicio cargado
  useEffect(() => {
    if (!appointment?.productId) return
    const p = products.find((x) => x.id === appointment.productId)
    if (p && !p.groups.length) addProduct(p)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Manda el ticket a la impresora Bluetooth guardada en este teléfono */
  const printNow = async (sale: TicketSale, folioN: number) => {
    try {
      const st = ticket.settings as TicketSettings & { open_cash_drawer?: boolean }
      // Se espera a que el ticket quede dibujado (al cobrar se imprime en cuanto aparece)
      let node: HTMLElement | null = null
      for (let i = 0; i < 40 && !node; i++) { node = tkRef.current?.querySelector<HTMLElement>('.tk') ?? null; if (!node) await new Promise((r) => setTimeout(r, 50)) }
      if (node) await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      await printTicketBt(st, { ...sale, folio: folioN }, { business: ticket.business, cashier, device, qrUrl: ticket.qrUrl, qrLabel: ticket.qrLabel, taxRate: ticket.taxRate, drawer: !!st.open_cash_drawer && sale.payments.some((p) => p.method === 'cash') }, node)
    } catch (e) { toast(e instanceof Error ? e.message : 'No se pudo imprimir', true) }
  }
  const newSale = () => { setPlusTax(false); setHold(false); setDone(null); setQuoteDone(null); setLines([]); setForm({}); setDisc({ type: 'pct', value: '' }); setPaying(false); setPreorder(false); setQuote(false); if (appointment) router.replace('/app/pos'); router.refresh() }

  const [catMenu, setCatMenu] = useState(false)
  const [promoPick, setPromoPick] = useState(false)

  if (!hasSession) {
    return (
      <>
        <AppBar title="Abrir caja" />
        <div className="scroll pad narrow">
          <div className="vbox"><Icon name="cash" /> Para cobrar necesitas abrir la caja con el fondo inicial.</div>
          <Field label="Fondo inicial en efectivo"><div className="money"><input className="inp" inputMode="decimal" value={opening} placeholder="0.00" onChange={(e) => /^\d*\.?\d{0,2}$/.test(e.target.value) && setOpening(e.target.value)} /></div></Field>
          <div className="rowbtn" style={{ marginBottom: 12 }}>{['0', '200', '500', '1000'].map((v) => <button key={v} className="chip" onClick={() => setOpening(v)}>${v}</button>)}</div>
          <button className="btn" disabled={busy} onClick={async () => { if (await run(openCashAction(opening || '0'), 'Caja abierta')) router.refresh() }}><Icon name="check" /> Abrir caja</button>
        </div>
      </>
    )
  }

  const modeSeg = canPreorder || showQuote ? (
    <div className="pos-seg" role="tablist" aria-label="Tipo de registro">
      <button type="button" role="tab" aria-selected={!preorder && !quote} className={!preorder && !quote ? 'on' : ''} onClick={() => setKind('sale')}>Venta</button>
      {canPreorder ? <button type="button" role="tab" aria-selected={preorder} className={preorder ? 'on' : ''} onClick={() => setKind('pre')}>Pedido</button> : null}
      {showQuote ? <button type="button" role="tab" aria-selected={quote} className={quote ? 'on' : ''} onClick={() => setKind('quote')}>Cotización</button> : null}
    </div>
  ) : null
  const catName = cat === 'all' ? 'Todos' : cat === 'promos' ? 'Promos' : cats.find((c) => c.id === cat)?.name ?? 'Todos'
  const hasPromos = true
  const iconFor = mode === 'service' ? 'scissors' : mode === 'food' ? 'utensils' : 'box'

  return (
    <>
      <AppBar net right={<button type="button" className="ibtn view-tg" onClick={() => setView(view === 'grid' ? 'list' : 'grid')} aria-label={view === 'grid' ? 'Ver como lista' : 'Ver como cuadrícula'} title={view === 'grid' ? 'Ver como lista' : 'Ver como cuadrícula'}><Icon name={view === 'grid' ? 'list' : 'grid'} /></button>}>
        {modeSeg ?? <div className="ttl pos-ttl">{appointment ? <>Cobrar <span>cita</span></> : <>Punto de <span>venta</span></>}</div>}
      </AppBar>
      <div className="pos-srow">
        {cats.length || hasPromos ? (
          <button type="button" className={`fbtn ${cat !== 'all' ? 'set' : ''} ${catMenu ? 'on' : ''}`} onClick={() => setCatMenu((v) => !v)} aria-haspopup="listbox" aria-expanded={catMenu}>
            <Icon name="filter" size={17} /> <span>{catName}</span> <Icon name="chevD" size={14} />
          </button>
        ) : null}
        {hasPromos ? (
          <button type="button" className="fbtn pos-promo-btn" onClick={() => setPromoPick(true)} aria-label="Elegir una promoción">
            <Icon name="tag" size={17} /> <span>Promos</span>
          </button>
        ) : null}
        <label className="search pos-q"><Icon name="search" size={18} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar producto" aria-label={searchPh} />
          {q ? <button type="button" className="pos-qx" onClick={() => setQ('')} aria-label="Borrar búsqueda"><Icon name="x" size={16} /></button> : null}
        </label>
        {catMenu ? (
          <>
            <div className="dd-dim" onClick={() => setCatMenu(false)} />
            <div className="dd" role="listbox" aria-label="Categorías">
              <h6>Categorías</h6>
              <button type="button" role="option" aria-selected={cat === 'all'} className={`cl ${cat === 'all' ? 'on' : ''}`} onClick={() => { setCat('all'); setCatMenu(false) }}>Todos <span className="n">{products.length}</span></button>
              {hasPromos ? <button type="button" role="option" aria-selected={cat === 'promos'} className={`cl ${cat === 'promos' ? 'on' : ''}`} onClick={() => { setCatMenu(false); setPromoPick(true) }}>Promociones <span className="n">{liveCombos.length + nxmTag.size || ''}</span></button> : null}
              {cats.map((c) => {
                const n = products.filter((p) => p.category_id === c.id).length
                if (!n) return null
                return <button type="button" role="option" key={c.id} aria-selected={cat === c.id} className={`cl ${cat === c.id ? 'on' : ''}`} onClick={() => { setCat(c.id); setCatMenu(false) }}>{c.name} <span className="n">{n}</span></button>
              })}
            </div>
          </>
        ) : null}
      </div>
      {promoPick ? (
        <Sheet tall title="Promociones" onClose={() => setPromoPick(false)}
          footer={<button type="button" className="btn" onClick={() => setPromoPick(false)}><Icon name="check" /> Listo{count ? ` · ${count} ${count === 1 ? 'artículo' : 'artículos'}` : ''}</button>}>
          <p className="hint" style={{ margin: '0 0 12px' }}>Elige cuántas promociones quieres: los productos se cargan solos a la {preorder ? 'orden' : quote ? 'cotización' : 'cuenta'}.</p>
          {liveCombos.length === 0 && nxmTag.size === 0 ? <div className="empty">{deals.length ? 'Ninguna promoción está activa en este momento.' : 'Aún no tienes promociones.'}</div> : null}
          <div className="pp-list">
            {liveCombos.map((d) => {
              const l = comboLine(d)
              if (!l) return null
              const n = promoCount(d)
              return (
                <div key={d.id} className={`pp-row ${n ? 'on' : ''}`}>
                  <button type="button" className="pp-main" onClick={() => addPromo(d)} aria-label={`Agregar ${d.name}`}>
                    <span className="pp-img">{d.items[0]?.image ? <img src={storageUrl(d.items[0].image) ?? ''} alt="" /> : <Icon name="tag" size={22} />}</span>
                    <span className="pp-txt"><b>{d.name} <em>Combo</em></b><small>{l.opts.map((o) => o.replace(/ \(.*\)$/, '')).join(' + ')}</small>
                      <span className="pp-price">{centsMoney(l.unit, true)}{l.list && l.list > l.unit ? <s>{centsMoney(l.list, true)}</s> : null}</span></span>
                  </button>
                  <PromoStep n={n} name={d.name} onLess={() => removePromo(d)} onMore={() => addPromo(d)} />
                </div>
              )
            })}
            {deals.filter((d) => d.kind === 'nxm' && liveIds.has(d.id)).flatMap((d) => products.filter((p) => d.items.some((i) => i.product_id === p.id)).map((p) => {
              const n = promoCount(d, p)
              const unit = toCents(p.sale_price ?? p.price)
              return (
                <div key={`${d.id}|${p.id}`} className={`pp-row ${n ? 'on' : ''}`}>
                  <button type="button" className="pp-main" onClick={() => addPromo(d, p)} aria-label={`Agregar ${d.name}: ${p.name}`}>
                    <span className="pp-img">{p.images[0] ? <img src={storageUrl(p.images[0]) ?? ''} alt="" /> : <Icon name={iconFor} size={22} />}</span>
                    <span className="pp-txt"><b>{p.name} <em>{dealTag(d)}</em></b><small>{d.name} · llevas {d.buy}, pagas {d.pay}</small>
                      <span className="pp-price">{centsMoney(unit * (d.pay ?? 1), true)}<s>{centsMoney(unit * (d.buy ?? 1), true)}</s></span></span>
                  </button>
                  <PromoStep n={n} name={`${d.name} de ${p.name}`} onLess={() => removePromo(d, p)} onMore={() => addPromo(d, p)} />
                </div>
              )
            }))}
          </div>
          {deals.some((d) => !liveIds.has(d.id)) ? (
            <>
              <h6 className="pp-h">No disponibles ahora</h6>
              <div className="pp-list">
                {deals.filter((d) => !liveIds.has(d.id)).map((d) => (
                  <div key={d.id} className="pp-row off">
                    <span className="pp-img"><Icon name="tag" size={22} /></span>
                    <span className="pp-txt"><b>{d.name} <em>{dealTag(d)}</em></b><small>{d.id.startsWith('local-') ? 'Se está subiendo: podrás usarla en cuanto haya internet' : `${dealStatus(d, at).label} · ${scheduleText(d)}`}</small></span>
                  </div>
                ))}
              </div>
            </>
          ) : null}
          {mode !== undefined ? <Link href="/app/promociones" className="btn ghost pp-manage" onClick={() => setPromoPick(false)}><Icon name="edit" size={17} /> Crear o editar promociones</Link> : null}
        </Sheet>
      ) : null}
      {!desktop && !paying && !done && !quoteDone ? (
        <div className="paybar">
          {count ? (
            <button type="button" className="cob" aria-label={`Ver carrito: ${count} productos, ${centsMoney(doc.total)}`} onClick={() => setPaying(true)}>
              <span className="cnt" key={count}><b>{count > 99 ? '99+' : count}</b> {count === 1 ? 'artículo' : 'artículos'} <Icon name="chevD" size={15} style={{ transform: 'rotate(180deg)' }} /></span>
              <span className="go"><span>{preorder ? 'Guardar pedido' : quote ? 'Crear cotización' : 'Cobrar'}</span><strong>{centsMoney(doc.total)}</strong></span>
            </button>
          ) : (
            <div className="cob idle"><span className="go"><span>Toca un producto para empezar</span><strong>$0</strong></span></div>
          )}
        </div>
      ) : null}
      <div className="scroll">
        <div className={`tiles gtiles pad ${view === 'list' ? 'as-list' : ''}`}>
          {(cat === 'all' || cat === 'promos') ? liveCombos.filter((d) => d.name.toLowerCase().includes(q.toLowerCase())).map((d) => {
            const l = comboLine(d)
            if (!l) return null
            const n = lines.filter((x) => x.deal_id === d.id).reduce((a, x) => a + x.qty, 0)
            return (
              <GridTile key={d.id} img={storageUrl(d.items[0]?.image ?? null)} name={d.name} price={centsMoney(l.unit, true)} icon={iconFor}
                tags={[{ t: 'Combo' }]} qty={n || null} sel={!!n} onClick={() => push({ ...l })} label={`${d.name}: ${l.opts.map((o) => o.replace(/ \(.*\)$/, '')).join(' + ')}`}
                sub={l.list && l.list > l.unit ? `Ahorra ${centsMoney(l.list - l.unit, true)}` : null} />
            )
          }) : null}
          {list.filter((p) => cat !== 'promos' || nxmTag.has(p.id)).map((p) => {
            const n = qtyOf(p.id)
            const left = p.sold_out ? null : leftOf(p)
            const base = toCents(p.sale_price ?? p.price)
            const g = p.groups.find((x) => isSingle(x) && x.options.length > 1)
            const keys = g ? sizeKeys(g.options.map((o) => o.label)) : []
            const tags = [
              ...(nxmTag.has(p.id) ? [{ t: nxmTag.get(p.id)! }] : []),
              ...(p.sold_out ? [{ t: 'Agotado', w: true }] : []),
              ...(p.show_in_catalog === false ? [{ t: 'Oculto', w: true }] : []),
            ]
            return (
              <GridTile key={p.id} img={storageUrl(p.images[0])} name={p.name} icon={iconFor} out={p.sold_out} sel={!!n} tags={tags} onClick={() => tap(p)}
                qty={n ? (p.sale_unit === 'pieza' ? n : qtyLabel(n, p.sale_unit)) : null}
                price={`${centsMoney(base + defaultOptions(p).reduce((a, o) => a + toCents(o.price_delta), 0), true)}`} unit={unitSuffix(p.sale_unit)}
                sizes={g ? g.options.map((o, i) => ({ k: keys[i], p: centsMoney(base + toCents(o.price_delta), true) })) : undefined}
                sub={left !== null ? (left <= 0 ? 'Sin existencias' : `Quedan ${qtyLabel(left, p.sale_unit)}`) : p.duration_min && mode === 'service' ? `${p.duration_min} min` : null}
                subTone={left !== null ? (left <= 0 ? 'out' : left <= 3 ? 'low' : 'ok') : 'n'} />
            )
          })}
          <button type="button" className="gt free" onClick={() => setFree(true)}><span className="gt-plus"><Icon name="plus" size={22} /></span>Monto libre</button>
        </div>
      </div>

      {optFor ? <OptionSheet p={optFor} left={(o) => leftOf(optFor, lines, o)} onClose={() => setOptFor(null)} onPick={(chosen, qty) => { const p = optFor; setOptFor(null); addProduct(p, chosen, qty ?? 1) }} /> : null}
      {qtyFor ? <QtySheet info={qtyFor} onClose={() => setQtyFor(null)} onOk={(qty) => {
        const { p, option_ids, opts, unit } = qtyFor
        push({ key: `${p.id}|${option_ids.join(',')}`, product_id: p.id, option_ids, title: p.name, unit, qty, saleUnit: p.sale_unit, mode: p.tax_mode, opts, notes: '' })
        setQtyFor(null)
      }} /> : null}
      {free ? <FreeSheet onClose={() => setFree(false)} onOk={(title, cents) => { push({ key: `free|${title}|${cents}|${Date.now()}`, product_id: null, option_ids: [], title, unit: cents, qty: 1, saleUnit: 'pieza', mode: globalMode, opts: [], notes: '' }); setFree(false) }} /> : null}

      {desktop && !done && lines.length === 0 ? (
        <aside className="pos-side"><div className="pos-side-h">{preorder ? 'Nuevo pedido' : quote ? 'Nueva cotización' : 'Venta actual'}</div>
          <div className="empty"><Icon name="bag" size={30} /><br />{preorder ? 'Toca los productos del pedido.' : quote ? 'Toca los productos a cotizar.' : 'Toca productos para agregarlos a la venta.'}</div></aside>
      ) : null}
      {quote && ((desktop && lines.length > 0) || (!desktop && paying)) && !quoteDone ? (
        <QuoteSheet promo={promo} inline={desktop} lines={lines} setLines={setLines} doc={doc} rate={rate} plusTax={plusTax} setPlusTax={setPlusTax} onClose={() => setPaying(false)} busy={busy}
          initial={form.quote} onForm={(quote) => setForm((f) => ({ ...f, quote }))}
          onSave={async (c) => {
            const id = await run(saveQuoteAction({
              client_name: c.name, client_phone: c.phone, client_email: c.email, status: 'pending', valid_days: c.days, prices_plus_tax: plusTax, custom_fields: [], notes: c.notes,
              items: split(lines).map((l) => ({ product_id: l.product_id, title: l.title, description: [...l.opts, l.notes].filter(Boolean).join(' · ') || undefined,
                unit_price: fromCents(plusTax ? l.unit : calcLine(l.unit, 1, l.mode, rate).total), qty: String(l.qty), sale_unit: l.saleUnit })),
            }), 'Cotización guardada')
            if (typeof id === 'string') { setQuoteDone(id); setLines([]); setPaying(false) }
          }} />
      ) : null}
      {quoteDone ? (
        <div className="done">
          <div className="ok"><Icon name="doc" size={42} /></div>
          <div className="dt">Cotización guardada</div>
          <div className="mut" style={{ textAlign: 'center', maxWidth: 340 }}>Ábrela para enviarla al cliente, descargarla o convertirla en venta cuando la acepte.</div>
          <Link className="btn" style={{ marginTop: 26 }} href={`/app/cotizaciones/${quoteDone}`}><Icon name="doc" size={16} /> Ver cotización y convertir en venta</Link>
          <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => setQuoteDone(null)}>Nueva cotización</button>
        </div>
      ) : null}
      {!quote && ((desktop && lines.length > 0) || (!desktop && paying)) && !done ? (
        <PaySheet key={preorder ? 'pre' : 'sale'} imgOf={(pid) => (pid ? storageUrl(byId.get(pid)?.images[0] ?? null) : null)} plusTax={plusTax} setPlusTax={setPlusTax} stockLeft={(pid) => { const p = byId.get(pid); return p ? leftOf(p) : null }} promo={promo} optionable={optionable} onOptions={editOptions} inline={desktop} preorder={preorder} lines={lines} setLines={setLinesSafe} doc={doc} rate={rate} disc={disc} setDisc={setDisc} gross={gross.total} extraDisc={extraDisc} orderTypes={orderTypes} mode={mode} busy={busy}
          defaultName={appointment?.customer ?? ''} fieldSuggestions={fieldSuggestions} onClose={() => setPaying(false)}
          initial={form.pay} onForm={(pay) => setForm((f) => ({ ...f, pay }))}
          onPay={async (p) => {
            if (expired.length) return toast(`La promo "${expired[0]}" ya no está activa. Quítala de la cuenta.`, true)
            const payments = p.payments.map((x) => ({ method: x.method, amount: fromCents(x.amount) }))
            const cashPaid = p.payments.find((x) => x.method === 'cash')?.amount ?? 0
            const r = await run(registerSaleAction({
              items: discLines.map((l) => ({ product_id: l.product_id, option_ids: l.option_ids, title: l.title, unit_price: fromCents(l.unit), qty: String(l.qty), notes: l.notes,
                ...(l.deal_id ? { deal_id: l.deal_id, components: l.components, unit_override: fromCents(l.unit) } : l.list !== undefined && l.product_id ? { unit_override: fromCents(l.unit) } : {}),
                ...(l.disc && !l.deal_id ? { disc: true } : {}), ...(nxm.free[l.key] ? { free: nxm.free[l.key] } : {}) })),
              deals: nxm.applied.map((a) => a.deal.id), at: new Date().toISOString(),
              payments, cash_received: cashPaid > 0 ? fromCents(p.received) : null,
              customer_name: p.name || null, order_type: p.orderType as 'mostrador', table_label: p.table || null, appointment_id: appointment?.id ?? null,
              extra: preorder ? { preorder: true, delivery_at: p.deliveryAt, phone: p.phone, notes: p.notes, custom_fields: p.fields, ...(plusTax ? { plus_tax: true } : {}) } : null,
            }))
            if (!r || r === true) return
            const paid = p.payments.reduce((a, x) => a + x.amount, 0)
            const sale: TicketSale = {
              folio: r.folio, date: new Date().toISOString(), subtotal: r.subtotal, tax: r.tax, total: r.total, payments,
              cash_received: cashPaid > 0 ? fromCents(p.received) : null, change: r.change,
              balance: preorder ? fromCents(toCents(r.total) - paid) : null,
              preorder: preorder ? { customer: p.name, phone: p.phone, deliveryAt: p.deliveryAt, notes: p.notes, fields: p.fields } : null,
              items: effLines.map((l) => ({ title: l.title, qty: l.qty, unit_price: fromCents(l.unit), list_price: l.list !== undefined ? fromCents(l.list) : null, deal: !!l.deal_id || !!l.promo,
                line_total: fromCents(calcLine(l.unit, l.qty, l.mode, rate).total), sale_unit: l.saleUnit, tax_mode: preorder && plusTax && l.mode === 'included' ? 'plus' : l.mode, opts: l.opts, notes: l.notes })),
            }
            setDone({ r, sale })
            // Impresora Bluetooth del teléfono: el ticket sale en cuanto se registra la venta
            const bt = savedPrinter()
            if (bt) { if (bt.auto) void printNow(sale, Number(r.folio)) }
            else {
              let web = false
              try { web = localStorage.getItem('impresion-web') === '1' } catch { /* */ }
              if (autoPrint && web) setTimeout(() => window.print(), 150)
            }
          }} />
      ) : null}

      {done ? (
        <div className="done">
          <button type="button" className="ibtn done-x" aria-label="Cerrar" title="Cerrar" onClick={() => { const pre = !!done.sale.preorder; newSale(); if (pre) setPreorder(true) }}><Icon name="x" size={20} /></button>
          <div className="ok"><Icon name="check" size={46} stroke={3} /></div>
          <div className="dt">{done.sale.preorder ? 'Pedido registrado' : 'Venta registrada'}</div>
          <div className="mut">Folio {folio('V', done.r.folio)}</div>
          <div className="damt">{centsMoney(toCents(done.r.total))}</div>
          {done.sale.preorder ? (
            <div className="mut" style={{ textAlign: 'center' }}>
              Entrega: <b>{fmtDateTime(done.sale.preorder.deliveryAt)}</b><br />
              Anticipo {centsMoney(toCents(done.r.total) - toCents(done.sale.balance ?? '0'))} · Resta <b>{centsMoney(toCents(done.sale.balance ?? '0'))}</b>
            </div>
          ) : null}
          {Number(done.r.change) > 0 ? <div style={{ fontWeight: 800 }}>Cambio: {centsMoney(toCents(done.r.change))}</div> : null}
          <div className="rowbtn" style={{ width: '100%', marginTop: 26 }}>
            <button className="btn ghost sm" onClick={() => { setHold(true); if (savedPrinter()) void printNow(done.sale, Number(done.r.folio)); else window.print() }}><Icon name="printer" size={16} /> {savedPrinter() ? 'Imprimir' : 'Reimprimir'}</button>
            <button className="btn ghost sm" onClick={() => { setHold(true); if (tkRef.current) exportJpg(tkRef.current, `ticket-${folio('V', done.r.folio)}.jpg`, true).catch(() => toast('No se pudo generar la imagen', true)) }}><Icon name="download" size={16} /> Ticket JPG</button>
            <a className="btn ghost sm" target="_blank" rel="noopener noreferrer" onClick={() => setHold(true)}
              href={waLink(null, `${ticket.business.name}\nFolio ${folio('V', done.r.folio)}\n${done.sale.items.map((i) => `${qtyLabel(i.qty, i.sale_unit)} × ${i.title} — ${centsMoney(toCents(i.line_total), true)}`).join('\n')}\nTotal: ${centsMoney(toCents(done.r.total))}\n¡Gracias por su compra!`)}>
              <Icon name="wa" size={16} /> WhatsApp</a>
          </div>
          {done.sale.preorder ? <Link className="btn ghost" style={{ marginTop: 10 }} href="/app/pedidos?t=pos"><Icon name="calendar" size={16} /> Ver pedidos y pagos</Link> : null}
          <button className="btn" style={{ marginTop: 10 }} onClick={() => { const pre = !!done.sale.preorder; newSale(); if (pre) setPreorder(true) }}>{done.sale.preorder ? 'Nuevo pedido' : 'Nueva venta'}</button>
          <div style={{ position: 'absolute', left: -9999, top: 0 }}>
            <Ticket s={ticket.settings} sale={done.sale} business={ticket.business} cashier={cashier} device={device} qrUrl={ticket.qrUrl} qrLabel={ticket.qrLabel} taxRate={ticket.taxRate} printable />
            <div ref={tkRef} className="tk-export">
              <Ticket s={ticket.settings} sale={done.sale} business={ticket.business} cashier={cashier} device={device} qrUrl={ticket.qrUrl} qrLabel={ticket.qrLabel} taxRate={ticket.taxRate} />
            </div>
          </div>
        </div>
      ) : null}
      {confirmLeave ? (
        <ConfirmLeave
          title={confirmLeave.kind ? `¿Cambiar a ${KIND_TO[confirmLeave.kind]}?` : '¿Salir del punto de venta?'}
          text={`Se borrará ${KIND_LABEL[current]} que llevas.`}
          ok={confirmLeave.kind ? 'Borrar y cambiar' : 'Borrar y salir'}
          onCancel={() => setConfirmLeave(null)}
          onOk={() => { const c = confirmLeave; setConfirmLeave(null); clearAll(); if (c.kind) applyKind(c.kind); else if (c.href) {
            // Se repite el toque en el enlace elegido: así el menú lateral se cierra y abre esa pantalla
            const l = leaveLink.current
            if (l && l.a.isConnected) { l.pass = true; l.a.click(); leaveLink.current = null } else router.push(c.href)
          } }} />
      ) : null}
      {whatsapp ? null : null}
      {optEdit ? <OptionSheet front p={optEdit.p} initial={lines.find((l) => l.key === optEdit.key)?.option_ids} ok="Cambiar" onClose={() => setOptEdit(null)} onPick={(chosen) => { replaceOptions(optEdit.key, optEdit.p, chosen); setOptEdit(null) }} /> : null}
    </>
  )
}

export function OptionSheet({ p, onClose, onPick, initial, ok = 'Agregar', front, left }: { p: PubProduct; onClose: () => void; onPick: (chosen: PubOption[], qty?: number) => void; initial?: string[]; ok?: string; front?: boolean; left?: (o: PubOption) => number | null }) {
  const single = isSingle
  // Al agregar (no al cambiar una partida) también se elige cuántas piezas
  const askQty = !initial && p.sale_unit === 'pieza'
  const [qty, setQty] = useState(1)
  const [sel, setSel] = useState<Record<string, string[]>>(() => {
    const s: Record<string, string[]> = {}
    if (initial) { for (const g of p.groups) s[g.id] = g.options.filter((o) => initial.includes(o.id)).map((o) => o.id); return s }
    for (const o of defaultOptions(p)) { const g = p.groups.find((x) => x.options.includes(o)); if (g) s[g.id] = [o.id] }
    return s
  })
  const chosen = p.groups.flatMap((g) => g.options.filter((o) => sel[g.id]?.includes(o.id)))
  const unit = toCents(p.sale_price ?? p.price) + chosen.reduce((a, o) => a + toCents(o.price_delta), 0)
  return (
    <PopCard img={storageUrl(p.images[0])} title={p.name} sub={p.description} onClose={onClose} className={front ? 'front' : undefined}>
      {p.groups.map((g) => (
        <div key={g.id}>
          <div className="lab">{g.name}</div>
          <div className="ops">
            {g.options.map((o) => {
              const lo = left ? left(o) : null
              const out = optOut(p, o) || (lo !== null && lo <= 0)
              const on = !!sel[g.id]?.includes(o.id)
              const d = toCents(o.price_delta)
              return (
                <button type="button" key={o.id} disabled={out} aria-pressed={on} className={`op ${on ? 'on' : ''} ${out ? 'x' : ''}`}
                  onClick={() => setSel((s) => { const cur = s[g.id] ?? []; return { ...s, [g.id]: single(g) ? [o.id] : cur.includes(o.id) ? cur.filter((x) => x !== o.id) : [...cur, o.id] } })}>
                  {o.label}
                  <small>{single(g) ? centsMoney(toCents(p.sale_price ?? p.price) + d, true) : d ? `+${centsMoney(d, true)}` : 'incluida'}{lo !== null ? ` · quedan ${Math.max(0, lo)}` : o.track_stock && p.track_stock ? ` · ${Number(o.stock)}` : ''}</small>
                </button>
              )
            })}
          </div>
        </div>
      ))}
      <div className="mrow">
        {askQty ? (
          <div className="qty2">
            <button type="button" aria-label="Menos" disabled={qty <= 1} onClick={() => setQty((q) => Math.max(1, q - 1))}><Icon name="minus" size={18} /></button>
            <span>{qty}</span>
            <button type="button" aria-label="Más" onClick={() => setQty((q) => Math.min(999, q + 1))}><Icon name="plus" size={18} /></button>
          </div>
        ) : null}
        <button className="btn split" disabled={p.groups.some((g) => isSingle(g) && g.options.some((o) => !optOut(p, o)) && !sel[g.id]?.length)} onClick={() => onPick(chosen, askQty ? qty : undefined)}>
          <span>{ok}</span><span>{centsMoney(unit * (askQty ? qty : 1), true)}</span>
        </button>
      </div>
    </PopCard>
  )
}

/** Ventana centrada con la foto arriba, el nombre encima y una X para cerrar */
function PopCard({ img, title, sub, subOk, onClose, children, className }: { img?: string | null; title: string; sub?: ReactNode; subOk?: boolean; onClose: () => void; children: ReactNode; className?: string }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  return (
    <>
      <div className={`dim ${className ?? ''}`} onClick={onClose} />
      <div className={`mdl ${className ?? ''}`} role="dialog" aria-modal aria-label={title}>
        <div className={`mh ${img ? '' : 'np'}`}>
          {img ? <img src={img} alt="" /> : null}
          <button type="button" className="mx" onClick={onClose} aria-label="Cerrar"><Icon name="x" size={16} /></button>
          <div className="mt"><b>{title}</b>{sub ? <span className={subOk ? 'okc' : ''}>{sub}</span> : null}</div>
        </div>
        <div className="mb">{children}</div>
      </div>
    </>
  )
}

function QtySheet({ info, onClose, onOk }: { info: { p: PubProduct; unit: number }; onClose: () => void; onOk: (qty: number) => void }) {
  const { p, unit } = info
  const weight = p.sale_unit === 'kg' || p.sale_unit === 'g'
  const [by, setBy] = useState<'qty' | 'amount'>('qty')
  const [v, setV] = useState('')
  const qty = by === 'qty' ? Number(v) || 0 : unit > 0 ? +((toCents(v) / unit).toFixed(3)) : 0
  const u = p.sale_unit === 'l' ? 'L' : p.sale_unit
  const presets = p.sale_unit === 'kg' ? [0.25, 0.5, 1, 2] : p.sale_unit === 'g' ? [250, 500, 1000, 2000] : p.sale_unit === 'l' ? [0.5, 1, 2, 5] : []
  const step = by === 'amount' ? 10 : p.sale_unit === 'kg' ? 0.1 : p.sale_unit === 'g' ? 50 : p.sale_unit === 'l' ? 0.25 : 1
  const dec = by === 'amount' ? 2 : 3
  const bump = (d: number) => setV((x) => { const n = Math.max(0, +((Number(x) || 0) + d).toFixed(dec)); return n ? String(n) : '' })
  const left = p.track_stock ? Number(p.stock) : null
  return (
    <PopCard img={storageUrl(p.images[0])} title={p.name} subOk={left !== null} onClose={onClose}
      sub={`${centsMoney(unit, true)} por ${u}${left !== null ? ` · quedan ${qtyLabel(left, p.sale_unit)}` : ''}`}>
      {presets.length ? (
        <>
          <div className="lab">Presentación</div>
          <div className="ops g2">
            {presets.map((x) => (
              <button type="button" key={x} className={`op ${by === 'qty' && Number(v) === x ? 'on' : ''}`} onClick={() => { setBy('qty'); setV(String(x)) }}>
                {qtyLabel(x, p.sale_unit)}<small>{centsMoney(Math.round(unit * x), true)}</small>
              </button>
            ))}
          </div>
          <div className="lab">Otra cantidad</div>
        </>
      ) : <div className="lab">Cantidad</div>}
      <div className="wrow">
        <button type="button" aria-label="Menos" onClick={() => bump(-step)}><Icon name="minus" size={18} /></button>
        <label className="wv">
          {by === 'amount' ? <span>$</span> : null}
          <input inputMode="decimal" value={v} placeholder="0" aria-label={by === 'amount' ? 'Importe' : `Cantidad en ${u}`}
            onChange={(e) => { const t = e.target.value.replace(',', '.'); if (new RegExp(`^\\d{0,6}(\\.\\d{0,${dec}})?$`).test(t)) setV(t) }} />
          {by === 'qty' ? <span>{u}</span> : null}
        </label>
        <button type="button" aria-label="Más" onClick={() => bump(step)}><Icon name="plus" size={18} /></button>
        {weight ? (
          <span className="u" role="group" aria-label="Capturar por">
            <button type="button" className={by === 'qty' ? 'on' : ''} onClick={() => { if (by !== 'qty') { setBy('qty'); setV('') } }}>{u}</button>
            <button type="button" className={by === 'amount' ? 'on' : ''} onClick={() => { if (by !== 'amount') { setBy('amount'); setV('') } }}>$</button>
          </span>
        ) : null}
      </div>
      <div className="whint">{by === 'amount' && qty > 0 ? `${qtyLabel(qty, p.sale_unit)} × ${centsMoney(unit, true)}` : 'Toca la cantidad para escribirla o usa la báscula'}</div>
      <button className="btn split" style={{ marginTop: 16 }} disabled={qty <= 0} onClick={() => onOk(qty)}>
        <span>Agregar{qty > 0 ? ` ${qtyLabel(qty, p.sale_unit)}` : ''}</span><span>{centsMoney(Math.round(unit * qty))}</span>
      </button>
    </PopCard>
  )
}

function FreeSheet({ onClose, onOk }: { onClose: () => void; onOk: (title: string, cents: number) => void }) {
  const [title, setTitle] = useState('')
  const [v, setV] = useState('')
  return (
    <Sheet title="Monto libre" onClose={onClose} top={90}>
      <Field label="Concepto"><input className="inp" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ej. Servicio especial" maxLength={80} /></Field>
      <div style={{ textAlign: 'center', fontSize: 34, fontWeight: 800, margin: '4px 0 12px' }}>${v || '0'}</div>
      <NumPad value={v} onChange={setV} decimals={2} />
      <button className="btn" style={{ marginTop: 14 }} disabled={toCents(v) <= 0} onClick={() => onOk(title.trim() || 'Monto libre', toCents(v))}>Agregar</button>
    </Sheet>
  )
}

export interface PayResult {
  payments: { method: 'cash' | 'card' | 'transfer'; amount: number }[]
  received: number; orderType: string; table: string; name: string
  phone: string; deliveryAt: string; notes: string; fields: { label: string; value: string }[]
}

interface PayForm { method?: Method; recv?: string; mix?: { cash: string; card: string; transfer: string }; orderType?: string; table?: string; name?: string; phone?: string; deliveryAt?: string; notes?: string; fields?: { label: string; value: string }[]; advance?: string }
interface QuoteForm { name: string; phone: string; email: string; days: number; notes: string }
interface DraftForm { pay?: PayForm; quote?: Partial<QuoteForm> }

function money2(v: string) { return /^\d*\.?\d{0,2}$/.test(v) }

function PaySheet({ imgOf, plusTax, setPlusTax, stockLeft, inline, preorder, lines, setLines, doc, rate, disc, setDisc, gross, extraDisc, orderTypes, mode, busy, defaultName, fieldSuggestions, onClose, onPay, initial = {}, onForm, optionable, onOptions, promo }: {
  optionable?: Set<string>; onOptions?: (key: string) => void; promo?: Promo
  imgOf?: (pid: string | null) => string | null
  stockLeft?: (pid: string) => number | null
  plusTax: boolean; setPlusTax: (v: boolean) => void
  inline?: boolean; preorder: boolean; lines: Line[]; setLines: (f: (c: Line[]) => Line[]) => void; doc: { subtotal: number; iva: number; total: number }; rate: number
  disc: Disc; setDisc: (d: Disc) => void; gross: number; extraDisc: number
  orderTypes: string[]; mode: string; busy: boolean; defaultName: string; fieldSuggestions: string[]
  onClose: () => void; onPay: (p: PayResult) => void
  initial?: PayForm; onForm?: (f: PayForm) => void
}) {
  const [method, setMethod] = useState<Method>(initial.method ?? 'cash')
  const [recv, setRecv] = useState(initial.recv ?? '')
  const [mix, setMix] = useState(initial.mix ?? { cash: '', card: '', transfer: '' })
  const [orderType, setOrderType] = useState(initial.orderType && orderTypes.includes(initial.orderType) ? initial.orderType : orderTypes[0])
  const [table, setTable] = useState(initial.table ?? '')
  const [name, setName] = useState(initial.name || defaultName)
  const [phone, setPhone] = useState(initial.phone ?? '')
  const [deliveryAt, setDeliveryAt] = useState(initial.deliveryAt ?? '')
  const [notes, setNotes] = useState(initial.notes ?? '')
  const [fields, setFields] = useState<{ label: string; value: string }[]>(initial.fields ?? [])
  const [advance, setAdvance] = useState(initial.advance ?? '')
  useEffect(() => { onForm?.({ method, recv, mix, orderType, table, name, phone, deliveryAt, notes, fields, advance })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [method, recv, mix, orderType, table, name, phone, deliveryAt, notes, fields, advance])
  const [editing, setEditing] = useState<string | null>(null)
  const [priceDraft, setPriceDraft] = useState('')
  const [pstep, setPstep] = useState(0)
  const [sstep, setSstep] = useState(0)
  const [noteOpen, setNoteOpen] = useState<Record<string, boolean>>({})
  // Con muchos productos la lista se pliega para que el pago quede a la vista
  const [showLines, setShowLines] = useState(() => lines.length <= 2)
  // Teléfono: "Venta actual" y luego "Cobrar"; Descuento / Cliente se abren con su botón
  const [view, setView] = useState<'cart' | 'pay'>('cart')
  const [more, setMore] = useState<'disc' | 'client' | null>(null)

  // Lo que se cobra ahora: el total de la venta o el anticipo del pedido
  const due = preorder ? Math.min(toCents(advance), doc.total) : doc.total
  const mixSum = toCents(mix.cash) + toCents(mix.card) + toCents(mix.transfer)
  const mixLeft = due - mixSum
  const cashDue = method === 'cash' ? due : 0
  const received = recv === '' ? cashDue : toCents(recv)
  const change = received - cashDue
  const nProducts = lines.reduce((a, l) => a + (l.saleUnit === 'pieza' ? l.qty : 1), 0)
  const discount = lines.reduce((a, l) => a + (l.list !== undefined && !l.deal_id ? Math.round((l.list - l.unit) * l.qty) : 0), 0)
  // Ahorro por promociones: combos (precio real − precio combo) y piezas gratis
  const promoSave = lines.reduce((a, l) => a + (l.deal_id && l.list !== undefined ? Math.max(0, Math.round((l.list - l.unit) * l.qty)) : 0), 0) + (promo?.saving ?? 0)
  const step = (key: string, d: number) => setLines((c) => c.flatMap((l) => { if (l.key !== key) return [l]; const q = +(l.qty + d).toFixed(3); return q > 0 ? [{ ...l, qty: q }] : [] }))
  const note = (key: string, v: string) => setLines((c) => c.map((l) => (l.key === key ? { ...l, notes: v } : l)))
  const applyPrice = (key: string) => {
    const cents = toCents(priceDraft)
    setLines((c) => c.map((l) => {
      if (l.key !== key) return l
      const base = l.list ?? l.unit
      return cents === base ? { ...l, unit: base, list: undefined } : { ...l, unit: cents, list: base }
    }))
    setEditing(null)
  }
  const resetPrice = (key: string) => { setLines((c) => c.map((l) => (l.key === key && l.list !== undefined ? { ...l, unit: l.list, list: undefined } : l))); setEditing(null) }
  useEffect(() => { if (lines.length === 0 && !inline) onClose() }, [lines.length, onClose, inline])

  const minDate = (() => { const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16) })()
  const dataOk = !preorder || (name.trim().length >= 2 && !!deliveryAt && (phone === '' || phone.length === 10))
  const payOk = due === 0 ? preorder : method === 'mixed' ? mixLeft === 0 && mixSum > 0 : method === 'cash' ? change >= 0 : true
  const ok = dataOk && payOk && (!preorder || toCents(advance) <= doc.total)
  const submit = () => {
    const payments: PayResult['payments'] = due === 0 ? [] : method === 'mixed'
      ? (['cash', 'card', 'transfer'] as const).map((m) => ({ method: m, amount: toCents(mix[m]) })).filter((x) => x.amount > 0)
      : [{ method, amount: due }]
    const cashPaid = payments.find((x) => x.method === 'cash')?.amount ?? 0
    onPay({ payments, received: method === 'cash' ? Math.max(received, cashPaid) : cashPaid, orderType, table, name, phone,
      deliveryAt: deliveryAt ? new Date(deliveryAt).toISOString() : '', notes, fields: fields.filter((f) => f.label.trim()) })
  }
  const fillRest = (k: 'cash' | 'card' | 'transfer') => setMix((m) => ({ ...m, [k]: fromCents(Math.max(0, toCents(m[k]) + (due - (toCents(m.cash) + toCents(m.card) + toCents(m.transfer))))) }))

  const linesJsx = (
    <>
      {promo?.warn}
      {lines.map((l) => (
        <div className="citem" key={l.key} style={{ flexWrap: 'wrap' }}>
          {imgOf ? <Ph src={imgOf(l.product_id)} name={l.title} className="ci-ph" /> : null}
          <div style={{ minWidth: 0, flex: 1 }}>
            <b>{l.title}</b>
            {l.product_id && optionable?.has(l.product_id) && onOptions ? (
              <button type="button" className="opt-chg" onClick={() => onOptions(l.key)} aria-label={`Cambiar opciones de ${l.title}`}>
                {l.opts.length ? l.opts.join(', ') : 'Elegir opciones'} <Icon name="chevD" size={13} />
              </button>
            ) : null}
            <small>{[...(l.product_id && optionable?.has(l.product_id) ? [] : l.opts), `${centsMoney(l.unit, true)}${unitSuffix(l.saleUnit)}`].join(' · ')}</small>
            <span className="price" style={{ fontSize: 13.5 }}>{centsMoney(calcLine(l.unit, l.qty - (promo?.free[l.key]?.n ?? 0), preorder && plusTax && l.mode === 'included' ? 'plus' : l.mode, rate).total)}</span>
            {(() => { const left = l.product_id && stockLeft ? stockLeft(l.product_id) : null; return left === null ? null : <span className={`ln-stock ${left <= 0 ? 'out' : left <= 3 ? 'low' : ''}`}>{left <= 0 ? 'Ya no quedan más' : `Quedan ${qtyLabel(left, l.saleUnit)}`}</span> })()}
            {l.deal_id ? <span className="pos-deal"><Icon name="tag" size={12} /> Combo · precio real <s>{centsMoney(l.list ?? l.unit, true)}</s>{(l.list ?? 0) > l.unit ? <em>Ahorra {centsMoney(((l.list ?? 0) - l.unit) * l.qty, true)}</em> : null}</span>
              : l.list !== undefined ? <span className="special">Precio especial · antes {centsMoney(l.list, true)}</span> : null}
            {promo?.free[l.key] ? <span className="pos-deal"><Icon name="tag" size={12} /> {promo.free[l.key].n} gratis · {promo.free[l.key].name}<em>−{centsMoney(calcLine(l.unit, promo.free[l.key].n, l.mode, rate).total, true)}</em></span> : null}
          </div>
          <button className="ibtn sm" title="Cambiar precio" aria-label={`Cambiar precio de ${l.title}`} onClick={() => { setEditing(l.key); setPriceDraft(fromCents(l.unit)) }}><Icon name="edit" size={14} /></button>
          <div className="stp">
            <button onClick={() => step(l.key, l.saleUnit === 'pieza' ? -1 : -l.qty)} aria-label="Quitar"><Icon name={l.saleUnit === 'pieza' && l.qty > 1 ? 'minus' : 'trash'} size={13} /></button>
            <QtyEdit qty={l.qty} unit={l.saleUnit} label={l.title} onSet={(q) => setLines((c) => c.map((x) => (x.key === l.key ? { ...x, qty: q } : x)))} />
            {l.saleUnit === 'pieza' ? <button onClick={() => step(l.key, 1)} aria-label="Más"><Icon name="plus" size={13} /></button> : null}
          </div>
          {editing === l.key ? (
            <div className="price-edit">
              <div className="money" style={{ flex: 1 }}><input className="inp" autoFocus inputMode="decimal" value={priceDraft} aria-label="Precio especial por unidad" onChange={(e) => money2(e.target.value) && setPriceDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && applyPrice(l.key)} /></div>
              <button className="btn sm" style={{ width: 'auto', padding: '0 14px' }} onClick={() => applyPrice(l.key)}>Aplicar</button>
              {l.list !== undefined ? <button className="btn ghost sm" style={{ width: 'auto', padding: '0 12px' }} onClick={() => resetPrice(l.key)}>Precio normal</button> : null}
            </div>
          ) : null}
          {mode === 'food' && l.product_id ? (l.notes || noteOpen[l.key]
            ? <input className="inp" autoFocus={!l.notes} style={{ height: 36, fontSize: 12.5, flexBasis: '100%' }} placeholder="Nota (sin cebolla, extra caliente…)" value={l.notes} maxLength={120} onChange={(e) => note(l.key, e.target.value)}
                onBlur={() => { if (!l.notes.trim()) { note(l.key, ''); setNoteOpen((o) => ({ ...o, [l.key]: false })) } }} />
            : <button type="button" className="note-add" onClick={() => setNoteOpen((o) => ({ ...o, [l.key]: true }))}><Icon name="edit" size={13} /> Nota</button>) : null}
        </div>
      ))}

    </>
  )
  const payJsx = (
    <>
      {due > 0 ? (
        <>
          {preorder ? <div className="sec">Cómo paga el anticipo</div> : null}
          <div className="seg pay-seg" role="radiogroup" aria-label="Forma de pago">
            {([['cash', 'Efectivo', 'cash'], ['card', 'Tarjeta', 'card'], ['transfer', 'Transfer.', 'swap'], ['mixed', 'Mixto', 'receipt']] as const).map(([m, l, ic]) => (
              <button type="button" role="radio" aria-checked={method === m} key={m} className={method === m ? 'on' : ''} onClick={() => { setMethod(m); setRecv(''); setMix({ cash: '', card: '', transfer: '' }) }}>
                <Icon name={ic} size={17} />{l}
              </button>
            ))}
          </div>
          {method === 'cash' ? (
            <>
              <div className="rcv"><span>Recibido</span><b>{centsMoney(received)}</b></div>
              <div className="qb">
                <button type="button" className={recv === '' ? 'on' : ''} onClick={() => setRecv('')}>Exacto</button>
                {[50, 100, 200, 500, 1000].filter((x) => x * 100 > cashDue).slice(0, 3).map((x) => <button type="button" key={x} className={recv === String(x) ? 'on' : ''} onClick={() => setRecv(String(x))}>${x.toLocaleString('es-MX')}</button>)}
              </div>
              <div className={`chg ${change < 0 ? 'neg' : ''}`}><span>{change < 0 ? 'Faltan' : 'Cambio'}</span><b>{centsMoney(Math.abs(change))}</b></div>
              <NumPad value={recv} onChange={(v) => money2(v) && setRecv(v)} decimals={2} />
            </>
          ) : null}
          {method === 'card' || method === 'transfer' ? (
            <div className="term">
              <span className="term-ic"><Icon name={method === 'card' ? 'card' : 'swap'} size={26} /></span>
              <b>{method === 'card' ? `Cobra ${centsMoney(due)} en tu terminal` : `Recibe ${centsMoney(due)} por transferencia`}</b>
              <small>{method === 'card' ? 'Cuando la terminal apruebe el pago, confírmalo aquí.' : 'Cuando veas el depósito, confírmalo aquí.'}</small>
            </div>
          ) : null}
          {method === 'mixed' ? (
            <div className="mix">
              {([['cash', 'Efectivo', 'cash'], ['card', 'Tarjeta', 'card'], ['transfer', 'Transferencia', 'swap']] as const).map(([k, label, icon]) => (
                <div className="mix-row" key={k}>
                  <span className="mix-l"><Icon name={icon} size={16} /> {label}</span>
                  <div className="money" style={{ flex: 1 }}><input className="inp" inputMode="decimal" value={mix[k]} placeholder="0.00" aria-label={label} onChange={(e) => money2(e.target.value) && setMix((m) => ({ ...m, [k]: e.target.value }))} /></div>
                  <button type="button" className="mix-rest" disabled={mixLeft <= 0} onClick={() => fillRest(k)}>+ Resto</button>
                </div>
              ))}
              <div className="vk-sum">
                <div><span>Pagado</span><b>{centsMoney(mixSum)}</b></div>
                <div className={`t ${mixLeft === 0 ? 'okc' : mixLeft < 0 ? 'neg' : ''}`}><span>{mixLeft < 0 ? 'Sobra' : 'Falta'}</span><b>{centsMoney(Math.abs(mixLeft))}</b></div>
              </div>
            </div>
          ) : null}
        </>
      ) : null}

    </>
  )
  const typeJsx = orderTypes.length > 1 ? (
    <Field label={preorder ? 'Cómo se entrega' : 'Tipo de venta'}>
      <select className="inp" value={orderType} onChange={(e) => setOrderType(e.target.value)}>
        {orderTypes.map((t) => <option key={t} value={t}>{ORDER_TYPE_LABELS[t]}</option>)}
      </select>
    </Field>
  ) : null
  const totalsJsx = (
    <div className="tot" style={{ marginTop: 6 }}>
      <div><span>Subtotal</span><b>{centsMoney(doc.subtotal)}</b></div>
      <div><span>IVA {rate}%</span><b>{centsMoney(doc.iva)}</b></div>
      {promoSave > 0 ? <div className="tot-promo"><span><Icon name="tag" size={13} /> Ahorro por promociones</span><b>−{centsMoney(promoSave)}</b></div> : null}
      {discount > 0 ? <div><span>Precio especial</span><b style={{ color: '#C53030' }}>−{centsMoney(discount)}</b></div> : null}
      {extraDisc > 0 ? <div><span>Descuento{disc.type === 'pct' ? ` ${Number(disc.value)}%` : ''}</span><b style={{ color: '#C53030' }}>−{centsMoney(extraDisc)}</b></div> : null}
      <div className="big"><span>Total</span><b>{centsMoney(doc.total)}</b></div>
      {preorder ? <div><span>Anticipo · resta por pagar</span><b>{centsMoney(due)} · {centsMoney(doc.total - due)}</b></div> : null}
    </div>
  )

  // ----- Pedido paso a paso -----
  const phoneOk = phone === '' || phone.length === 10
  const advanceOk = toCents(advance) <= doc.total
  const stepOk = [lines.length > 0, name.trim().length >= 2 && phoneOk, !!deliveryAt, payOk && advanceOk, ok]
  const reach = (i: number) => stepOk.slice(0, i).every(Boolean)
  const methodLabel = due === 0 ? 'Sin anticipo' : method === 'mixed'
    ? (['cash', 'card', 'transfer'] as const).filter((m) => toCents(mix[m]) > 0).map((m) => `${METHOD_LABEL[m]} ${centsMoney(toCents(mix[m]))}`).join(' + ')
    : METHOD_LABEL[method]
  const preHead = (
      <div className="wsteps-wrap">
      <div className="wsteps" role="tablist" aria-label="Pasos del pedido">
        {PRE_STEPS.map((t, i) => (
          <button key={t} type="button" role="tab" aria-selected={pstep === i} disabled={!reach(i)}
            className={`wstep ${pstep === i ? 'on' : ''} ${i < pstep && stepOk[i] ? 'wdone' : ''}`} onClick={() => setPstep(i)}>
            <i>{i < pstep && stepOk[i] ? <Icon name="check" size={12} stroke={3} /> : i + 1}</i><span>{t}</span>
          </button>
        ))}
      </div>
      <div className="wstep-t">Paso {pstep + 1} de {PRE_STEPS.length} · <b>{PRE_HINT[pstep]}</b></div>
      </div>
  )
  const preMain = (
    <>
      {pstep === 0 ? (
        <>
          {lines.length > 2 ? <CartSummary n={nProducts} titles={lines.map((l) => l.title)} open={showLines} onToggle={() => setShowLines((v) => !v)} /> : null}
          {lines.length ? (lines.length <= 2 || showLines ? linesJsx : null) : <div className="empty" style={{ padding: 20 }}>Toca los productos del pedido.</div>}
          {lines.length ? <DiscountBox disc={disc} setDisc={setDisc} gross={gross} applied={extraDisc} /> : null}
          <TaxToggle on={plusTax} onChange={setPlusTax} rate={rate} />
          {totalsJsx}
        </>
      ) : null}

      {pstep === 1 ? (
        <>
          <Field label="Nombre del cliente"><input className="inp" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Ej. Ana López" /></Field>
          <Field label="Teléfono (10 dígitos)" hint={phone && phone.length < 10 ? 'Faltan dígitos para completar el número.' : 'Opcional. Sirve para avisarle cuando esté listo.'}>
            <PhoneInput value={phone} onChange={setPhone} />
          </Field>
        </>
      ) : null}

      {pstep === 2 ? (
        <>
          <Field label="Día y hora de entrega"><DateField withTime value={deliveryAt} min={minDate} onChange={setDeliveryAt} placeholder="Elegir día y hora" /></Field>
          {typeJsx}
          <Field label="Características"><textarea className="inp" value={notes} maxLength={600} placeholder="Ej. pastel de 3 pisos, decoración en azul, texto: Feliz cumpleaños Ana" onChange={(e) => setNotes(e.target.value)} /></Field>
          <FieldsEditor fields={fields} setFields={setFields} suggestions={fieldSuggestions} />
        </>
      ) : null}

      {pstep === 3 ? (
        <>
          <div className="sec" style={{ marginTop: 4 }}>Anticipo</div>
          <div className="money"><input className="inp" inputMode="decimal" value={advance} placeholder="0.00" onChange={(e) => money2(e.target.value) && setAdvance(e.target.value)} /></div>
          <div className="rowbtn" style={{ marginTop: 8 }}>
            <button className="chip" onClick={() => setAdvance(fromCents(Math.round(doc.total / 2)))}>50%</button>
            <button className="chip" onClick={() => setAdvance(fromCents(doc.total))}>Total</button>
            <button className="chip" onClick={() => setAdvance('')}>Sin anticipo</button>
          </div>
          {!advanceOk ? <div className="hint" style={{ color: '#C53030' }}>El anticipo no puede ser mayor al total.</div> : null}
          {payJsx}
          {totalsJsx}
        </>
      ) : null}

      {pstep === 4 ? (
        <div className="wsum">
          <SumRow label="Productos" onEdit={() => setPstep(0)}>{nProducts} {nProducts === 1 ? 'producto' : 'productos'} · {centsMoney(doc.total)}{discount + extraDisc > 0 ? ` (incluye descuento de ${centsMoney(discount + extraDisc)})` : ''}</SumRow>
          <SumRow label="Cliente" onEdit={() => setPstep(1)}>{name}{phone ? ` · ${phone.replace(/(\d{2,3})(\d{3,4})(\d{4})$/, '$1 $2 $3')}` : ''}</SumRow>
          <SumRow label="Entrega" onEdit={() => setPstep(2)}>{longDate(deliveryAt)} · {longTime(deliveryAt.slice(11, 16))}{orderTypes.length > 1 ? ` · ${ORDER_TYPE_LABELS[orderType]}` : ''}</SumRow>
          {notes || fields.some((f) => f.label.trim()) ? (
            <SumRow label="Características" onEdit={() => setPstep(2)}>
              {notes ? <span style={{ whiteSpace: 'pre-wrap' }}>{notes}</span> : null}
              {fields.filter((f) => f.label.trim()).map((f, i) => <span key={i} style={{ display: 'block' }}>{f.label}: {f.value}</span>)}
            </SumRow>
          ) : null}
          <SumRow label="Anticipo" onEdit={() => setPstep(3)}>{centsMoney(due)} · {methodLabel}<br /><b>Resta por pagar {centsMoney(doc.total - due)}</b></SumRow>
        </div>
      ) : null}
    </>
  )
  const preFoot = (
    <>
        <div className="wfoot-tot">
          <div><small>Total</small><b>{centsMoney(doc.total)}</b></div>
          <div><small>Anticipo</small><b>{centsMoney(due)}</b></div>
          <div><small>Resta</small><b className="rest">{centsMoney(doc.total - due)}</b></div>
        </div>
      <div className="wnav">
        <button type="button" className="btn ghost" disabled={pstep === 0} onClick={() => setPstep(pstep - 1)}><Icon name="back" size={16} /> Atrás</button>
        {pstep < PRE_STEPS.length - 1 ? (
          <button type="button" className="btn" disabled={!stepOk[pstep]} onClick={() => setPstep(pstep + 1)}>Siguiente <Icon name="chevR" size={16} /></button>
        ) : (
          <button type="button" className="btn" disabled={busy || !ok} onClick={submit}><Icon name="check" /> {busy ? 'Registrando…' : 'Registrar pedido'}</button>
        )}
      </div>
      {!stepOk[pstep] && pstep < PRE_STEPS.length - 1 ? <div className="wfoot-why">{STEP_NEED[pstep]}</div> : null}
    </>
  )
  const extrasSummary = [extraDisc > 0 ? `Descuento −${centsMoney(extraDisc)}` : '', table ? `Mesa ${table}` : '', name, orderTypes.length > 1 && orderType !== orderTypes[0] ? ORDER_TYPE_LABELS[orderType] : ''].filter(Boolean).join(' · ')
  const saleMain = (
    <>
      {lines.length > 2 ? (
        <CartSummary n={nProducts} titles={lines.map((l) => l.title)} open={showLines} onToggle={() => setShowLines((v) => !v)} />
      ) : null}
      {lines.length <= 2 || showLines ? linesJsx : null}
      {promo?.warn && lines.length > 2 && !showLines ? promo.warn : null}
      {payJsx}
      <div style={{ height: 10 }} />
      <Fold title="Más opciones" summary={extrasSummary || `Descuento${mode === 'food' ? ', mesa' : ''}, cliente y desglose`}>
        <DiscountBox disc={disc} setDisc={setDisc} gross={gross} applied={extraDisc} />
        <div className="g2" style={{ marginTop: 12 }}>
          {typeJsx}
          {mode === 'food' ? <Field label="Mesa (opcional)"><input className="inp" value={table} onChange={(e) => setTable(e.target.value)} placeholder="Mesa 4" maxLength={40} /></Field> : null}
        </div>
        <Field label="Cliente (opcional)"><input className="inp" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field>
        {totalsJsx}
      </Fold>
    </>
  )
  const saleFoot = (
    <>
      {extraDisc + discount > 0 ? <div className="co-disc">Incluye descuento de <b>−{centsMoney(extraDisc + discount)}</b></div> : null}
      <div className="wnav">
        <button type="button" className="btn" disabled={busy || !ok} onClick={submit}>
          <Icon name="check" /> {busy ? 'Cobrando…' : method === 'card' && due > 0 ? `Pago aprobado · ${centsMoney(doc.total)}` : `Cobrar ${centsMoney(doc.total)}`}
        </button>
      </div>
    </>
  )
  // ----- Cobro paso a paso (celular y tablet): sin desplazar una ventana larga -----
  const saleOk = [lines.length > 0, payOk, ok]
  const sReach = (i: number) => saleOk.slice(0, i).every(Boolean)
  const saleHead = (
    <div className="wsteps-wrap">
      <div className="wsteps" role="tablist" aria-label="Pasos del cobro">
        {SALE_STEPS.map((t, i) => (
          <button key={t} type="button" role="tab" aria-selected={sstep === i} disabled={!sReach(i)}
            className={`wstep ${sstep === i ? 'on' : ''} ${i < sstep && saleOk[i] ? 'wdone' : ''}`} onClick={() => setSstep(i)}>
            <i>{i < sstep && saleOk[i] ? <Icon name="check" size={12} stroke={3} /> : i + 1}</i><span>{t}</span>
          </button>
        ))}
      </div>
      <div className="wstep-t">Paso {sstep + 1} de {SALE_STEPS.length} · <b>{SALE_HINT[sstep]}</b></div>
    </div>
  )
  const saleStepsMain = (
    <>
      {sstep === 0 ? (
        <>
          {linesJsx}
          <DiscountBox disc={disc} setDisc={setDisc} gross={gross} applied={extraDisc} />
          {totalsJsx}
        </>
      ) : null}
      {sstep === 1 ? payJsx : null}
      {sstep === 2 ? (
        <>
          <div className="g2">
            {typeJsx}
            {mode === 'food' ? <Field label="Mesa (opcional)"><input className="inp" value={table} onChange={(e) => setTable(e.target.value)} placeholder="Mesa 4" maxLength={40} /></Field> : null}
          </div>
          <Field label="Cliente (opcional)"><input className="inp" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field>
          <div className="wsum">
            <SumRow label="Productos" onEdit={() => setSstep(0)}>{nProducts} {nProducts === 1 ? 'producto' : 'productos'} · {centsMoney(doc.total)}{discount + extraDisc > 0 ? ` (incluye descuento de ${centsMoney(discount + extraDisc)})` : ''}</SumRow>
            <SumRow label="Pago" onEdit={() => setSstep(1)}>
              {methodLabel}
              {method === 'cash' ? <><br />Recibido {centsMoney(received)} · <b>Cambio {centsMoney(Math.max(0, change))}</b></> : null}
            </SumRow>
          </div>
        </>
      ) : null}
    </>
  )
  const saleStepsFoot = (
    <>
      <div className="wfoot-tot">
        <div><small>Total</small><b>{centsMoney(doc.total)}</b></div>
        {extraDisc + discount > 0 ? <div><small>Descuento</small><b className="rest">−{centsMoney(extraDisc + discount)}</b></div> : <div />}
        {method === 'cash' && due > 0 && sstep > 0 ? <div><small>Cambio</small><b>{change < 0 ? '—' : centsMoney(change)}</b></div> : <div />}
      </div>
      <div className="wnav">
        <button type="button" className="btn ghost" disabled={sstep === 0} onClick={() => setSstep(sstep - 1)}><Icon name="back" size={16} /> Atrás</button>
        {sstep < SALE_STEPS.length - 1 ? (
          <button type="button" className="btn" disabled={!saleOk[sstep]} onClick={() => setSstep(sstep + 1)}>Siguiente <Icon name="chevR" size={16} /></button>
        ) : (
          <button type="button" className="btn" disabled={busy || !ok} onClick={submit}><Icon name="check" /> {busy ? 'Registrando…' : `Cobrar ${centsMoney(doc.total)}`}</button>
        )}
      </div>
      {!saleOk[sstep] && sstep < SALE_STEPS.length - 1 ? <div className="wfoot-why">{SALE_NEED[sstep]}</div> : null}
    </>
  )
  const stepped = false // la venta se cobra en una sola pantalla; el pedido sigue paso a paso
  void saleHead; void saleStepsFoot; void saleStepsMain
  if (!preorder && !inline) {
    // Teléfono y tablet: primero la venta actual y luego el cobro
    if (view === 'cart') {
      return (
        <PosPanel title="Venta actual" onClose={onClose} right={<button type="button" className="pp-x" onClick={() => setLines(() => [])}>Vaciar</button>}
          foot={<div className="wnav"><button type="button" className="btn split" disabled={!lines.length} onClick={() => setView('pay')}><span>Cobrar</span><span>{centsMoney(doc.total)}</span></button></div>}>
          {linesJsx}
          <div className="vk-acts">
            <button type="button" className={more === 'disc' || extraDisc > 0 ? 'on' : ''} onClick={() => setMore((m) => (m === 'disc' ? null : 'disc'))}><Icon name="percent" size={18} />Descuento</button>
            <button type="button" className={more === 'client' || name || table ? 'on' : ''} onClick={() => setMore((m) => (m === 'client' ? null : 'client'))}><Icon name="user" size={18} />Cliente</button>
          </div>
          {more === 'disc' ? <DiscountBox startOpen disc={disc} setDisc={setDisc} gross={gross} applied={extraDisc} /> : null}
          {more === 'client' ? (
            <div className="vk-more">
              <div className="g2">
                {typeJsx}
                {mode === 'food' ? <Field label="Mesa (opcional)"><input className="inp" value={table} onChange={(e) => setTable(e.target.value)} placeholder="Mesa 4" maxLength={40} /></Field> : null}
              </div>
              <Field label="Cliente (opcional)"><input className="inp" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field>
            </div>
          ) : null}
          <div className="vk-sum">
            <div><span>{nProducts} {nProducts === 1 ? 'artículo' : 'artículos'}</span><b>{centsMoney(doc.total + extraDisc + discount + promoSave)}</b></div>
            {promoSave > 0 ? <div className="okc"><span>Ahorro en promociones</span><b>{centsMoney(promoSave)}</b></div> : null}
            {discount > 0 ? <div><span>Precio especial</span><b className="neg">−{centsMoney(discount)}</b></div> : null}
            {extraDisc > 0 ? <div><span>Descuento{disc.type === 'pct' ? ` ${Number(disc.value)}%` : ''}</span><b className="neg">−{centsMoney(extraDisc)}</b></div> : null}
            <div className="sub"><span>Subtotal</span><b>{centsMoney(doc.subtotal)}</b></div>
            <div className="sub"><span>IVA {rate}%</span><b>{centsMoney(doc.iva)}</b></div>
            <div className="t"><span>Total</span><b>{centsMoney(doc.total)}</b></div>
          </div>
        </PosPanel>
      )
    }
    return (
      <PosPanel title="Cobrar" onClose={onClose} back={() => setView('cart')} foot={saleFoot}>
        <div className="vk-due"><small>Total a cobrar</small><b>{centsMoney(doc.total)}</b></div>
        {payJsx}
      </PosPanel>
    )
  }
  return (
    <PosPanel inline={inline} title={preorder ? 'Nuevo pedido' : 'Cobrar'} onClose={onClose}
      head={preorder ? preHead : stepped ? saleHead : undefined} foot={preorder ? preFoot : stepped ? saleStepsFoot : saleFoot}>
      {preorder ? preMain : stepped ? saleStepsMain : saleMain}
    </PosPanel>
  )
}

const SALE_STEPS = ['Productos', 'Pago', 'Confirmar']
const SALE_HINT = ['Revisa lo que se cobra', '¿Cómo paga el cliente?', 'Revisa y cobra']
const SALE_NEED = ['Agrega al menos un producto.', 'Completa el pago: en efectivo, lo recibido debe cubrir el total; en mixto, la suma debe ser exacta.']

const PRE_STEPS = ['Productos', 'Cliente', 'Entrega', 'Anticipo', 'Confirmar']
const STEP_NEED = ['Agrega al menos un producto para continuar.', 'Escribe el nombre del cliente (y el teléfono completo si lo capturas).', 'Elige el día y la hora de entrega.', 'Revisa el anticipo y cómo paga.']
const PRE_HINT = ['Revisa lo que lleva el pedido', '¿A nombre de quién?', '¿Cuándo y cómo se entrega?', '¿Cuánto deja hoy?', 'Revisa y registra']
const METHOD_LABEL: Record<'cash' | 'card' | 'transfer', string> = { cash: 'Efectivo', card: 'Tarjeta', transfer: 'Transferencia' }

function SumRow({ label, onEdit, children }: { label: string; onEdit: () => void; children: ReactNode }) {
  return (
    <div className="wsum-r">
      <div><small>{label}</small><div>{children}</div></div>
      <button type="button" className="ibtn sm" onClick={onEdit} aria-label={`Modificar ${label.toLowerCase()}`} title="Modificar"><Icon name="edit" size={14} /></button>
    </div>
  )
}

function QuoteSheet({ plusTax, setPlusTax, inline, lines, setLines, doc, rate, busy, onClose, onSave, initial = {}, onForm, promo }: {
  plusTax: boolean; setPlusTax: (v: boolean) => void; promo?: Promo
  inline?: boolean; lines: Line[]; setLines: (f: (c: Line[]) => Line[]) => void; doc: { subtotal: number; iva: number; total: number }; rate: number; busy: boolean
  onClose: () => void; onSave: (c: QuoteForm) => void
  initial?: Partial<QuoteForm>; onForm?: (f: QuoteForm) => void
}) {
  const [name, setName] = useState(initial.name ?? '')
  const [phone, setPhone] = useState(initial.phone ?? '')
  const [email, setEmail] = useState(initial.email ?? '')
  const [days, setDays] = useState(initial.days ?? 15)
  const [notes, setNotes] = useState(initial.notes ?? '')
  useEffect(() => { onForm?.({ name, phone, email, days, notes })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, phone, email, days, notes])
  useEffect(() => { if (lines.length === 0 && !inline) onClose() }, [lines.length, onClose, inline])
  const step = (key: string, d: number) => setLines((c) => c.flatMap((l) => { if (l.key !== key) return [l]; const q = +(l.qty + d).toFixed(3); return q > 0 ? [{ ...l, qty: q }] : [] }))
  const [showLines, setShowLines] = useState(() => lines.length <= 2)
  const nItems = lines.reduce((a, l) => a + (l.saleUnit === 'pieza' ? l.qty : 1), 0)
  const ok = lines.length > 0 && (phone === '' || phone.length === 10) && (email === '' || /^\S+@\S+\.\S+$/.test(email))
  const body = (
    <>
      {lines.length > 2 ? <CartSummary n={nItems} titles={lines.map((l) => l.title)} open={showLines} onToggle={() => setShowLines((v) => !v)} /> : null}
      {(lines.length <= 2 || showLines ? lines : []).map((l) => (
        <div className="citem" key={l.key}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <b>{l.title}</b>
            <small>{[...l.opts, `${centsMoney(l.unit, true)}${unitSuffix(l.saleUnit)}`].join(' · ')}</small>
            <span className="price" style={{ fontSize: 13.5 }}>{centsMoney(calcLine(l.unit, l.qty - (promo?.free[l.key]?.n ?? 0), plusTax ? 'plus' : l.mode, rate).total)}</span>
            {l.deal_id ? <span className="pos-deal"><Icon name="tag" size={12} /> Combo · precio real <s>{centsMoney(l.list ?? l.unit, true)}</s>{(l.list ?? 0) > l.unit ? <em>Ahorra {centsMoney(((l.list ?? 0) - l.unit) * l.qty, true)}</em> : null}</span> : null}
            {promo?.free[l.key] ? <span className="pos-deal"><Icon name="tag" size={12} /> {promo.free[l.key].n} gratis · {promo.free[l.key].name}<em>−{centsMoney(calcLine(l.unit, promo.free[l.key].n, plusTax ? 'plus' : l.mode, rate).total, true)}</em></span> : null}
          </div>
          <div className="stp">
            <button onClick={() => step(l.key, l.saleUnit === 'pieza' ? -1 : -l.qty)} aria-label="Quitar"><Icon name={l.saleUnit === 'pieza' && l.qty > 1 ? 'minus' : 'trash'} size={13} /></button>
            <QtyEdit qty={l.qty} unit={l.saleUnit} label={l.title} onSet={(q) => setLines((c) => c.map((x) => (x.key === l.key ? { ...x, qty: q } : x)))} />
            {l.saleUnit === 'pieza' ? <button onClick={() => step(l.key, 1)} aria-label="Más"><Icon name="plus" size={13} /></button> : null}
          </div>
        </div>
      ))}
      <TaxToggle on={plusTax} onChange={setPlusTax} rate={rate} />
      <div className="sec" style={{ marginTop: 10 }}>Cliente</div>
      <Field label="Nombre (opcional)"><input className="inp" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Ej. Eventos Ana" /></Field>
      <div className="g2">
        <Field label="Teléfono (10 dígitos)"><PhoneInput value={phone} onChange={setPhone} /></Field>
        <Field label="Correo (opcional)"><input className="inp" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={120} /></Field>
      </div>
      <Field label="Vigencia">
        <div className="rowbtn">{[7, 15, 30].map((d) => <button key={d} type="button" className={`chip ${days === d ? 'on' : ''}`} onClick={() => setDays(d)}>{d} días</button>)}</div>
      </Field>
      <Field label="Notas (opcional)"><textarea className="inp" value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} placeholder="Condiciones, tiempos de entrega…" /></Field>
    </>
  )
  const foot = (
    <>
        <div className="co-disc">Subtotal {centsMoney(doc.subtotal)} · IVA {rate}% {centsMoney(doc.iva)}</div>
        <div className="wnav">
          <button type="button" className="btn" disabled={busy || !ok} onClick={() => onSave({ name: name.trim(), phone, email: email.trim(), days, notes })}>
            <Icon name="check" /> {busy ? 'Guardando…' : `Guardar cotización · ${centsMoney(doc.total)}`}
          </button>
        </div>
    </>
  )
  return <PosPanel inline={inline} title="Nueva cotización" onClose={onClose} foot={foot}>{body}</PosPanel>
}

/** Interruptor de IVA para cotizaciones y pedidos: apagado = precios con IVA incluido */
function TaxToggle({ on, onChange, rate }: { on: boolean; onChange: (v: boolean) => void; rate: number }) {
  if (!rate) return null
  return (
    <div className={`tax-tg ${on ? 'on' : ''}`}>
      <div><b>Precio + IVA</b><small>{on ? `Se suma el ${rate}% a cada precio` : 'Apagado: los precios ya incluyen IVA. Actívalo para sumarlo.'}</small></div>
      <Sw on={on} onChange={onChange} label="Precio + IVA" />
    </div>
  )
}

function DiscountBox({ disc, setDisc, gross, applied, startOpen }: { disc: Disc; setDisc: (d: Disc) => void; gross: number; applied: number; startOpen?: boolean }) {
  const [open, setOpen] = useState(!!disc.value || !!startOpen)
  const over = disc.type === 'amount' ? toCents(disc.value) > gross : Number(disc.value) > 100
  if (!open) return <button type="button" className="addl disc-add" onClick={() => setOpen(true)}><Icon name="percent" size={16} /> Agregar descuento</button>
  return (
    <div className="disc">
      <div className="disc-h">
        <b><Icon name="percent" size={15} /> Descuentos</b>
        <button type="button" className="ibtn sm" aria-label="Quitar descuento" onClick={() => { setDisc({ type: 'pct', value: '' }); setOpen(false) }}><Icon name="x" size={14} /></button>
      </div>
      <div className="disc-row">
        <div className="disc-seg" role="radiogroup" aria-label="Tipo de descuento">
          <button type="button" role="radio" aria-checked={disc.type === 'pct'} className={disc.type === 'pct' ? 'on' : ''} onClick={() => setDisc({ type: 'pct', value: '' })}>%</button>
          <button type="button" role="radio" aria-checked={disc.type === 'amount'} className={disc.type === 'amount' ? 'on' : ''} onClick={() => setDisc({ type: 'amount', value: '' })}>$</button>
        </div>
        <div className={disc.type === 'amount' ? 'money' : 'pctin'} style={{ flex: 1 }}>
          <input className="inp" inputMode="decimal" aria-label={disc.type === 'pct' ? 'Porcentaje de descuento' : 'Monto de descuento'} placeholder={disc.type === 'pct' ? '0' : '0.00'} value={disc.value}
            onChange={(e) => (disc.type === 'pct' ? /^\d{0,3}(\.\d{0,2})?$/ : /^\d*\.?\d{0,2}$/).test(e.target.value) && setDisc({ ...disc, value: e.target.value })} />
        </div>
      </div>
      {disc.type === 'pct' ? (
        <div className="rowbtn" style={{ marginTop: 8 }}>{['5', '10', '15', '20'].map((v) => <button type="button" key={v} className={`chip ${disc.value === v ? 'on' : ''}`} onClick={() => setDisc({ type: 'pct', value: v })}>{v}%</button>)}</div>
      ) : null}
      {over ? <div className="hint" style={{ color: '#C53030' }}>{disc.type === 'pct' ? 'Máximo 100%.' : 'No puede ser mayor al total.'} Se aplica hasta el total.</div>
        : applied > 0 ? <div className="disc-ok">Descuento aplicado: −{centsMoney(applied)}</div> : null}
    </div>
  )
}

/** Cantidad que se puede escribir: piezas enteras; kilos, litros o metros con hasta 3 decimales. */
function QtyEdit({ qty, unit, label, onSet }: { qty: number; unit: string; label: string; onSet: (q: number) => void }) {
  const [v, setV] = useState<string | null>(null)
  const pieza = unit === 'pieza'
  const shown = String(+qty.toFixed(3))
  const commit = () => {
    if (v === null) return
    const n = Number(v.replace(',', '.'))
    if (n > 0) onSet(pieza ? Math.max(1, Math.round(n)) : +n.toFixed(3))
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

function ConfirmLeave({ title, text, ok, onOk, onCancel }: { title: string; text: string; ok: string; onOk: () => void; onCancel: () => void }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onCancel(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onCancel])
  return (
    <div className="cdlg-back" onClick={onCancel}>
      <div className="cdlg" role="alertdialog" aria-modal aria-labelledby="cdlg-t" onClick={(e) => e.stopPropagation()}>
        <span className="cdlg-ic"><Icon name="trash" size={22} /></span>
        <b id="cdlg-t">{title}</b>
        <p>{text}</p>
        <div className="cdlg-b">
          <button type="button" className="btn ghost" autoFocus onClick={onCancel}>Seguir aquí</button>
          <button type="button" className="btn red" onClick={onOk}>{ok}</button>
        </div>
      </div>
    </div>
  )
}

function PosPanel({ inline, title, head, foot, onClose, children, back, right }: { inline?: boolean; title: string; head?: ReactNode; foot?: ReactNode; onClose: () => void; children: ReactNode; back?: () => void; right?: ReactNode }) {
  useEffect(() => {
    if (inline) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && (back ?? onClose)()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [inline, back, onClose])
  if (inline) {
    return (
      <aside className="pos-side">
        <div className="pos-side-h">{title}{right}</div>
        {head ? <div className="pos-side-head">{head}</div> : null}
        <div className="pos-side-body">{children}</div>
        {foot ? <div className="pos-side-foot wfoot">{foot}</div> : null}
      </aside>
    )
  }
  return (
    <div className="pospage" role="dialog" aria-modal aria-label={title}>
      <header className="pp-h">
        <button type="button" className="ibtn" onClick={back ?? onClose} aria-label="Regresar"><Icon name="back" /></button>
        <div className="ttl">{title}</div>
        {right}
      </header>
      {head ? <div className="sheet-head">{head}</div> : null}
      <div className="pp-b">{children}</div>
      {foot ? <div className="pp-f wfoot">{foot}</div> : null}
    </div>
  )
}
