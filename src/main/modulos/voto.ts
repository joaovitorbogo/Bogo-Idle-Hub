import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app, BrowserWindow, ipcMain, session, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { CANAL_VOTO, type SiteLogin } from '../../shared/ipc'
import { CHAVE_OP_AUTO, CHAVE_OP_VOTO, JOGO_ONEPIECE, SITES_VOTO_OP, normalizarOpAuto, statusVotoOpDe, type SiteVotoOp } from '../../shared/onepiece'
import type { EventoHub, Profile } from '../../shared/types'
import type { ProfileStore } from '../store/profile-store'
import { MaquinaVoto, sessaoIdlehub, type UltimoVoto } from './voto-maquina'
import { chaveVotoOp, infoVotoOpDe, liberadoOp, siteDaChave, urlVotoOp, type InfoVotoOp } from './voto-op'
import type { StoreModulos } from './store-modulos'

/** Sem o voto terminar em 3 min, a janela aparece para o usuário resolver (Cloudflare, login). */
export const LIMITE_VOTO_MS = 3 * 60_000
const TEXTO_MAX = 300

const INICIO_SITE: Record<SiteLogin, string> = { idlehub: 'https://idlehub.io/', topidle: 'https://topidle.com/' }
const NOME_SITE: Record<SiteVotoOp | 'pokeidle', string> = { pokeidle: 'IdleHub', idlehub: 'IdleHub', topidle: 'TopIdle' }

export interface DepsVoto {
  store: ProfileStore
  modulos: StoreModulos
  /** Registra uma ação de chrome.runtime.sendMessage vinda da página do jogo (ModulosHost.registrarAcao). */
  registrarAcao: (action: string, fn: (perfilId: string, msg: Record<string, unknown>) => unknown) => void
  log: { registrar(e: Omit<EventoHub, 'ts'>): unknown }
  /** O voto desta conta deu certo naquele site (marca o objetivo automático do voto). */
  votou?: (perfilId: string, site: SiteVotoOp | 'pokeidle') => void
  /** Pasta modulos/pokeidle-hub. */
  raiz: string
  /** Pasta modulos/onepiece (padrão: ao lado da raiz): o topidle.js do voto no TopIdle. */
  raizOnePiece?: string
  /** Arquivo do preload idlehub.cjs. */
  preload: string
  agora?: () => number
  /** Nos modos de fumaça: a janela nunca aparece (só conta quantas vezes foi pedida). */
  suprimirJanelas?: boolean
  /** Só o smoke troca o endereço da página de voto. */
  urlDe?: (urlPadrao: string) => string
  limiteMs?: number
  /** Só os testes trocam: cria a janela oculta do perfil. */
  criarJanela?: (perfil: Profile, preload: string) => JanelaVoto
  /**
   * "Testar voto agora": pergunta à página do jogo (ação VOTO_INFO) o que ela sabe do voto — no PokeIdle o nick e o
   * link oficiais (voto/jogo.js), no One Piece o id, o nick e a situação de cada site (onepiece/auto.js).
   * undefined quando a conta não está aberta ou o script não está na página.
   */
  infoDoJogo?: (perfilId: string) => Promise<unknown>
  /** Só os testes trocam: os cookies do idlehub.io na partition da conta. */
  cookiesIdlehub?: (partition: string) => Promise<{ name: string; expirationDate?: number }[]>
  /** Só os testes trocam: o `GET https://topidle.com/api/me` na partition da conta ({ user } com login). */
  meTopidle?: (partition: string) => Promise<unknown>
}

/** O que o serviço usa da janela de voto (o teste injeta uma falsa). */
export interface JanelaVoto {
  id: number
  show(): void
  focus(): void
  close(): void
  isDestroyed(): boolean
  aoFechar(cb: () => void): void
  carregar(url: string): Promise<void>
}

interface Janela { win: JanelaVoto; timer: ReturnType<typeof setTimeout>; avisou: boolean; url: string }

