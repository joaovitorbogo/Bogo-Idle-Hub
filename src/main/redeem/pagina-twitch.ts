// Troca da Twitch com molde que exige Client-Integrity (§6.3): o token de integridade expira e só o site gera um
// novo, então a troca roda de dentro de uma página twitch.tv OCULTA na partition da conta. A página pede um token
// novo em gql.twitch.tv/integrity (com o fetch do próprio site, que leva os headers anti-bot) e manda o molde.
import { BrowserWindow } from 'electron'
import type { StreamAccount } from '../../shared/types'
import { relogioReal, type Relogio } from '../../shared/relogio'

export interface PedidoPagina { method: string; url: string; headers: Record<string, string>; body?: string }
export interface RespostaPagina { ok: boolean; status: number; corpo: string; erro?: string; nota?: string }

type JanelaOculta = Pick<BrowserWindow, 'loadURL' | 'isDestroyed' | 'close' | 'on'> & {
  webContents: Pick<Electron.WebContents, 'executeJavaScript' | 'setAudioMuted' | 'isDestroyed'>
}

export interface OpcoesPagina {
  janela?: (partition: string) => JanelaOculta
  /** Espera depois do load para os scripts do site (inclusive o anti-bot) subirem. */
  esperaMs?: number
  ociosaMs?: number
  timeoutMs?: number
  relogio?: Relogio
}

const CANAL_OK = /^[A-Za-z0-9_]{1,40}$/

function janelaPadrao(partition: string): JanelaOculta {
  return new BrowserWindow({
    show: false, width: 1000, height: 700,
    webPreferences: { partition, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false }
  })
}

export function ehGqlTwitch(url: string): boolean {
  try { const u = new URL(url); return u.protocol === 'https:' && u.hostname === 'gql.twitch.tv' } catch { return false }
}

/** Roda no mundo da página (executeJavaScript): Authorization/X-Device-Id que faltarem vêm dos cookies do site. */
export function scriptTroca(p: PedidoPagina): string {
  return `(async () => {
    const P = ${JSON.stringify(p)};
    const h = Object.assign({}, P.headers);
    const achar = (n) => Object.keys(h).find((k) => k.toLowerCase() === n.toLowerCase());
    const cookie = (n) => { const m = document.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]*)')); return m ? decodeURIComponent(m[1]) : undefined; };
    if (!achar('Authorization')) { const t = cookie('auth-token'); if (t) h['Authorization'] = 'OAuth ' + t; }
    if (!achar('X-Device-Id')) { const d = cookie('unique_id'); if (d) h['X-Device-Id'] = d; }
    let integridade = 'não pedida';
    try {
      const ih = {};
      for (const n of ['Client-Id', 'Authorization', 'X-Device-Id', 'Client-Version', 'Client-Session-Id']) { const k = achar(n); if (k) ih[n] = h[k]; }
      const r = await fetch('https://gql.twitch.tv/integrity', { method: 'POST', headers: ih });
      const j = await r.json().catch(() => null);
      if (j && j.token) { h['Client-Integrity'] = j.token; integridade = 'token novo obtido'; }
      else integridade = 'falhou (HTTP ' + r.status + ')';
    } catch (e) { integridade = 'erro: ' + String((e && e.message) || e); }
    const r = await fetch(P.url, { method: P.method, headers: h, body: P.body });
    return { status: r.status, corpo: await r.text(), integridade };
  })()`
}

interface Pagina { w: JanelaOculta; pronta: Promise<void>; ocioso?: AbortController; fila: Promise<unknown> }

export class PaginaTwitch {
  private readonly paginas = new Map<string, Pagina>()
  private readonly janela: (partition: string) => JanelaOculta
  private readonly esperaMs: number
  private readonly ociosaMs: number
  private readonly timeoutMs: number
  private readonly relogio: Relogio

