/**
 * Ticket en comandos ESC/POS para impresoras térmicas (58 mm = 32 letras por renglón, 80 mm = 48).
 * Funciona con la mayoría de impresoras Bluetooth baratas (HY-LINK MP210, PT-210, GOOJPRT, Xprinter…).
 */
import type { TicketSale, TicketSettings } from '@/components/ticket/ticket'
import { qrMatrix } from './qr'

const ESC = 0x1b, GS = 0x1d
const METHOD: Record<string, string> = { cash: 'Efectivo', card: 'Tarjeta', transfer: 'Transferencia', exchange: 'Saldo a favor' }

// Página de códigos PC850 (ESC t 2): acentos y ñ del español
const PC850: Record<string, number> = {
  'á': 0xa0, 'é': 0x82, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3, 'ñ': 0xa4, 'Ñ': 0xa5, 'ü': 0x81, 'Ü': 0x9a, '¿': 0xa8, '¡': 0xad,
  'Á': 0xb5, 'É': 0x90, 'Í': 0xd6, 'Ó': 0xe0, 'Ú': 0xe9, '°': 0xf8, '×': 0x9e, '·': 0xfa,
}
const PLAIN: Record<string, string> = { '“': '"', '”': '"', '‘': "'", '’': "'", '–': '-', '—': '-', '…': '...', '•': '*', '−': '-' }

/** Texto a bytes; sin acentos si la impresora no los soporta */
export function encode(text: string, ascii = false): number[] {
  const out: number[] = []
  for (const ch of text) {
    const c = PLAIN[ch] ?? ch
    if (c.length > 1) { out.push(...encode(c, ascii)); continue }
    const code = c.charCodeAt(0)
    if (code >= 0x20 && code < 0x7f) out.push(code)
    else if (c === '\n') out.push(0x0a)
    else if (!ascii && PC850[c] !== undefined) out.push(PC850[c])
    else {
      const base = c.normalize('NFD').replace(/[̀-ͯ]/g, '')
      const b = base.charCodeAt(0)
      out.push(base.length && b >= 0x20 && b < 0x7f ? b : c === '·' ? 0x2d : c === '×' ? 0x78 : 0x3f)
    }
  }
  return out
}

