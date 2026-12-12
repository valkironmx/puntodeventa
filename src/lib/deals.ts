/** Ofertas: N×M (2x1, 3x2…) y combos. Misma regla que el servidor (public.deal_live / register_pos_sale). */

export interface DealItem { product_id: string; qty: number | string; name: string; image?: string | null; price: string | number; available?: boolean }
export interface Deal {
  id: string; name: string; kind: 'nxm' | 'combo'; buy: number | null; pay: number | null; price: string | null; description?: string | null
  starts_on: string | null; ends_on: string | null; days: number[]; from: string | null; to: string | null
  active?: boolean; catalog?: boolean; live?: boolean; items: DealItem[]
}

const TZ = 'America/Mexico_City'
const DAY = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']

/** Fecha (AAAA-MM-DD), día de la semana y minutos del día en la Ciudad de México */
export function mxNow(at: Date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' })
    .formatToParts(at).map((p) => [p.type, p.value]))
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday)
  return { date: `${parts.year}-${parts.month}-${parts.day}`, dow, min: Number(parts.hour) * 60 + Number(parts.minute) }
}
const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }

/** ¿Está activa ahora? (activa, dentro de fechas, del día y del horario; el horario puede cruzar la medianoche) */
export function isLive(d: Pick<Deal, 'active' | 'starts_on' | 'ends_on' | 'days' | 'from' | 'to'>, at: Date = new Date()): boolean {
  if (d.active === false) return false
  const n = mxNow(at)
  if (d.starts_on && n.date < d.starts_on) return false
  if (d.ends_on && n.date > d.ends_on) return false
  if (d.days?.length && !d.days.includes(n.dow)) return false
  if (d.from && d.to) {
    const f = toMin(d.from), t = toMin(d.to)
    return f < t ? n.min >= f && n.min < t : n.min >= f || n.min < t
  }
  return true
}

/** "1:00 p.m." */
export function hhmm(t: string) {
  const [h, m] = t.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'a.m.' : 'p.m.'}`
}
const fmtDate = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })

/** Descripción corta del horario: "Lun, Mié · 1:00 p.m. a 3:00 p.m. · hasta 31 dic" */
export function scheduleText(d: Pick<Deal, 'starts_on' | 'ends_on' | 'days' | 'from' | 'to'>): string {
  const out: string[] = []
  if (d.days?.length && d.days.length < 7) {
    const s = [...d.days].sort()
    out.push(s.join(',') === '1,2,3,4,5' ? 'Lun a Vie' : s.join(',') === '0,6' ? 'Fines de semana' : s.map((x) => DAY[x]).join(', '))
  }
  if (d.from && d.to) out.push(`${hhmm(d.from)} a ${hhmm(d.to)}`)
  if (d.starts_on && d.ends_on) out.push(d.starts_on === d.ends_on ? `solo el ${fmtDate(d.starts_on)}` : `del ${fmtDate(d.starts_on)} al ${fmtDate(d.ends_on)}`)
  else if (d.starts_on) out.push(`desde el ${fmtDate(d.starts_on)}`)
  else if (d.ends_on) out.push(`hasta el ${fmtDate(d.ends_on)}`)
  return out.length ? out.join(' · ') : 'Siempre'
}

/** Estado para mostrar en la lista: activa ahora, programada, terminó o pausada */
export function dealStatus(d: Deal, at: Date = new Date()): { key: 'live' | 'later' | 'ended' | 'off'; label: string } {
  if (d.active === false) return { key: 'off', label: 'Pausada' }
  if (isLive(d, at)) return { key: 'live', label: 'Activa ahora' }
  const n = mxNow(at)
  if (d.ends_on && n.date > d.ends_on) return { key: 'ended', label: 'Terminó' }
  return { key: 'later', label: 'Programada' }
}

/** Título corto: "2x1", "3x2" o "Combo" */
export const dealTag = (d: Pick<Deal, 'kind' | 'buy' | 'pay'>) => (d.kind === 'nxm' ? `${d.buy}x${d.pay}` : 'Combo')

export interface DealLine { key: string; product_id: string | null; unit: number; qty: number; saleUnit: string; list?: number; deal_id?: string }
export interface NxmResult { free: Record<string, number>; applied: { deal: Deal; free: number; saving: number }[] }

/**
 * Ofertas N×M sobre la cuenta, en el orden de la lista: de cada N piezas de los productos que participan,
 * las (N−M) más baratas van gratis. Solo piezas enteras sin precio especial; una partida usada por una oferta ya no cuenta para otra.
 * Devuelve cuántas piezas gratis tiene cada partida (centavos de ahorro = unit × gratis).
 */
export function applyNxm(lines: DealLine[], deals: Deal[], at: Date = new Date()): NxmResult {
  const free: Record<string, number> = {}
  const applied: NxmResult['applied'] = []
  const used = new Set<string>()
  for (const d of deals) {
    if (d.kind !== 'nxm' || !d.buy || !d.pay || !isLive(d, at)) continue
    const ids = new Set(d.items.map((i) => i.product_id))
    const mine = lines.map((l, idx) => ({ l, idx })).filter(({ l }) => !used.has(l.key) && !l.deal_id && l.list === undefined && l.saleUnit === 'pieza'
      && Number.isInteger(l.qty) && l.product_id && ids.has(l.product_id))
    const units = mine.reduce((a, { l }) => a + l.qty, 0)
    let n = Math.floor(units / d.buy) * (d.buy - d.pay)
    if (n === 0) continue
    mine.forEach(({ l }) => used.add(l.key))
    let saving = 0
    const total = n
    for (const { l } of [...mine].sort((a, b) => a.l.unit - b.l.unit || b.idx - a.idx)) {
      if (n === 0) break
      const f = Math.min(n, l.qty)
      free[l.key] = (free[l.key] ?? 0) + f
      saving += f * l.unit
      n -= f
    }
    applied.push({ deal: d, free: total, saving })
  }
  return { free, applied }
}

/** Precio real de un combo (suma de sus productos) en centavos */
export const comboList = (d: Deal, unitOf: (i: DealItem) => number) => d.items.reduce((a, i) => a + unitOf(i) * Number(i.qty), 0)
