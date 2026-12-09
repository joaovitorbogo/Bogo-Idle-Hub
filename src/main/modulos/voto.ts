import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, session, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { CANAL_VOTO } from '../../shared/ipc'
import type { EventoHub, Profile } from '../../shared/types'
import type { ProfileStore } from '../store/profile-store'
import { MaquinaVoto, sessaoIdlehub, type UltimoVoto } from './voto-maquina'
import type { StoreModulos } from './store-modulos'

/** Sem o voto terminar em 3 min, a janela aparece para o usuário resolver (Cloudflare, login). */
export const LIMITE_VOTO_MS = 3 * 60_000
const TEXTO_MAX = 300

export interface DepsVoto {
  store: ProfileStore
  modulos: StoreModulos
  /** Registra uma ação de chrome.runtime.sendMessage vinda da página do jogo (ModulosHost.registrarAcao). */
  registrarAcao: (action: string, fn: (perfilId: string, msg: Record<string, unknown>) => unknown) => void
  log: { registrar(e: Omit<EventoHub, 'ts'>): unknown }
  /** O voto desta conta deu certo (marca o objetivo automático "Votar no idlehub.io"). */
  votou?: (perfilId: string) => void
  /** Pasta modulos/pokeidle-hub. */
  raiz: string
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
   * "Testar voto agora": pergunta à página do jogo (voto/jogo.js, ação VOTO_INFO) o nick e o link oficiais do voto.
   * undefined quando a conta não está aberta ou o módulo de voto não está injetado.
   */
  infoDoJogo?: (perfilId: string) => Promise<unknown>
  /** Só os testes trocam: os cookies do idlehub.io na partition da conta. */
  cookiesIdlehub?: (partition: string) => Promise<{ name: string; expirationDate?: number }[]>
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

interface Janela { win: JanelaVoto; timer: ReturnType<typeof setTimeout>; avisou: boolean }

/**
 * Voto automático no IdleHub: a página do jogo avisa (VOTO_DISPONIVEL), a MaquinaVoto decide e uma janela
 * OCULTA na partition da conta abre idlehub.io; voto/idlehub.js (sem alteração) preenche e conclui. A janela
 * só aparece quando precisa do usuário (desafio da Cloudflare, login) ou passou do tempo limite.
 */
export class ServicoVoto {
  readonly maquina: MaquinaVoto
  private readonly janelas = new Map<string, Janela>()
  private readonly entradas = new Map<string, BrowserWindow>()
  private codigo: string | undefined
  private conhecidos: Set<string>
  /** Quantas vezes a janela de voto foi mostrada (ou teria sido, com as janelas suprimidas). */
  mostradas = 0

  constructor(private readonly d: DepsVoto) {
    const agora = d.agora ?? Date.now
    const inicial: Record<string, { proxima: number; ultimo?: UltimoVoto }> = {}
    for (const p of d.store.dados.perfis) {
      const s = d.modulos.get(p.id, { voto_proxima: 0, voto_ultimo: null })
      inicial[p.id] = { proxima: Number(s.voto_proxima) || 0, ultimo: (s.voto_ultimo as UltimoVoto | null) ?? undefined }
    }
    this.maquina = new MaquinaVoto(agora, inicial)
    this.conhecidos = new Set(Object.keys(inicial))

    d.registrarAcao('VOTO_DISPONIVEL', (perfilId, msg) => this.disponivel(perfilId, msg.nick, msg.url))
    ipcMain.on(CANAL_VOTO.codigo, (e: IpcMainEvent) => {
      try { e.returnValue = this.janelaDe(e.sender.id) ? this.lerCodigo() : null } catch (err) {
        console.error('Voto no IdleHub: falha ao ler o script:', (err as Error).message)
        e.returnValue = null
      }
    })
    ipcMain.handle(CANAL_VOTO.mensagem, (e: IpcMainInvokeEvent, msg: unknown) => this.mensagem(e.sender.id, msg))

    // Ligar o voto ou o passe zera o horário (como o popup da extensão).
    d.modulos.on('mudou', (perfilId: string, ch: Record<string, { newValue?: unknown }>) => {
      if (ch.hub_voto_auto?.newValue === true) { this.maquina.zerar(perfilId); this.gravar(perfilId) }
      if (ch.hub_passe_auto?.newValue === true) d.modulos.set(perfilId, { passe_proxima: 0 })
    })
    d.store.on('mudou', () => {
      const ids = new Set(d.store.dados.perfis.map((p) => p.id))
      for (const id of this.conhecidos) if (!ids.has(id)) { this.fechar(id); this.maquina.esquecer(id) }
      this.conhecidos = ids
      for (const [id, w] of this.entradas) if (!d.store.dados.perfis.some((p) => p.id === id)) { this.entradas.delete(id); if (!w.isDestroyed()) w.close() }
    })
  }

