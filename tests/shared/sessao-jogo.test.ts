// tests/shared/sessao-jogo.test.ts
import { describe, it, expect } from 'vitest'
import { compactarSessao, configRelatorioValida, RELATORIO_PADRAO, METRICAS_SESSAO, OPCOES_METRICAS, sanearSessao, escolherSessao, ritmos, somarRitmos, metricasVisiveis, nivelDoTexto, type Amostra } from '../../src/shared/sessao-jogo'

const H = 3_600_000
const sessao = (o: Record<string, number>) => sanearSessao({ ms: H, ...o })!

describe('sanearSessao', () => {
  it('fica só com as métricas conhecidas e números finitos >= 0', () => {
    const s = sanearSessao({ xpTreinador: 1000, gold: '50', abates: -3, shinies: NaN, lixo: 9, bolas: { 4: 2 }, ms: 7200000 })!
    expect(s.xpTreinador).toBe(1000)
    expect(s.gold).toBe(50)
    expect(s.abates).toBe(0)
    expect(s.shinies).toBe(0)
    expect(s.bossTokens).toBe(0)
    expect(s.ms).toBe(7200000)
    expect('lixo' in s).toBe(false)
    expect('bolas' in s).toBe(false)
  })
  it('recusa o que não é objeto', () => {
    expect(sanearSessao(null)).toBeNull()
    expect(sanearSessao('x')).toBeNull()
    expect(sanearSessao([1])).toBeNull()
  })
  it('tem as 26 métricas (7 principais/shiny + 12 drops do PokeIdle + 7 estrelas do One Piece)', () => {
    expect(METRICAS_SESSAO).toHaveLength(26)
    expect(METRICAS_SESSAO.filter((m) => m.grupo === 'drop')).toHaveLength(12)
    expect(METRICAS_SESSAO.filter((m) => m.grupo === 'estrela').map((m) => m.chave)).toEqual(['selados1', 'selados2', 'selados3', 'selados4', 'selados5', 'selados6', 'selados7'])
  })
})

describe('escolherSessao', () => {
  const e = (chave: string, ms: number) => ({ chave, valor: JSON.stringify({ ms, gold: ms }) })
  it('prefere a do nick (sem diferenciar maiúsculas)', () => {
    const r = escolherSessao([e('sessao-hunt:ana', 9e6), e('sessao-hunt:bogo', 1e3)], 'sessao-hunt:', 'Bogo')
    expect(r?.nick).toBe('bogo')
    expect(r?.sessao.gold).toBe(1e3)
  })
  it('sem nick (ou nick sem sessão): a de maior ms', () => {
    expect(escolherSessao([e('sessao-hunt:ana', 9e6), e('sessao-hunt:bogo', 1e3)], 'sessao-hunt:')?.nick).toBe('ana')
    expect(escolherSessao([e('sessao-hunt:ana', 9e6)], 'sessao-hunt:', 'zé')?.nick).toBe('ana')
  })
  it('ignora chaves de outro prefixo e JSON quebrado', () => {
    expect(escolherSessao([{ chave: 'outra', valor: '{"ms":1}' }, { chave: 'sessao-hunt:x', valor: '{' }], 'sessao-hunt:')).toBeNull()
  })
})

describe('ritmos', () => {
  it('média por hora = total ÷ duração da sessão', () => {
    const r = ritmos([{ ts: 0, s: sessao({ xpTreinador: 2_000_000, gold: 500 }) }], 0)
    expect(r.xpTreinador.total).toBe(2_000_000)
    expect(r.xpTreinador.mediaH).toBe(2_000_000)
    expect(r.gold.mediaH).toBe(500)
    expect(r.gold.recenteH).toBeNull()
  })
  it('sessão com menos de 1 min não tem média', () => {
    const s = sanearSessao({ ms: 30_000, gold: 10 })!
    expect(ritmos([{ ts: 0, s }], 0).gold.mediaH).toBeNull()
  })
  it('ritmo recente = variação na última hora, por hora', () => {
    const amostras: Amostra[] = [
      { ts: 0, s: sanearSessao({ ms: 10 * H, gold: 1000 })! },              // fora da janela de 60 min
      { ts: 30 * 60_000, s: sanearSessao({ ms: 10.5 * H, gold: 2000 })! },
      { ts: 90 * 60_000, s: sanearSessao({ ms: 11.5 * H, gold: 5000 })! }
    ]
    const r = ritmos(amostras, 90 * 60_000)
    expect(r.gold.recenteH).toBe(3000) // +3000 em 60 min
  })
  it('menos de 5 min de janela: sem ritmo recente', () => {
    const r = ritmos([{ ts: 0, s: sessao({ gold: 1 }) }, { ts: 4 * 60_000, s: sessao({ gold: 9 }) }], 4 * 60_000)
    expect(r.gold.recenteH).toBeNull()
  })
  it('sessão reiniciada no jogo (contador caiu): só conta depois do reinício', () => {
    const amostras: Amostra[] = [
      { ts: 0, s: sanearSessao({ ms: 5 * H, gold: 90000 })! },
      { ts: 10 * 60_000, s: sanearSessao({ ms: 60_000, gold: 100 })! },
      { ts: 40 * 60_000, s: sanearSessao({ ms: 31 * 60_000, gold: 1100 })! }
    ]
    expect(ritmos(amostras, 40 * 60_000).gold.recenteH).toBe(2000) // +1000 em 30 min
  })
  it('sem amostras: vazio', () => {
    expect(ritmos([], 0)).toEqual({})
  })
})

