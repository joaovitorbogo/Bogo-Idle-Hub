import { describe, it, expect } from 'vitest'
import { TwitchGql, ErroAuth, ErroRateLimit } from '../../src/farm/twitch/gql'
import { OPS, CLIENT_ID_TV, UA_CHROME_WIN } from '../../src/farm/twitch/constants'

function httpFalso(respostas: Record<string, (r: any) => { status: number; text: string }>) {
  const chamadas: any[] = []
  return { chamadas, request: async (r: any) => { chamadas.push(r); const k = Object.keys(respostas).find((u) => r.url.startsWith(u))!; return { headers: {}, ...respostas[k](r) } } }
}

describe('TwitchGql', () => {
  it('monta headers e corpo do persisted query', async () => {
    const http = httpFalso({
      'https://www.twitch.tv': () => ({ status: 200, text: 'window.__twilightBuildID="11111111-2222-3333-4444-555555555555";' }),
      'https://gql.twitch.tv/gql': () => ({ status: 200, text: '{"data":{"user":{"id":"42"}}}' })
    })
    const g = new TwitchGql(http as any, { token: 'TOK', deviceId: 'DEV' }, { clientSessionId: 'SESS' })
    const r = await g.op('GetIDFromLogin', { login: 'fulano' })
    expect(r).toEqual({ data: { user: { id: '42' } } })
    const c = http.chamadas.find((x) => x.url.includes('gql'))
    expect(c.headers).toMatchObject({ Authorization: 'OAuth TOK', 'Client-Id': CLIENT_ID_TV, 'Client-Session-Id': 'SESS', 'Client-Version': '11111111-2222-3333-4444-555555555555', 'X-Device-Id': 'DEV', 'Content-Type': 'application/json', 'User-Agent': UA_CHROME_WIN })
    expect(JSON.parse(c.body)).toEqual({ operationName: 'GetIDFromLogin', variables: { login: 'fulano' }, extensions: { persistedQuery: { version: 1, sha256Hash: OPS.GetIDFromLogin.sha256Hash } } })
  })
  it('401 vira ErroAuth', async () => {
    const http = httpFalso({ 'https://www.twitch.tv': () => ({ status: 500, text: '' }), 'https://gql.twitch.tv/gql': () => ({ status: 401, text: '{}' }) })
    await expect(new TwitchGql(http as any, { token: 'x', deviceId: 'y' }).op('GetIDFromLogin', { login: 'a' })).rejects.toBeInstanceOf(ErroAuth)
  })
  it('429 vira ErroRateLimit', async () => {
    const http = httpFalso({ 'https://www.twitch.tv': () => ({ status: 500, text: '' }), 'https://gql.twitch.tv/gql': () => ({ status: 429, text: '{}' }) })
    await expect(new TwitchGql(http as any, { token: 'x', deviceId: 'y' }).op('GetIDFromLogin', { login: 'a' })).rejects.toBeInstanceOf(ErroRateLimit)
  })
  it('errors unauthorized no corpo vira ErroAuth', async () => {
    const http = httpFalso({ 'https://www.twitch.tv': () => ({ status: 500, text: '' }), 'https://gql.twitch.tv/gql': () => ({ status: 200, text: '{"errors":[{"message":"unauthorized"}]}' }) })
    await expect(new TwitchGql(http as any, { token: 'x', deviceId: 'y' }).op('GetIDFromLogin', { login: 'a' })).rejects.toBeInstanceOf(ErroAuth)
  })
  it('falha ao buscar a versão: tenta de novo em 5 min; UUID inválido é ignorado', async () => {
    let agora = 0, n = 0
    const http = httpFalso({ 'https://www.twitch.tv': () => (++n, { status: 200, text: n === 1 ? 'window.__twilightBuildID="zz-1"' : 'window.__twilightBuildID="11111111-2222-3333-4444-555555555555"' }) })
    const g = new TwitchGql(http as any, { token: 'x', deviceId: 'y' }, { agora: () => agora })
    const padrao = await g.versaoCliente()
    expect(padrao).not.toBe('zz-1')
    agora = 60_000; await g.versaoCliente(); expect(n).toBe(1)
    agora = 301_000; expect(await g.versaoCliente()).toBe('11111111-2222-3333-4444-555555555555')
  })
  it('hashes iguais ao TCPMv2', () => {
    expect(OPS.ClaimCommunityPoints.sha256Hash).toBe('46aaeebe02c99afdf4fc97c7c0cba964124bf6b0af229395f1f6d1feed05b3d0')
    expect(OPS.ChannelPointsContext.sha256Hash).toBe('7fe050e3761eb2cf258d70ee1a21cbd76fa8cf3d7e7b12fc437e7029d446b5e3')
    expect(OPS.PlaybackAccessToken.sha256Hash).toBe('ed230aa1e33e07eebb8928504583da78a5173989fadfb1ac94be06a04f3cdbe9')
  })
})