/**
 * Voto automático: a página do jogo avisa, a MaquinaVoto decide e uma janela OCULTA na partition da conta abre a
 * página de voto, onde um script do Hub conclui. A janela só aparece quando precisa do usuário (desafio da
 * Cloudflare, login) ou passou do tempo limite.
 * - PokeIdle: VOTO_DISPONIVEL (voto/jogo.js) → idlehub.io, com voto/idlehub.js. Chave = id da conta.
 * - One Piece Idle: OP_VOTO (onepiece/auto.js) → TopIdle (onepiece/topidle.js) e IdleHub (voto/idlehub.js), cada
 *   site com a sua chave (chaveVotoOp), a sua janela e o seu horário (gravado em hub_op_voto).
 */
export class ServicoVoto {
  readonly maquina: MaquinaVoto
  private readonly janelas = new Map<string, Janela>()
  private readonly entradas = new Map<string, BrowserWindow>()
  private readonly codigos = new Map<string, string>()
  /** Último valor visto do "Votar sozinho" do One Piece por conta (o horário só zera quando ele liga). */
  private readonly votarOp = new Map<string, boolean>()
  private conhecidos: Set<string>
  /** Quantas vezes a janela de voto foi mostrada (ou teria sido, com as janelas suprimidas). */
  mostradas = 0

  constructor(private readonly d: DepsVoto) {
    const agora = d.agora ?? Date.now
    const inicial: Record<string, { proxima: number; ultimo?: UltimoVoto }> = {}
    for (const p of d.store.dados.perfis) {
      const s = d.modulos.get(p.id, { voto_proxima: 0, voto_ultimo: null, [CHAVE_OP_VOTO]: null, [CHAVE_OP_AUTO]: null })
      inicial[p.id] = { proxima: Number(s.voto_proxima) || 0, ultimo: (s.voto_ultimo as UltimoVoto | null) ?? undefined }
      for (const [site, st] of Object.entries(statusVotoOpDe(s[CHAVE_OP_VOTO]))) inicial[chaveVotoOp(p.id, site as SiteVotoOp)] = st
      this.votarOp.set(p.id, normalizarOpAuto(s[CHAVE_OP_AUTO]).votar)
    }
    this.maquina = new MaquinaVoto(agora, inicial)
    this.conhecidos = new Set(d.store.dados.perfis.map((p) => p.id))

    d.registrarAcao('VOTO_DISPONIVEL', (perfilId, msg) => this.disponivel(perfilId, msg.nick, msg.url))
    d.registrarAcao('OP_VOTO', (perfilId, msg) => this.disponivelOp(perfilId, msg))
    ipcMain.on(CANAL_VOTO.codigo, (e: IpcMainEvent) => {
      try {
        const chave = this.janelaDe(e.sender.id)
        e.returnValue = chave ? this.lerCodigo(siteDaChave(chave).site) : null
      } catch (err) {
        console.error('Voto: falha ao ler o script:', (err as Error).message)
        e.returnValue = null
      }
    })
    ipcMain.handle(CANAL_VOTO.mensagem, (e: IpcMainInvokeEvent, msg: unknown) => this.mensagem(e.sender.id, msg))

    // Ligar o voto ou o passe zera o horário (como o popup da extensão).
    d.modulos.on('mudou', (perfilId: string, ch: Record<string, { newValue?: unknown }>) => {
      if (ch.hub_voto_auto?.newValue === true) { this.maquina.zerar(perfilId); this.gravar(perfilId) }
      if (ch.hub_passe_auto?.newValue === true) d.modulos.set(perfilId, { passe_proxima: 0 })
      // One Piece: o "Votar sozinho" acabou de ligar (a config muda por inteiro a cada ajuste do editor).
      if (ch[CHAVE_OP_AUTO]) {
        const votar = normalizarOpAuto(ch[CHAVE_OP_AUTO].newValue).votar
        if (votar && !this.votarOp.get(perfilId)) {
          for (const site of SITES_VOTO_OP) this.maquina.zerar(chaveVotoOp(perfilId, site))
          this.gravarOp(perfilId)
        }
        this.votarOp.set(perfilId, votar)
      }
    })
    d.store.on('mudou', () => {
      const ids = new Set(d.store.dados.perfis.map((p) => p.id))
      for (const id of this.conhecidos) {
        if (ids.has(id)) continue
        for (const chave of [id, ...SITES_VOTO_OP.map((s) => chaveVotoOp(id, s))]) { this.fechar(chave); this.maquina.esquecer(chave) }
        this.votarOp.delete(id)
      }
      this.conhecidos = ids
      for (const [chave, w] of this.entradas) {
        if (!ids.has(chave.slice(0, chave.lastIndexOf('|')))) { this.entradas.delete(chave); if (!w.isDestroyed()) w.close() }
      }
    })
  }

