import { SITES_VOTO_OP, type SiteVotoOp } from '../../shared/onepiece'
import { urlDeVoto } from './voto-maquina'

/**
 * Vote e Ganhe do One Piece Idle: o jogo vota no TopIdle e no IdleHub. A página (modulos/onepiece/auto.js) lê a
 * situação de cada site na API do jogo (`GET /api/topidle` e `/api/idlehub`: ligado, próximo horário, link) e o id
 * da conta (`/api/eu`), e manda tudo ao Hub (OP_VOTO); aqui decide-se o endereço de cada voto.
 */

/** Link do voto no TopIdle quando o servidor não manda um (o mesmo URL_PADRAO_DO_TOPIDLE do jogo). */
export const URL_TOPIDLE_OP = 'https://topidle.com/jogo/one-idle-piece-5c4f74?votar=1'

export interface SituacaoVotoOp { ligado: boolean; proximo: number; url?: string }
export interface InfoVotoOp { id: string; nick: string; topidle?: SituacaoVotoOp; idlehub?: SituacaoVotoOp }

const ID_MAX = 80
const textoLimpo = (v: unknown, max: number): string | undefined =>
  typeof v === 'string' && v.trim() && v.length <= max && !/[\x00-\x1f\x7f]/.test(v) ? v.trim() : undefined

function situacaoDe(v: unknown): SituacaoVotoOp | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined
  const o = v as Record<string, unknown>
  const proximo = Number(o.proximo)
  const s: SituacaoVotoOp = { ligado: o.ligado === true, proximo: Number.isFinite(proximo) && proximo > 0 ? proximo : 0 }
  const url = textoLimpo(o.url, 500)
  if (url) s.url = url
  return s
}

/** O que a página mandou (OP_VOTO ou a resposta do VOTO_INFO); null sem um id de conta que sirva. */
export function infoVotoOpDe(v: unknown): InfoVotoOp | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const id = textoLimpo(o.id, ID_MAX)
  if (!id) return null
  const info: InfoVotoOp = { id, nick: textoLimpo(o.nick, 64) ?? id }
  for (const site of SITES_VOTO_OP) {
    const s = situacaoDe(o[site])
    if (s) info[site] = s
  }
  return info
}

/** A mesma regra do jogo (podeVotar): ligado no servidor e sem horário pela frente. */
export function liberadoOp(s: SituacaoVotoOp | undefined, agora: number): boolean {
  return !!s?.ligado && (!s.proximo || s.proximo <= agora)
}

function https(url: string | undefined, host: RegExp): URL | null {
  if (!url) return null
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && host.test(u.hostname) ? u : null
  } catch { return null }
}

/**
 * Endereço da página de voto do site, ou null quando não dá para votar nele.
 * - TopIdle: o link do servidor (ou o padrão do jogo) com `votar=1` e o id da conta em `playerIdentifier`, como o
 *   botão "Votar no TopIdle" do jogo faz; com esses dois o próprio site abre o voto ao carregar.
 * - IdleHub: só com o link que o servidor manda (sem ele o botão do jogo não abre nada), no formato do voto do
 *   IdleHub (`votar=1`, `jogador` e `#votar`, que o voto/idlehub.js já sabe preencher).
 */
export function urlVotoOp(site: SiteVotoOp, info: InfoVotoOp): string | null {
  const s = info[site]
  if (site === 'idlehub') {
    return https(s?.url, /^(www\.)?idlehub\.io$/) ? urlDeVoto(info.nick, s!.url) : null
  }
  const u = https(s?.url, /^(www\.)?topidle\.com$/) ?? new URL(URL_TOPIDLE_OP)
  if (!u.searchParams.has('votar') && !u.searchParams.has('vote')) u.searchParams.set('votar', '1')
  if (!u.searchParams.get('playerIdentifier')) u.searchParams.set('playerIdentifier', info.id)
  return u.toString().replace(/\+/g, '%20')
}

/**
 * Chave do voto na MaquinaVoto e nas janelas: a do PokeIdle é o próprio id da conta (como sempre foi); as do One
 * Piece levam o site, porque cada site tem a sua janela e o seu horário.
 */
const SEP = ':op:'
export function chaveVotoOp(perfilId: string, site: SiteVotoOp): string { return perfilId + SEP + site }
export function siteDaChave(chave: string): { perfilId: string; site: SiteVotoOp | 'pokeidle' } {
  const i = chave.lastIndexOf(SEP)
  const site = i >= 0 ? chave.slice(i + SEP.length) : ''
  return i >= 0 && (SITES_VOTO_OP as readonly string[]).includes(site)
    ? { perfilId: chave.slice(0, i), site: site as SiteVotoOp }
    : { perfilId: chave, site: 'pokeidle' }
}
