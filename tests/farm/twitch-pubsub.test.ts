import { describe, it, expect } from 'vitest'
import { TwitchPubSub, criarNonce } from '../../src/farm/twitch/pubsub'
import { RelogioFalso } from '../../src/shared/relogio'

class SockFalso { enviados: any[] = []; onopen: any = null; onmessage: any = null; onclose: any = null; onerror: any = null; fechado = false
  send(s: string) { this.enviados.push(JSON.parse(s)) } close() { this.fechado = true } }

function montar() {
  const r = new RelogioFalso(); const socks: SockFalso[] = []; const msgs: any[] = []
  const ps = new TwitchPubSub({ token: () => 'TOK', relogio: r, abrir: () => { const s = new SockFalso(); socks.push(s); return s as any }, aoMensagem: (m) => msgs.push(m) })
  return { r, socks, msgs, ps }
}

describe('TwitchPubSub', () => {
  it('PING + LISTEN com auth só em tópico de usuário', () => {
    const { socks, ps } = montar()
    ps.inscrever('community-points-user-v1.42'); ps.inscrever('video-playback-by-id.7'); ps.iniciar(); socks[0].onopen()
    const [ping, l1, l2] = socks[0].enviados
    expect(ping).toEqual({ type: 'PING' })
    expect(l1).toMatchObject({ type: 'LISTEN', data: { topics: ['community-points-user-v1.42'], auth_token: 'TOK' } })
    expect(l2.data).toEqual({ topics: ['video-playback-by-id.7'] })
  })
  it('entrega MESSAGE com canalId do claim e descarta duplicada', () => {
    const { socks, ps, msgs } = montar(); ps.iniciar(); socks[0].onopen()
    const m = { type: 'MESSAGE', data: { topic: 'community-points-user-v1.42', message: JSON.stringify({ type: 'claim-available', data: { timestamp: 'T1', claim: { id: 'C', channel_id: '7' } } }) } }
    socks[0].onmessage({ data: JSON.stringify(m) }); socks[0].onmessage({ data: JSON.stringify(m) })
    expect(msgs).toHaveLength(1); expect(msgs[0]).toMatchObject({ topico: 'community-points-user-v1', tipo: 'claim-available', canalId: '7' })
  })
  it('reconecta 30 s depois de cair e reinscreve', async () => {
    const { r, socks, ps } = montar(); ps.inscrever('raid.7'); ps.iniciar(); socks[0].onopen(); socks[0].onclose()
    await r.avancar(30000); expect(socks).toHaveLength(2); socks[1].onopen()
    expect(socks[1].enviados.some((e) => e.type === 'LISTEN' && e.data.topics[0] === 'raid.7')).toBe(true)
  })
  it('51 tópicos abrem 2 conexões', () => {
    const { socks, ps } = montar(); for (let i = 0; i < 51; i++) ps.inscrever('raid.' + i); ps.iniciar()
    expect(socks).toHaveLength(2)
  })
  it('nonce', () => { expect(criarNonce()).toMatch(/^[0-9a-zA-Z]{30}$/) })

  it('PING periódico e reconecta se o último PONG tiver 6+ min (TCPMv2: minutos inteiros > 5)', async () => {
    const { r, socks, ps } = montar(); ps.iniciar(); socks[0].onopen()
    await r.avancar(31000)
    expect(socks[0].enviados.filter((e) => e.type === 'PING').length).toBeGreaterThanOrEqual(3)
    for (let i = 0; i < 20; i++) { socks[0].onmessage({ data: '{"type":"PONG"}' }); await r.avancar(30000) }
    expect(socks).toHaveLength(1)
    await r.avancar(7 * 60000)
    await r.avancar(30000)
    expect(socks.length).toBeGreaterThanOrEqual(2)
  })
  it('RECONNECT do servidor reconecta após 30 s; onclose pedido por parar() não', async () => {
    const { r, socks, ps } = montar(); ps.iniciar(); socks[0].onopen()
    socks[0].onmessage({ data: '{"type":"RECONNECT"}' })
    await r.avancar(30000); expect(socks).toHaveLength(2)
    ps.parar(); socks[1].onclose?.(); await r.avancar(120000)
    expect(socks).toHaveLength(2); expect(socks[1].fechado).toBe(true)
  })
  it('RESPONSE com erro chama aoErro e sinaliza ERR_BADAUTH', () => {
    const r = new RelogioFalso(); const socks: SockFalso[] = []; const erros: any[] = []
    const ps = new TwitchPubSub({ token: () => 'T', relogio: r, abrir: () => { const s = new SockFalso(); socks.push(s); return s as any }, aoMensagem: () => {}, aoErro: (m, bad) => erros.push([m, bad]) })
    ps.iniciar(); socks[0].onopen()
    socks[0].onmessage({ data: '{"type":"RESPONSE","error":"ERR_BADAUTH"}' })
    socks[0].onmessage({ data: '{"type":"RESPONSE","error":""}' })
    expect(erros).toEqual([['ERR_BADAUTH', true]])
  })
  it('aoMensagem é atribuível e canalId cai no alvo do tópico sem data', () => {
    const { socks, ps } = montar(); const got: any[] = []; (ps as any).aoMensagem = (m: any) => got.push(m)
    ps.iniciar(); socks[0].onopen()
    socks[0].onmessage({ data: JSON.stringify({ type: 'MESSAGE', data: { topic: 'video-playback-by-id.9', message: JSON.stringify({ type: 'stream-down', server_time: 1700000000 }) } }) })
    expect(got[0]).toMatchObject({ canalId: '9', tipo: 'stream-down', topico: 'video-playback-by-id', alvo: '9' })
  })
})
