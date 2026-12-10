import { describe, it, expect } from 'vitest'
import { CANAL_TODOS, casarRecompensa, porCustoCrescente } from '../../src/shared/recompensas'

describe('porCustoCrescente ("Buscar recompensas" do mais barato para o mais caro)', () => {
  it('ordena pelo custo e, no empate, pelo nome; não altera a lista original', () => {
    const l = [{ titulo: 'Hidratar', custo: 5000 }, { titulo: 'b', custo: 100 }, { titulo: 'A', custo: 100 }, { titulo: 'VIP', custo: 50_000 }]
    expect(porCustoCrescente(l).map((r) => r.titulo)).toEqual(['A', 'b', 'Hidratar', 'VIP'])
    expect(l[0].titulo).toBe('Hidratar')
  })
})

describe('casarRecompensa', () => {
  const lista = [
    { id: 'a1', titulo: 'PokeIdle  +50% XP (1 h)', custo: 1000, ativa: true, pausada: false, emEstoque: true, pedeTexto: false },
    { id: 'a2', titulo: 'Shiny', custo: 500, ativa: true, pausada: false, emEstoque: true, pedeTexto: false }
  ]
  it('canal fixo: pelo id', () => {
    expect(casarRecompensa(lista, { canal: 'c', rewardId: 'a2', rewardTitulo: 'outro nome' })?.id).toBe('a2')
  })
  it('todos os canais: pelo título, sem diferenciar maiúsculas nem espaços', () => {
    expect(casarRecompensa(lista, { canal: CANAL_TODOS, rewardId: 'zz', rewardTitulo: ' pokeidle +50% xp (1 H) ' })?.id).toBe('a1')
    expect(casarRecompensa(lista, { canal: CANAL_TODOS, rewardId: 'a2', rewardTitulo: 'Nada' })).toBeUndefined()
  })
})
