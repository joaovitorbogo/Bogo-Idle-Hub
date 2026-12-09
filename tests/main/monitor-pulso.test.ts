import { describe, it, expect, vi } from 'vitest'
import { MonitorPulso } from '../../src/main/modulos/monitor-pulso'
import { LIMITE_PULSO_MS } from '../../src/shared/pulso'

const MIN = 60_000

function montar() {
  let t = 0
  const pulsos: Record<string, unknown> = {}
  const ids = ['a', 'b']
  const comAuto = new Set(['a', 'b'])
  const recarregar = vi.fn()
  const registrar = vi.fn()
  const m = new MonitorPulso({
    ids: () => ids, comAutomacao: (id) => comAuto.has(id), pulso: (id) => pulsos[id], recarregar, registrar, agora: () => t
  })
  return { m, pulsos, ids, comAuto, recarregar, registrar, avancar: (ms: number) => { t += ms }, agora: () => t }
}

describe('MonitorPulso', () => {
  it('automação parada: recarrega a conta e, se não voltar, pede atenção uma vez', () => {
    const c = montar()
    c.pulsos.a = { em: 0, ativo: true, semJogoDesde: 0 }
    c.pulsos.b = { em: 0, ativo: true, semJogoDesde: 0 }
    c.m.tick() // começa a vigiar
    c.avancar(LIMITE_PULSO_MS + MIN)
    c.pulsos.b = { em: c.agora(), ativo: true, semJogoDesde: 0 } // b está viva
    c.m.tick()
    expect(c.recarregar).toHaveBeenCalledTimes(1)
    expect(c.recarregar).toHaveBeenCalledWith('a')
    expect(c.registrar).toHaveBeenCalledWith(expect.objectContaining({ tipo: 'recarregou', perfilId: 'a', texto: expect.stringContaining('parou') }))
    c.avancar(LIMITE_PULSO_MS + MIN)
    c.pulsos.b = { em: c.agora(), ativo: true, semJogoDesde: 0 }
    c.m.tick()
    expect(c.registrar).toHaveBeenLastCalledWith(expect.objectContaining({ tipo: 'precisa_atencao', perfilId: 'a' }))
    c.avancar(LIMITE_PULSO_MS + MIN)
    c.pulsos.b = { em: c.agora(), ativo: true, semJogoDesde: 0 }
    c.m.tick()
    expect(c.registrar).toHaveBeenCalledTimes(2)
    expect(c.recarregar).toHaveBeenCalledTimes(1)
  })
  it('sem o servidor do jogo: o texto diz isso', () => {
    const c = montar()
    c.comAuto.delete('b')
    c.m.tick()
    c.avancar(LIMITE_PULSO_MS + 2 * MIN)
    c.pulsos.a = { em: c.agora(), ativo: true, semJogoDesde: MIN / 2 }
    c.m.tick()
    expect(c.registrar).toHaveBeenCalledWith(expect.objectContaining({ tipo: 'recarregou', texto: expect.stringContaining('servidor do jogo') }))
  })
  it('conta sem a automação (ou fechada) sai da vigia e recomeça do zero quando volta', () => {
    const c = montar()
    c.pulsos.a = { em: 0, ativo: true, semJogoDesde: 0 }
    c.comAuto.delete('b')
    c.m.tick()
    c.comAuto.delete('a')
    c.avancar(LIMITE_PULSO_MS + MIN)
    c.m.tick()
    c.comAuto.add('a') // voltou: a espera recomeça agora
    c.m.tick()
    c.avancar(MIN)
    c.m.tick()
    expect(c.recarregar).not.toHaveBeenCalled()
  })
})
