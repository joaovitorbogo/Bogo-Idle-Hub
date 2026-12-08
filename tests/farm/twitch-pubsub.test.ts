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

  const msg = (topic: string, message: any) => ({ data: JSON.stringify({ type: 'MESSAGE', data: { topic, message: JSON.stringify(message) } }) })

  it('parar() com espera de reconexão pendente: nenhum socket novo depois', async () => {
    const { r, socks, ps } = montar(); ps.iniciar(); socks[0].onopen(); socks[0].onclose()
    ps.parar(); await r.avancar(120000)
    expect(socks).toHaveLength(1)
  })
  it('RECONNECT + onclose juntos geram um único socket novo', async () => {
    const { r, socks, ps } = montar(); ps.iniciar(); socks[0].onopen()
    socks[0].onmessage({ data: '{"type":"RECONNECT"}' }); socks[0].onclose()
    await r.avancar(60000); expect(socks).toHaveLength(2)
  })
  it('mais de 50 tópicos: reconexão reinscreve todos', async () => {
    const { r, socks, ps } = montar(); for (let i = 0; i < 51; i++) ps.inscrever('raid.' + i)
    ps.iniciar(); socks[0].onopen(); socks[1].onopen()
    socks[0].onclose(); socks[1].onclose(); await r.avancar(30000)
    expect(socks).toHaveLength(4); socks[2].onopen(); socks[3].onopen()
    const ls = (s: SockFalso) => s.enviados.filter((e) => e.type === 'LISTEN').map((e) => e.data.topics[0])
    expect(ls(socks[2])).toHaveLength(50); expect(ls(socks[3])).toEqual(['raid.50'])
  })
  it('mesmo id com timestamp diferente é entregue', () => {
    const { socks, ps, msgs } = montar(); ps.iniciar(); socks[0].onopen()
    const mk = (t: string) => msg('community-points-user-v1.42', { type: 'claim-available', data: { timestamp: t, claim: { id: 'C', channel_id: '7' } } })
    socks[0].onmessage(mk('T1')); socks[0].onmessage(mk('T2'))
    expect(msgs).toHaveLength(2)
  })
  it('parar() e iniciar(): reabre com os tópicos, volta a pingar e a reconectar', async () => {
    const { r, socks, ps } = montar(); ps.inscrever('raid.7'); ps.iniciar(); socks[0].onopen()
    ps.parar(); await r.avancar(60000); expect(socks).toHaveLength(1)
    ps.iniciar(); expect(socks).toHaveLength(2); socks[1].onopen()
    expect(socks[1].enviados.some((e) => e.type === 'LISTEN' && e.data.topics[0] === 'raid.7')).toBe(true)
    const antes = socks[1].enviados.filter((e) => e.type === 'PING').length
    for (let i = 0; i < 4; i++) { socks[1].onmessage({ data: '{"type":"PONG"}' }); await r.avancar(30000) }
    expect(socks[1].enviados.filter((e) => e.type === 'PING').length).toBeGreaterThan(antes + 1)
    socks[1].onclose(); await r.avancar(30000); expect(socks).toHaveLength(3)
  })
  it('espera de reconexão de antes do parar() não age depois do iniciar()', async () => {
    const { r, socks, ps } = montar(); ps.iniciar(); socks[0].onopen(); socks[0].onclose()
    await r.avancar(10000); ps.parar(); ps.iniciar(); expect(socks).toHaveLength(2)
    await r.avancar(60000); expect(socks).toHaveLength(2)
  })
  it('abrir que lança: avisa via aoErro e tenta de novo em 30 s', async () => {
    const r = new RelogioFalso(); const socks: SockFalso[] = []; const erros: any[] = []; let falhar = false
    const ps = new TwitchPubSub({ token: () => 'T', relogio: r, aoMensagem: () => {}, aoErro: (m, b) => erros.push([m, b]),
      abrir: () => { if (falhar) throw new Error('sem ws'); const s = new SockFalso(); socks.push(s); return s as any } })
    ps.iniciar(); socks[0].onopen(); falhar = true; socks[0].onclose()
    await r.avancar(30000); expect(erros).toHaveLength(1); expect(erros[0][1]).toBe(false)
    falhar = false; await r.avancar(30000); expect(socks).toHaveLength(2)
  })
  it('tópico inscrito duas vezes antes de abrir gera um LISTEN só', () => {
    const { socks, ps } = montar(); ps.inscrever('raid.7'); ps.inscrever('raid.7'); ps.iniciar(); socks[0].onopen()
    expect(socks[0].enviados.filter((e) => e.type === 'LISTEN')).toHaveLength(1)
  })
  it('socket antigo para de entregar assim que a reconexão é agendada', async () => {
    const { r, socks, ps, msgs } = montar(); ps.iniciar(); socks[0].onopen()
    socks[0].onclose()
    socks[0].onmessage?.(msg('video-playback-by-id.9', { type: 'stream-down', server_time: 1 }))
    expect(msgs).toHaveLength(0); await r.avancar(30000)
  })
  it('prediction/claim/balance sem channel_id caem no alvo do tópico', () => {
    const { socks, ps, msgs } = montar(); ps.iniciar(); socks[0].onopen()
    socks[0].onmessage(msg('predictions-user-v1.5', { type: 'event-created', data: { timestamp: 'A', prediction: { id: 'x' } } }))
    socks[0].onmessage(msg('community-points-user-v1.5', { type: 'points-earned', data: { timestamp: 'B', balance: { balance: 1 } } }))
    expect(msgs.map((m) => m.canalId)).toEqual(['5', '5'])
  })
})
