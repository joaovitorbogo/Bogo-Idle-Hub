import { describe, it, expect, vi } from 'vitest'
vi.mock('electron', () => ({}))
import { casaPadrao } from '../../src/main/web-request-hub'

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
