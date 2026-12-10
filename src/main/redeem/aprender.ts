// Modo aprender (§6.3): o usuário troca a recompensa UMA vez à mão numa janela da partition da conta; o webRequest
// grava método, URL, headers úteis e corpo da requisição de troca, e o Redeemer passa a repetir esse molde.
// O molde (que pode ter o token da conta) vai só para o cofre: nunca para o painel nem para logs.
import { BrowserWindow, session, type Session } from 'electron'
import type { MoldeTroca, Plataforma, StreamAccount } from '../../shared/types'
import { WebRequestHub } from '../web-request-hub'

export interface AlvoMolde { rewardId: string; cost: number; channelId?: string; title?: string }
export interface AlvoAprender extends AlvoMolde { canal: string }

/** Headers da Twitch que o molde guarda (o resto, como Cookie e User-Agent, o Chromium/Http põem sozinhos). */
const HEADERS_TWITCH = ['client-id', 'client-integrity', 'client-version', 'x-device-id', 'authorization', 'content-type']
/** Headers da Kick que NÃO entram no molde: o Bearer é posto pela KickBridge; o resto é do navegador. */
const FORA_KICK = /^(cookie|user-agent|authorization|content-length|host|connection|accept-encoding|accept-language|priority|sec-ch-[a-z-]+|sec-fetch-[a-z-]+)$/i

const MARCADORES_TWITCH: Record<string, string> = {
  rewardID: '{{rewardId}}', cost: '{{cost}}', transactionID: '{{transactionId}}', channelID: '{{channelId}}', title: '{{title}}',
  // A descrição muda por recompensa: fixar a da troca ensinada dá PROPERTIES_MISMATCH nas outras.
  prompt: '{{prompt}}'
}

function ehObjeto(v: unknown): v is Record<string, any> { return !!v && typeof v === 'object' && !Array.isArray(v) }

/** Objeto que tem `rewardID` (variables.input, ou variables direto). */
function alvoTwitch(op: any): Record<string, any> | undefined {
  const v = op?.variables
  if (ehObjeto(v?.input) && 'rewardID' in v.input) return v.input
  if (ehObjeto(v) && 'rewardID' in v) return v
  return undefined
}