  private votarOpLigado(perfilId: string): boolean {
    return normalizarOpAuto(this.d.modulos.get(perfilId, { [CHAVE_OP_AUTO]: null })[CHAVE_OP_AUTO]).votar
  }

  /** Há janela de voto da conta aberta (o PokeIdle; com `site`, a do One Piece naquele site). */
  janelaAberta(perfilId: string, site?: SiteVotoOp): boolean { return this.janelas.has(site ? chaveVotoOp(perfilId, site) : perfilId) }

  /**
   * A conta já entrou no site? idlehub.io: cookie de sessão na partition; TopIdle: o `/api/me` da partition devolve o
   * usuário. O painel esconde o "Entrar" quando sim.
   */
  async logado(perfilId: string, site: SiteLogin = 'idlehub'): Promise<boolean> {
    const perfil = this.d.store.dados.perfis.find((p) => p.id === perfilId)
    if (!perfil) return false
    try {
      if (site === 'topidle') {
        const me = await (this.d.meTopidle ?? meTopidle)(perfil.partition)
        return !!(me && typeof me === 'object' && (me as Record<string, unknown>).user)
      }
      const ler = this.d.cookiesIdlehub ?? ((partition: string) => session.fromPartition(partition).cookies.get({ url: 'https://idlehub.io/' }))
      return sessaoIdlehub(await ler(perfil.partition), (this.d.agora ?? Date.now)())
    } catch { return false }
  }

  /** "Entrar no idlehub.io / TopIdle nesta conta": janela visível na partition do perfil, para o login valer para o voto. */
  entrar(perfilId: string, site: SiteLogin = 'idlehub'): void {
    const perfil = this.d.store.dados.perfis.find((p) => p.id === perfilId)
    if (!perfil) throw new Error('Perfil não encontrado')
    const chave = `${perfilId}|${site}`
    const atual = this.entradas.get(chave)
    if (atual && !atual.isDestroyed()) { atual.show(); atual.focus(); return }
    const w = new BrowserWindow({
      width: 1000, height: 760, title: `${NOME_SITE[site]} — ${perfil.apelido}`, autoHideMenuBar: true,
      show: !this.d.suprimirJanelas,
      webPreferences: { partition: perfil.partition, contextIsolation: true, sandbox: true, nodeIntegration: false }
    })
    this.entradas.set(chave, w)
    w.on('closed', () => { if (this.entradas.get(chave) === w) this.entradas.delete(chave) })
    // Aberta sem login: fecha sozinha quando o login der certo. O TopIdle entra sem trocar de página (Google), então
    // confere de tempos em tempos além de a cada navegação. Aberta já logada ("trocar conta") fica até a pessoa fechar.
    void this.logado(perfilId, site).then((ja) => {
      if (ja || w.isDestroyed()) return
      let feito = false
      const conferir = () => {
        void this.logado(perfilId, site).then((ok) => {
          if (!ok || feito || w.isDestroyed()) return
          feito = true
          this.d.log.registrar({ tipo: 'info', texto: `Login no ${NOME_SITE[site]} feito: o voto automático usa esta conta`, perfilId })
          w.close()
        })
      }
      w.webContents.on('did-navigate', conferir)
      const ciclo = setInterval(conferir, 3000)
      w.on('closed', () => clearInterval(ciclo))
    })
    void w.loadURL(INICIO_SITE[site])
  }

