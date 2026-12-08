import { describe, it, expect } from 'vitest'
import { loginDeviceCode, novoDeviceId, usuarioDoToken } from '../../src/farm/twitch/auth'
import { UA_TV, SCOPES } from '../../src/farm/twitch/constants'
import { RelogioFalso } from '../../src/shared/relogio'

describe('loginDeviceCode', () => {
  it('mostra o código e devolve o token depois que o usuário ativa', async () => {
    let polls = 0; const r = new RelogioFalso(); const codigos: string[] = []
    const http = { request: async (req: any) => {
      if (req.url.endsWith('/oauth2/device')) {
        expect(req.body).toContain('client_id=ue6666qo983tsx6so1t0vnawi233wa')
        expect(req.headers.Origin).toBe('https://android.tv.twitch.tv')
        expect(req.headers.Referer).toBe('https://android.tv.twitch.tv/')
        expect(req.headers['User-Agent']).toBe(UA_TV)
        expect(req.headers['X-Device-Id']).toBe('DEV')
        expect(req.headers['Content-Type']).toBe('application/x-www-form-urlencoded')
        expect(new URLSearchParams(req.body).get('scopes')).toBe(SCOPES)
        return { status: 200, headers: {}, text: JSON.stringify({ device_code: 'DC', user_code: 'ABCD1234', interval: 5, expires_in: 1800, verification_uri: 'https://www.twitch.tv/activate' }) }
      }
      polls++
      expect(req.body).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code')
      return polls < 3 ? { status: 400, headers: {}, text: '{"message":"authorization_pending"}' } : { status: 200, headers: {}, text: '{"access_token":"TOKEN"}' }
    } }
    const p = loginDeviceCode(http as any, 'DEV', { codigo: (c) => codigos.push(c) }, r)
    await r.avancar(15000)
    expect(await p).toBe('TOKEN'); expect(codigos).toEqual(['ABCD1234']); expect(polls).toBe(3)
  })
  it('erro de rede no polling não derruba o login', async () => {
    let polls = 0; const r = new RelogioFalso()
    const http = { request: async (req: any) => {
      if (req.url.endsWith('/device')) return { status: 200, headers: {}, text: JSON.stringify({ device_code: 'DC', user_code: 'X', interval: 5, expires_in: 100, verification_uri: 'u' }) }
      if (++polls === 1) throw new Error('timeout')
      return { status: 200, headers: {}, text: '{"access_token":"T"}' }
    } }
    const p = loginDeviceCode(http as any, 'DEV', { codigo: () => {} }, r)
    await r.avancar(15000)
    expect(await p).toBe('T')
  })
  it('cancelar com requisição de token em voo rejeita mesmo que ela devolva token', async () => {
    const r = new RelogioFalso(); const ac = new AbortController(); let solta!: () => void
    const http = { request: async (req: any) => {
      if (req.url.endsWith('/device')) return { status: 200, headers: {}, text: JSON.stringify({ device_code: 'DC', user_code: 'X', interval: 5, expires_in: 100, verification_uri: 'u' }) }
      await new Promise<void>((res) => { solta = res })
      return { status: 200, headers: {}, text: '{"access_token":"T"}' }
    } }
    const p = loginDeviceCode(http as any, 'DEV', { codigo: () => {} }, r, ac.signal)
    const verif = expect(p).rejects.toThrow(/cancelado/)
    await r.avancar(6000)
    ac.abort(); solta(); await verif
  })
  it('expira', async () => {
    const r = new RelogioFalso()
    const http = { request: async (req: any) => req.url.endsWith('/device')
      ? { status: 200, headers: {}, text: JSON.stringify({ device_code: 'DC', user_code: 'X', interval: 5, expires_in: 10, verification_uri: 'u' }) }
      : { status: 400, headers: {}, text: '{}' } }
    const p = loginDeviceCode(http as any, 'DEV', { codigo: () => {} }, r)
    const verif = expect(p).rejects.toThrow(/expirou/)
    await r.avancar(20000); await verif
  })
  it('deviceId tem 32 caracteres alfanuméricos', () => { expect(novoDeviceId()).toMatch(/^[A-Za-z0-9]{32}$/) })
})

describe('usuarioDoToken', () => {
  it('valida o token e devolve login e userId', async () => {
    const http = { request: async (req: any) => {
      expect(req.method).toBe('GET'); expect(req.url).toBe('https://id.twitch.tv/oauth2/validate')
      expect(req.headers.Authorization).toBe('OAuth TOK')
      return { status: 200, headers: {}, text: '{"login":"fulano","user_id":"42"}' }
    } }
    expect(await usuarioDoToken(http as any, 'TOK')).toEqual({ userId: '42', login: 'fulano' })
  })
  it('token inválido lança', async () => {
    const http = { request: async () => ({ status: 401, headers: {}, text: '{}' }) }
    await expect(usuarioDoToken(http as any, 'x')).rejects.toThrow()
  })
})
