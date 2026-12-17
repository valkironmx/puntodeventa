import { describe, expect, it } from 'vitest'
import { amountOf, folioOf, matches } from './search'

describe('búsqueda en listas', () => {
  it('reconoce folios', () => {
    expect(folioOf('V-0012')).toBe(12)
    expect(folioOf('cot-7')).toBe(7)
    expect(folioOf('0012')).toBe(12)
    expect(folioOf('Ana')).toBeNull()
  })
  it('reconoce importes', () => {
    expect(amountOf('$1,250')).toBe('1250.00')
    expect(amountOf('99.5')).toBe('99.50')
    expect(amountOf('abc')).toBeNull()
  })
  it('busca en cualquier dato sin acentos', () => {
    const r = { folio: 21, total: '4563.00', texts: ['Mostrador', ['Dona glaseada', 'Café americano'], 'Daniela', '7225550101'] }
    expect(matches('v-21', r)).toBe(true)
    expect(matches('4563', r)).toBe(true)
    expect(matches('cafe', r)).toBe(true)
    expect(matches('dona daniela', r)).toBe(true)
    expect(matches('555', r)).toBe(true)
    expect(matches('pastel', r)).toBe(false)
  })
})