  janelaAberta(perfilId: string): boolean { return this.janelas.has(perfilId) }

  /** A conta já entrou no idlehub.io (cookie de sessão na partition dela)? O painel esconde o "Entrar" quando sim. */
  async logado(perfilId: string): Promise<boolean> {
    const perfil = this.d.store.dados.perfis.find((p) => p.id === perfilId)
    if (!perfil) return false
    const ler = this.d.cookiesIdlehub ?? ((partition: string) => session.fromPartition(partition).cookies.get({ url: 'https://idlehub.io/' }))
    try { return sessaoIdlehub(await ler(perfil.partition), (this.d.agora ?? Date.now)()) } catch { return false }
  }

  /** "Entrar no idlehub.io nesta conta": janela visível na partition do perfil, para o login valer para o voto. */
  entrar(perfilId: string): void {
    const perfil = this.d.store.dados.perfis.find((p) => p.id === perfilId)
    if (!perfil) throw new Error('Perfil não encontrado')
    const atual = this.entradas.get(perfilId)
    if (atual && !atual.isDestroyed()) { atual.show(); atual.focus(); return }
    const w = new BrowserWindow({
      width: 1000, height: 760, title: `IdleHub — ${perfil.apelido}`, autoHideMenuBar: true,
      show: !this.d.suprimirJanelas,
      webPreferences: { partition: perfil.partition, contextIsolation: true, sandbox: true, nodeIntegration: false }
    })
    this.entradas.set(perfilId, w)
    w.on('closed', () => { if (this.entradas.get(perfilId) === w) this.entradas.delete(perfilId) })
    // Aberta sem login: fecha sozinha quando o login der certo (o site volta para o idlehub.io com a sessão).
    // Aberta já logada ("trocar conta") fica à vista até a pessoa fechar.
    void this.logado(perfilId).then((ja) => {
      if (ja) return
      w.webContents.on('did-navigate', () => {
        void this.logado(perfilId).then((ok) => {
          if (!ok || w.isDestroyed()) return
          this.d.log.registrar({ tipo: 'info', texto: 'Login no idlehub.io feito: o voto automático usa esta conta', perfilId })
          w.close()
        })
      })
    })
    void w.loadURL('https://idlehub.io/')
  }

  /** Fecha tudo (saída da app ou fim do smoke). */
  encerrar(): void {
    for (const id of [...this.janelas.keys()]) this.fechar(id)
    for (const w of this.entradas.values()) if (!w.isDestroyed()) w.close()
    this.entradas.clear()
  }

