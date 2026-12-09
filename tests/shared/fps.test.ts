import { describe, it, expect } from 'vitest'
import { FPS_PADRAO, OPCOES_FPS, fpsMaximoValido } from '../../src/shared/fps'

describe('fpsMaximoValido (Máximo de FPS do jogo)', () => {
  it('aceita só as opções da tela; o resto vira o padrão', () => {
    expect(OPCOES_FPS).toEqual([5, 10, 15, 30, 60])
    expect(FPS_PADRAO).toBe(15)
    for (const n of OPCOES_FPS) expect(fpsMaximoValido(n)).toBe(n)
    expect(fpsMaximoValido(undefined)).toBe(15)
    expect(fpsMaximoValido(0)).toBe(15)
    expect(fpsMaximoValido(144)).toBe(15)
    expect(fpsMaximoValido('30')).toBe(15)
    expect(fpsMaximoValido(Number.NaN)).toBe(15)
  })
})