describe('somarRitmos e metricasVisiveis', () => {
  it('soma total e ritmos de várias contas (null não soma)', () => {
    const a = ritmos([{ ts: 0, s: sessao({ gold: 100 }) }], 0)
    const b = ritmos([{ ts: 0, s: sessao({ gold: 300 }) }], 0)
    const t = somarRitmos([a, b])
    expect(t.gold).toEqual({ total: 400, mediaH: 400, recenteH: null })
  })
  it('"drops" vira só os drops com valor; as outras chaves passam direto, na ordem do jogo', () => {
    const r = ritmos([{ ts: 0, s: sessao({ gold: 5, bossTokens: 3, fragChave: 0 }) }], 0)
    expect(metricasVisiveis(['drops', 'gold'], r)).toEqual(['gold', 'bossTokens'])
  })
})

describe('configRelatorioValida', () => {
  it('filtra métricas desconhecidas/repetidas e cai no padrão sem objeto', () => {
    expect(configRelatorioValida({ metricas: ['gold', 'x', 'gold', 'drops', 7], ritmo: 'recente' })).toEqual({ metricas: ['gold', 'drops'], ritmo: 'recente' })
    expect(configRelatorioValida({ metricas: 'gold', ritmo: 'rápido' })).toEqual({ metricas: RELATORIO_PADRAO.metricas, ritmo: 'ambos' })
    expect(configRelatorioValida(undefined)).toEqual(RELATORIO_PADRAO)
  })
})

// One Piece Idle: o jogo grava `oip-ana-<id>` = { ses, pausada } a cada 5 s (ses.tCaca em segundos de caçada,
// porTier[raridade].c = sombras seladas daquela raridade, skinsC/skinsV = cromas selados/vistos).
describe('sessão do One Piece Idle', () => {
  const ses = {
    start: 1, kills: 120, xp: 900, xpN: 4000, gold: 300, venda: 50, gasto: 80, capt: 14, lanc: 20, skinsV: 2, skinsC: 1,
    tCaca: 1800, porTier: { fraco: { c: 5, f: 1 }, comum: { c: 6 }, incomum: { c: 2 }, raro: { c: 1 }, mitico: { c: 0 } }
  }
  it('converte para as métricas do Hub: XP da conta/pirata, berries, abates, selados, cromas e selados por estrela', () => {
    const s = sanearSessao({ ses, pausada: null })!
    expect(s.ms).toBe(1_800_000)
    expect(s.xpTreinador).toBe(900)
    expect(s.xpPokemon).toBe(4000)
    expect(s.gold).toBe(350)
    expect(s.abates).toBe(120)
    expect(s.capturas).toBe(14)
    expect(s.shinies).toBe(1)
    expect(s.shiniesVistos).toBe(2)
    expect([1, 2, 3, 4, 5, 6, 7].map((n) => s['selados' + n])).toEqual([5, 6, 2, 1, 0, 0, 0])
  })
  it('com a contagem pausada (World Boss, arena), vale a sessão pausada, como no painel do jogo', () => {
    const s = sanearSessao({ ses: { ...ses, capt: 99 }, pausada: { ...ses, capt: 3, tCaca: 60 } })!
    expect(s.capturas).toBe(3)
    expect(s.ms).toBe(60_000)
  })
  it('escolherSessao marca o formato e aceita o prefixo oip-ana-', () => {
    const r = escolherSessao([{ chave: 'oip-ana-42', valor: JSON.stringify({ ses }) }], 'oip-ana-')
    expect(r?.formato).toBe('onepiece')
    expect(r?.sessao.selados2).toBe(6)
    expect(escolherSessao([{ chave: 'sessao-hunt:a', valor: '{"ms":1}' }], 'sessao-hunt:')?.formato).toBe('pokeidle')
  })
  it('no One Piece o cartão sempre mostra cromas e as 7 estrelas; no PokeIdle nunca as estrelas', () => {
    const r = ritmos([{ ts: 0, s: sanearSessao({ ses })! }], 0)
    expect(metricasVisiveis(['gold'], r, 'onepiece')).toEqual(['gold', 'shinies', 'selados1', 'selados2', 'selados3', 'selados4', 'selados5', 'selados6', 'selados7'])
    expect(metricasVisiveis(['gold', 'drops'], r)).toEqual(['gold'])
  })
  it('as estrelas não entram nas opções do relatório (aparecem sozinhas no One Piece)', () => {
    expect(OPCOES_METRICAS.some((k) => k.startsWith('selados'))).toBe(false)
  })
})

