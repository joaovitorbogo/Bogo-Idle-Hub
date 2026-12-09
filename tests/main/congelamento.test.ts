import { describe, it, expect } from 'vitest'
import { ECONOMIA_MAXIMA_MS, RelogioOcultas } from '../../src/main/perf/congelamento'

describe('RelogioOcultas (economia máxima: oculta há 2 min congela)', () => {
  it('congela só a que está oculta há 2 min ou mais; aparecer zera a conta', () => {
    const r = new RelogioOcultas()
    expect(ECONOMIA_MAXIMA_MS).toBe(120_000)
    r.atualizar([{ perfilId: 'a', visivel: true }, { perfilId: 'b', visivel: false }], 0)
    expect([...r.congeladas(119_999)]).toEqual([])
    expect([...r.congeladas(120_000)]).toEqual(['b'])
    // b apareceu e sumiu de novo: conta do zero
    r.atualizar([{ perfilId: 'a', visivel: false }, { perfilId: 'b', visivel: true }], 130_000)
    r.atualizar([{ perfilId: 'a', visivel: false }, { perfilId: 'b', visivel: false }], 140_000)
    expect([...r.congeladas(250_000)].sort()).toEqual(['a'])
    expect([...r.congeladas(260_000)].sort()).toEqual(['a', 'b'])
  })
  it('continuar oculta não reinicia o tempo; perfil que sumiu da lista é esquecido', () => {
    const r = new RelogioOcultas()
    r.atualizar([{ perfilId: 'a', visivel: false }], 0)
    r.atualizar([{ perfilId: 'a', visivel: false }], 100_000)
    expect([...r.congeladas(120_000)]).toEqual(['a'])
    r.atualizar([], 130_000)
    expect([...r.congeladas(999_999)]).toEqual([])
  })
})