function extrairTwitch(d: { method: string; url: string; headers: Record<string, string>; corpo: string }, alvo: AlvoMolde): MoldeTroca | null {
  if (d.method.toUpperCase() !== 'POST') return null
  if (!/^https:\/\/gql\.twitch\.tv\/gql(?:[?#]|$)/.test(d.url)) return null
  let j: any
  try { j = JSON.parse(d.corpo) } catch { return null }
  const lista: any[] = Array.isArray(j) ? j : [j]
  const op = lista.find((o) => typeof o?.operationName === 'string' && o.operationName.includes('Redeem') &&
    String(alvoTwitch(o)?.rewardID) === alvo.rewardId)
  if (!op) return null
  const copia = structuredClone(op)
  const input = alvoTwitch(copia)!
  for (const [k, marcador] of Object.entries(MARCADORES_TWITCH)) if (k in input) input[k] = marcador
  const headers: Record<string, string> = {}
  for (const [k, v] of Object.entries(d.headers)) if (HEADERS_TWITCH.includes(k.toLowerCase())) headers[k] = v
  return { plataforma: 'twitch', method: 'POST', url: d.url, headers, body: JSON.stringify(Array.isArray(j) ? [copia] : copia) }
}

/** Troca, em qualquer profundidade, valores iguais ao rewardId por {{rewardId}} (e `cost` igual ao custo por {{cost}});
 *  `transaction_id` vira {{transactionId}}: repetir o capturado faz a Kick recusar como troca duplicada. */
function marcarKick(v: any, alvo: AlvoMolde): any {
  if (Array.isArray(v)) return v.map((x) => marcarKick(x, alvo))
  if (ehObjeto(v)) {
    const r: Record<string, any> = {}
    for (const [k, x] of Object.entries(v)) {
      r[k] = k === 'cost' && Number(x) === alvo.cost ? '{{cost}}'
        : /^transaction_?id$/i.test(k) && typeof x === 'string' ? '{{transactionId}}' : marcarKick(x, alvo)
    }
    return r
  }
  if ((typeof v === 'string' || typeof v === 'number') && String(v) === alvo.rewardId) return '{{rewardId}}'
  return v
}

function extrairKick(d: { method: string; url: string; headers: Record<string, string>; corpo: string }, alvo: AlvoMolde): MoldeTroca | null {
  if (d.method.toUpperCase() !== 'POST' || !alvo.rewardId) return null
  let u: URL
  try { u = new URL(d.url) } catch { return null }
  if (u.protocol !== 'https:' || !(u.hostname === 'kick.com' || u.hostname.endsWith('.kick.com'))) return null
  if (!/reward/i.test(u.pathname + u.search)) return null
  const naUrl = d.url.includes(alvo.rewardId)
  const noCorpo = (d.corpo ?? '').includes(alvo.rewardId)
  if (!naUrl && !noCorpo) return null
  // Só segmentos de caminho / valores de query iguais ao id (não troca um "55" que aparece dentro do nome do canal).
  u.pathname = u.pathname.split('/').map((s) => (decodeURIComponent(s) === alvo.rewardId ? '{{rewardId}}' : s)).join('/')
  for (const [k, v] of [...u.searchParams]) if (v === alvo.rewardId) u.searchParams.set(k, '{{rewardId}}')
  const url = u.toString().replace(/%7B%7BrewardId%7D%7D/g, '{{rewardId}}')
  let body = d.corpo ?? ''
  try { body = JSON.stringify(marcarKick(JSON.parse(body), alvo)) } catch { body = body.split(alvo.rewardId).join('{{rewardId}}') }
  const headers: Record<string, string> = {}
  for (const [k, v] of Object.entries(d.headers)) if (!FORA_KICK.test(k)) headers[k] = v
  return { plataforma: 'kick', method: 'POST', url, headers, body }
}

/** Reconhece a requisição de troca da recompensa `alvo` e a transforma em molde (ou null se não for ela). */
export function extrairMolde(plataforma: Plataforma, d: { method: string; url: string; headers: Record<string, string>; corpo: string }, alvo: AlvoMolde): MoldeTroca | null {
  return plataforma === 'twitch' ? extrairTwitch(d, alvo) : extrairKick(d, alvo)
}

/** Molde exige a página oculta da Twitch? (Client-Integrity expira; a página pede um novo.) */
export function exigeIntegridade(m: MoldeTroca): boolean {
  return Object.keys(m.headers).some((k) => k.toLowerCase() === 'client-integrity')
}

type JanelaAprender = Pick<BrowserWindow, 'loadURL' | 'isDestroyed' | 'close' | 'on' | 'setTitle' | 'focus'> & {
  webContents: Pick<Electron.WebContents, 'id' | 'on' | 'executeJavaScript' | 'isDestroyed'>
}

export interface OpcoesAprender {
  sessao?: (partition: string) => Session
  janela?: (partition: string, titulo: string) => JanelaAprender
}

function janelaPadrao(partition: string, titulo: string): JanelaAprender {
  return new BrowserWindow({
    width: 1100, height: 850, title: titulo, autoHideMenuBar: true,
    webPreferences: { partition, contextIsolation: true, sandbox: true, nodeIntegration: false }
  })
}

/** Faixa fixa no topo da página explicando o que fazer (texto via textContent: nada de HTML do usuário). */
function scriptFaixa(texto: string): string {
  return `(() => {
    const id = '__bogo_aprender';
    if (document.getElementById(id)) return;
    const d = document.createElement('div');
    d.id = id;
    d.textContent = ${JSON.stringify(texto)};
    d.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483647;background:#7c5cff;color:#fff;font:600 14px/1.4 system-ui,sans-serif;padding:8px 12px;text-align:center;pointer-events:none;box-shadow:0 2px 8px rgba(0,0,0,.4)';
    document.documentElement.appendChild(d);
  })()`
}

const CANAL_OK = /^[A-Za-z0-9_.-]{1,40}$/

export class ModoAprender {
  private readonly abertas = new Map<string, () => void>()
  private readonly sessao: (partition: string) => Session
  private readonly janela: (partition: string, titulo: string) => JanelaAprender

  constructor(opts: OpcoesAprender = {}) {
    this.sessao = opts.sessao ?? ((p) => session.fromPartition(p))
    this.janela = opts.janela ?? janelaPadrao
  }

  /** Fecha a janela do aprender da conta (se houver), p.ex. quando a conta é removida. */
  cancelar(contaId: string): void { this.abertas.get(contaId)?.() }

  /** Abre a janela da plataforma na partition da conta e espera a troca manual. Devolve a função que cancela.
   *  `aoFim(capturou)` roda quando a janela fecha (capturou ou o usuário fechou). */
  iniciar(conta: StreamAccount, alvo: AlvoAprender, aoMolde: (m: MoldeTroca) => void, aoFim?: (capturou: boolean) => void): () => void {
    this.abertas.get(conta.id)?.()
    if (!CANAL_OK.test(alvo.canal)) throw new Error('Canal inválido')
    const titulo = alvo.title ?? alvo.rewardId
    const texto = `Troque a recompensa '${titulo}' uma vez nesta janela. O Hub grava o formato da troca e fecha a janela sozinho.`
    const ses = this.sessao(conta.partition)
    const hub = WebRequestHub.de(ses)
    const w = this.janela(conta.partition, `Ensinar a troca — ${titulo}`)
    const wcId = w.webContents.id
    const filtro = conta.plataforma === 'twitch' ? ['https://gql.twitch.tv/gql*'] : ['*://kick.com/*', '*://*.kick.com/*']
    const corpos = new Map<number, { method: string; url: string; corpo: string }>()
    let capturou = false
    let fechado = false

    const tirarCorpo = hub.antesDeEnviar(filtro, (d) => {
      // Só a janela do modo aprender (a KickBridge e outras páginas da partition não contam).
      if (capturou || d.webContentsId !== wcId || d.method.toUpperCase() !== 'POST') return
      const partes = (d.uploadData ?? []).map((u) => (u.bytes ? Buffer.from(u.bytes).toString('utf8') : ''))
      corpos.set(d.id, { method: d.method, url: d.url, corpo: partes.join('') })
      if (corpos.size > 200) corpos.delete(corpos.keys().next().value!)
    })
    const tirarHeaders = hub.antesDosHeaders(filtro, (d) => {
      const c = corpos.get(d.id)
      if (!c || capturou) return undefined
      corpos.delete(d.id)
      const m = extrairMolde(conta.plataforma, { ...c, headers: d.requestHeaders }, alvo)
      if (m) {
        capturou = true
        try { aoMolde(m) } finally { setImmediate(fechar) }
      }
      return undefined
    })

    const limpar = () => {
      tirarCorpo(); tirarHeaders(); corpos.clear()
      if (this.abertas.get(conta.id) === fechar) this.abertas.delete(conta.id)
    }
    function fechar() {
      if (!w.isDestroyed()) w.close()
    }
    w.on('closed', () => {
      if (fechado) return
      fechado = true
      limpar()
      aoFim?.(capturou)
    })
    const faixa = () => { if (!w.webContents.isDestroyed()) void w.webContents.executeJavaScript(scriptFaixa(texto)).catch(() => {}) }
    w.webContents.on('did-finish-load', faixa)
    w.webContents.on('did-navigate-in-page', faixa)
    this.abertas.set(conta.id, fechar)
    const url = conta.plataforma === 'twitch' ? `https://www.twitch.tv/${alvo.canal}` : `https://kick.com/${alvo.canal}`
    void w.loadURL(url).catch(() => {})
    return fechar
  }
}
