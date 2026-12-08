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
