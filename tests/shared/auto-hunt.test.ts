import { describe, it, expect } from 'vitest'
import { normalizarAutoHunt, iconeSeguro, estoqueDe, huntsDe, limiteDe, sanitizarParcial, mesclarAutoHunt } from '../../src/shared/auto-hunt'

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

describe('limite do dia da Outland (config)', () => {
  it('padrões: desligado e, depois do limite, a melhor hunt de XP', () => {
    expect(normalizarAutoHunt({})).toMatchObject({ outlandLimite: false, outlandDepois: '' })
  })
  it('a hunt de depois é um texto curto, sem espaços em volta', () => {
    expect(normalizarAutoHunt({ outlandLimite: 1, outlandDepois: '  rota-1 ' })).toMatchObject({ outlandLimite: true, outlandDepois: 'rota-1' })
    expect(normalizarAutoHunt({ outlandDepois: 5 }).outlandDepois).toBe('')
    expect(normalizarAutoHunt({ outlandDepois: 'x'.repeat(500) }).outlandDepois).toHaveLength(80)
  })
  it('parcial e mescla levam os campos novos', () => {
    expect(sanitizarParcial({ outlandLimite: 1, outlandDepois: null })).toEqual({ outlandLimite: true, outlandDepois: '' })
    expect(mesclarAutoHunt({ soOutland: true, outlandLimite: true }, { outlandDepois: 'rota-1' })).toEqual({ soOutland: true, outlandLimite: true, outlandDepois: 'rota-1' })
  })
})

describe('huntsDe (a lista de hunts que a página publica)', () => {
  it('mantém só as completas, com o nível em número', () => {
    const boa = { slug: 'k1', nome: 'Rota 1', nivel: 5, grupo: 'Kanto' }
    expect(huntsDe([boa, { ...boa, slug: 'k2', nivel: 'x', grupo: undefined }, { slug: 'sem-nome' }, { nome: 'sem slug' }, null, 'x']))
      .toEqual([boa, { slug: 'k2', nome: 'Rota 1', nivel: 0, grupo: '' }])
    expect(huntsDe(undefined)).toEqual([])
    expect(huntsDe({ slug: 'x' })).toEqual([])
  })
})

describe('limiteDe (a contagem de hoje que a página publica)', () => {
  const itens = [{ id: 70011, hoje: 1200, teto: 5000 }, { id: 70012, hoje: 5000, teto: 5000 }]
  it('contagem de hoje: os fragmentos conhecidos e se algum acabou', () => {
    expect(limiteDe({ ate: 2000, itens }, 1000)).toEqual({ itens, acabou: true })
    expect(limiteDe({ ate: 2000, itens: [itens[0], { id: 1, hoje: 9, teto: 9 }] }, 1000)).toEqual({ itens: [itens[0]], acabou: false })
  })
  it('vencida (o dia virou), vazia ou estranha: null', () => {
    expect(limiteDe({ ate: 1000, itens }, 1000)).toBeNull()
    expect(limiteDe({ ate: 2000, itens: [] }, 1000)).toBeNull()
    expect(limiteDe({ ate: 2000, itens: [{ id: 70011, hoje: 'x', teto: 5000 }, { id: 70011, hoje: 1, teto: 0 }, null] }, 1000)).toBeNull()
    for (const v of [null, undefined, [], 'x', { ate: 'x', itens }, { itens }]) expect(limiteDe(v, 1000)).toBeNull()
  })
})

describe('o maior degrau da Outland (config)', () => {
  it('vem ligado, também nas contas de antes da opção; só quem desmarcou fica sem', () => {
    expect(normalizarAutoHunt({}).outlandDegrau).toBe(true)
    expect(normalizarAutoHunt({ trocarHunt: true, soOutland: true }).outlandDegrau).toBe(true)
    expect(normalizarAutoHunt({ outlandDegrau: false }).outlandDegrau).toBe(false)
  })
  it('parcial e mescla levam o campo, sem preencher o padrão', () => {
    expect(sanitizarParcial({ outlandDegrau: false })).toEqual({ outlandDegrau: false })
    expect(sanitizarParcial({ trocarHunt: true })).toEqual({ trocarHunt: true })
    expect(mesclarAutoHunt({ outlandDegrau: false }, { soOutland: true })).toEqual({ outlandDegrau: false, soOutland: true })
  })
})
