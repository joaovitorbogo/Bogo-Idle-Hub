import { describe, expect, it } from 'vitest'
import { eventoXpDoJogo, pctEventoXp } from '../../src/shared/evento-xp'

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
