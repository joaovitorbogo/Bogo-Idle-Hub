import { describe, it, expect } from 'vitest'
import { LIMITE_PULSO_MS, passoPulso, problemaDoPulso, pulsoDe, type EstadoPulso } from '../../src/shared/pulso'

const MIN = 60_000

describe('pulsoDe', () => {
  it('aceita só o formato que os scripts gravam', () => {
    expect(pulsoDe({ em: 5, ativo: true, semJogoDesde: 0 })).toEqual({ em: 5, ativo: true, semJogoDesde: 0 })
    expect(pulsoDe({ em: 5, ativo: 1, semJogoDesde: -3 })).toEqual({ em: 5, ativo: true, semJogoDesde: 0 })
    expect(pulsoDe({ ativo: true })).toBeNull()
    expect(pulsoDe(null)).toBeNull()
    expect(pulsoDe('x')).toBeNull()
  })
})

describe('problemaDoPulso', () => {
  const t = 100 * MIN
  it('sem pulso ou com a automação desligada não há problema', () => {
    expect(problemaDoPulso(null, t)).toBeNull()
    expect(problemaDoPulso({ em: 0, ativo: false, semJogoDesde: 0 }, t)).toBeNull()
  })
  it('script parado: o último pulso é mais velho que o limite', () => {
    expect(problemaDoPulso({ em: t - LIMITE_PULSO_MS - 1, ativo: true, semJogoDesde: 0 }, t)).toBe('script')
    expect(problemaDoPulso({ em: t - LIMITE_PULSO_MS + 1, ativo: true, semJogoDesde: 0 }, t)).toBeNull()
  })
  it('sem o servidor do jogo há mais que o limite', () => {
    expect(problemaDoPulso({ em: t, ativo: true, semJogoDesde: t - LIMITE_PULSO_MS - 1 }, t)).toBe('jogo')
    expect(problemaDoPulso({ em: t, ativo: true, semJogoDesde: t - 2 * MIN }, t)).toBeNull()
  })
})

describe('passoPulso', () => {
  const ok = (desde: number): EstadoPulso => ({ fase: 'ok', desde })
  const parado = { em: 0, ativo: true, semJogoDesde: 0 }
  it('espera o limite depois de abrir a conta (o pulso velho da sessão anterior não conta)', () => {
    expect(passoPulso(ok(0), parado, LIMITE_PULSO_MS - 1)).toEqual({ estado: ok(0) })
  })
  it('primeira vez parado: recarrega; de novo depois do limite: avisa; depois fica quieto até voltar', () => {
    const t1 = LIMITE_PULSO_MS + MIN
    const r1 = passoPulso(ok(0), parado, t1)
    expect(r1).toEqual({ estado: { fase: 'recarregou', desde: t1 }, acao: 'recarregar', motivo: 'script' })
    // logo depois de recarregar: espera o script voltar
    expect(passoPulso(r1.estado, parado, t1 + MIN)).toEqual({ estado: r1.estado })
    const t2 = t1 + LIMITE_PULSO_MS + 1
    const r2 = passoPulso(r1.estado, parado, t2)
    expect(r2).toEqual({ estado: { fase: 'avisou', desde: t1 }, acao: 'avisar', motivo: 'script' })
    expect(passoPulso(r2.estado, parado, t2 + 30 * MIN)).toEqual({ estado: r2.estado })
    // voltou: zera
    const vivo = { em: t2 + 30 * MIN, ativo: true, semJogoDesde: 0 }
    expect(passoPulso(r2.estado, vivo, t2 + 30 * MIN)).toEqual({ estado: { fase: 'ok', desde: t1 } })
  })
  it('voltou depois de recarregar: não avisa', () => {
    const r1 = passoPulso(ok(0), parado, LIMITE_PULSO_MS + MIN)
    const t = r1.estado.desde + LIMITE_PULSO_MS + MIN
    expect(passoPulso(r1.estado, { em: t - MIN, ativo: true, semJogoDesde: 0 }, t)).toEqual({ estado: { fase: 'ok', desde: r1.estado.desde } })
  })
})
