/** Resultado do último voto (mesmo formato de `voto_ultimo` da extensão). */
export interface UltimoVoto { quando: number; ok: boolean; texto: string }
export interface EstadoVoto { proxima: number; aberto: boolean; ultimo?: UltimoVoto }

const MIN = 60_000
/** Mesmos tempos do background.js da extensão: VOTO_RETRY_MS e VOTO_FEITO_MS. */
export const VOTO_TENTATIVA_MS = 30 * MIN
export const VOTO_FEITO_MS = 60 * MIN

/**
 * Quando abrir a página de voto do IdleHub, por perfil (background.js:68-109). Pura: o relógio é injetado
 * e quem persiste lê `estado()`. `proxima` e `ultimo` são o `voto_proxima` e o `voto_ultimo` da extensão.
 */
export class MaquinaVoto {
  private readonly perfis = new Map<string, EstadoVoto>()

  constructor(private readonly agora: () => number, inicial?: Record<string, { proxima: number; ultimo?: UltimoVoto }>) {
    for (const [id, e] of Object.entries(inicial ?? {})) this.perfis.set(id, { proxima: e.proxima, aberto: false, ultimo: e.ultimo })
  }

  /**
   * O jogo avisou que há voto: só abre se o módulo está ligado, já passou da hora e não há janela do perfil.
   * `url` é o link oficial que o próprio jogo dá no "Votar" (com o identificador certo do voto), quando veio.
   */
  disponivel(perfilId: string, nick: string, ligado: boolean, url?: unknown): { abrir: string } | null {
    return this.reservar(perfilId, ligado) ? { abrir: urlDeVoto(nick, url) } : null
  }

  /**
   * O mesmo do `disponivel` para quem já tem o endereço (voto do One Piece, uma chave por site): só reserva se
   * ligado, no horário e sem janela; marca aberto e a próxima tentativa em 30 min.
   */
  reservar(chave: string, ligado: boolean): boolean {
    const e = this.ref(chave)
    if (!ligado || e.aberto || this.agora() < e.proxima) return false
    e.aberto = true
    e.proxima = this.agora() + VOTO_TENTATIVA_MS
    return true
  }

  /** "Testar voto agora": abre já, sem olhar se está ligado nem o horário (o resultado grava como um voto). */
  testar(perfilId: string, nick: string, url?: unknown): { abrir: string } {
    this.ref(perfilId).aberto = true
    return { abrir: urlDeVoto(nick, url) }
  }

  /** A página terminou: sucesso fecha a janela e espera 1 h; falha deixa a janela à vista e tenta em 30 min. */
  fim(perfilId: string, ok: boolean, texto: string): { fechar: boolean; mostrar: boolean } {
    const e = this.ref(perfilId)
    e.aberto = false
    e.proxima = this.agora() + (ok ? VOTO_FEITO_MS : VOTO_TENTATIVA_MS)
    e.ultimo = { quando: this.agora(), ok, texto }
    return { fechar: ok, mostrar: !ok }
  }

  /** O usuário fechou a janela sem o voto terminar: libera o perfil (o horário já vale). */
  janelaFechada(perfilId: string): void { this.ref(perfilId).aberto = false }

  /** Ligar o voto zera o horário (como o popup da extensão). */
  zerar(perfilId: string): void { this.ref(perfilId).proxima = 0 }

  esquecer(perfilId: string): void { this.perfis.delete(perfilId) }

  estado(perfilId: string): EstadoVoto {
    const e = this.ref(perfilId)
    return e.ultimo ? { proxima: e.proxima, aberto: e.aberto, ultimo: { ...e.ultimo } } : { proxima: e.proxima, aberto: e.aberto }
  }

  private ref(perfilId: string): EstadoVoto {
    let e = this.perfis.get(perfilId)
    if (!e) { e = { proxima: 0, aberto: false }; this.perfis.set(perfilId, e) }
    return e
  }
}

/**
 * Endereço da página de voto. Usa o link que o jogo deu (`POST /idlehub/me` → `url`) se for https no idlehub.io
 * (mantém os parâmetros dele, como o `jogador` com o identificador certo); senão monta com o nick. Sempre com
 * `votar=1` e `#votar`, que o site usa para mostrar a caixa de voto.
 */
export function urlDeVoto(nick: string, urlDoJogo?: unknown): string {
  const padrao = `https://idlehub.io/jogo/pokeidle-io?votar=1&jogador=${encodeURIComponent(nick)}#votar`
  if (typeof urlDoJogo !== 'string') return padrao
  let u: URL
  try { u = new URL(urlDoJogo) } catch { return padrao }
  if (u.protocol !== 'https:' || !/^(www\.)?idlehub\.io$/.test(u.hostname)) return padrao
  if (!u.searchParams.has('votar')) u.searchParams.set('votar', '1')
  if (!u.searchParams.get('jogador')) u.searchParams.set('jogador', nick)
  u.hash = 'votar'
  return u.toString().replace(/\+/g, '%20')
}

/** Cookie da sessão do idlehub.io depois do login (Google/Discord). O `__Host-idlehub-login` é só o do login em andamento. */
export const COOKIE_SESSAO_IDLEHUB = '__Host-idlehub'

/** A conta já entrou no idlehub.io? `expirationDate` em segundos (como o Electron devolve); sem ele é cookie de sessão. */
export function sessaoIdlehub(cookies: { name: string; expirationDate?: number }[], agoraMs: number): boolean {
  return cookies.some((c) => c.name === COOKIE_SESSAO_IDLEHUB && (c.expirationDate === undefined || c.expirationDate * 1000 > agoraMs))
}
