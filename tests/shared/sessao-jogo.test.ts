// tests/shared/sessao-jogo.test.ts
import { describe, it, expect } from 'vitest'
import { configRelatorioValida, RELATORIO_PADRAO, METRICAS_SESSAO, sanearSessao, escolherSessao, ritmos, somarRitmos, metricasVisiveis, type Amostra } from '../../src/shared/sessao-jogo'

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
  it('tem as 19 métricas do jogo (7 principais/shiny + 12 drops)', () => {
    expect(METRICAS_SESSAO).toHaveLength(19)
    expect(METRICAS_SESSAO.filter((m) => m.grupo === 'drop')).toHaveLength(12)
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