  /** Fecha tudo (saída da app ou fim do smoke). */
  encerrar(): void {
    for (const chave of [...this.janelas.keys()]) this.fechar(chave)
    for (const w of this.entradas.values()) if (!w.isDestroyed()) w.close()
    this.entradas.clear()
  }

  /**
   * "Testar voto agora" (painel): pede ao jogo o que ele sabe do voto e abre a página de voto já à vista, sem olhar o
   * horário nem se o voto automático está ligado. O resultado grava como um voto qualquer. No One Piece abre os sites
   * que o servidor do jogo ligou (TopIdle e/ou IdleHub).
   */
  async testar(perfilId: string): Promise<{ nick: string }> {
    const perfil = this.d.store.dados.perfis.find((p) => p.id === perfilId)
    if (!perfil) throw new Error('Perfil não encontrado')
    const resposta = await this.d.infoDoJogo?.(perfilId).catch(() => undefined)
    if (perfil.gameId === JOGO_ONEPIECE) return this.testarOp(perfilId, resposta)
    const info = resposta as Record<string, unknown> | undefined
    const nick = typeof info?.nick === 'string' ? info.nick.trim() : ''
    if (!nick || nick.length > 64) {
      throw new Error('Não deu para ler o nick do voto: abra a conta, entre no jogo e ligue o "Voto automático" nos módulos')
    }
    this.descartar(perfilId)
    this.maquina.janelaFechada(perfilId)
    const r = this.maquina.testar(perfilId, nick, info?.url)
    this.abrir(perfilId, this.d.urlDe ? this.d.urlDe(r.abrir) : r.abrir, true)
    this.d.log.registrar({ tipo: 'info', texto: `Teste do voto no IdleHub aberto (nick ${nick})`, perfilId })
    return { nick }
  }

  private testarOp(perfilId: string, resposta: unknown): { nick: string } {
    const info = infoVotoOpDe(resposta)
    if (!info) throw new Error('Não deu para ler a conta do jogo: abra a conta e entre no One Piece Idle')
    const sites = SITES_VOTO_OP.map((site) => ({ site, url: info[site]?.ligado ? urlVotoOp(site, info) : null })).filter((s) => s.url)
    if (!sites.length) throw new Error('O Vote e Ganhe não está ligado no servidor do jogo (nem no TopIdle nem no IdleHub)')
    for (const { site, url } of sites) {
      const chave = chaveVotoOp(perfilId, site)
      this.descartar(chave)
      this.maquina.janelaFechada(chave)
      this.maquina.testar(chave, info.nick)
      this.abrir(chave, this.d.urlDe ? this.d.urlDe(url!) : url!, true)
    }
    this.d.log.registrar({ tipo: 'info', texto: `Teste do voto aberto: ${sites.map((s) => NOME_SITE[s.site]).join(' e ')} (conta ${info.id})`, perfilId })
    return { nick: info.nick }
  }

  private disponivel(perfilId: string, nick: unknown, url?: unknown): { ok: boolean } {
    if (typeof nick !== 'string' || !nick.trim() || nick.length > 64) return { ok: false }
    const ligado = this.d.modulos.get(perfilId, { hub_voto_auto: false }).hub_voto_auto === true
    const r = this.maquina.disponivel(perfilId, nick.trim(), ligado, url)
    if (!r) return { ok: true }
    this.gravar(perfilId)
    // Janela de uma falha anterior ainda à vista: some antes da nova (nunca duas por perfil).
    this.descartar(perfilId)
    this.abrir(perfilId, this.d.urlDe ? this.d.urlDe(r.abrir) : r.abrir)
    return { ok: true }
  }

