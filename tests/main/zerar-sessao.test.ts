import { describe, expect, it, vi } from 'vitest'
import { zerarSessoes } from '../../src/main/zerar-sessao'

const reset = { abrir: '#a', painel: '#p', botao: '#b' }
function deps(o: { estados?: Record<string, string>; resultado?: string; semView?: string[] } = {}) {
  const perfis = [
    { id: 'p1', gameId: 'pokeidle', ligado: true }, { id: 'p2', gameId: 'pokeidle', ligado: true },
    { id: 'p3', gameId: 'onepiece', ligado: true }, { id: 'p4', gameId: 'pokeidle', ligado: false }
  ]
  const executar = vi.fn(async () => o.resultado ?? 'ok')
  const zerar = vi.fn()
  const registrar = vi.fn()
  const d = {
    perfis: () => perfis as any[],
    catalogo: [{ id: 'pokeidle', sessao: { prefixo: 'x', reset } }, { id: 'onepiece', sessao: { prefixo: 'y' } }] as any[],
    estados: () => o.estados ?? { p1: 'conectada', p2: 'voltou_sozinha', p3: 'conectada' },
    executar: (perfilId: string) => (o.semView?.includes(perfilId) ? undefined : executar),
    zerarEstatisticas: zerar, registrar
  }
  return { d, executar, zerar, registrar }
}

describe('zerarSessoes', () => {
  it('sem lista: todas as contas ligadas de jogo com reset; só zera as estatísticas das que deram ok', async () => {
    const t = deps()
    expect(await zerarSessoes(t.d)).toEqual({ p1: 'ok', p2: 'ok' })
    expect(t.zerar.mock.calls.map((c) => c[0])).toEqual(['p1', 'p2'])
    expect(t.registrar).toHaveBeenCalledWith(expect.objectContaining({ tipo: 'info', texto: 'Sessão de hunt zerada (2 contas)' }))
  })
  it('conta desconectada ou sem página: pulada; resultado do jogo repassado', async () => {
    const t = deps({ estados: { p1: 'sem_conexao', p2: 'conectada' }, resultado: 'espera' })
    expect(await zerarSessoes(t.d, ['p1', 'p2'])).toEqual({ p1: 'pulada', p2: 'espera' })
    expect(t.zerar).not.toHaveBeenCalled()
    expect(t.registrar).not.toHaveBeenCalled()
    const t2 = deps({ semView: ['p1'] })
    expect(await zerarSessoes(t2.d, ['p1'])).toEqual({ p1: 'pulada' })
  })
  it('ignora id desconhecido, de jogo sem reset ou desligado; erro do script = pulada', async () => {
    const t = deps()
    expect(await zerarSessoes(t.d, ['p3', 'p4', 'xx'])).toEqual({})
    t.executar.mockRejectedValueOnce(new Error('página recarregando'))
    expect(await zerarSessoes(t.d, ['p1'])).toEqual({ p1: 'pulada' })
  })
  it('script que nunca responde (conta recarregou): pulada depois do limite de tempo', async () => {
    vi.useFakeTimers()
    try {
      const t = deps()
      t.executar.mockImplementationOnce(() => new Promise<string>(() => {}))
      const p = zerarSessoes(t.d, ['p1'])
      await vi.advanceTimersByTimeAsync(5001)
      expect(await p).toEqual({ p1: 'pulada' })
      expect(t.zerar).not.toHaveBeenCalled()
    } finally { vi.useRealTimers() }
  })
})
