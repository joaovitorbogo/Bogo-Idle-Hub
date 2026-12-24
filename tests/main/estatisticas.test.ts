// tests/main/estatisticas.test.ts
import { describe, it, expect, vi } from 'vitest'
import { EstatisticasJogo } from '../../src/main/estatisticas'

const M = 60_000
const entrada = (nick: string, ms: number, gold: number) => ({ chave: `sessao-hunt:${nick}`, valor: JSON.stringify({ ms, gold }) })

describe('EstatisticasJogo', () => {
  it('guarda a sessão escolhida por conta e calcula os ritmos', () => {
    let agora = 0
    const e = new EstatisticasJogo(() => agora)
    const mudou = vi.fn(); e.on('mudou', mudou)
    e.registrar('p1', 'sessao-hunt:', [entrada('bogo', 60 * M, 1000)], 'Bogo')
    agora = 30 * M
    e.registrar('p1', 'sessao-hunt:', [entrada('bogo', 90 * M, 2500)], 'Bogo')
    const r = e.resumo().p1
    expect(r.nick).toBe('bogo')
    expect(r.ms).toBe(90 * M)
    expect(r.atualizadoEm).toBe(30 * M)
    expect(r.ritmos.gold.total).toBe(2500)
    expect(r.ritmos.gold.recenteH).toBe(3000) // +1500 em 30 min
    expect(mudou).toHaveBeenCalledTimes(2)
  })
  it('marca o formato da sessão (One Piece Idle: oip-ana-) para o cartão do Resumo', () => {
    const e = new EstatisticasJogo(() => 0)
    e.registrar('p1', 'sessao-hunt:', [entrada('bogo', M, 1)])
    e.registrar('p2', 'oip-ana-', [{ chave: 'oip-ana-7', valor: JSON.stringify({ ses: { tCaca: 120, skinsC: 1, porTier: { raro: { c: 2 } } } }) }])
    expect(e.resumo().p1.formato).toBe('pokeidle')
    expect(e.resumo().p2.formato).toBe('onepiece')
    expect(e.resumo().p2.ritmos.selados4.total).toBe(2)
    expect(e.resumo().p2.ritmos.shinies.total).toBe(1)
  })
  it('Rubinidle: o level da conta vem dentro da sessão, e os levels ganhos contam desde a primeira leitura', () => {
    const e = new EstatisticasJogo(() => 0)
    const le = (nivel: number, ms: number) => e.registrar('p1', 'hub-ri-sessao', [{ chave: 'hub-ri-sessao', valor: JSON.stringify({ ri: 1, ms, gold: 1, nivel, nick: 'Fulano' }) }])
    le(225, M); le(231, 2 * M)
    expect(e.resumo().p1).toMatchObject({ formato: 'rubinidle', nick: 'Fulano', nivel: 231, niveisSessao: 6 })
  })
  it('no máximo uma amostra por minuto (a mais nova substitui) e só os últimos 70 min', () => {
    let agora = 0
    const e = new EstatisticasJogo(() => agora)
    for (let i = 0; i <= 100; i++) { agora = i * 20_000; e.registrar('p1', 'sessao-hunt:', [entrada('x', M + agora, i)]) }
    const n = e.amostras('p1').length
    expect(n).toBeGreaterThan(30)
    expect(n).toBeLessThanOrEqual(36)
    expect(e.amostras('p1').at(-1)!.s.gold).toBe(100)
    agora = 200 * M
    e.registrar('p1', 'sessao-hunt:', [entrada('x', 300 * M, 5)])
    expect(e.amostras('p1').every((a) => a.ts >= agora - 70 * M)).toBe(true)
  })
  it('sem sessão válida não muda nada; remover apaga a conta', () => {
    const e = new EstatisticasJogo(() => 0)
    const mudou = vi.fn(); e.on('mudou', mudou)
    e.registrar('p1', 'sessao-hunt:', [{ chave: 'sessao-hunt:x', valor: '{' }])
    expect(e.resumo()).toEqual({})
    expect(mudou).not.toHaveBeenCalled()
    e.registrar('p1', 'sessao-hunt:', [entrada('x', M, 1)])
    e.remover('p1')
    expect(e.resumo()).toEqual({})
    expect(mudou).toHaveBeenCalledTimes(2)
  })
  it('manter() descarta as contas que não estão na lista', () => {
    const e = new EstatisticasJogo(() => 0)
    e.registrar('p1', 'sessao-hunt:', [entrada('x', M, 1)])
    e.registrar('p2', 'sessao-hunt:', [entrada('y', M, 1)])
    e.manter(['p2'])
    expect(Object.keys(e.resumo())).toEqual(['p2'])
  })
  it('buffs e parceiros por conta: avisa em "plataformas" e some com manter()/remover()', () => {
    const e = new EstatisticasJogo(() => 0)
    const plat = vi.fn(); e.on('plataformas', plat)
    const d = { lidoEm: 5, twitch: { fim: { xp: 10 }, minutos: 60, parceiros: [] } }
    e.registrarPlataformas('p1', d)
    e.registrarPlataformas('p2', d)
    expect(e.plataformas()).toEqual({ p1: d, p2: d })
    e.manter(['p2'])
    e.remover('p2')
    expect(e.plataformas()).toEqual({})
    expect(plat).toHaveBeenCalledTimes(4)
  })
})

