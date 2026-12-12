import { describe, expect, it } from 'vitest'
import { applyNxm, isLive, scheduleText, type Deal, type DealLine } from './deals'

// 12 dic 2026 es sábado (dow 6). 19:30 UTC = 13:30 en la Ciudad de México.
const at = (hhmmUtc: string, day = '2026-12-12') => new Date(`${day}T${hhmmUtc}:00Z`)
const base: Deal = { id: 'd1', name: '2x1 cafés', kind: 'nxm', buy: 2, pay: 1, price: null, starts_on: null, ends_on: null, days: [], from: null, to: null, active: true, items: [] }
const deal = (p: Partial<Deal>): Deal => ({ ...base, ...p })
const item = (product_id: string) => ({ product_id, qty: 1, name: product_id, price: 0 })

describe('isLive', () => {
  it('sin horario: siempre', () => expect(isLive(base, at('19:30'))).toBe(true))
  it('pausada: nunca', () => expect(isLive(deal({ active: false }), at('19:30'))).toBe(false))
  it('de 1 a 3 de la tarde (hora de México)', () => {
    const d = deal({ from: '13:00', to: '15:00' })
    expect(isLive(d, at('19:30'))).toBe(true)    // 13:30
    expect(isLive(d, at('21:00'))).toBe(false)   // 15:00 ya terminó
    expect(isLive(d, at('18:59'))).toBe(false)   // 12:59
  })
  it('horario que cruza la medianoche', () => {
    const d = deal({ from: '22:00', to: '02:00' })
    expect(isLive(d, at('05:00'))).toBe(true)    // 23:00 del día anterior
    expect(isLive(d, at('09:00'))).toBe(false)   // 03:00
  })
  it('solo ciertos días', () => {
    expect(isLive(deal({ days: [6] }), at('19:30'))).toBe(true)
    expect(isLive(deal({ days: [1, 2, 3, 4, 5] }), at('19:30'))).toBe(false)
  })
  it('fechas de vigencia', () => {
    expect(isLive(deal({ starts_on: '2026-12-13' }), at('19:30'))).toBe(false)
    expect(isLive(deal({ ends_on: '2026-12-11' }), at('19:30'))).toBe(false)
    expect(isLive(deal({ starts_on: '2026-12-12', ends_on: '2026-12-12' }), at('19:30'))).toBe(true)
  })
})

describe('applyNxm', () => {
  const L = (key: string, product_id: string, unit: number, qty: number, extra: Partial<DealLine> = {}): DealLine => ({ key, product_id, unit, qty, saleUnit: 'pieza', ...extra })
  it('2x1: de 2 iguales, 1 gratis', () => {
    const r = applyNxm([L('a', 'cap', 5500, 2)], [deal({ items: [item('cap')] })])
    expect(r.free).toEqual({ a: 1 })
    expect(r.applied[0].saving).toBe(5500)
  })
  it('2x1 con 3 piezas: solo 1 gratis', () => expect(applyNxm([L('a', 'cap', 5500, 3)], [deal({ items: [item('cap')] })]).free).toEqual({ a: 1 }))
  it('3x2 entre productos distintos: va gratis el más barato', () => {
    const r = applyNxm([L('a', 'cap', 5500, 1), L('b', 'ame', 4500, 1), L('c', 'lat', 7500, 1)], [deal({ buy: 3, pay: 2, items: [item('cap'), item('ame'), item('lat')] })])
    expect(r.free).toEqual({ b: 1 })
    expect(r.applied[0].saving).toBe(4500)
  })
  it('productos que no participan no cuentan', () => expect(applyNxm([L('a', 'cap', 5500, 1), L('b', 'dona', 2900, 1)], [deal({ items: [item('cap')] })]).applied).toEqual([]))
  it('precio especial y kilos no entran', () => {
    expect(applyNxm([L('a', 'cap', 5500, 2, { list: 6000 })], [deal({ items: [item('cap')] })]).applied).toEqual([])
    expect(applyNxm([L('a', 'cafe', 38000, 2, { saleUnit: 'kg' })], [deal({ items: [item('cafe')] })]).applied).toEqual([])
  })
  it('oferta fuera de horario no aplica', () => expect(applyNxm([L('a', 'cap', 5500, 2)], [deal({ from: '13:00', to: '15:00', items: [item('cap')] })], at('22:00')).applied).toEqual([]))
  it('una partida solo entra en una oferta', () => {
    const r = applyNxm([L('a', 'cap', 5500, 4)], [deal({ items: [item('cap')] }), deal({ id: 'd2', buy: 3, pay: 2, items: [item('cap')] })])
    expect(r.applied.map((x) => x.deal.id)).toEqual(['d1'])
    expect(r.free).toEqual({ a: 2 })
  })
})

describe('scheduleText', () => {
  it('siempre', () => expect(scheduleText(base)).toBe('Siempre'))
  it('días y horas', () => expect(scheduleText(deal({ days: [1, 2, 3, 4, 5], from: '13:00', to: '15:00' }))).toBe('Lun a Vie · 1:00 p.m. a 3:00 p.m.'))
})
