import { describe, it, expect } from 'vitest'
import { loginDeviceCode, novoDeviceId, usuarioDoToken } from '../../src/farm/twitch/auth'
import { RelogioFalso } from '../../src/shared/relogio'

describe('loginDeviceCode', () => {
  it('mostra o código e devolve o token depois que o usuário ativa', async () => {
    let polls = 0; const r = new RelogioFalso(); const codigos: string[] = []
    const http = { request: async (req: any) => {
      if (req.url.endsWith('/oauth2/device')) {
        expect(req.body).toContain('client_id=ue6666qo983tsx6so1t0vnawi233wa')
        expect(req.headers.Origin).toBe('https://android.tv.twitch.tv')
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
