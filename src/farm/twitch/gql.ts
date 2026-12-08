import { randomBytes } from 'node:crypto'
import type { Http } from '../http'
import { CLIENT_ID_TV, CLIENT_VERSION_PADRAO, GQL_URL, OPS, UA_CHROME_WIN, URL_SITE } from './constants'

export class ErroAuth extends Error { constructor(m = 'Token da Twitch recusado') { super(m); this.name = 'ErroAuth' } }
export class ErroRateLimit extends Error { constructor(m = 'Twitch limitou as requisições (429)') { super(m); this.name = 'ErroRateLimit' } }

const CACHE_VERSAO_MS = 3_600_000
const RETRY_VERSAO_MS = 300_000

/** Cliente GQL no mesmo formato do post_gql_request do TCPMv2. */
export class TwitchGql {
  private readonly sessaoId: string
  private readonly agora: () => number
  private versao = CLIENT_VERSION_PADRAO
  private versaoEm = -Infinity
  private versaoTtl = CACHE_VERSAO_MS

  constructor(
    private readonly http: Http,
    private readonly sessao: { token: string; deviceId: string },
    opts: { clientSessionId?: string; agora?: () => number } = {}
  ) {
    this.sessaoId = opts.clientSessionId ?? randomBytes(16).toString('hex')
    this.agora = opts.agora ?? Date.now
  }

  /** Lê window.__twilightBuildID da home (cache de 1 h); falha → versão anterior/padrão. */
  async versaoCliente(): Promise<string> {
    if (this.agora() - this.versaoEm < this.versaoTtl) return this.versao
    this.versaoTtl = RETRY_VERSAO_MS
    try {
      const r = await this.http.request({ method: 'GET', url: URL_SITE })
      const m = r.status === 200 ? /window\.__twilightBuildID\s*=\s*"([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})"/.exec(r.text) : null
      if (m) { this.versao = m[1]; this.versaoTtl = CACHE_VERSAO_MS }
    } catch { /* mantém a versão atual */ }
    this.versaoEm = this.agora()
    return this.versao
  }

  private corpo(nome: keyof typeof OPS, variables?: object) {
    const o = OPS[nome]
    return { operationName: o.operationName, ...(variables ? { variables } : {}), extensions: { persistedQuery: { version: 1, sha256Hash: o.sha256Hash } } }
  }

  /** Headers do post_gql_request (token da TV). */
  async headers(): Promise<Record<string, string>> {
    return {
      'Content-Type': 'application/json',
      Authorization: `OAuth ${this.sessao.token}`,
      'Client-Id': CLIENT_ID_TV,
      'Client-Session-Id': this.sessaoId,
      'Client-Version': await this.versaoCliente(),
      'User-Agent': UA_CHROME_WIN,
      'X-Device-Id': this.sessao.deviceId
    }
  }

  /** Uma operação sem interpretar a resposta (status e texto crus): usada na troca, que classifica o erro. */
  async bruta(nome: keyof typeof OPS, variables?: object): Promise<{ status: number; text: string }> {
    const r = await this.http.request({ method: 'POST', url: GQL_URL, body: JSON.stringify(this.corpo(nome, variables)), headers: await this.headers() })
    return { status: r.status, text: r.text }
  }

  private async enviar(json: unknown): Promise<any> {
    const r = await this.http.request({
      method: 'POST', url: GQL_URL, body: JSON.stringify(json), headers: await this.headers()
    })
    if (r.status === 401) throw new ErroAuth()
    if (r.status === 429) throw new ErroRateLimit()
    let dados: any
    try { dados = JSON.parse(r.text) } catch { throw new Error(`Resposta GQL inválida (HTTP ${r.status})`) }
    const erros: any[] = Array.isArray(dados) ? dados.flatMap((d) => d?.errors ?? []) : dados?.errors ?? []
    if (erros.some((e) => String(e?.message ?? '').toLowerCase() === 'unauthorized')) throw new ErroAuth()
    return dados
  }

  op<T = any>(nome: keyof typeof OPS, variables?: object): Promise<T> {
    return this.enviar(this.corpo(nome, variables))
  }

  /** Várias operações numa só requisição (array no corpo, como o TCPMv2 faz). */
  lote(ops: { nome: keyof typeof OPS; variables?: object }[]): Promise<any[]> {
    return this.enviar(ops.map((o) => this.corpo(o.nome, o.variables)))
  }
}
