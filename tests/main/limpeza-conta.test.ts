import { describe, it, expect, vi } from 'vitest'
import { limparConta, type AlvosLimpeza } from '../../src/main/limpeza-conta'
import type { StreamAccount } from '../../src/shared/types'

const conta = (plataforma: 'twitch' | 'kick'): StreamAccount =>
  ({ id: 'c1', plataforma, usuario: 'u', partition: `persist:${plataforma}-c1`, canais: [], regras: [] }) as unknown as StreamAccount

function alvos() {
  const a = {
    apagarSegredo: vi.fn(), fecharAtivacao: vi.fn(), cancelarLogin: vi.fn(), cancelarAprender: vi.fn(),
    fecharPaginaTwitch: vi.fn(), descartarKick: vi.fn(), limparSessao: vi.fn(), esquecerEstado: vi.fn()
  }
  return { a, d: a as unknown as AlvosLimpeza }
}

describe('limparConta', () => {
  it('Twitch: apaga token e molde, fecha tudo e limpa a sessão', () => {
    const { a, d } = alvos()
    limparConta(conta('twitch'), d)
    expect(a.apagarSegredo).toHaveBeenCalledWith('twitch:c1')
    expect(a.apagarSegredo).toHaveBeenCalledWith('molde:c1')
    expect(a.fecharAtivacao).toHaveBeenCalledWith('c1')
    expect(a.cancelarLogin).toHaveBeenCalledWith('c1')
    expect(a.cancelarAprender).toHaveBeenCalledWith('c1')
    expect(a.fecharPaginaTwitch).toHaveBeenCalledWith('c1')
    expect(a.limparSessao).toHaveBeenCalledWith('persist:twitch-c1')
    expect(a.esquecerEstado).toHaveBeenCalledWith('c1')
    expect(a.descartarKick).not.toHaveBeenCalled()
  })
  it('Kick: descarta pela ponte, apaga o molde e o equivalente do cofre', () => {
    const { a, d } = alvos()
    limparConta(conta('kick'), d)
    expect(a.descartarKick).toHaveBeenCalled()
    expect(a.apagarSegredo).toHaveBeenCalledWith('molde:c1')
    expect(a.apagarSegredo).toHaveBeenCalledWith('kick:c1')
    expect(a.cancelarAprender).toHaveBeenCalledWith('c1')
    expect(a.esquecerEstado).toHaveBeenCalledWith('c1')
  })
  it('uma etapa que falha não impede as outras', () => {
    const { a, d } = alvos()
    a.fecharAtivacao.mockImplementation(() => { throw new Error('x') })
    limparConta(conta('twitch'), d)
    expect(a.apagarSegredo).toHaveBeenCalledWith('molde:c1')
    expect(a.limparSessao).toHaveBeenCalled()
  })
  it('partition fora do padrão da conta não é limpa', () => {
    const { a, d } = alvos()
    limparConta({ ...conta('twitch'), partition: 'persist:game-x' }, d)
    expect(a.limparSessao).not.toHaveBeenCalled()
  })
})
