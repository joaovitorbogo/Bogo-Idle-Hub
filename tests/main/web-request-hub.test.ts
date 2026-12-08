import { describe, it, expect, vi } from 'vitest'
vi.mock('electron', () => ({}))
import { casaPadrao, WebRequestHub } from '../../src/main/web-request-hub'

describe('casaPadrao', () => {
  it.each([
    ['https://pokeidle.io/api/x', '*://pokeidle.io/*', true],
    ['http://pokeidle.io/', '*://pokeidle.io/*', true],
    ['https://evil.com/pokeidle.io/', '*://pokeidle.io/*', false],
    ['https://gql.twitch.tv/gql', 'https://gql.twitch.tv/*', true],
    ['https://kick.com/api/v2/channels/x/rewards/1/redeem', '*://kick.com/api/*/rewards/*', true]
  ])('%s vs %s = %s', (url, p, esperado) => { expect(casaPadrao(url, p)).toBe(esperado) })
})

describe('casaPadrao — casos extras', () => {
  it.each([
    ['ftp://pokeidle.io/x', '*://pokeidle.io/*', false],
    ['https://pokeidle.io.evil.com/x', '*://pokeidle.io/*', false],
    ['https://gql.twitch.tv/gql', 'https://gql.twitch.tv/gql', true],
    ['https://aXb.com/', 'https://a.b.com/*', false]
  ])('%s vs %s = %s', (url, p, esperado) => { expect(casaPadrao(url, p)).toBe(esperado) })
})

describe('casaPadrao — curinga de host', () => {
  it.each([
    ['https://evil.com/a.twitch.tv/', 'https://*.twitch.tv/*', false],
    ['https://gql.twitch.tv/gql', 'https://*.twitch.tv/*', true],
    ['https://a.b.twitch.tv/x/y', 'https://*.twitch.tv/*', true],
    ['http://kick.com/api/a/b', '*://kick.com/api/*', true]
  ])('%s vs %s = %s', (url, p, esperado) => { expect(casaPadrao(url, p)).toBe(esperado) })
})

describe('WebRequestHub fan-out', () => {
  function sessaoFalsa() {
    const s = {
      completo: null as null | ((d: { url: string }) => void),
      antes: null as null | ((d: { url: string }, cb: (r: object) => void) => void),
      webRequest: {
        onCompleted(fn: never) { s.completo = fn },
        onBeforeRequest(fn: never) { s.antes = fn }
      }
    }
    return s
  }
  it('entrega a todos e zera o listener ao sair o último', () => {
    const s = sessaoFalsa()
    const hub = WebRequestHub.de(s as never)
    const a = vi.fn(), b = vi.fn()
    const ua = hub.aoCompletar(['*://x.io/*'], a)
    const ub = hub.aoCompletar(['*://x.io/*'], b)
    s.completo!({ url: 'https://x.io/1' })
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(1)
    ua()
    expect(s.completo).not.toBeNull()
    ub()
    expect(s.completo).toBeNull()
  })
  it('onBeforeRequest sempre chama callback({}) mesmo se assinante lançar', () => {
    const s = sessaoFalsa()
    const hub = WebRequestHub.de(s as never)
    const erro = vi.spyOn(console, 'error').mockImplementation(() => {})
    const segundo = vi.fn()
    hub.antesDeEnviar(['*://x.io/*'], () => { throw new Error('boom') })
    hub.antesDeEnviar(['*://x.io/*'], segundo)
    hub.antesDeEnviar(['[bad'], () => {})
    hub.antesDeEnviar(42 as any, () => {})
    const cb = vi.fn()
    s.antes!({ url: 'https://x.io/1' }, cb)
    expect(segundo).toHaveBeenCalled()
    expect(cb).toHaveBeenCalledWith({})
    erro.mockRestore()
  })
})
