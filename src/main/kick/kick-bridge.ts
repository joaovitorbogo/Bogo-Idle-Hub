// HTTP da Kick dentro da sessão Chromium da conta (persist:kick-<uuid>): o equivalente do
// curl_cffi impersonate=chrome do Kick Channel Points Miner, com os cookies reais (cf_clearance).
// O Bearer é o cookie session_token dessa partition e nunca sai do main (nem para o farm, nem para o painel, nem para logs).
import { BrowserWindow, session } from 'electron'
import { EventEmitter } from 'node:events'
import type { StreamAccount } from '../../shared/types'
import type { ProfileStore } from '../store/profile-store'
import { WebRequestHub } from '../web-request-hub'
import { uaChrome } from '../ua'
import { ehLoginGoogle, paginaSemGoogle, tokenKickValido } from './sem-google'

export interface PedidoKick { method: string; url: string; headers: Record<string, string>; body?: string }
export interface RespostaKick { ok: boolean; status: number; corpo: string; erro?: string }

/** O que o KickBridge usa de uma Session do Electron. */
export type SessaoKick = Pick<Electron.Session, 'fetch' | 'cookies' | 'getUserAgent' | 'setUserAgent' | 'webRequest' | 'clearStorageData'>
type JanelaKick = Pick<BrowserWindow, 'loadURL' | 'isDestroyed' | 'focus' | 'close' | 'on'>

export interface OpcoesKickBridge {
  sessao?: (partition: string) => SessaoKick
  janela?: (partition: string) => JanelaKick
}

const KICK = 'https://kick.com'
const TIMEOUT_MS = 25_000
const PREFIXO = 'X-Bogo-Ponte-'
/** Headers que o fetch do Chromium recusa (ERR_FAILED/ERR_BLOCKED_BY_CLIENT): vão disfarçados e voltam no onBeforeSendHeaders. */
const PROIBIDO = /^(origin|referer|sec-fetch-[a-z-]+)$/i

export { uaChrome }

export function embrulharHeaders(h: Record<string, string>): Record<string, string> {
  const r: Record<string, string> = {}
  for (const [k, v] of Object.entries(h)) r[PROIBIDO.test(k) ? PREFIXO + k : k] = v
  return r
}

const capitalizar = (nome: string) => nome.split('-').map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()).join('-')

/** Desfaz o embrulharHeaders: troca o header disfarçado pelo real (substituindo o que o Chromium pôs). Sem disfarce → undefined. */
export function restaurarHeaders(h: Record<string, string>, webContentsId?: number): Record<string, string> | undefined {
  if (webContentsId !== undefined && webContentsId !== null) return undefined // página/iframe: não é pedido da ponte
  const prefixo = PREFIXO.toLowerCase()
  const disfarcados = Object.keys(h).filter((k) => k.toLowerCase().startsWith(prefixo) && PROIBIDO.test(k.slice(prefixo.length)))
  if (disfarcados.length === 0) return undefined
  const r: Record<string, string> = { ...h }
  for (const k of disfarcados) {
    const real = capitalizar(k.slice(prefixo.length))
    for (const x of Object.keys(r)) if (x.toLowerCase() === real.toLowerCase()) delete r[x]
    r[real] = h[k]
    delete r[k]
  }
  return r
}

/** Só https://kick.com e subdomínios recebem o Bearer. */
function ehKick(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && (u.hostname === 'kick.com' || u.hostname.endsWith('.kick.com'))
  } catch { return false }
}

function janelaPadrao(partition: string): JanelaKick {
  return new BrowserWindow({
    width: 1000, height: 800, title: 'Kick', autoHideMenuBar: true,
    webPreferences: { partition, contextIsolation: true, sandbox: true, nodeIntegration: false }
  })
}

export class KickBridge extends EventEmitter {
  private readonly preparadas = new WeakSet<object>()
  private readonly janelas = new Map<string, JanelaKick>()
  private readonly sessao: (partition: string) => SessaoKick
  private readonly janela: (partition: string) => JanelaKick

  constructor(private readonly store: ProfileStore, opts: OpcoesKickBridge = {}) {
    super()
    this.sessao = opts.sessao ?? ((p) => session.fromPartition(p))
    this.janela = opts.janela ?? janelaPadrao
  }

