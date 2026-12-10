import { describe, expect, it } from 'vitest'
import { eventoXpDoJogo, pctEventoXp, xpAtePorConta } from '../../src/shared/evento-xp'

import type { Profile } from '../../src/shared/types'

const AGORA = 1_000_000

describe('pctEventoXp', () => {
  it('treinador = pokémon: o número único da faixa do evento', () => {
    expect(pctEventoXp({ xpTreinadorPct: 100, xpPokemonPct: 100, terminaEm: AGORA + 1 }, AGORA)).toBe(100)
  })
  it('diferentes: o maior dos dois', () => {
    expect(pctEventoXp({ xpTreinadorPct: 20, xpPokemonPct: 75, terminaEm: AGORA + 1 }, AGORA)).toBe(75)
    expect(pctEventoXp({ xpTreinadorPct: 50, terminaEm: AGORA + 1 }, AGORA)).toBe(50)
  })
  it('evento vencido, sem prazo, só de farm ou lixo: 0', () => {
    expect(pctEventoXp({ xpTreinadorPct: 100, xpPokemonPct: 100, terminaEm: AGORA }, AGORA)).toBe(0)
    expect(pctEventoXp({ xpTreinadorPct: 100 }, AGORA)).toBe(0)
    expect(pctEventoXp({ farmPct: 50, terminaEm: AGORA + 1 }, AGORA)).toBe(0)
    expect(pctEventoXp(null, AGORA)).toBe(0)
    expect(pctEventoXp({ xpTreinadorPct: 'x', terminaEm: AGORA + 1 }, AGORA)).toBe(0)
  })
})

describe('eventoXpDoJogo', () => {
  it('ativo com XP: pct e fim', () => {
    expect(eventoXpDoJogo({ xpTreinadorPct: 50, xpPokemonPct: 50, terminaEm: AGORA + 60_000 }, AGORA)).toEqual({ pct: 50, terminaEm: AGORA + 60_000 })
  })
  it('sem XP ou vencido: undefined', () => {
    expect(eventoXpDoJogo({ farmPct: 50, terminaEm: AGORA + 1 }, AGORA)).toBeUndefined()
    expect(eventoXpDoJogo({ xpPokemonPct: 50, terminaEm: AGORA - 1 }, AGORA)).toBeUndefined()
  })
})

describe('xpAtePorConta', () => {
  const H = 3_600_000
  const perfil = (id: string, extra: Partial<Profile> = {}) => ({ id, ligado: true, twitchId: 'tw1', ...extra }) as Profile
  const leitura = (pct: number, fim: number) => ({ lidoEm: AGORA, twitch: { fim: {}, minutos: 60, parceiros: [] }, evento: { pct, terminaEm: fim } })
  const cfg = { trocarHunt: true, inteligente: true, autoBoostXp: true, eventoMinPct: 50 }
  const base = { contaId: 'tw1', plataforma: 'twitch' as const, agora: AGORA }

  it('evento >= X% numa conta com AutoBoost: o fim do evento', () => {
    expect(xpAtePorConta({ ...base, perfis: [perfil('p1')], leituras: { p1: leitura(100, AGORA + 2 * H) }, cfgs: { p1: cfg } })).toBe(AGORA + 2 * H)
  })
  it('abaixo de X%, sem AutoBoost, sem inteligente, sem trocar hunt, desligada ou de outra conta: nada', () => {
    const l = { p1: leitura(40, AGORA + H) }
    expect(xpAtePorConta({ ...base, perfis: [perfil('p1')], leituras: l, cfgs: { p1: cfg } })).toBeUndefined()
    const l2 = { p1: leitura(100, AGORA + H) }
    for (const c of [{ ...cfg, autoBoostXp: false }, { ...cfg, inteligente: false }, { ...cfg, trocarHunt: false }]) {
      expect(xpAtePorConta({ ...base, perfis: [perfil('p1')], leituras: l2, cfgs: { p1: c } })).toBeUndefined()
    }
    expect(xpAtePorConta({ ...base, perfis: [perfil('p1', { ligado: false })], leituras: l2, cfgs: { p1: cfg } })).toBeUndefined()
    expect(xpAtePorConta({ ...base, perfis: [perfil('p1', { twitchId: 'outra' })], leituras: l2, cfgs: { p1: cfg } })).toBeUndefined()
  })
  it('evento vencido desde a leitura: nada; várias contas: o maior fim', () => {
    expect(xpAtePorConta({ ...base, perfis: [perfil('p1')], leituras: { p1: leitura(100, AGORA - 1) }, cfgs: { p1: cfg } })).toBeUndefined()
    expect(xpAtePorConta({ ...base, perfis: [perfil('p1'), perfil('p2')], leituras: { p1: leitura(100, AGORA + H), p2: leitura(100, AGORA + 3 * H) }, cfgs: { p1: cfg, p2: cfg } })).toBe(AGORA + 3 * H)
  })
  it('kick usa o kickId do perfil', () => {
    expect(xpAtePorConta({ ...base, contaId: 'k1', plataforma: 'kick', perfis: [perfil('p1', { twitchId: undefined, kickId: 'k1' })], leituras: { p1: leitura(100, AGORA + H) }, cfgs: { p1: cfg } })).toBe(AGORA + H)
  })
})