describe('EstatisticasJogo: nível da conta', () => {
  it('mostra o nível atual e quantos subiram desde o começo da sessão', () => {
    let agora = 0
    const e = new EstatisticasJogo(() => agora)
    e.registrar('p1', 'sessao-hunt:', [entrada('bogo', M, 1)], 'bogo', 'Nv 40')
    agora = 2 * M
    e.registrar('p1', 'sessao-hunt:', [entrada('bogo', 3 * M, 2)], 'bogo', 'Nv 43')
    expect(e.resumo().p1.nivel).toBe(43)
    expect(e.resumo().p1.niveisSessao).toBe(3)
  })
  it('sessão zerada no jogo ou outro personagem: conta de novo a partir do nível atual', () => {
    let agora = 0
    const e = new EstatisticasJogo(() => agora)
    e.registrar('p1', 'sessao-hunt:', [entrada('bogo', 10 * M, 50)], 'bogo', '40')
    agora = 2 * M
    e.registrar('p1', 'sessao-hunt:', [entrada('bogo', 12 * M, 60)], 'bogo', '42')
    agora = 4 * M
    e.registrar('p1', 'sessao-hunt:', [entrada('bogo', M, 1)], 'bogo', '42') // o jogador zerou a sessão
    expect(e.resumo().p1.niveisSessao).toBe(0)
    agora = 6 * M
    e.registrar('p1', 'sessao-hunt:', [entrada('bogo', 3 * M, 5)], 'bogo', '44')
    expect(e.resumo().p1.niveisSessao).toBe(2)
    agora = 8 * M
    e.registrar('p1', 'sessao-hunt:', [entrada('alt', 3 * M, 5)], 'alt', '9')
    expect(e.resumo().p1).toMatchObject({ nivel: 9, niveisSessao: 0 })
  })
  it('sem o nível na página (ou ilegível) guarda o último lido; nunca leu: sem nível', () => {
    let agora = 0
    const e = new EstatisticasJogo(() => agora)
    e.registrar('p1', 'sessao-hunt:', [entrada('bogo', M, 1)], 'bogo')
    expect(e.resumo().p1.nivel).toBeUndefined()
    expect(e.resumo().p1.niveisSessao).toBeUndefined()
    e.registrar('p1', 'sessao-hunt:', [entrada('bogo', 2 * M, 1)], 'bogo', '30')
    agora = M
    e.registrar('p1', 'sessao-hunt:', [entrada('bogo', 3 * M, 1)], 'bogo', '—')
    expect(e.resumo().p1).toMatchObject({ nivel: 30, niveisSessao: 0 })
  })

  it('zerar limpa as amostras e a base de níveis da conta', () => {
    let agora = 0
    const e = new EstatisticasJogo(() => agora)
    e.registrar('p1', 'sessao-hunt:', [entrada('bogo', 60 * M, 1000)], 'Bogo', '10')
    agora = M
    e.registrar('p1', 'sessao-hunt:', [entrada('bogo', 61 * M, 1100)], 'Bogo', '12')
    expect(e.resumo().p1.niveisSessao).toBe(2)
    const mudou = vi.fn(); e.on('mudou', mudou)
    e.zerar('p1')
    expect(e.resumo().p1).toBeUndefined()
    expect(mudou).toHaveBeenCalledTimes(1)
    agora = 2 * M
    e.registrar('p1', 'sessao-hunt:', [entrada('bogo', 0.5 * M, 0)], 'Bogo', '12')
    expect(e.resumo().p1.niveisSessao).toBe(0)
    e.zerar('nenhum') // conta desconhecida: nada
  })

  it('valor dos drops: usa os preços gravados pela página (hub-precos-drops) sobre a média/h da sessão', () => {
    const e = new EstatisticasJogo(() => 0)
    const sessao = { chave: 'sessao-hunt:bogo', valor: JSON.stringify({ ms: 120 * M, bossTokens: 4, ossoSacrificio: 2 }) }
    const precos = { chave: 'hub-precos-drops', valor: JSON.stringify({ ts: 77, usdPorGema: 0.01, gemas: { bossTokens: 30 } }) }
    e.registrar('p1', 'sessao-hunt:', [sessao, precos], 'Bogo')
    const v = e.resumo().p1.valor!
    expect(v.gemasH).toBeCloseTo(60) // 2 Boss Tokens/h × 30
    expect(v.usdH).toBeCloseTo(0.6)
    expect(v.semPreco).toEqual(['ossoSacrificio'])
    expect(v.precosEm).toBe(77)
  })
  it('sem preços gravados (ou sem drops): resumo sem valor; preços antigos continuam valendo até chegarem outros', () => {
    const e = new EstatisticasJogo(() => 0)
    const sessao = (b: number) => ({ chave: 'sessao-hunt:bogo', valor: JSON.stringify({ ms: 60 * M, bossTokens: b }) })
    e.registrar('p1', 'sessao-hunt:', [sessao(1)])
    expect(e.resumo().p1.valor).toBeUndefined()
    e.registrar('p1', 'sessao-hunt:', [sessao(1), { chave: 'hub-precos-drops', valor: JSON.stringify({ ts: 1, gemas: { bossTokens: 10 } }) }])
    expect(e.resumo().p1.valor?.gemasTotal).toBe(10)
    e.registrar('p1', 'sessao-hunt:', [sessao(2)])
    expect(e.resumo().p1.valor?.gemasTotal).toBe(20)
    e.registrar('p1', 'sessao-hunt:', [sessao(0)])
    expect(e.resumo().p1.valor).toBeUndefined()
  })
})
