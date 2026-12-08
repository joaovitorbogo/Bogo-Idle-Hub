// tests/farm/kick-api.test.ts
import { describe, it, expect } from 'vitest'
import { KickApi, ErroCloudflare } from '../../src/farm/kick/kick-api'
import { ErroAuth } from '../../src/farm/kick/kick-api'

const ponte = (rotas: Record<string, { status: number; corpo: any }>) => async (r: any) => {
  const rota = rotas[r.url]; if (!rota) return { ok: false, status: 404, corpo: '' }
  return { ok: rota.status < 400, status: rota.status, corpo: JSON.stringify(rota.corpo) }
}

describe('KickApi', () => {
  it('canal aceita data envolvido ou direto', async () => {
    const a = new KickApi(ponte({ 'https://kick.com/api/v2/channels/x': { status: 200, corpo: { data: { id: 10, user: { id: 20 } } } } }))
    expect(await a.canal('x')).toEqual({ id: 10, userId: 20 })
  })
  it('livestream cai no fallback do canal', async () => {
    const a = new KickApi(ponte({
      'https://kick.com/api/v2/channels/x/livestream': { status: 403, corpo: {} },
      'https://kick.com/api/v2/channels/x': { status: 200, corpo: { id: 10, user_id: 20, livestream: { id: 99 } } }
    }))
    expect(await a.livestreamId('x')).toBe(99)
  })
  it('offline = null', async () => {
    const a = new KickApi(ponte({ 'https://kick.com/api/v2/channels/x/livestream': { status: 200, corpo: { data: null } }, 'https://kick.com/api/v2/channels/x': { status: 200, corpo: { id: 1, livestream: null } } }))
    expect(await a.livestreamId('x')).toBeNull()
  })
  it('wsToken nos 4 formatos', async () => {
    for (const corpo of [{ data: { token: 'A' } }, { data: { websocket_token: 'A' } }, { token: 'A' }, { websocket_token: 'A' }]) {
      const a = new KickApi(ponte({ 'https://websockets.kick.com/viewer/v1/token': { status: 200, corpo } }))
      expect(await a.wsToken('x', 1, 2)).toBe('A')
    }
  })
  it('saldo e 403 = ErroCloudflare', async () => {
    expect(await new KickApi(ponte({ 'https://kick.com/api/v2/channels/x/points': { status: 200, corpo: { data: { points: 321 } } } })).saldo('x')).toBe(321)
    await expect(new KickApi(ponte({ 'https://kick.com/api/v2/channels/x': { status: 403, corpo: {} } })).canal('x')).rejects.toBeInstanceOf(ErroCloudflare)
  })
})

