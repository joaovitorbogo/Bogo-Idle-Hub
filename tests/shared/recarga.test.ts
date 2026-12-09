import { describe, it, expect } from 'vitest'
import { OPCOES_RECARGA_MIN, recargaValida, deveRecarregar } from '../../src/shared/recarga'

describe('recarga automática periódica', () => {
  it('só as opções da tela (0 = desligada); o resto vira desligada', () => {
    expect(OPCOES_RECARGA_MIN).toEqual([0, 15, 30, 60, 120, 360, 720, 1440])
    for (const n of OPCOES_RECARGA_MIN) expect(recargaValida(n)).toBe(n)
    expect(recargaValida(7)).toBe(0)
    expect(recargaValida('60')).toBe(0)
    expect(recargaValida(undefined)).toBe(0)
  })
  it('recarrega quando passou o intervalo e a conta não está na tela; desligada nunca', () => {
    const min = 60_000
    expect(deveRecarregar({ agora: 30 * min, ultima: 0, minutos: 30, visivel: false })).toBe(true)
    expect(deveRecarregar({ agora: 29 * min, ultima: 0, minutos: 30, visivel: false })).toBe(false)
    expect(deveRecarregar({ agora: 99 * min, ultima: 0, minutos: 30, visivel: true })).toBe(false)
    expect(deveRecarregar({ agora: 99 * min, ultima: 0, minutos: 0, visivel: false })).toBe(false)
  })
})