describe('sessão do Rubinidle (o jogo não guarda uma: quem grava é o auto.js do Hub)', () => {
  const bruta = { ri: 1, em: 5, ms: H, xpTreinador: 5000, gold: 800, abates: 700, shinies: 2, nick: 'Fulano', nivel: 225 }
  const escolhe = (o: object) => escolherSessao([{ chave: 'hub-ri-sessao', valor: JSON.stringify(o) }], 'hub-ri-sessao')
  it('já vem nas métricas do Hub, com o nick e o level da conta dentro dela', () => {
    expect(escolhe(bruta)).toMatchObject({ nick: 'Fulano', formato: 'rubinidle', nivel: 225 })
    expect(escolhe(bruta)?.sessao).toMatchObject({ ms: H, xpTreinador: 5000, gold: 800, abates: 700, shinies: 2, capturas: 0 })
  })
  it('sem nick nem level, ou com valores estranhos: nick vazio e sem level', () => {
    for (const over of [{ nick: undefined, nivel: undefined }, { nick: 7, nivel: 'x' }, { nick: 'a'.repeat(65), nivel: 0 }, { nivel: 1e9, nick: null }]) {
      const r = escolhe({ ...bruta, ...over })
      expect(r?.nick).toBe('')
      expect(r?.nivel).toBeUndefined()
    }
  })
  it('o cartão mostra só o que o jogo tem, das métricas escolhidas', () => {
    expect(metricasVisiveis(OPCOES_METRICAS, {}, 'rubinidle')).toEqual(['xpTreinador', 'gold', 'abates', 'shinies'])
    expect(metricasVisiveis(['gold', 'capturas'], {}, 'rubinidle')).toEqual(['gold'])
  })
})

describe('compactarSessao (preload, antes do limite de 50 KB do main)', () => {
  it('One Piece: fica só com o que o Resumo usa, mesmo com 300 capturas e 300 falhas na sessão', () => {
    const lista = Array.from({ length: 300 }, (_, i) => ({ k: 'pir_' + i, tier: 'comum', sh: false, iv: [1, 2, 3, 4, 5, 6], lvl: 30, f: 'Frasco de Sombra', ch: 0.5, h: 1e12 + i }))
    const ses = { tCaca: 7200, xp: 1, xpN: 2, gold: 3, venda: 4, kills: 5, capt: 6, skinsC: 1, skinsV: 2, porTier: { raro: { c: 2, f: 9, v: 30 } }, capL: lista, failL: lista, porPers: { a: { v: 1 } } }
    const bruto = JSON.stringify({ ses, pausada: null })
    expect(bruto.length).toBeGreaterThan(50_000)
    const c = compactarSessao(bruto)
    expect(c.length).toBeLessThan(1000)
    expect(sanearSessao(JSON.parse(c))).toEqual(sanearSessao(JSON.parse(bruto)))
  })
  it('PokeIdle e texto que não é JSON passam sem mudança', () => {
    expect(compactarSessao('{"ms":1,"gold":2}')).toBe('{"ms":1,"gold":2}')
    expect(compactarSessao('{')).toBe('{')
  })
})

describe('nivelDoTexto', () => {
  it('lê o último número do texto do nível (PokeIdle "45", One Piece "Nv 45" ou "nick · Nv 45")', () => {
    expect(nivelDoTexto('45')).toBe(45)
    expect(nivelDoTexto(' Nv 12 ')).toBe(12)
    expect(nivelDoTexto('Luffy99 · Nv 7')).toBe(7)
  })
  it('sem número, zero, enorme ou que não é texto: null', () => {
    expect(nivelDoTexto('—')).toBeNull()
    expect(nivelDoTexto('Nv 0')).toBeNull()
    expect(nivelDoTexto('123456')).toBeNull()
    expect(nivelDoTexto(undefined)).toBeNull()
    expect(nivelDoTexto(45)).toBeNull()
    expect(nivelDoTexto('x'.repeat(100) + ' 5')).toBeNull()
  })
})
