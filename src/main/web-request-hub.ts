import type { OnBeforeRequestListenerDetails, OnBeforeSendHeadersListenerDetails, OnCompletedListenerDetails, Session } from 'electron'

/** Casa uma URL com um padrão estilo match pattern: `*` no host não atravessa `/`, no caminho vale qualquer trecho, e
 *  `*://` no começo aceita http e https. O padrão inteiro é ancorado (^…$). */
export function casaPadrao(url: string, padrao: string): boolean {
  return regexDe(padrao).test(url)
}

const cacheRegex = new Map<string, RegExp>()

function regexDe(padrao: string): RegExp {
  let re = cacheRegex.get(padrao)
  if (re) return re
  let esquema = ''
  let resto = padrao
  if (resto.startsWith('*://')) { esquema = 'https?://'; resto = resto.slice(4) }
  // `*` no host (até a primeira `/`) não atravessa `/`; no caminho vale qualquer trecho.
  const esq = resto.indexOf('://')
  const ini = esq === -1 ? 0 : esq + 3
  const barra = resto.indexOf('/', ini)
  const host = barra === -1 ? resto : resto.slice(0, barra)
  const caminho = barra === -1 ? '' : resto.slice(barra)
  const esc = (t: string, curinga: string) =>
    t.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\/]/g, '\\$&')).join(curinga)
  const corpo = esc(host, '[^/]*') + esc(caminho, '.*')
  re = new RegExp(`^${esquema}${corpo}$`)
  cacheRegex.set(padrao, re)
  return re
}

interface Assinante<D> { filtro: string[]; cb: (d: D) => void }
export type AlteraHeaders = (d: OnBeforeSendHeadersListenerDetails) => Record<string, string> | undefined | void

/** Cada session aceita um só listener por evento de webRequest; o hub instala um listener
 *  real por evento (só enquanto houver assinantes) e repassa para todos os que casam. */
export class WebRequestHub {
  private static readonly hubs = new WeakMap<Session, WebRequestHub>()

  static de(sessao: Session): WebRequestHub {
    let hub = WebRequestHub.hubs.get(sessao)
    if (!hub) { hub = new WebRequestHub(sessao); WebRequestHub.hubs.set(sessao, hub) }
    return hub
  }

  private readonly completos = new Set<Assinante<OnCompletedListenerDetails>>()
  private readonly antes = new Set<Assinante<OnBeforeRequestListenerDetails>>()
  private readonly headers = new Set<{ filtro: string[]; cb: AlteraHeaders }>()

  private constructor(private readonly sessao: Session) {}

  aoCompletar(filtro: string[], cb: (d: OnCompletedListenerDetails) => void): () => void {
    const a = { filtro, cb }
    this.completos.add(a)
    if (this.completos.size === 1) {
      this.sessao.webRequest.onCompleted((d) => this.repassar(this.completos, d))
    }
    return () => {
      if (!this.completos.delete(a)) return
      if (this.completos.size === 0) this.sessao.webRequest.onCompleted(null)
    }
  }

  antesDeEnviar(filtro: string[], cb: (d: OnBeforeRequestListenerDetails) => void): () => void {
    const a = { filtro, cb }
    this.antes.add(a)
    if (this.antes.size === 1) {
      this.sessao.webRequest.onBeforeRequest((d, callback) => {
        // Só observa: a requisição sempre segue sem alteração.
        try { this.repassar(this.antes, d) } finally { callback({}) }
      })
    }
    return () => {
      if (!this.antes.delete(a)) return
      if (this.antes.size === 0) this.sessao.webRequest.onBeforeRequest(null)
    }
  }

  /** onBeforeSendHeaders encadeado: cada assinante que casa recebe os headers já alterados pelos anteriores e pode
   *  devolver novos headers (ou nada, para não mexer). O callback sempre é chamado, mesmo se um assinante lançar. */
  antesDosHeaders(filtro: string[], cb: AlteraHeaders): () => void {
    const a = { filtro, cb }
    this.headers.add(a)
    if (this.headers.size === 1) {
      this.sessao.webRequest.onBeforeSendHeaders((d, callback) => {
        let requestHeaders = d.requestHeaders
        try {
          for (const x of [...this.headers]) {
            try {
              if (!x.filtro.some((p) => casaPadrao(d.url, p))) continue
              requestHeaders = x.cb({ ...d, requestHeaders }) ?? requestHeaders
            } catch (e) { console.error('Erro num assinante do WebRequestHub:', e) }
          }
        } finally { callback({ requestHeaders }) }
      })
    }
    return () => {
      if (!this.headers.delete(a)) return
      if (this.headers.size === 0) this.sessao.webRequest.onBeforeSendHeaders(null)
    }
  }

  private repassar<D extends { url: string }>(lista: Set<Assinante<D>>, d: D): void {
    for (const a of [...lista]) {
      try {
        if (!a.filtro.some((p) => casaPadrao(d.url, p))) continue
        a.cb(d)
      } catch (e) { console.error('Erro num assinante do WebRequestHub:', e) }
    }
  }
}