  /** One Piece: abre o voto em cada site que o servidor do jogo liberou (com o "Votar sozinho" ligado na conta). */
  private disponivelOp(perfilId: string, msg: unknown): { ok: boolean } {
    const info: InfoVotoOp | null = infoVotoOpDe(msg)
    if (!info) return { ok: false }
    const ligado = this.votarOpLigado(perfilId)
    const agora = (this.d.agora ?? Date.now)()
    for (const site of SITES_VOTO_OP) {
      if (!liberadoOp(info[site], agora)) continue
      const url = urlVotoOp(site, info)
      const chave = chaveVotoOp(perfilId, site)
      if (!url || !this.maquina.reservar(chave, ligado)) continue
      this.gravar(chave)
      this.descartar(chave)
      this.abrir(chave, this.d.urlDe ? this.d.urlDe(url) : url)
    }
    return { ok: true }
  }

  /** `visivel`: a janela do "Testar voto agora" já nasce à vista (a automática só aparece se precisar). */
  private abrir(chave: string, url: string, visivel = false): void {
    const perfil = this.d.store.dados.perfis.find((p) => p.id === siteDaChave(chave).perfilId)
    if (!perfil) { this.maquina.janelaFechada(chave); return }
    const win = (this.d.criarJanela ?? janelaOculta)(perfil, this.d.preload)
    const timer = setTimeout(() => this.precisaAtencao(chave), this.d.limiteMs ?? LIMITE_VOTO_MS)
    this.janelas.set(chave, { win, timer, avisou: false, url })
    if (visivel && !this.d.suprimirJanelas) { win.show(); win.focus() }
    // Usuário fechando a janela: mesmo caminho de qualquer outro fechamento (libera a máquina uma vez).
    win.aoFechar(() => { if (this.janelas.get(chave)?.win === win) this.fechar(chave) })
    void win.carregar(url).catch((e: Error) => {
      // Página que não carrega: o horário (30 min) já vale; libera o perfil.
      console.warn('Voto: a página não carregou:', e.message)
      if (this.janelas.get(chave)?.win === win) this.fechar(chave)
    })
  }

  private mensagem(wcId: number, msg: unknown): unknown {
    const chave = this.janelaDe(wcId)
    if (!chave) throw new Error('Remetente que não é uma janela de voto')
    const { perfilId, site } = siteDaChave(chave)
    const m = (msg && typeof msg === 'object' ? msg : {}) as Record<string, unknown>
    switch (m.action) {
      // `url`: o endereço que a janela abriu (o topidle.js volta para ele depois de um login que trocou de página).
      case 'VOTO_AUTO_PERGUNTA': return { auto: true, url: this.janelas.get(chave)?.url }
      case 'VOTO_AUTO_ATENCAO': this.precisaAtencao(chave); return undefined
      case 'VOTO_AUTO_FIM': {
        const ok = m.ok === true
        const texto = String(m.texto ?? '').slice(0, TEXTO_MAX)
        const r = this.maquina.fim(chave, ok, texto)
        this.gravar(chave)
        if (ok) { this.d.log.registrar({ tipo: 'info', texto: `Voto enviado no ${NOME_SITE[site]}`, perfilId }); this.d.votou?.(perfilId, site) }
        const j = this.janelas.get(chave)
        if (j) clearTimeout(j.timer) // o resultado chegou: o limite de 3 min não vale mais
        // `mostrar: false`: falha que não pede ninguém (o site não abriu o voto porque já votou hoje).
        if (r.fechar || m.mostrar === false) this.descartar(chave)
        else if (r.mostrar) this.precisaAtencao(chave)
        return undefined
      }
      default: return undefined
    }
  }

  /** Traz a janela à frente e avisa uma vez por janela. */
  private precisaAtencao(chave: string): void {
    const j = this.janelas.get(chave)
    if (!j || j.win.isDestroyed()) return
    this.mostradas++
    if (!this.d.suprimirJanelas) { j.win.show(); j.win.focus() }
    if (!j.avisou) {
      j.avisou = true
      const { perfilId, site } = siteDaChave(chave)
      this.d.log.registrar({ tipo: 'precisa_atencao', texto: `Voto no ${NOME_SITE[site]} precisa de você`, perfilId })
    }
  }

  /** Todo fechamento passa por aqui: limpa o timer, solta a janela e libera a máquina (uma vez só). */
  private fechar(chave: string): void {
    if (this.descartar(chave)) this.maquina.janelaFechada(chave)
  }

