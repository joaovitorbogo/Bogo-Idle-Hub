import { describe, it, expect } from 'vitest'
import { EventEmitter } from 'node:events'
import { Manutencao } from '../../src/main/manutencao'

function montar(cfg: { recargaMinutos: number; impedirRepouso: boolean }, ligados = ['a', 'b']) {
  const gvm = Object.assign(new EventEmitter(), {
    ids: () => ligados, naTela: (id: string) => id === 'a', recarregados: [] as string[],
    recarregar(id: string) { this.recarregados.push(id) }
  })
  const bloqueios: number[] = []
  const blocker = { start: () => { bloqueios.push(1); return bloqueios.length }, stop: (id: number) => { bloqueios[id - 1] = 0 }, isStarted: (id: number) => bloqueios[id - 1] === 1 }
  const eventos: string[] = []
  let agora = 0
  const m = new Manutencao({ gvm, blocker, config: () => cfg, registrar: (e) => eventos.push(`${e.perfilId}:${e.texto}`), agora: () => agora })
  return { m, gvm, bloqueios, eventos, avancar: (min: number) => { agora += min * 60_000 } }
}

describe('Manutencao: recarga automática periódica', () => {
  it('recarrega a conta oculta depois do intervalo, nunca a que está na tela, e registra no histórico', () => {
    const t = montar({ recargaMinutos: 15, impedirRepouso: false })
    t.gvm.emit('criada', 'a'); t.gvm.emit('criada', 'b')
    t.avancar(14); t.m.verificar()
    expect(t.gvm.recarregados).toEqual([])
    t.avancar(1); t.m.verificar()
    expect(t.gvm.recarregados).toEqual(['b'])
    expect(t.eventos).toEqual(['b:Recarga automática (a cada 15 min)'])
    t.m.verificar() // conta de novo a partir da recarga
    expect(t.gvm.recarregados).toEqual(['b'])
  })
  it('desligada (0) não recarrega nada', () => {
    const t = montar({ recargaMinutos: 0, impedirRepouso: false })
    t.gvm.emit('criada', 'b'); t.avancar(10_000); t.m.verificar()
    expect(t.gvm.recarregados).toEqual([])
  })
})

describe('Manutencao: impedir repouso', () => {
  it('bloqueia com a opção ligada e alguma conta aberta; solta ao desligar ou sem contas', () => {
    const cfg = { recargaMinutos: 0, impedirRepouso: true }
    const t = montar(cfg)
    t.m.verificar()
    expect(t.bloqueios).toEqual([1])
    t.m.verificar()
    expect(t.bloqueios).toEqual([1]) // não empilha
    cfg.impedirRepouso = false; t.m.verificar()
    expect(t.bloqueios).toEqual([0])
  })
  it('sem nenhuma conta aberta não bloqueia', () => {
    const t = montar({ recargaMinutos: 0, impedirRepouso: true }, [])
    t.m.verificar()
    expect(t.bloqueios).toEqual([])
  })
})