  /** Bearer da conta: decodeURIComponent do cookie session_token de https://kick.com na partition. */
  async token(contaId: string): Promise<string | undefined> {
    const c = this.conta(contaId)
    return c ? this.tokenDe(this.preparar(c.partition)) : undefined
  }

  async executar(contaId: string, r: PedidoKick): Promise<RespostaKick> {
    const c = this.conta(contaId)
    if (!c) {
      const x = this.store.dados.contas.find((y) => y.id === contaId)
      const erro = x && x.plataforma === 'kick' ? 'partition inválida' : 'conta Kick não encontrada'
      return { ok: false, status: 0, corpo: '', erro }
    }
    if (!ehKick(r.url)) return { ok: false, status: 0, corpo: '', erro: 'URL fora da Kick' }
    const ses = this.preparar(c.partition)
    const token = await this.tokenDe(ses)
    if (!token) return { ok: false, status: 401, corpo: '', erro: 'sem sessão da Kick (faça login)' }
    const headers = { ...embrulharHeaders(r.headers ?? {}), Authorization: `Bearer ${token}` }
    try {
      const res = await ses.fetch(r.url, {
        method: r.method, headers, credentials: 'include', signal: AbortSignal.timeout(TIMEOUT_MS),
        ...(r.body !== undefined ? { body: r.body } : {})
      })
      const corpo = await res.text()
      return { ok: res.ok, status: res.status, corpo }
    } catch (e) {
      const msg = String((e as Error)?.message ?? e).split(token).join('***')
      return { ok: false, status: 0, corpo: '', erro: msg }
    }
  }

  /** Janela 1000×800 em kick.com/login na partition da conta. Quando o cookie session_token aparece,
   *  lê o usuário (GET /api/v1/user), salva em conta.usuario/userId e fecha. Também serve para "Resolver" o Cloudflare. */
  abrirLogin(contaId: string): BrowserWindow {
    const c = this.conta(contaId)
    if (!c) throw new Error('Conta Kick não encontrada')
    const aberta = this.janelas.get(contaId)
    if (aberta && !aberta.isDestroyed()) { aberta.focus(); return aberta as BrowserWindow }
    const ses = this.preparar(c.partition)
    const w = this.janela(c.partition)
    this.janelas.set(contaId, w)
    let lido = false
    let lendo = false
    const ler = async (): Promise<void> => {
      if (lendo || lido) return
      lendo = true
      try { lido = !!(await this.lerUsuario(contaId)) } finally { lendo = false }
    }
    const aoMudar = (_e: unknown, cookie: Electron.Cookie, _causa: string, removido: boolean) => {
      if (removido || cookie.name !== 'session_token' || !/(^|\.)kick\.com$/.test(cookie.domain ?? '')) return
      void ler().then(() => { if (lido && !w.isDestroyed()) w.close() })
    }
    ses.cookies.on('changed', aoMudar)
    w.on('closed', () => {
      ses.cookies.removeListener('changed', aoMudar)
      if (this.janelas.get(contaId) === w) this.janelas.delete(contaId)
      // Fechou à mão depois de logar sem o cookie mudar (ex.: já estava logado): tenta ler mesmo assim.
      void ler().catch(() => {}).finally(() => this.emit('fechou', contaId))
    })
    this.semGoogle(w)
    void w.loadURL(`${KICK}/login`).catch(() => {})
    return w as BrowserWindow
  }

  /**
   * "Entrar com token do navegador": grava o session_token colado (o mesmo cookie que o login normal cria) na
   * partition da conta e confere com /api/v1/user. Recusado → apaga o cookie. O token nunca aparece no erro.
   */
  async entrarComToken(contaId: string, bruto: unknown): Promise<string> {
    const c = this.conta(contaId)
    if (!c) throw new Error('Conta Kick não encontrada')
    const valor = tokenKickValido(bruto)
    if (!valor) throw new Error('Token inválido: copie o valor inteiro do cookie session_token de https://kick.com')
    const ses = this.preparar(c.partition)
    const umAno = Math.floor(Date.now() / 1000) + 365 * 24 * 3600
    await ses.cookies.set({ url: KICK, name: 'session_token', value: valor, domain: 'kick.com', path: '/', secure: true, sameSite: 'lax', expirationDate: umAno })
    const usuario = await this.lerUsuario(contaId).catch(() => undefined)
    if (usuario) return usuario
    await ses.cookies.remove(KICK, 'session_token').catch(() => {})
    throw new Error('A Kick não aceitou esse token (expirado ou incompleto). Entre de novo no navegador e copie outra vez.')
  }

