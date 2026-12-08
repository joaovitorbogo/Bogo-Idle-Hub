// tests/main/farm-host.test.ts
import { describe, it, expect, vi } from 'vitest'
vi.mock('electron', () => ({ utilityProcess: {} }))
import { EventEmitter } from 'node:events'
import { FarmHost } from '../../src/main/farm/farm-host'
import { RelogioFalso } from '../../src/shared/relogio'

class Falso extends EventEmitter { enviados: any[] = []; postMessage(m: any) { this.enviados.push(m) } kill() { this.emit('exit', 0) } }

describe('FarmHost', () => {
  it('reinicia após queda e reenvia a última config', async () => {
    const r = new RelogioFalso(); const procs: Falso[] = []
    const host = new FarmHost('x', { fork: () => { const p = new Falso(); procs.push(p); return p as any }, relogio: r })
    host.iniciar(); procs[0].emit('message', { t: 'pronto' })
    host.enviar({ t: 'config', contas: [] })
    procs[0].emit('exit', 1)
    await r.avancar(1000)
    expect(procs).toHaveLength(2)
    procs[1].emit('message', { t: 'pronto' })
    expect(procs[1].enviados).toContainEqual({ t: 'config', contas: [] })
  })
  it('parar() não reinicia', async () => {
    const r = new RelogioFalso(); const procs: Falso[] = []
    const host = new FarmHost('x', { fork: () => { const p = new Falso(); procs.push(p); return p as any }, relogio: r })
    host.iniciar(); host.parar(); await r.avancar(600000)
    expect(procs).toHaveLength(1)
  })
  it('repassa mensagens do farm', () => {
    const p = new Falso(); const host = new FarmHost('x', { fork: () => p as any })
    const cb = vi.fn(); host.on('mensagem', cb); host.iniciar()
    p.emit('message', { t: 'evento', evento: { ts: 1, tipo: 'info', texto: 'oi' } })
    expect(cb).toHaveBeenCalledWith({ t: 'evento', evento: { ts: 1, tipo: 'info', texto: 'oi' } })
  })
  it('enfileira mensagens não-config durante o reinício e entrega após pronto', async () => {
    const r = new RelogioFalso(); const procs: Falso[] = []
    const host = new FarmHost('x', { fork: () => { const p = new Falso(); procs.push(p); return p as any }, relogio: r })
    host.iniciar(); procs[0].emit('message', { t: 'pronto' })
    procs[0].emit('exit', 1)
    host.enviar({ t: 'twitch:login', contaId: 'a' } as any)
    await r.avancar(1000)
    expect(procs[1].enviados).toHaveLength(0)
    procs[1].emit('message', { t: 'pronto' })
    expect(procs[1].enviados).toContainEqual({ t: 'twitch:login', contaId: 'a' })
  })
  it('mantém só a última config durante o reinício, entregue uma vez', async () => {
    const r = new RelogioFalso(); const procs: Falso[] = []
    const host = new FarmHost('x', { fork: () => { const p = new Falso(); procs.push(p); return p as any }, relogio: r })
    host.iniciar(); procs[0].emit('message', { t: 'pronto' })
    procs[0].emit('exit', 1)
    host.enviar({ t: 'config', contas: [{ id: '1' }] } as any)
    host.enviar({ t: 'config', contas: [{ id: '2' }] } as any)
    await r.avancar(1000)
    procs[1].emit('message', { t: 'pronto' })
    const cfgs = procs[1].enviados.filter((m) => m.t === 'config')
    expect(cfgs).toEqual([{ t: 'config', contas: [{ id: '2' }] }])
  })
  it('pausa sobrevive ao reinício do farm e retomar limpa', async () => {
    const r = new RelogioFalso(); const procs: Falso[] = []
    const host = new FarmHost('x', { fork: () => { const p = new Falso(); procs.push(p); return p as any }, relogio: r })
    host.iniciar(); procs[0].emit('message', { t: 'pronto' })
    host.enviar({ t: 'pausar', pausado: true })
    expect(procs[0].enviados).toContainEqual({ t: 'pausar', pausado: true })
    procs[0].emit('exit', 1)
    await r.avancar(1000)
    procs[1].emit('message', { t: 'pronto' })
    expect(procs[1].enviados).toContainEqual({ t: 'pausar', pausado: true })
    host.enviar({ t: 'pausar', pausado: false })
    host.parar(); host.iniciar(); procs[2].emit('message', { t: 'pronto' })
    expect(procs[2].enviados).not.toContainEqual({ t: 'pausar', pausado: true })
  })
  it('reinício pausado: o pausar vai antes da config (as contas não sobem à toa)', () => {
    const r = new RelogioFalso(); const procs: Falso[] = []
    const host = new FarmHost('x', { fork: () => { const p = new Falso(); procs.push(p); return p as any }, relogio: r })
    host.iniciar()
    host.enviar({ t: 'config', contas: [] })
    host.enviar({ t: 'pausar', pausado: true })
    procs[0].emit('message', { t: 'pronto' })
    const tipos = procs[0].enviados.map((m: any) => m.t)
    expect(tipos.indexOf('pausar')).toBeGreaterThanOrEqual(0)
    expect(tipos.indexOf('pausar')).toBeLessThan(tipos.indexOf('config'))
  })
})
