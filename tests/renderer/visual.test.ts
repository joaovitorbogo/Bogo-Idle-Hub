import { describe, it, expect } from 'vitest'
import { dolar } from '../../src/renderer/lib/visual'

describe('dolar', () => {
  it('dólar com 2 casas; abaixo de US$ 1, até 3 casas', () => {
    expect(dolar(12.345, 'en')).toBe('$12.35')
    expect(dolar(0.4237, 'en')).toBe('$0.424')
    expect(dolar(0.4237, 'pt-BR').replace(/\s/g, ' ')).toBe('US$ 0,424')
  })
  it('null/indefinido/não finito: travessão', () => {
    expect(dolar(null)).toBe('—')
    expect(dolar(undefined)).toBe('—')
    expect(dolar(NaN)).toBe('—')
  })
})
