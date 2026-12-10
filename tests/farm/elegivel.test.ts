import { describe, it, expect } from 'vitest'
import { avaliar } from '../../src/farm/redeem/elegivel'

const regra = { id: 'g', canal: 'c', rewardId: 'R', rewardTitulo: 'Pokébola', modo: 'sempre' as const, ativa: true }
const rec = { id: 'R', titulo: 'Pokébola', custo: 1000, ativa: true, pausada: false, emEstoque: true, pedeTexto: false }
const base = { regra, recompensa: rec, saldo: 5000, trocasHoje: 0, podeTrocar: true, agora: 1000 }

describe('avaliar', () => {
  it('ok no caso feliz', () => { expect(avaliar(base)).toEqual({ ok: true }) })
  it.each([
    [{ regra: { ...regra, ativa: false } }, 'regra_inativa'],
    [{ podeTrocar: false }, 'sem_vinculo'],
    [{ recompensa: undefined }, 'nao_encontrada'],
    [{ recompensa: { ...rec, ativa: false } }, 'desativada'],
    [{ recompensa: { ...rec, pausada: true } }, 'pausada'],
    [{ recompensa: { ...rec, emEstoque: false } }, 'sem_estoque'],
    [{ recompensa: { ...rec, cooldownAte: 2000 } }, 'cooldown'],
    [{ recompensa: { ...rec, maxPorStream: 5, resgatadasNoStream: 5 } }, 'limite_stream'],
    [{ recompensa: { ...rec, maxPorUsuarioPorStream: 1, resgatadasPorMimNoStream: 1 } }, 'limite_usuario'],
    [{ regra: { ...regra, maxPorDia: 2 }, trocasHoje: 2 }, 'limite_dia'],
    [{ saldo: 999 }, 'saldo'],
    [{ regra: { ...regra, modo: 'manter_reserva' as const, reserva: 4500 } }, 'saldo'],
    [{ recompensa: { ...rec, pedeTexto: true } }, 'pede_texto']
  ])('%o → %s', (over, motivo) => { expect(avaliar({ ...base, ...over } as any)).toEqual({ ok: false, motivo }) })
  it('cooldown vencido libera', () => { expect(avaliar({ ...base, recompensa: { ...rec, cooldownAte: 500 } })).toEqual({ ok: true }) })
})

describe('avaliar — manter no mínimo X horas de buff', () => {
  const H = 3_600_000
  const comBuff = { ...regra, buff: 'xp' as const, manterHoras: 3 }
  it('troca só enquanto o buff estiver abaixo do mínimo', () => {
    expect(avaliar({ ...base, regra: comBuff, buffRestanteMs: 2 * H })).toEqual({ ok: true })
    expect(avaliar({ ...base, regra: comBuff, buffRestanteMs: 3 * H })).toEqual({ ok: false, motivo: 'buff_cheio' })
  })
  it('sem leitura do jogo não troca (não gasta pontos às cegas)', () => {
    expect(avaliar({ ...base, regra: comBuff, buffRestanteMs: undefined })).toEqual({ ok: false, motivo: 'buff_desconhecido' })
  })
  it('regra sem buff ou com 0 h ignora o buff', () => {
    expect(avaliar({ ...base, buffRestanteMs: undefined })).toEqual({ ok: true })
    expect(avaliar({ ...base, regra: { ...comBuff, manterHoras: 0 }, buffRestanteMs: undefined })).toEqual({ ok: true })
  })
  it('o limite do dia vem antes; o saldo depois', () => {
    expect(avaliar({ ...base, regra: { ...comBuff, maxPorDia: 1 }, trocasHoje: 1, buffRestanteMs: 0 })).toEqual({ ok: false, motivo: 'limite_dia' })
    expect(avaliar({ ...base, regra: comBuff, saldo: 10, buffRestanteMs: 5 * H })).toEqual({ ok: false, motivo: 'buff_cheio' })
  })
})

describe('avaliar — evento de XP (AutoBoost)', () => {
  const H = 3_600_000
  const xp = { ...regra, buff: 'xp' as const }
  it('com evento, o alvo é o maior entre manter X h e o que falta do evento', () => {
    const r = { ...xp, manterHoras: 1 }
    expect(avaliar({ ...base, regra: r, buffRestanteMs: 2 * H, eventoXpAte: base.agora + 3 * H })).toEqual({ ok: true })
    expect(avaliar({ ...base, regra: r, buffRestanteMs: 3 * H, eventoXpAte: base.agora + 3 * H })).toEqual({ ok: false, motivo: 'buff_cheio' })
    expect(avaliar({ ...base, regra: { ...xp, manterHoras: 5 }, buffRestanteMs: 4 * H, eventoXpAte: base.agora + 3 * H })).toEqual({ ok: true })
  })
  it('só durante evento: fora dele não troca; no evento troca até cobrir o fim', () => {
    const r = { ...xp, soEvento: true }
    expect(avaliar({ ...base, regra: r, buffRestanteMs: 0 })).toEqual({ ok: false, motivo: 'fora_evento' })
    expect(avaliar({ ...base, regra: r, buffRestanteMs: 0, eventoXpAte: base.agora - 1 })).toEqual({ ok: false, motivo: 'fora_evento' })
    expect(avaliar({ ...base, regra: r, buffRestanteMs: 0.5 * H, eventoXpAte: base.agora + H })).toEqual({ ok: true })
    expect(avaliar({ ...base, regra: r, buffRestanteMs: H, eventoXpAte: base.agora + H })).toEqual({ ok: false, motivo: 'buff_cheio' })
    expect(avaliar({ ...base, regra: r, buffRestanteMs: undefined, eventoXpAte: base.agora + H })).toEqual({ ok: false, motivo: 'buff_desconhecido' })
  })
  it('regra XP sem mínimo nem só-evento continua "sempre"; buff de outro tipo ignora o evento', () => {
    expect(avaliar({ ...base, regra: xp, buffRestanteMs: undefined, eventoXpAte: base.agora + H })).toEqual({ ok: true })
    const shiny = { ...regra, buff: 'shiny' as const, manterHoras: 1 }
    expect(avaliar({ ...base, regra: shiny, buffRestanteMs: H, eventoXpAte: base.agora + 5 * H })).toEqual({ ok: false, motivo: 'buff_cheio' })
  })
})
