// REST da Kick: port de _websockets/ws_token.py (KickPoints), utils/kick_utility.py (KickUtility) e
// utils/get_points_amount.py (PointsAmount) do Kick Channel Points Miner. Toda requisição passa pela Ponte
// (KickBridge no main, dentro da sessão Chromium da conta, que põe o Authorization: Bearer).
import type { Recompensa } from '../../shared/types'

/** `canal`: só na ponte da página oculta da Twitch (qual canal abrir). */
export interface PedidoPonte { method: string; url: string; headers: Record<string, string>; body?: string; canal?: string }
/** `nota`: só na página oculta da Twitch (como foi o Client-Integrity), para o diagnóstico. */
export interface RespostaPonte { ok: boolean; status: number; corpo: string; erro?: string; nota?: string }
export type Ponte = (r: PedidoPonte) => Promise<RespostaPonte>

/** 403 que o miner não contorna (Cloudflare/IP bloqueado). */
export class ErroCloudflare extends Error {
  constructor(m = 'A Kick (Cloudflare) recusou a requisição (403)') { super(m); this.name = 'ErroCloudflare' }
}
/** 401: a sessão da Kick (cookie session_token) não vale mais. */
export class ErroAuth extends Error {
  constructor(m = 'A Kick recusou o login (401)') { super(m); this.name = 'ErroAuth' }
}

export const X_CLIENT_TOKEN = 'e1393935a959b4020a4491574f6490129f678acdaa92760471263db43487f823'
const ACCEPT = 'application/json, text/plain, */*'
const KICK = 'https://kick.com'
const API = 'https://kick.com/api/v2/channels/'
const WS_TOKEN = 'https://websockets.kick.com/viewer/v1/token'

/** Headers comuns das sessões do miner (User-Agent, Accept-Language e Accept-Encoding vêm do Chromium). */
function comuns(slug?: string): Record<string, string> {
  return {
    Accept: ACCEPT,
    Origin: KICK,
    Referer: slug ? `${KICK}/${slug}/` : `${KICK}/`,
    'Sec-Fetch-Dest': 'empty',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Site': 'same-site'
  }
}
/** Sessão do KickPoints (ws_token.py): a única com X-Client-Token e X-Requested-With. */
function kickPoints(slug?: string): Record<string, string> {
  return { ...comuns(slug), 'X-Client-Token': X_CLIENT_TOKEN, 'X-Requested-With': 'XMLHttpRequest' }
}

/** _safe_get do miner: desce pelas chaves só enquanto houver objeto; null/undefined → undefined. */
function pegar(d: unknown, ...chaves: string[]): any {
  let atual: any = d
  for (const k of chaves) {
    if (atual === null || typeof atual !== 'object' || Array.isArray(atual)) return undefined
    atual = atual[k]
    if (atual === null || atual === undefined) return undefined
  }
  return atual
}

/** _parse_response: corpo vazio/"null" ou JSON inválido → null. */
function json(corpo: string): any {
  const t = (corpo ?? '').trim()
  if (!t || t === 'null' || t === 'None') return null
  try { return JSON.parse(t) } catch { return null }
}

const ehObjeto = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Recompensa da Kick (GET /api/v2/channels/<slug>/rewards). Campo ausente = padrão permissivo. */
export function mapearRecompensaKick(r: any): Recompensa {
  return {
    id: String(r?.id),
    titulo: String(r?.title ?? ''),
    custo: Number(r?.cost ?? 0),
    ativa: r?.is_enabled === undefined || r?.is_enabled === null ? true : !!r.is_enabled,
    pausada: !!r?.is_paused,
    emEstoque: true,
    pedeTexto: !!r?.is_user_input_required
  }
}

/** Troca sem molde: POST /api/v2/channels/<slug>/rewards/<id>/redeem com `{transaction_id}` (não está no miner).
 *  Com `{}` a Kick responde 422 "The given data was invalid.": o corpo é validado e pede um id da transação. */
export function pedidoTrocaKick(slug: string, rewardId: string, transactionId: string): PedidoPonte {
  return {
    method: 'POST', url: `${API}${encodeURIComponent(slug)}/rewards/${encodeURIComponent(rewardId)}/redeem`,
    headers: { ...kickPoints(slug), 'Content-Type': 'application/json' }, body: JSON.stringify({ transaction_id: transactionId })
  }
}

export class KickApi {
  private iniciada = false

  constructor(private readonly ponte: Ponte) {}

  /** GET /api/v2/channels/<slug> como no get_ws_token: aceita {data:{…}} ou o objeto direto.
   *  403 → reinicia a sessão e tenta de novo; segundo 403 → ErroCloudflare. */
  async canal(slug: string): Promise<{ id: number; userId: number } | null> {
    const url = API + slug
    let r = await this.get(url, kickPoints(slug))
    if (r.status === 403) {
      await this.reiniciarSessao()
      r = await this.get(url, kickPoints(slug))
      if (r.status === 403) throw new ErroCloudflare()
    }
    if (r.status !== 200) return null
    const d = json(r.corpo)
    if (!d) return null
    let info: any
    if (ehObjeto(d.data)) info = d.data
    else if (ehObjeto(d) && 'id' in d) info = d
    else return null
    const id = info.id
    if (!id) return null
    // user_id não encontrado → o miner usa o id do canal.
    const userId = info.user_id || pegar(info, 'user', 'id') || id
    return { id: Number(id), userId: Number(userId) }
  }

