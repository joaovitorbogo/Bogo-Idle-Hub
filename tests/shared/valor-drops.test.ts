// tests/shared/valor-drops.test.ts
import { describe, it, expect } from 'vitest'
import { CHAVE_PRECOS_DROPS, sanearPrecos, somarValores, valorDosDrops, type PrecosDrops } from '../../src/shared/valor-drops'
import type { Ritmos } from '../../src/shared/sessao-jogo'

const r = (total: number, mediaH: number | null): Ritmos[string] => ({ total, mediaH, recenteH: null })
const precos = (o: Partial<PrecosDrops> = {}): PrecosDrops => ({ ts: 1000, usdPorGema: 0.001, gemas: { bossTokens: 50, fragChave: 10 }, ...o })

describe('sanearPrecos', () => {
  it('lê o JSON gravado pelo script da página', () => {
    const p = sanearPrecos(JSON.stringify({ ts: 5, usdPorGema: 0.0012, gemas: { bossTokens: 40, fragChave: '7' } }))
    expect(p).toEqual({ ts: 5, usdPorGema: 0.0012, gemas: { bossTokens: 40, fragChave: 7 } })
  })
  it('descarta preços inválidos, chaves que não são drop e cotação inválida', () => {
    const p = sanearPrecos(JSON.stringify({ ts: 5, usdPorGema: -1, gemas: { bossTokens: 0, fragShiny: 'x', gold: 9, ossoSacrificio: 3 } }))
    expect(p).toEqual({ ts: 5, usdPorGema: null, gemas: { ossoSacrificio: 3 } })
  })
  it('null para texto ausente, que não é JSON ou sem objeto de preços', () => {
    expect(sanearPrecos(null)).toBeNull()
    expect(sanearPrecos('{')).toBeNull()
    expect(sanearPrecos('[1]')).toBeNull()
    expect(sanearPrecos(JSON.stringify({ ts: 1 }))).toBeNull()
  })
  it('a chave do localStorage é a que o script da página grava', () => {
    expect(CHAVE_PRECOS_DROPS).toBe('hub-precos-drops')
  })
})

describe('valorDosDrops', () => {
  it('soma média/h × menor preço em gemas e converte pela cotação', () => {
    const v = valorDosDrops({ bossTokens: r(4, 2), fragChave: r(10, 5), gold: r(1e6, 5e5) }, precos())!
    expect(v.gemasH).toBe(2 * 50 + 5 * 10)
    expect(v.gemasTotal).toBe(4 * 50 + 10 * 10)
    expect(v.usdH).toBeCloseTo(0.15)
    expect(v.usdTotal).toBeCloseTo(0.3)
    expect(v.semPreco).toEqual([])
    expect(v.porItem).toEqual([
      { chave: 'bossTokens', total: 4, mediaH: 2, preco: 50 },
      { chave: 'fragChave', total: 10, mediaH: 5, preco: 10 }
    ])
    expect(v.precosEm).toBe(1000)
  })
  it('drop sem preço não soma e vai para semPreco; drop que não caiu fica de fora', () => {
    const v = valorDosDrops({ bossTokens: r(2, 1), ossoSacrificio: r(3, 3), fragShiny: r(0, 0) }, precos())!
    expect(v.gemasH).toBe(50)
    expect(v.semPreco).toEqual(['ossoSacrificio'])
    expect(v.porItem.map((x) => x.chave)).toEqual(['bossTokens', 'ossoSacrificio'])
    expect(v.porItem[1].preco).toBeNull()
  })
  it('sem cotação: só gemas (US$ null)', () => {
    const v = valorDosDrops({ bossTokens: r(1, 1) }, precos({ usdPorGema: null }))!
    expect(v.gemasH).toBe(50)
    expect(v.usdH).toBeNull()
    expect(v.usdTotal).toBeNull()
  })
  it('sessão curta demais (sem média/h): gemasH e usdH null, total calculado', () => {
    const v = valorDosDrops({ bossTokens: r(1, null) }, precos())!
    expect(v.gemasH).toBeNull()
    expect(v.usdH).toBeNull()
    expect(v.gemasTotal).toBe(50)
  })
  it('null quando nenhum drop caiu ainda', () => {
    expect(valorDosDrops({ bossTokens: r(0, 0), gold: r(9, 9) }, precos())).toBeNull()
    expect(valorDosDrops({}, precos())).toBeNull()
  })
})

describe('somarValores', () => {
  it('soma gemas/h e US$/h das contas, ignorando os nulos', () => {
    const a = valorDosDrops({ bossTokens: r(2, 2) }, precos())!
    const b = valorDosDrops({ fragChave: r(4, 4) }, precos({ usdPorGema: null }))!
    const s = somarValores([a, b])
    expect(s.gemasH).toBe(100 + 40)
    expect(s.usdH).toBeCloseTo(0.1)
  })
  it('lista vazia: tudo null', () => {
    expect(somarValores([])).toEqual({ gemasH: null, usdH: null })
  })
})
