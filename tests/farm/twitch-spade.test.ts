import { describe, it, expect } from 'vitest'
import { extrairSettingsUrl, extrairSpadeUrl, payloadMinuteWatched } from '../../src/farm/twitch/spade'

describe('spade', () => {
  it('acha settings e spade_url', () => {
    expect(extrairSettingsUrl('<script src="https://assets.twitch.tv/config/settings.abc123.js"></script>')).toBe('https://assets.twitch.tv/config/settings.abc123.js')
    expect(extrairSpadeUrl('{"x":1,"spade_url":"https://video-edge-1.abc.ttvnw.net/v1/segment/X"}')).toBe('https://video-edge-1.abc.ttvnw.net/v1/segment/X')
  })
  it('payload igual ao encode_payload do TCPMv2', () => {
    const corpo = payloadMinuteWatched({ channelId: '1', broadcastId: '2', userId: '3', login: 'canal' })
    const json = Buffer.from(decodeURIComponent(corpo.replace(/^data=/, '')), 'base64').toString()
    expect(json).toBe('[{"event":"minute-watched","properties":{"channel_id":"1","broadcast_id":"2","player":"site","user_id":"3","live":true,"channel":"canal"}}]')
  })
})