describe('KickApi — paridade com o miner', () => {
  const gravar = (rotas: Record<string, { status: number; corpo: any }>) => {
    const pedidos: any[] = []
    const p = ponte(rotas)
    return { pedidos, ponte: async (r: any) => { pedidos.push(r); return p(r) } }
  }
  it('inicia a sessão uma vez (GET kick.com) antes da primeira chamada', async () => {
    const g = gravar({ 'https://kick.com/api/v2/channels/x': { status: 200, corpo: { id: 1 } } })
    const a = new KickApi(g.ponte)
    await a.canal('x'); await a.canal('x')
    expect(g.pedidos.map((p) => p.url)).toEqual(['https://kick.com', 'https://kick.com/api/v2/channels/x', 'https://kick.com/api/v2/channels/x'])
  })
  it('headers do KickPoints no canal/wsToken e do KickUtility no livestream', async () => {
    const g = gravar({
      'https://kick.com/api/v2/channels/x': { status: 200, corpo: { id: 10, user_id: 20 } },
      'https://kick.com/api/v2/channels/x/livestream': { status: 200, corpo: { data: { id: 7 } } },
      'https://websockets.kick.com/viewer/v1/token': { status: 200, corpo: { data: { token: 'W' } } }
    })
    const a = new KickApi(g.ponte)
    await a.canal('x'); await a.livestreamId('x'); await a.wsToken('x', 10, 20)
    const [, canal, live, tok] = g.pedidos
    expect(canal.headers).toMatchObject({ Accept: 'application/json, text/plain, */*', 'X-Client-Token': 'e1393935a959b4020a4491574f6490129f678acdaa92760471263db43487f823', 'X-Requested-With': 'XMLHttpRequest', Referer: 'https://kick.com/x/', Origin: 'https://kick.com' })
    expect(live.headers['X-Client-Token']).toBeUndefined()
    expect(live.headers).toMatchObject({ Referer: 'https://kick.com/x/', Origin: 'https://kick.com' })
    expect(tok.headers).toMatchObject({ 'X-Chatroom': '10', 'X-User-Id': '20', 'Content-Type': 'application/json', 'X-Client-Token': expect.any(String) })
    expect(tok.method).toBe('GET')
  })
  it('canal: 403 reinicia a sessão e tenta de novo; user_id ausente = id do canal', async () => {
    let n = 0
    const a = new KickApi(async (r: any) => {
      if (r.url === 'https://kick.com/api/v2/channels/x') return ++n === 1 ? { ok: false, status: 403, corpo: '' } : { ok: true, status: 200, corpo: JSON.stringify({ id: 10 }) }
      return { ok: true, status: 200, corpo: '<html>' }
    })
    expect(await a.canal('x')).toEqual({ id: 10, userId: 10 })
    expect(n).toBe(2)
  })
  it('canal com estrutura inesperada = null', async () => {
    const a = new KickApi(ponte({ 'https://kick.com/api/v2/channels/x': { status: 200, corpo: { foo: 1 } } }))
    expect(await a.canal('x')).toBeNull()
  })
  it('401 = ErroAuth', async () => {
    await expect(new KickApi(ponte({ 'https://kick.com/api/v2/channels/x/points': { status: 401, corpo: {} } })).saldo('x')).rejects.toBeInstanceOf(ErroAuth)
  })
  it('livestream: fallback também em data.livestream.id; canal 403 no fallback = ErroCloudflare', async () => {
    expect(await new KickApi(ponte({ 'https://kick.com/api/v2/channels/x': { status: 200, corpo: { data: { livestream: { id: 5 } } } } })).livestreamId('x')).toBe(5)
    await expect(new KickApi(ponte({ 'https://kick.com/api/v2/channels/x': { status: 403, corpo: {} } })).livestreamId('x')).rejects.toBeInstanceOf(ErroCloudflare)
  })
  it('saldo: points direto, 404 → user.points do canal, sem campo = 0, erro = null', async () => {
    expect(await new KickApi(ponte({ 'https://kick.com/api/v2/channels/x/points': { status: 200, corpo: { points: 7 } } })).saldo('x')).toBe(7)
    expect(await new KickApi(ponte({ 'https://kick.com/api/v2/channels/x': { status: 200, corpo: { data: { user: { points: 55 } } } } })).saldo('x')).toBe(55)
    expect(await new KickApi(ponte({ 'https://kick.com/api/v2/channels/x/points': { status: 200, corpo: {} } })).saldo('x')).toBe(0)
    expect(await new KickApi(ponte({ 'https://kick.com/api/v2/channels/x/points': { status: 500, corpo: {} } })).saldo('x')).toBeNull()
    await expect(new KickApi(ponte({ 'https://kick.com/api/v2/channels/x/points': { status: 403, corpo: {} } })).saldo('x')).rejects.toBeInstanceOf(ErroCloudflare)
  })
  it('wsToken: não-200 = null', async () => {
    expect(await new KickApi(ponte({})).wsToken('x', 1, 2)).toBeNull()
  })
  it('recompensas: mapeia com padrão permissivo', async () => {
    const a = new KickApi(ponte({ 'https://kick.com/api/v2/channels/x/rewards': { status: 200, corpo: { data: [
      { id: 'r1', title: 'Pokébola', cost: 500, is_enabled: true, is_paused: false, is_user_input_required: false },
      { id: 2, title: 'Outra', cost: 100 },
      { id: 'r3', title: 'Pausada', cost: 1, is_enabled: false, is_paused: true, is_user_input_required: true }
    ] } } }))
    const r = await a.recompensas('x')
    expect(r[0]).toEqual({ id: 'r1', titulo: 'Pokébola', custo: 500, ativa: true, pausada: false, emEstoque: true, pedeTexto: false })
    expect(r[1]).toMatchObject({ id: '2', ativa: true, pausada: false, pedeTexto: false })
    expect(r[2]).toMatchObject({ ativa: false, pausada: true, pedeTexto: true })
    expect(await new KickApi(ponte({ 'https://kick.com/api/v2/channels/x/rewards': { status: 200, corpo: [{ id: 'z', title: 't', cost: 3 }] } })).recompensas('x')).toHaveLength(1)
    expect(await new KickApi(ponte({})).recompensas('x')).toEqual([])
  })
})
