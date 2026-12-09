import { describe, it, expect } from 'vitest'
import { abaValida, abasDeJogo, perfisDaAba } from '../../src/shared/abas'

const perfis = [{ id: '1', gameId: 'poke' }, { id: '2', gameId: 'op' }, { id: '3', gameId: 'poke' }]
const nome = (id: string) => ({ poke: 'PokeIdle', op: 'One Idle Piece' })[id] ?? id

describe('abas por jogo', () => {
  it('uma aba por jogo com conta, na ordem da lista, com o total', () => {
    expect(abasDeJogo(perfis, nome)).toEqual([{ gameId: 'poke', nome: 'PokeIdle', total: 2 }, { gameId: 'op', nome: 'One Idle Piece', total: 1 }])
    expect(abasDeJogo([], nome)).toEqual([])
  })
  it('aba que não existe mais volta para todas; filtra as contas da aba', () => {
    const abas = abasDeJogo(perfis, nome)
    expect(abaValida('op', abas)).toBe('op')
    expect(abaValida('sumiu', abas)).toBeUndefined()
    expect(perfisDaAba(perfis, 'poke').map((p) => p.id)).toEqual(['1', '3'])
    expect(perfisDaAba(perfis, undefined)).toHaveLength(3)
  })
})