  constructor(opts: OpcoesPagina = {}) {
    this.janela = opts.janela ?? janelaPadrao
    this.esperaMs = opts.esperaMs ?? 5_000
    this.ociosaMs = opts.ociosaMs ?? 120_000
    this.timeoutMs = opts.timeoutMs ?? 50_000
    this.relogio = opts.relogio ?? relogioReal
  }

  /** Uma troca por vez por conta; a página fica aberta 2 min depois da última troca e fecha sozinha. */
  executar(conta: Pick<StreamAccount, 'id' | 'plataforma' | 'partition'>, canal: string, p: PedidoPagina): Promise<RespostaPagina> {
    if (conta.plataforma !== 'twitch' || !conta.partition.startsWith('persist:twitch-')) return Promise.resolve({ ok: false, status: 0, corpo: '', erro: 'conta Twitch inválida' })
    if (!ehGqlTwitch(p.url)) return Promise.resolve({ ok: false, status: 0, corpo: '', erro: 'URL fora de gql.twitch.tv' })
    const pg = this.pagina(conta.id, conta.partition, CANAL_OK.test(canal) ? canal : '')
    const r = pg.fila.then(() => this.rodar(conta.id, pg, p))
    pg.fila = r.catch(() => {})
    return r
  }

  fecharTodas(): void {
    for (const id of [...this.paginas.keys()]) this.fechar(id)
  }

  fechar(contaId: string): void {
    const pg = this.paginas.get(contaId)
    if (!pg) return
    this.paginas.delete(contaId)
    pg.ocioso?.abort()
    if (!pg.w.isDestroyed()) pg.w.close()
  }

  private pagina(contaId: string, partition: string, canal: string): Pagina {
    const atual = this.paginas.get(contaId)
    if (atual && !atual.w.isDestroyed()) return atual
    const w = this.janela(partition)
    try { w.webContents.setAudioMuted(true) } catch { /* sem áudio */ }
    const pronta = w.loadURL(`https://www.twitch.tv/${canal}`)
      .then(() => this.relogio.esperar(this.esperaMs))
    pronta.catch(() => {})
    const pg: Pagina = { w, pronta, fila: Promise.resolve() }
    w.on('closed', () => { if (this.paginas.get(contaId) === pg) { pg.ocioso?.abort(); this.paginas.delete(contaId) } })
    this.paginas.set(contaId, pg)
    return pg
  }

  private async rodar(contaId: string, pg: Pagina, p: PedidoPagina): Promise<RespostaPagina> {
    pg.ocioso?.abort()
    const limite = new AbortController()
    try {
      const tempo = this.relogio.esperar(this.timeoutMs, limite.signal).then((): never => { throw new Error('tempo esgotado na página oculta da Twitch') })
      const r = await Promise.race([
        pg.pronta.then(() => {
          if (pg.w.isDestroyed() || pg.w.webContents.isDestroyed()) throw new Error('página oculta fechada')
          return pg.w.webContents.executeJavaScript(scriptTroca(p), true) as Promise<{ status: number; corpo: string; integridade: string }>
        }),
        tempo
      ])
      return { ok: r.status >= 200 && r.status < 300, status: Number(r.status) || 0, corpo: String(r.corpo ?? ''), nota: `página oculta; Client-Integrity: ${r.integridade}` }
    } catch (e) {
      // Página com problema: fecha para a próxima troca abrir uma nova. A mensagem não leva valores de header.
      this.fechar(contaId)
      let erro = String((e as Error)?.message ?? e)
      for (const v of Object.values(p.headers)) if (v && v.length >= 8) erro = erro.split(v).join('***')
      return { ok: false, status: 0, corpo: '', erro }
    } finally {
      limite.abort()
      if (this.paginas.get(contaId) === pg) {
        const ocioso = new AbortController()
        pg.ocioso = ocioso
        this.relogio.esperar(this.ociosaMs, ocioso.signal).then(() => this.fechar(contaId), () => {})
      }
    }
  }
}