  /** Tira a janela da chave (timer e janela) sem mexer na máquina; false se não havia janela. */
  private descartar(chave: string): boolean {
    const j = this.janelas.get(chave)
    if (!j) return false
    clearTimeout(j.timer)
    this.janelas.delete(chave)
    if (!j.win.isDestroyed()) j.win.close()
    return true
  }

  private janelaDe(wcId: number): string | undefined {
    for (const [chave, j] of this.janelas) if (!j.win.isDestroyed() && j.win.id === wcId) return chave
    return undefined
  }

  /** Grava o estado da chave: o PokeIdle em voto_proxima/voto_ultimo, o One Piece no hub_op_voto da conta. */
  private gravar(chave: string): void {
    const { perfilId, site } = siteDaChave(chave)
    if (site !== 'pokeidle') { this.gravarOp(perfilId); return }
    const e = this.maquina.estado(perfilId)
    this.d.modulos.set(perfilId, e.ultimo ? { voto_proxima: e.proxima, voto_ultimo: e.ultimo } : { voto_proxima: e.proxima })
  }

  private gravarOp(perfilId: string): void {
    const st: Record<string, unknown> = {}
    for (const site of SITES_VOTO_OP) {
      const e = this.maquina.estado(chaveVotoOp(perfilId, site))
      st[site] = e.ultimo ? { proxima: e.proxima, ultimo: e.ultimo } : { proxima: e.proxima }
    }
    this.d.modulos.set(perfilId, { [CHAVE_OP_VOTO]: st })
  }

  /** O script da página de voto: idlehub.io (PokeIdle e One Piece) ou TopIdle (One Piece). */
  private lerCodigo(site: SiteVotoOp | 'pokeidle'): string {
    const [raiz, pasta, nome] = site === 'topidle'
      ? [this.d.raizOnePiece ?? join(dirname(this.d.raiz), 'onepiece'), '', 'topidle.js']
      : [this.d.raiz, 'voto', 'idlehub.js']
    const arquivo = join(raiz, pasta, nome)
    let c = this.codigos.get(arquivo)
    if (c === undefined) {
      c = readFileSync(arquivo, 'utf8').replace(/^﻿/, '') + `\n//# sourceURL=bogo-modulos://${pasta || 'onepiece'}/${nome}`
      this.codigos.set(arquivo, c)
    }
    return c
  }
}

/** `GET https://topidle.com/api/me` com os cookies da partition da conta ({ user: null } sem login). */
async function meTopidle(partition: string): Promise<unknown> {
  const r = await session.fromPartition(partition).fetch('https://topidle.com/api/me', {
    cache: 'no-store', credentials: 'include', useSessionCookies: true
  } as RequestInit & { useSessionCookies: boolean })
  return r.ok ? r.json() : null
}

/** Janela de voto de verdade: oculta, na partition da conta, com o preload idlehub. */
function janelaOculta(perfil: Profile, preload: string): JanelaVoto {
  const w = new BrowserWindow({
    width: 520, height: 720, title: `Voto — ${perfil.apelido}`, autoHideMenuBar: true, show: false,
    webPreferences: { partition: perfil.partition, preload, contextIsolation: true, sandbox: true,
      nodeIntegration: false, backgroundThrottling: false }
  })
  // O UA ORIGINAL do Electron, não o "Chrome" que a sessão da conta usa (game-view-manager, por causa do login do
  // Google): o session.setUserAgent não chega ao iframe da Cloudflare (outro processo), que continua vendo
  // "Electron/x". Página e iframe com UAs diferentes = robô para o Turnstile (erro 600010), até com o clique manual.
  w.webContents.setUserAgent(app.userAgentFallback)
  return {
    id: w.webContents.id,
    show: () => w.show(), focus: () => w.focus(), close: () => w.close(), isDestroyed: () => w.isDestroyed(),
    aoFechar: (cb) => { w.on('closed', cb) },
    carregar: (url) => w.loadURL(url)
  }
}
