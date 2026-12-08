import { randomInt } from 'node:crypto'
import type { Http } from '../http'
import type { Relogio } from '../../shared/relogio'
import { CLIENT_ID_TV, SCOPES, UA_TV } from './constants'

const ALFA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

export function novoDeviceId(): string {
  let s = ''
  for (let i = 0; i < 32; i++) s += ALFA[randomInt(ALFA.length)]
  return s
}

/** Mesmos headers do send_oauth_request do TCPMv2 (Host/Accept-Encoding ficam por conta do fetch). */
function headersOauth(deviceId: string): Record<string, string> {
  return {
    Accept: 'application/json', 'Accept-Language': 'en-US', 'Cache-Control': 'no-cache',
    'Client-Id': CLIENT_ID_TV, 'Content-Type': 'application/x-www-form-urlencoded',
    Origin: 'https://android.tv.twitch.tv', Pragma: 'no-cache', Referer: 'https://android.tv.twitch.tv/',
    'User-Agent': UA_TV, 'X-Device-Id': deviceId
  }
}

const form = (o: Record<string, string>) => new URLSearchParams(o).toString()

export async function loginDeviceCode(
  http: Http, deviceId: string,
  cb: { codigo(userCode: string, verificationUri: string, expiraEm: number): void },
  relogio: Relogio, sinal?: AbortSignal
): Promise<string> {
  const headers = headersOauth(deviceId)
  // Cede a vez ao relógio antes de começar (o RelogioFalso dos testes só anda por timers já registrados).
  await relogio.esperar(0, sinal)
  const r = await http.request({ method: 'POST', url: 'https://id.twitch.tv/oauth2/device', headers, body: form({ client_id: CLIENT_ID_TV, scopes: SCOPES }) })
  if (r.status !== 200) throw new Error(`A Twitch recusou o pedido de código (HTTP ${r.status})`)
  const d = JSON.parse(r.text) as { device_code: string; user_code: string; interval: number; expires_in: number; verification_uri: string }
  const expiraEm = relogio.agora() + d.expires_in * 1000
  cb.codigo(d.user_code, d.verification_uri, expiraEm)
  const corpo = form({ client_id: CLIENT_ID_TV, device_code: d.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' })
  for (;;) {
    await relogio.esperar(d.interval * 1000, sinal)
    if (sinal?.aborted) throw new Error('Login cancelado')
    if (relogio.agora() >= expiraEm) throw new Error('Código expirou')
    let t: Awaited<ReturnType<Http['request']>>
    try { t = await http.request({ method: 'POST', url: 'https://id.twitch.tv/oauth2/token', headers, body: corpo }) } catch {
      if (sinal?.aborted) throw new Error('Login cancelado')
      continue // timeout/rede: segue tentando até expirar
    }
    if (sinal?.aborted) throw new Error('Login cancelado')
    if (t.status === 200) {
      const token = (JSON.parse(t.text) as { access_token?: string }).access_token
      if (token) return token
    }
    // 400 (authorization_pending) e demais: continua até expirar.
  }
}

export async function usuarioDoToken(http: Http, token: string): Promise<{ userId: string; login: string }> {
  const r = await http.request({ method: 'GET', url: 'https://id.twitch.tv/oauth2/validate', headers: { Authorization: `OAuth ${token}` } })
  if (r.status !== 200) throw new Error(`Token inválido (HTTP ${r.status})`)
  const j = JSON.parse(r.text) as { login: string; user_id: string }
  return { userId: j.user_id, login: j.login }
}