  /**
   * "Testar voto agora" (painel): pede ao jogo o nick e o link oficiais e abre a página de voto já à vista, sem
   * olhar o horário nem se o voto automático está ligado. O resultado grava como um voto qualquer.
   */
  async testar(perfilId: string): Promise<{ nick: string }> {
    if (!this.d.store.dados.perfis.some((p) => p.id === perfilId)) throw new Error('Perfil não encontrado')
    const info = (await this.d.infoDoJogo?.(perfilId).catch(() => undefined)) as Record<string, unknown> | undefined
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

  /** `visivel`: a janela do "Testar voto agora" já nasce à vista (a automática só aparece se precisar). */
  private abrir(perfilId: string, url: string, visivel = false): void {
    const perfil = this.d.store.dados.perfis.find((p) => p.id === perfilId)
    if (!perfil) { this.maquina.janelaFechada(perfilId); return }
    const win = (this.d.criarJanela ?? janelaOculta)(perfil, this.d.preload)
    const timer = setTimeout(() => this.precisaAtencao(perfilId), this.d.limiteMs ?? LIMITE_VOTO_MS)
    this.janelas.set(perfilId, { win, timer, avisou: false })
    if (visivel && !this.d.suprimirJanelas) { win.show(); win.focus() }
    // Usuário fechando a janela: mesmo caminho de qualquer outro fechamento (libera a máquina uma vez).
    win.aoFechar(() => { if (this.janelas.get(perfilId)?.win === win) this.fechar(perfilId) })
    void win.carregar(url).catch((e: Error) => {
      // Página que não carrega: o horário (30 min) já vale; libera o perfil.
      console.warn('Voto no IdleHub: a página não carregou:', e.message)
      if (this.janelas.get(perfilId)?.win === win) this.fechar(perfilId)
    })
  }

  private mensagem(wcId: number, msg: unknown): unknown {
    const perfilId = this.janelaDe(wcId)
    if (!perfilId) throw new Error('Remetente que não é uma janela de voto')
    const m = (msg && typeof msg === 'object' ? msg : {}) as Record<string, unknown>
    switch (m.action) {
      case 'VOTO_AUTO_PERGUNTA': return { auto: true }
      case 'VOTO_AUTO_ATENCAO': this.precisaAtencao(perfilId); return undefined
      case 'VOTO_AUTO_FIM': {
        const ok = m.ok === true
        const texto = String(m.texto ?? '').slice(0, TEXTO_MAX)
        const r = this.maquina.fim(perfilId, ok, texto)
        this.gravar(perfilId)
        if (ok) { this.d.log.registrar({ tipo: 'info', texto: 'Voto enviado no IdleHub', perfilId }); this.d.votou?.(perfilId) }
        const j = this.janelas.get(perfilId)
        if (j) clearTimeout(j.timer) // o resultado chegou: o limite de 3 min não vale mais
        if (r.fechar) this.descartar(perfilId)
        else if (r.mostrar) this.precisaAtencao(perfilId)
        return undefined
      }
      default: return undefined
    }
  }

  /** Traz a janela à frente e avisa uma vez por janela. */
  private precisaAtencao(perfilId: string): void {
    const j = this.janelas.get(perfilId)
    if (!j || j.win.isDestroyed()) return
    this.mostradas++
    if (!this.d.suprimirJanelas) { j.win.show(); j.win.focus() }
    if (!j.avisou) {
      j.avisou = true
      this.d.log.registrar({ tipo: 'precisa_atencao', texto: 'Voto no IdleHub precisa de você', perfilId })
    }
  }

  /** Todo fechamento passa por aqui: limpa o timer, solta a janela e libera a máquina (uma vez só). */
  private fechar(perfilId: string): void {
    if (this.descartar(perfilId)) this.maquina.janelaFechada(perfilId)
  }

  /** Tira a janela do perfil (timer e janela) sem mexer na máquina; false se não havia janela. */
  private descartar(perfilId: string): boolean {
    const j = this.janelas.get(perfilId)
    if (!j) return false
    clearTimeout(j.timer)
    this.janelas.delete(perfilId)
    if (!j.win.isDestroyed()) j.win.close()
    return true
  }

  private janelaDe(wcId: number): string | undefined {
    for (const [id, j] of this.janelas) if (!j.win.isDestroyed() && j.win.id === wcId) return id
    return undefined
  }

  private gravar(perfilId: string): void {
    const e = this.maquina.estado(perfilId)
    this.d.modulos.set(perfilId, e.ultimo ? { voto_proxima: e.proxima, voto_ultimo: e.ultimo } : { voto_proxima: e.proxima })
  }

  private lerCodigo(): string {
    this.codigo ??= readFileSync(join(this.d.raiz, 'voto', 'idlehub.js'), 'utf8').replace(/^﻿/, '') +
      '\n//# sourceURL=bogo-modulos://voto/idlehub.js'
    return this.codigo
  }
}

/** Janela de voto de verdade: oculta, na partition da conta, com o preload idlehub. */
function janelaOculta(perfil: Profile, preload: string): JanelaVoto {
  const w = new BrowserWindow({
    width: 520, height: 720, title: `Voto no IdleHub — ${perfil.apelido}`, autoHideMenuBar: true, show: false,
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
