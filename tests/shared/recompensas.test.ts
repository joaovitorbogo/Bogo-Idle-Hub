import { describe, it, expect } from 'vitest'
import { porCustoCrescente } from '../../src/shared/recompensas'

describe('porCustoCrescente ("Buscar recompensas" do mais barato para o mais caro)', () => {
  it('ordena pelo custo e, no empate, pelo nome; não altera a lista original', () => {
    const l = [{ titulo: 'Hidratar', custo: 5000 }, { titulo: 'b', custo: 100 }, { titulo: 'A', custo: 100 }, { titulo: 'VIP', custo: 50_000 }]
    expect(porCustoCrescente(l).map((r) => r.titulo)).toEqual(['A', 'b', 'Hidratar', 'VIP'])
    expect(l[0].titulo).toBe('Hidratar')
  })
})
