import type { Http } from '../http'
import { UA_FIREFOX_LINUX } from './constants'

const RE_SETTINGS = /(https:\/\/static\.twitchcdn\.net\/config\/settings.*?js|https:\/\/assets\.twitch\.tv\/config\/settings.*?.js)/
const RE_SPADE = /"spade_url":"(.*?)"/

export function extrairSettingsUrl(html: string): string | null {
  return RE_SETTINGS.exec(html)?.[1] ?? null
}

export function extrairSpadeUrl(js: string): string | null {
  return RE_SPADE.exec(js)?.[1] ?? null
}

/** get_spade_url do TCPMv2: página do canal → settings.js → spade_url (UA Firefox/Linux). */
export async function obterSpadeUrl(http: Http, login: string): Promise<string> {
  const headers = { 'User-Agent': UA_FIREFOX_LINUX }
  const pagina = await http.request({ method: 'GET', url: `https://www.twitch.tv/${login}`, headers, timeoutMs: 20_000 })
  const settings = extrairSettingsUrl(pagina.text)
  if (!settings) throw new Error('settings.js não encontrado na página do canal')
  const js = await http.request({ method: 'GET', url: settings, headers, timeoutMs: 20_000 })
  const spade = extrairSpadeUrl(js.text)
  if (!spade) throw new Error('spade_url não encontrado no settings.js')
  return spade
}

/** encode_payload do TCPMv2: JSON compacto → base64, em corpo form `data=...`. */
export function payloadMinuteWatched(p: { channelId: string; broadcastId: string; userId: string; login: string }): string {
  const json = JSON.stringify([{
    event: 'minute-watched',
    properties: { channel_id: p.channelId, broadcast_id: p.broadcastId, player: 'site', user_id: p.userId, live: true, channel: p.login }
  }])
  return 'data=' + encodeURIComponent(Buffer.from(json, 'utf-8').toString('base64'))
}
