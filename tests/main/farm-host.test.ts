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
})
