// tests/farm/kick-socket.test.ts
import { describe, it, expect, vi } from 'vitest'
import { KickSocket } from '../../src/farm/kick/kick-socket'
import { RelogioFalso } from '../../src/shared/relogio'

class SockFalso { enviados: any[] = []; onopen: any; onmessage: any; onclose: any; onerror: any; send(s: string) { this.enviados.push(JSON.parse(s)) } close() {} }

describe('KickSocket', () => {
  it('handshake, ping e user_event periódico', async () => {
    const r = new RelogioFalso(); const socks: SockFalso[] = []
    const k = new KickSocket({ token: 'T', channelId: 5, livestreamId: 9, relogio: r, abrir: (u) => { expect(u).toBe('wss://websockets.kick.com/viewer/v1/connect?token=T'); const s = new SockFalso(); socks.push(s); return s as any }, aoDesistir: () => {} })
    k.conectar(); socks[0].onopen()
    expect(socks[0].enviados.slice(0, 2)).toEqual([{ type: 'channel_handshake', data: { message: { channelId: 5 } } }, { type: 'ping' }])
    await r.avancar(13000)
    expect(socks[0].enviados).toContainEqual({ type: 'user_event', data: { message: { name: 'tracking.user.watch.livestream', channel_id: 5, livestream_id: 9 } } })
    socks[0].onmessage({ data: 'ping' }); expect(socks[0].enviados.at(-1)).toEqual({ type: 'pong' })
    k.parar()
  })
  it('desiste depois de 5 reconexões', async () => {
    const r = new RelogioFalso(); const socks: SockFalso[] = []; const desistiu = vi.fn()
    const k = new KickSocket({ token: 'T', channelId: 5, livestreamId: 9, relogio: r, abrir: () => { const s = new SockFalso(); socks.push(s); return s as any }, aoDesistir: desistiu })
    k.conectar()
    for (let i = 0; i < 6; i++) { socks.at(-1)!.onclose(); await r.avancar(120000) }
    expect(desistiu).toHaveBeenCalledOnce()
  })
})

describe('KickSocket — paridade com o miner', () => {
  const novo = (r: RelogioFalso) => {
    const socks: SockFalso[] = []
    const k = new KickSocket({ token: 'T', channelId: 5, livestreamId: 9, relogio: r, abrir: () => { const s = new SockFalso(); socks.push(s); return s as any }, aoDesistir: () => {} })
    return { k, socks }
  }
  it('handshake + ping de novo a cada 25–35 s', async () => {
    const r = new RelogioFalso(); const { k, socks } = novo(r)
    k.conectar(); socks[0].onopen()
    await r.avancar(35_000)
    expect(socks[0].enviados.filter((m) => m.type === 'channel_handshake')).toHaveLength(2)
    expect(socks[0].enviados.filter((m) => m.type === 'ping')).toHaveLength(2)
    k.parar()
  })
  it('ping em JSON também recebe pong; outras mensagens são ignoradas', () => {
    const r = new RelogioFalso(); const { k, socks } = novo(r)
    k.conectar(); socks[0].onopen()
    socks[0].onmessage({ data: JSON.stringify({ type: 'ping' }) }); expect(socks[0].enviados.at(-1)).toEqual({ type: 'pong' })
    const n = socks[0].enviados.length
    socks[0].onmessage({ data: 'lixo' }); socks[0].onmessage({ data: JSON.stringify({ type: 'user_event' }) })
    expect(socks[0].enviados).toHaveLength(n)
    k.parar()
  })
  it('espera 5 s, 10 s… e conexão aberta zera as tentativas', async () => {
    const r = new RelogioFalso(); const { k, socks } = novo(r)
    k.conectar(); socks[0].onopen(); socks[0].onclose()
    await r.avancar(4_999); expect(socks).toHaveLength(1)
    await r.avancar(1); expect(socks).toHaveLength(2)
    socks[1].onclose(); await r.avancar(9_999); expect(socks).toHaveLength(2)
    await r.avancar(1); expect(socks).toHaveLength(3)
    socks[2].onopen(); socks[2].onclose()
    await r.avancar(5_000); expect(socks).toHaveLength(4)
    k.parar()
  })
  it('erro e fechamento do mesmo socket contam uma queda só', async () => {
    const r = new RelogioFalso(); const { k, socks } = novo(r)
    k.conectar(); socks[0].onerror({}); socks[0].onclose()
    await r.avancar(5_000); expect(socks).toHaveLength(2); socks[1].onopen()
    await r.avancar(120_000); expect(socks).toHaveLength(2)
    k.parar()
  })
  it('parar() cancela os timers, fecha o socket e não reconecta', async () => {
    const r = new RelogioFalso(); const { k, socks } = novo(r)
    const fechar = vi.spyOn(SockFalso.prototype, 'close')
    k.conectar(); socks[0].onopen(); k.parar()
    expect(fechar).toHaveBeenCalled()
    const n = socks[0].enviados.length
    socks[0].onclose?.()
    await r.avancar(600_000)
    expect(socks[0].enviados).toHaveLength(n); expect(socks).toHaveLength(1)
    fechar.mockRestore()
  })
  it('falha ao abrir conta como queda; falha no send derruba e reconecta', async () => {
    const r = new RelogioFalso(); let n = 0; const socks: SockFalso[] = []
    const k = new KickSocket({ token: 'T', channelId: 5, livestreamId: 9, relogio: r, aoDesistir: () => {}, abrir: () => {
      if (n++ === 0) throw new Error('falhou')
      const s = new SockFalso(); socks.push(s); return s as any
    } })
    k.conectar(); await r.avancar(5_000); expect(socks).toHaveLength(1)
    socks[0].send = () => { throw new Error('fechado') }
    socks[0].onopen()
    await r.avancar(5_000); expect(socks).toHaveLength(2)
    k.parar()
  })
})

describe('KickSocket — timeout de abertura', () => {
  it('socket que nunca abre nem fecha é derrubado e reconecta', async () => {
    const r = new RelogioFalso(); const socks: (SockFalso & { fechado?: boolean })[] = []
    const k = new KickSocket({ token: 'T', channelId: 5, livestreamId: 9, relogio: r, abrir: () => { const s: any = new SockFalso(); s.close = () => { s.fechado = true }; socks.push(s); return s }, aoDesistir: () => {} })
    k.conectar()
    await r.avancar(20_000)
    expect(socks[0].fechado).toBe(true)
    await r.avancar(5_000)
    expect(socks).toHaveLength(2)
    k.parar()
  })
  it('abrir a tempo cancela o timeout', async () => {
    const r = new RelogioFalso(); const socks: any[] = []
    const k = new KickSocket({ token: 'T', channelId: 5, livestreamId: 9, relogio: r, abrir: () => { const s = new SockFalso(); socks.push(s); return s as any }, aoDesistir: () => {} })
    k.conectar(); socks[0].onopen()
    await r.avancar(21_000)
    expect(socks).toHaveLength(1)
    k.parar()
  })
})