  /** Google na janela da Kick (navegação, redirecionamento ou popup) vira a página-guia (ver sem-google.ts). */
  private semGoogle(w: JanelaKick): void {
    const wc = (w as Partial<BrowserWindow>).webContents
    if (!wc) return
    const guia = () => { if (!w.isDestroyed()) void wc.loadURL(paginaSemGoogle()).catch(() => {}) }
    const barrar = (e: { preventDefault: () => void }, url: string) => {
      if (!ehLoginGoogle(url)) return
      e.preventDefault()
      guia()
    }
    wc.on('will-navigate', barrar)
    wc.on('will-redirect', barrar)
    wc.setWindowOpenHandler(({ url }) => {
      if (!ehLoginGoogle(url)) return { action: 'allow' }
      guia()
      return { action: 'deny' }
    })
  }

  /** Conta Kick removida: fecha a janela e apaga cookies/dados da partition (sem sessão órfã no disco). */
  async descartar(c: Pick<StreamAccount, 'id' | 'partition'>): Promise<void> {
    if (!c.partition.startsWith('persist:kick-')) return
    const w = this.janelas.get(c.id)
    this.janelas.delete(c.id)
    if (w && !w.isDestroyed()) w.close()
    try { await this.sessao(c.partition).clearStorageData() } catch { /* nada a apagar */ }
  }

  // ---------- internos ----------

  private conta(contaId: string): StreamAccount | undefined {
    const c = this.store.dados.contas.find((x) => x.id === contaId)
    return c && c.plataforma === 'kick' && c.partition.startsWith('persist:kick-') ? c : undefined
  }

  /** Uma vez por sessão: User-Agent de Chrome, cookies que o miner põe e o gancho que restaura os headers proibidos. */
  private preparar(partition: string): SessaoKick {
    const ses = this.sessao(partition)
    if (this.preparadas.has(ses)) return ses
    this.preparadas.add(ses)
    ses.setUserAgent(uaChrome(ses.getUserAgent()), 'en-US,en')
    WebRequestHub.de(ses as Electron.Session).antesDosHeaders(['*://kick.com/*', '*://*.kick.com/*'], (d) => restaurarHeaders(d.requestHeaders, d.webContentsId))
    for (const [name, value] of [['showMatureContent', 'true'], ['USER_LOCALE', 'en']]) {
      void ses.cookies.set({ url: KICK, domain: 'kick.com', name, value }).catch(() => {})
    }
    return ses
  }

  private async tokenDe(ses: SessaoKick): Promise<string | undefined> {
    let v: string | undefined
    try { v = (await ses.cookies.get({ url: KICK, name: 'session_token' }))[0]?.value } catch { return undefined }
    if (!v) return undefined
    try { return decodeURIComponent(v) } catch { return v }
  }

  private async lerUsuario(contaId: string): Promise<string | undefined> {
    const r = await this.executar(contaId, { method: 'GET', url: `${KICK}/api/v1/user`, headers: { Accept: 'application/json, text/plain, */*' } })
    if (!r.ok) return undefined
    let j: any
    try { j = JSON.parse(r.corpo) } catch { return undefined }
    const usuario = j?.username ?? j?.data?.username
    const id = j?.id ?? j?.data?.id
    if (!usuario) return undefined
    const c = this.conta(contaId)
    if (!c) return undefined // removida enquanto lia
    const userId = id !== undefined && id !== null ? String(id) : c.userId
    if (c.usuario !== usuario || c.userId !== userId) this.store.salvarConta({ ...c, usuario: String(usuario), userId })
    this.emit('login', contaId, String(usuario))
    return String(usuario)
  }
}