  /** get_stream_id: /livestream (data.id ou id); 403/não-200/sem id → fallback no canal
   *  (data.livestream.id, livestream.id ou data.livestream.data.id). Nada = offline. */
  async livestreamId(slug: string): Promise<number | null> {
    const r = await this.get(`${API}${slug}/livestream`, comuns(slug))
    if (r.status === 200) {
      const d = json(r.corpo)
      if (d !== null) {
        const id = pegar(d, 'data', 'id') || pegar(d, 'id')
        if (id) return Number(id)
      }
    }
    const c = await this.get(API + slug, comuns(slug))
    if (c.status === 403) throw new ErroCloudflare()
    if (c.status !== 200) return null
    const d = json(c.corpo)
    if (d === null) return null
    const id = pegar(d, 'data', 'livestream', 'id') || pegar(d, 'livestream', 'id') || pegar(d, 'data', 'livestream', 'data', 'id')
    return id ? Number(id) : null
  }

  /** GET websockets.kick.com/viewer/v1/token com X-Chatroom e X-User-Id. */
  async wsToken(slug: string, channelId: number, userId: number): Promise<string | null> {
    const r = await this.get(WS_TOKEN, {
      ...kickPoints(slug),
      'Content-Type': 'application/json',
      'X-Chatroom': String(channelId),
      'X-User-Id': String(userId)
    })
    if (r.status === 403) throw new ErroCloudflare()
    if (r.status !== 200) return null
    const d = json(r.corpo)
    if (!d) return null
    const t = pegar(d, 'data', 'token') || pegar(d, 'data', 'websocket_token') || pegar(d, 'token') || pegar(d, 'websocket_token')
    return t ? String(t) : null
  }

  /** get_amount: /points (data.points ou points; sem campo = 0); 404 → data.user.points/user.points do canal. */
  async saldo(slug: string): Promise<number | null> {
    const r = await this.get(`${API}${slug}/points`, comuns(slug))
    if (r.status === 403) throw new ErroCloudflare()
    if (r.status === 404) return this.saldoDoCanal(slug)
    if (r.status !== 200) return null
    const d = json(r.corpo)
    if (d === null) return null
    const p = pegar(d, 'data', 'points') ?? pegar(d, 'points')
    return p === undefined ? 0 : Number(p)
  }

  /** GET /api/v2/channels/<slug>/rewards (não existe no miner; formato confirmado no modo aprender). */
  async recompensas(slug: string): Promise<Recompensa[]> {
    const r = await this.get(`${API}${slug}/rewards`, kickPoints(slug))
    if (r.status === 403) throw new ErroCloudflare()
    if (r.status !== 200) return []
    const d = json(r.corpo)
    const lista = Array.isArray(d) ? d
      : Array.isArray(pegar(d, 'data')) ? d.data
        : Array.isArray(pegar(d, 'data', 'rewards')) ? d.data.rewards
          : Array.isArray(pegar(d, 'rewards')) ? d.rewards : []
    return lista.filter((x: unknown) => ehObjeto(x) && x.id !== undefined && x.id !== null).map(mapearRecompensaKick)
  }

  /** Requisição crua pela ponte (troca/molde): sem interpretar status. */
  async enviar(p: PedidoPonte): Promise<RespostaPonte> {
    await this.garantirSessao()
    return this.ponte(p)
  }

  // ---------- internos ----------

  private async saldoDoCanal(slug: string): Promise<number | null> {
    const r = await this.get(API + slug, comuns(slug))
    if (r.status !== 200) return null
    const d = json(r.corpo)
    if (d === null) return null
    const p = pegar(d, 'data', 'user', 'points') ?? pegar(d, 'user', 'points')
    return p === undefined ? 0 : Number(p)
  }

  /** _ensure_session: GET kick.com uma vez (renova os cookies do Cloudflare na sessão). */
  private async garantirSessao(): Promise<void> {
    if (this.iniciada) return
    this.iniciada = true
    try { await this.ponte({ method: 'GET', url: KICK, headers: comuns() }) } catch { /* só aquece a sessão */ }
  }

  /** _reinitialize_session do ws_token.py. */
  private async reiniciarSessao(): Promise<void> {
    this.iniciada = false
    await this.garantirSessao()
  }

  private async get(url: string, headers: Record<string, string>): Promise<RespostaPonte> {
    await this.garantirSessao()
    const r = await this.ponte({ method: 'GET', url, headers })
    if (r.status === 401) throw new ErroAuth()
    return r
  }
}
