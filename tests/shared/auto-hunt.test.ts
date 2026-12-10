import { describe, it, expect } from 'vitest'
import { normalizarAutoHunt, iconeSeguro, estoqueDe, sanitizarParcial, mesclarAutoHunt } from '../../src/shared/auto-hunt'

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

describe('Auto Hunt inteligente (config)', () => {
  it('padrões: desligado, 50%, sem AutoBoost', () => {
    const c = normalizarAutoHunt({})
    expect(c.inteligente).toBe(false)
    expect(c.eventoMinPct).toBe(50)
    expect(c.autoBoostXp).toBe(false)
  })
  it('valida a %: inteiro entre 1 e 1000', () => {
    expect(normalizarAutoHunt({ eventoMinPct: 0 }).eventoMinPct).toBe(1)
    expect(normalizarAutoHunt({ eventoMinPct: 74.6 }).eventoMinPct).toBe(75)
    expect(normalizarAutoHunt({ eventoMinPct: 5000 }).eventoMinPct).toBe(1000)
    expect(normalizarAutoHunt({ eventoMinPct: 'x' }).eventoMinPct).toBe(50)
  })
  it('parcial e mescla levam os campos novos', () => {
    expect(sanitizarParcial({ inteligente: 1, autoBoostXp: 0, eventoMinPct: 30 })).toEqual({ inteligente: true, autoBoostXp: false, eventoMinPct: 30 })
    expect(mesclarAutoHunt({ inteligente: true }, { eventoMinPct: 80 })).toEqual({ inteligente: true, eventoMinPct: 80 })
  })
})

describe('iconeSeguro (o ícone vem do storage que a página grava)', () => {
  it('aceita só https', () => {
    expect(iconeSeguro('https://pokeidle.io/assets/x.png')).toBe('https://pokeidle.io/assets/x.png')
    expect(iconeSeguro('http://pokeidle.io/x.png')).toBeUndefined()
    expect(iconeSeguro('javascript:alert(1)')).toBeUndefined()
    expect(iconeSeguro('file:///C:/x.png')).toBeUndefined()
    expect(iconeSeguro('/assets/x.png')).toBeUndefined()
    expect(iconeSeguro(42)).toBeUndefined()
    expect(iconeSeguro(undefined)).toBeUndefined()
  })
})

describe('estoqueDe (quantidades publicadas pela página)', () => {
  it('mantém só inteiros >= 0 e ignora o resto', () => {
    expect(estoqueDe({ 'ball:1': 12, 'item:7': 0, x: -3, y: 'a', z: 2.7 })).toEqual({ 'ball:1': 12, 'item:7': 0, z: 3 })
    expect(estoqueDe(null)).toEqual({})
    expect(estoqueDe([1, 2])).toEqual({})
  })
})
