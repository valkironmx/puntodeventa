import { describe, expect, it } from 'vitest'
import { provisionalFolio } from './provisional-folio'

describe('folio provisional', () => {
  it('sigue al último folio del servidor', () => {
    expect(provisionalFolio({ counters: { sale: 21, quote: 4 }, sales: [{ folio: 20 }] }, 'sale')).toBe(22)
    expect(provisionalFolio({ counters: { sale: 21, quote: 4 }, quotes: [] }, 'quote')).toBe(5)
  })
  it('cuenta los provisionales ya dados y los pedidos', () => {
    expect(provisionalFolio({ counters: { sale: 21 }, sales: [{ folio: 22 }, { folio: 21 }], preorders: [{ folio: 23 }] }, 'sale')).toBe(24)
  })
  it('sin datos del servidor usa lo que conoce el teléfono', () => {
    expect(provisionalFolio({ sales: [{ folio: 7 }, { folio: 0 }] }, 'sale')).toBe(8)
    expect(provisionalFolio(null, 'sale')).toBe(1)
  })
})