const fmt = (v: string | number | null | undefined) => {
  const n = Number(v ?? 0)
  return `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
const fmtQty = (q: string | number, unit: string) => {
  const n = Number(q)
  const s = Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
  return unit === 'pieza' ? s : `${s} ${unit}`
}

/** Corta un texto en renglones de `w` letras sin partir palabras (salvo las muy largas) */
export function wrap(text: string, w: number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (!line) line = word
      else if (line.length + 1 + word.length <= w) line += ` ${word}`
      else { out.push(line); line = word }
      while (line.length > w) { out.push(line.slice(0, w)); line = line.slice(w) }
    }
    out.push(line)
  }
  return out
}
/** Renglón con texto a la izquierda y monto a la derecha */
export function row(left: string, right: string, w: number): string[] {
  const room = w - right.length - 1
  const ls = wrap(left, Math.max(8, room))
  const last = ls.pop() ?? ''
  if (last.length <= room) return [...ls, last + ' '.repeat(w - last.length - right.length) + right]
  return [...ls, last, ' '.repeat(w - right.length) + right]
}

class Out {
  b: number[] = []
  constructor(private ascii: boolean) {}
  raw(...x: number[]) { this.b.push(...x); return this }
  text(s: string) { this.b.push(...encode(s, this.ascii)); return this }
  line(s = '') { return this.text(s).raw(0x0a) }
  align(a: 0 | 1 | 2) { return this.raw(ESC, 0x61, a) }
  bold(on: boolean) { return this.raw(ESC, 0x45, on ? 1 : 0) }
  size(n: number) { return this.raw(GS, 0x21, n) } // 0x00 normal, 0x01 alto doble, 0x11 doble
}

/** QR como imagen (GS v 0): lo imprimen todas las impresoras, aunque no tengan QR propio */
export function qrRasterBytes(text: string, maxDots: number): number[] {
  const m = qrMatrix(text)
  const quiet = 2
  const n = m.size + quiet * 2
  const scale = Math.max(2, Math.floor(maxDots / n))
  const px = n * scale
  const wBytes = Math.ceil(px / 8)
  const data: number[] = []
  for (let y = 0; y < px; y++) {
    for (let xb = 0; xb < wBytes; xb++) {
      let byte = 0
      for (let bit = 0; bit < 8; bit++) {
        const x = xb * 8 + bit
        const mx = Math.floor(x / scale) - quiet, my = Math.floor(y / scale) - quiet
        if (x < px && mx >= 0 && my >= 0 && mx < m.size && my < m.size && m.get(mx, my)) byte |= 0x80 >> bit
      }
      data.push(byte)
    }
  }
  return [GS, 0x76, 0x30, 0, wBytes & 0xff, wBytes >> 8, px & 0xff, px >> 8, ...data]
}

export interface EscOpts {
  business: { name: string }; cashier?: string | null; device?: string | null; qrUrl: string; qrLabel: string; taxRate: number
  /** Sin acentos (si la impresora imprime signos raros) */
  ascii?: boolean; drawer?: boolean
}

/** Bytes listos para mandar a la impresora */
export function ticketBytes(s: TicketSettings, sale: TicketSale, o: EscOpts): Uint8Array {
  const w = s.paper_width === 80 ? 48 : 32
  const p = new Out(!!o.ascii)
  const hr = () => p.line('-'.repeat(w))
  p.raw(ESC, 0x40) // reinicia
  if (!o.ascii) p.raw(ESC, 0x74, 2) // PC850
  if (o.drawer) p.raw(ESC, 0x70, 0, 25, 250)
  p.align(1).bold(true).size(0x11)
  for (const l of wrap(s.header_name || o.business.name, Math.floor(w / 2))) p.line(l)
  p.size(0).bold(false)
  for (const t of [s.show_address ? s.address_text : null, s.show_phone ? s.phone_text : null]) if (t) for (const l of wrap(t, w)) p.line(l)
  p.align(0).line()
  const d = new Date(sale.date)
  const date = d.toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Mexico_City' })
  const time = d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Mexico_City' })
  for (const l of row('Folio', sale.folio ? `V-${String(sale.folio).padStart(4, '0')}` : 'Por asignar', w)) p.line(l)
  for (const l of row('Fecha', `${date} ${time}`, w)) p.line(l)
  if (sale.preorder) {
    hr()
    const da = new Date(sale.preorder.deliveryAt)
    p.bold(true); for (const l of wrap(`PEDIDO - ENTREGA ${da.toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', timeZone: 'America/Mexico_City' })} ${da.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Mexico_City' })}`, w)) p.line(l); p.bold(false)
    for (const l of row('Cliente', sale.preorder.customer, w)) p.line(l)
    if (sale.preorder.phone) for (const l of row('Teléfono', sale.preorder.phone, w)) p.line(l)
    for (const f of sale.preorder.fields ?? []) for (const l of row(f.label, f.value, w)) p.line(l)
    if (sale.preorder.notes) for (const l of wrap(sale.preorder.notes, w)) p.line(l)
  }
  hr()
  let disc = 0, promo = 0
  for (const it of sale.items) {
    const off = it.list_price != null ? Math.max(0, (Number(it.list_price) - Number(it.unit_price)) * Number(it.qty)) : 0
    if (it.deal) promo += off; else disc += off
    for (const l of row(`${fmtQty(it.qty, it.sale_unit)} x ${it.title}`, fmt(it.line_total), w)) p.line(l)
    const det = [`${fmt(it.unit_price)}${it.sale_unit === 'pieza' ? ' c/u' : ` /${it.sale_unit}`}`, ...(it.opts ?? [])].join(' · ')
    for (const l of wrap(det, w - 2)) p.line(`  ${l}`)
    if (it.list_price != null && Number(it.list_price) !== Number(it.unit_price)) {
      const t = it.deal ? (Number(it.unit_price) === 0 ? 'Gratis por promoción' : 'Promoción') + ` - precio real ${fmt(it.list_price)}` : `Precio especial - antes ${fmt(it.list_price)}`
      for (const l of wrap(t, w - 2)) p.line(`  ${l}`)
    }
    if (it.notes) for (const l of wrap(it.notes, w - 2)) p.line(`  ${l}`)
  }
  hr()
  // Si la venta llevó "+IVA", el desglose se imprime aunque esté apagado en el diseño
  if (s.show_tax_breakdown || sale.items.some((i) => i.tax_mode === 'plus')) {
    for (const l of row('Subtotal', fmt(sale.subtotal), w)) p.line(l)
    for (const l of row(`IVA ${o.taxRate}%`, fmt(sale.tax), w)) p.line(l)
    if (promo > 0.004) for (const l of row('Ahorro en promociones', fmt(-promo), w)) p.line(l)
    if (disc > 0.004) for (const l of row('Descuento', fmt(-disc), w)) p.line(l)
  }
  p.bold(true).size(0x01)
  for (const l of row('TOTAL', fmt(sale.total), w)) p.line(l)
  p.size(0).bold(false)
  if (s.show_payment && sale.payments.length) {
    for (const pay of sale.payments) {
      const amt = pay.method === 'cash' && sale.payments.length === 1 && sale.cash_received ? sale.cash_received : pay.amount
      for (const l of row(METHOD[pay.method] ?? pay.method, fmt(amt), w)) p.line(l)
    }
    if (Number(sale.change ?? 0) > 0) for (const l of row('Cambio', fmt(sale.change), w)) p.line(l)
    if (Number(sale.balance ?? 0) > 0) { p.bold(true); for (const l of row('Resta por pagar', fmt(sale.balance), w)) p.line(l); p.bold(false) }
  }
  p.line().align(1)
  if (s.thanks_message) { p.bold(true); for (const l of wrap(s.thanks_message, w)) p.line(l); p.bold(false) }
  if (s.show_qr && o.qrUrl) {
    p.raw(...qrRasterBytes(o.qrUrl, s.paper_width === 80 ? 240 : 200)).line()
    if (s.qr_text) for (const l of wrap(s.qr_text, w)) p.line(l)
    if (o.qrLabel) for (const l of wrap(o.qrLabel, w)) p.line(l)
  }
  if (s.footer_text) for (const l of wrap(s.footer_text, w)) p.line(l)
  if (s.show_cashier && o.cashier) for (const l of wrap(`Le atendió ${o.cashier}${o.device ? ` - ${o.device}` : ''}`, w)) p.line(l)
  p.align(0).raw(ESC, 0x64, 4) // avanza papel para cortar
  p.raw(GS, 0x56, 0x42, 0) // corte (se ignora si no tiene cortador)
  return new Uint8Array(p.b)
}

/**
 * Imagen (RGBA) a blanco y negro para la impresora: los grises se hacen un poco más oscuros
 * (el papel térmico aclara) y se reparten en puntos (Atkinson) para que logo y textos claros se vean.
 */
export function toMono(rgba: Uint8ClampedArray | number[], w: number, h: number): Uint8Array {
  const g = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) {
    const a = rgba[i * 4 + 3] / 255
    const lum = (0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]) * a + 255 * (1 - a)
    g[i] = lum >= 235 ? 255 : lum * 0.55
  }
  const out = new Uint8Array(w * h) // 1 = punto negro
  const spread = [[1, 0], [2, 0], [-1, 1], [0, 1], [1, 1], [0, 2]]
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const old = g[i]
      const v = old < 128 ? 0 : 255
      out[i] = v === 0 ? 1 : 0
      const err = (old - v) / 8
      for (const [dx, dy] of spread) {
        const nx = x + dx, ny = y + dy
        if (nx >= 0 && nx < w && ny < h) g[ny * w + nx] += err
      }
    }
  }
  return out
}

/** Ticket como imagen (GS v 0 por franjas): sale igual a como se ve en pantalla */
export function imageTicketBytes(mono: Uint8Array, w: number, h: number, o: { drawer?: boolean } = {}): Uint8Array {
  const wBytes = Math.ceil(w / 8)
  // Se quitan los renglones blancos del final
  let last = h - 1
  while (last > 0 && !mono.subarray(last * w, last * w + w).some(Boolean)) last--
  const rows = last + 1
  // ...y los del inicio (se deja un margen pequeño)
  let first = 0
  while (first < rows - 1 && !mono.subarray(first * w, first * w + w).some(Boolean)) first++
  first = Math.max(0, first - 8)
  const b: number[] = [ESC, 0x40]
  if (o.drawer) b.push(ESC, 0x70, 0, 25, 250)
  const BAND = 96 // franjas pequeñas: las impresoras portátiles tienen poca memoria
  for (let y0 = first; y0 < rows; y0 += BAND) {
    const n = Math.min(BAND, rows - y0)
    b.push(GS, 0x76, 0x30, 0, wBytes & 0xff, wBytes >> 8, n & 0xff, n >> 8)
    for (let y = y0; y < y0 + n; y++) {
      for (let xb = 0; xb < wBytes; xb++) {
        let byte = 0
        for (let bit = 0; bit < 8; bit++) {
          const x = xb * 8 + bit
          if (x < w && mono[y * w + x]) byte |= 0x80 >> bit
        }
        b.push(byte)
      }
    }
  }
  b.push(ESC, 0x64, 4, GS, 0x56, 0x42, 0)
  return new Uint8Array(b)
}

/** Hoja de prueba para revisar acentos y ancho */
export function testBytes(width: number, ascii = false): Uint8Array {
  const w = width === 80 ? 48 : 32
  const p = new Out(ascii)
  p.raw(ESC, 0x40)
  if (!ascii) p.raw(ESC, 0x74, 2)
  p.align(1).bold(true).size(0x11).line('Prueba').size(0).bold(false).line('Impresora lista').line().align(0)
  p.line('1234567890'.repeat(5).slice(0, w)).line('Acentos: á é í ó ú ñ Ñ ¿ ¡').line('-'.repeat(w))
  for (const l of row('2 x Capuchino', '$146.00', w)) p.line(l)
  p.bold(true).size(0x01); for (const l of row('TOTAL', '$146.00', w)) p.line(l)
  p.size(0).bold(false).raw(ESC, 0x64, 4)
  return new Uint8Array(p.b)
}

export const toBase64 = (b: Uint8Array) => {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}
