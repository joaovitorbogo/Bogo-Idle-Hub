import { describe, it, expect } from 'vitest'
import { normalizarAutoHunt } from '../../src/shared/auto-hunt'

describe('normalizarAutoHunt', () => {
  it('aplica padrões e tipos', () => {
    const r = normalizarAutoHunt({ trocarHunt: 1, soOutland: true, reservaOuro: -5 })
    expect(r.trocarHunt).toBe(true)
    expect(r.soOutland).toBe(true)
    expect(r.reservaOuro).toBe(0)
    expect(r.modo).toBe('melhor')
    expect(r.regras).toEqual({})
  })
  it('números >= 0 e inteiros; alvo nunca menor que min', () => {
    const r = normalizarAutoHunt({ regras: { 'ball:2': { min: 10, alvo: 3 }, 'item:x': { min: -4, alvo: 7.6 }, lixo: 'x' } })
    expect(r.regras['ball:2']).toEqual({ min: 10, alvo: 10 })
    expect(r.regras['item:x']).toEqual({ min: 0, alvo: 8 })
    expect(r.regras.lixo).toBeUndefined()
  })
  it('entrada inválida vira padrão e preserva pokedexAntes', () => {
    expect(normalizarAutoHunt(null).trocarHunt).toBe(false)
    expect(normalizarAutoHunt({ modo: 'zzz', pokedexAntes: { a: 1 } })).toMatchObject({ modo: 'melhor', pokedexAntes: { a: 1 } })
  })
})
