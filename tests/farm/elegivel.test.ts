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
