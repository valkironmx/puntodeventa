import { describe, expect, it } from 'vitest'
import { encode, row, ticketBytes, wrap } from './escpos'
import type { TicketSettings } from '@/components/ticket/ticket'

const S: TicketSettings = { show_logo: false, header_name: null, show_address: false, address_text: null, show_phone: false, phone_text: null, show_tax_breakdown: true, show_payment: true, show_cashier: true, thanks_message: '¡Gracias!', show_qr: false, qr_text: null, footer_text: null, paper_width: 58 }

describe('escpos', () => {
  it('acentos en PC850', () => expect(encode('Añó')).toEqual([0x41, 0xa4, 0xa2]))
  it('sin acentos', () => expect(encode('Añó', true)).toEqual([0x41, 0x6e, 0x6f]))
  it('renglón de 32 con monto a la derecha', () => {
    const [l] = row('2 x Capuchino', '$146.00', 32)
    expect(l.length).toBe(32)
    expect(l.endsWith('$146.00')).toBe(true)
  })
  it('nombre largo se corta en renglones', () => {
    const ls = row('1 x Chilaquiles verdes con pollo y huevo estrellado', '$109.00', 32)
    expect(ls.every((l) => l.length <= 32)).toBe(true)
    expect(ls[ls.length - 1].endsWith('$109.00')).toBe(true)
  })
  it('wrap no pasa del ancho', () => expect(wrap('a'.repeat(70), 32).map((l) => l.length)).toEqual([32, 32, 6]))
  it('ticket: empieza con ESC @, lleva total y corta', () => {
    const b = ticketBytes(S, { folio: 13, date: '2026-12-12T20:17:40Z', items: [{ title: 'Capuchino', qty: 1, unit_price: 0, list_price: 73, deal: true, line_total: 0, sale_unit: 'pieza' }], subtotal: 0, tax: 0, total: 0, payments: [] },
      { business: { name: 'Café La Luna' }, qrUrl: '', qrLabel: '', taxRate: 16 })
    const txt = String.fromCharCode(...b)
    expect([b[0], b[1]]).toEqual([0x1b, 0x40])
    expect(txt).toContain('TOTAL')
    expect(txt).toContain('V-0013')
    expect(txt).toContain('Gratis por promoci')
    expect(txt).toContain('$73.00')
  })
})

describe('ticket como imagen', () => {
  it('pasa a blanco y negro y arma franjas GS v 0', async () => {
    const { toMono, imageTicketBytes } = await import('./escpos')
    const w = 16, h = 200
    const px = new Uint8ClampedArray(w * h * 4).fill(255)
    for (let x = 0; x < 8; x++) for (let y = 0; y < 100; y++) { const i = (y * w + x) * 4; px[i] = px[i + 1] = px[i + 2] = 0 }
    const m = toMono(px, w, h)
    expect(m[0]).toBe(1); expect(m[8]).toBe(0); expect(m[150 * w]).toBe(0)
    const b = imageTicketBytes(m, w, h)
    // reinicio, franja 1 de 96 renglones, franja 2 de 4 (se quitan los blancos del final)
    expect([...b.slice(0, 10)]).toEqual([0x1b, 0x40, 0x1d, 0x76, 0x30, 0, 2, 0, 96, 0])
    expect(b[2 + 8]).toBe(0xff)
    expect(b.length).toBe(2 + 8 + 96 * 2 + 8 + 4 * 2 + 7)
  })
})
