import { readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { ipcMain, powerSaveBlocker, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents, type WebContentsView } from 'electron'
import { CANAL_MODULOS, type RespostaDaView, type RespostaScriptsModulos } from '../../shared/ipc'
import { flagsDoPerfil, nenhumModulo, planoDeMudanca, type FlagsModulos } from '../../shared/modulos'
import { JOGO_ONEPIECE, URL_ONEPIECE } from '../../shared/onepiece'
import { JOGO_RUBINIDLE, URL_RUBINIDLE } from '../../shared/rubinidle'
import type { Profile } from '../../shared/types'
import type { ProfileStore } from '../store/profile-store'
import type { GameViewManager } from '../views/game-view-manager'
import type { Mudancas, StoreModulos } from './store-modulos'
import { cssDoPerfil, scriptsDoPerfil } from './manifesto'

/** Mesmo escopo do manifest: só https://pokeidle.io/*. */
export const URL_POKEIDLE = /^https:\/\/pokeidle\.io\//
const ESPERA_RESPOSTA_MS = 30_000
const NAO_IMPLEMENTADO = { ok: false, erro: 'não implementado' }

/**
 * Jogos com automação do próprio Hub: um script só (modulos/<pasta>/auto.js), sempre injetado no site do jogo. Ele lê a
 * config da conta ao vivo no storage (hub_op_auto, hub_ri_auto) e não faz nada com tudo desligado: nunca recarrega a página.
 */
const AUTOMACOES: Readonly<Record<string, { pasta: string; url: RegExp }>> = {
  [JOGO_ONEPIECE]: { pasta: 'onepiece', url: URL_ONEPIECE },
  [JOGO_RUBINIDLE]: { pasta: 'rubinidle', url: URL_RUBINIDLE }
}

/**
 * O que a página atual do perfil recebeu (para o CSS no dom-ready, a energia e decidir recarregar).
 * aceita = a URL é do jogo (https://pokeidle.io/*); fora dele a página nunca é recarregada por causa dos módulos.
 * auto = recebeu a automação do jogo dela (AUTOMACOES), que lê a config ao vivo do storage.
 */
interface Pagina { wc: WebContents; flags: FlagsModulos; css: string[]; aceita: boolean; auto: boolean }
type Acao = (perfilId: string, msg: Record<string, unknown>) => unknown

export interface DepsModulos {
  store: ProfileStore
  gvm: GameViewManager
  modulos: StoreModulos
  /** Pasta com a cópia da extensão (modulos/pokeidle-hub). */
  raiz: string
  /** Páginas que recebem os módulos (o smoke usa data:). */
  urlAceita?: (url: string) => boolean
  /** Páginas que recebem a automação do jogo delas (AUTOMACOES), no lugar do site do jogo (o smoke usa data:). */
  urlAceitaAutomacao?: (url: string) => boolean
}

/**
 * Os módulos da PokeIdle Hub dentro do Hub: entrega os scripts ao preload do jogo, faz o papel do
 * chrome.storage/chrome.runtime da extensão (por perfil), injeta o CSS, segura o PC acordado e recarrega
 * a conta quando um módulo muda de um jeito que a página atual não acompanha ao vivo.
 */
export class ModulosHost {
  private readonly paginas = new Map<string, Pagina>()
  private readonly codigos = new Map<string, string>()
  private readonly acoes = new Map<string, Acao>()
  private readonly pendentes = new Map<number, { wc: WebContents; ok: (v: unknown) => void; timer: ReturnType<typeof setTimeout> }>()
  /** Janelas de extensão do Hub (o Cockpit) que usam o storage/runtime de um perfil. */
  private readonly janelas = new Map<WebContents, string>()
  private antes = new Map<string, FlagsModulos>()
  private seq = 0
  private bloqueio: number | undefined
  private readonly urlAceita: (url: string) => boolean

  constructor(private readonly d: DepsModulos) {
    this.urlAceita = d.urlAceita ?? ((u) => URL_POKEIDLE.test(u))
    for (const p of d.store.dados.perfis) this.antes.set(p.id, this.flags(p))
    // Ação da Task 21 (Cockpit): por ora responde que não está pronta. O voto (Task 22) se registra por registrarAcao.
    for (const a of ['OPEN_COCKPIT']) {
      this.acoes.set(a, () => NAO_IMPLEMENTADO)
    }

    ipcMain.on(CANAL_MODULOS.scripts, (e, url: unknown) => {
      try { e.returnValue = this.scriptsPara(e.sender, typeof url === 'string' ? url : '') } catch (err) {
        console.error('Módulos PokeIdle: falha ao montar os scripts:', (err as Error).message)
        // A página nova não tem módulos: nada da anterior (CSS, energia, remetente) continua valendo.
        const id = this.perfilDaView(e.sender)?.id
        if (id) this.soltar(id)
        e.returnValue = null
      }
    })
    ipcMain.handle(CANAL_MODULOS.storageGet, (e, chaves: unknown) => {
      if (chaves !== null && typeof chaves !== 'string' && typeof chaves !== 'object') throw new Error('Chaves inválidas')
      return d.modulos.get(this.perfilDoRemetente(e), chaves as Parameters<StoreModulos['get']>[1])
    })
    ipcMain.handle(CANAL_MODULOS.storageSet, (e, itens: unknown) => {
      if (!itens || typeof itens !== 'object' || Array.isArray(itens)) throw new Error('Itens inválidos')
      d.modulos.set(this.perfilDoRemetente(e), itens as Record<string, unknown>)
    })
    ipcMain.handle(CANAL_MODULOS.storageRemove, (e, chaves: unknown) => {
      if (typeof chaves !== 'string' && !(Array.isArray(chaves) && chaves.every((k) => typeof k === 'string'))) throw new Error('Chaves inválidas')
      d.modulos.remove(this.perfilDoRemetente(e), chaves)
    })
    ipcMain.handle(CANAL_MODULOS.mensagem, (e, msg: unknown) => {
      const perfilId = this.perfilDoRemetente(e)
      const m = (msg && typeof msg === 'object' ? msg : {}) as Record<string, unknown>
      const acao = typeof m.action === 'string' ? this.acoes.get(m.action) : undefined
      return acao ? acao(perfilId, m) : undefined
    })
    ipcMain.handle(CANAL_MODULOS.resposta, (e, r: RespostaDaView) => {
      const p = this.pendentes.get(r?.id)
      if (!p || p.wc !== e.sender) return
      this.pendentes.delete(r.id); clearTimeout(p.timer); p.ok(r.resposta)
    })

    // chrome.storage.onChanged: a mudança vai só para a view do perfil dono do storage.
    d.modulos.on('mudou', (perfilId: string, changes: Mudancas) => {
      const wc = this.paginas.get(perfilId)?.wc
      if (wc && !wc.isDestroyed()) wc.send(CANAL_MODULOS.storageMudou, changes)
      for (const [jw, id] of this.janelas) if (id === perfilId && !jw.isDestroyed()) jw.send(CANAL_MODULOS.storageMudou, changes)
    })
    d.gvm.on('criada', (perfilId: string, view: WebContentsView) => {
      const wc = view.webContents
      wc.on('dom-ready', () => this.inserirCss(perfilId, wc))
    })
    d.gvm.on('destruida', (perfilId: string) => this.soltar(perfilId))
  }

  /** Handler de chrome.runtime.sendMessage({ action }) vindo da página (Tasks 21 e 22). */
  registrarAcao(action: string, fn: Acao): void { this.acoes.set(action, fn) }

  /** Uma janela de extensão do Hub (Cockpit) passa a usar o storage do perfil; solta sozinha ao fechar. */
  registrarJanela(wc: WebContents, perfilId: string): void {
    this.janelas.set(wc, perfilId)
    wc.once('destroyed', () => this.janelas.delete(wc))
  }

  /** Views de jogo vivas com módulos (id do webContents e a conta dona), para rotear os comandos do Cockpit. */
  viewsComModulos(): { perfilId: string; tabId: number }[] {
    return [...this.paginas].filter(([, p]) => !p.wc.isDestroyed() && algumLigado(p.flags)).map(([perfilId, p]) => ({ perfilId, tabId: p.wc.id }))
  }

  /** A página atual da conta recebeu uma automação que grava o pulso (auto.js de AUTOMACOES, Auto Hunt do PokeIdle). */
  comAutomacao(perfilId: string): boolean {
    const p = this.paginas.get(perfilId)
    if (!p || p.wc.isDestroyed() || this.d.gvm.view(perfilId)?.webContents !== p.wc) return false
    return p.auto || (p.aceita && p.flags.ondeCacar)
  }

  /** Entrega a mensagem no chrome.runtime.onMessage da view do perfil e devolve o sendResponse (undefined sem resposta). */
  enviarParaView(perfilId: string, msg: unknown): Promise<unknown> {
    const p = this.paginas.get(perfilId)
    if (!p || p.wc.isDestroyed() || !temModulos(p)) return Promise.resolve(undefined)
    const id = ++this.seq
    return new Promise((ok) => {
      const timer = setTimeout(() => { this.pendentes.delete(id); ok(undefined) }, ESPERA_RESPOSTA_MS)
      this.pendentes.set(id, { wc: p.wc, ok, timer })
      p.wc.send(CANAL_MODULOS.paraView, { id, msg })
    })
  }

  /** Chamar a cada 'mudou' do ProfileStore, depois do gvm.sincronizar(). */
  sincronizar(): void {
    const agora = new Map<string, FlagsModulos>()
    for (const perfil of this.d.store.dados.perfis) {
      const depois = this.flags(perfil)
      agora.set(perfil.id, depois)
      const antes = this.antes.get(perfil.id) ?? this.flagsPadrao(perfil)
      const pag = this.paginas.get(perfil.id)
      const atual = pag && pag.aceita && !pag.wc.isDestroyed() && this.d.gvm.view(perfil.id)?.webContents === pag.wc ? pag.flags : null
      const plano = planoDeMudanca(antes, depois, atual)
      if (Object.keys(plano.gravar).length > 0) this.d.modulos.set(perfil.id, plano.gravar)
      if (plano.recarregar) this.d.gvm.recarregar(perfil.id)
    }
    // Perfil removido: o storage dos módulos dele vai junto.
    for (const id of this.antes.keys()) if (!agora.has(id)) this.d.modulos.apagarPerfil(id)
    this.antes = agora
  }

  acordado(): boolean {
    return this.bloqueio !== undefined && powerSaveBlocker.isStarted(this.bloqueio)
  }

  private flags(perfil: Profile): FlagsModulos { return flagsDoPerfil(perfil, this.d.store.dados.extensoes) }

  /** Perfil ainda não visto (acabou de ser criado): compara com os padrões, que é de onde o editor partiu. */
  private flagsPadrao(perfil: Profile): FlagsModulos { return this.flags({ ...perfil, modulos: undefined }) }

  private perfilDaView(wc: WebContents): Profile | undefined {
    const id = this.d.gvm.ids().find((x) => this.d.gvm.view(x)?.webContents === wc)
    return id ? this.d.store.dados.perfis.find((p) => p.id === id) : undefined
  }

  /** Só a view de um perfil cuja página atual recebeu módulos fala com o storage/runtime. */
  private perfilDoRemetente(e: IpcMainEvent | IpcMainInvokeEvent): string {
    const daJanela = this.janelas.get(e.sender)
    if (daJanela) return daJanela
    for (const [perfilId, p] of this.paginas) if (p.wc === e.sender && temModulos(p)) return perfilId
    throw new Error('Remetente sem módulos PokeIdle')
  }

  private scriptsPara(wc: WebContents, url: string): RespostaScriptsModulos | null {
    const perfil = this.perfilDaView(wc)
    if (!perfil) return null
    // Página nova: os pedidos de enviarParaView da anterior não vão ser respondidos.
    this.liberarPendentes(wc)
    if (Object.hasOwn(AUTOMACOES, perfil.gameId)) return this.scriptAutomacao(perfil, wc, url)
    const aceita = this.urlAceita(url)
    const flags = aceita ? this.flags(perfil) : nenhumModulo()
    const scripts = scriptsDoPerfil(this.d.raiz, flags).map((s) => ({ codigo: this.ler(s.arquivo, true), quando: s.quando }))
    this.paginas.set(perfil.id, { wc, flags, css: cssDoPerfil(this.d.raiz, flags), aceita, auto: false })
    this.atualizarEnergia()
    return scripts.length > 0 ? { scripts } : null
  }

  /** O auto.js do jogo da conta (ver AUTOMACOES), só no site dele: na tela da Twitch ou do Google, nada. */
  private scriptAutomacao(perfil: Profile, wc: WebContents, url: string): RespostaScriptsModulos | null {
    const { pasta, url: site } = AUTOMACOES[perfil.gameId]
    const auto = this.d.urlAceitaAutomacao ? this.d.urlAceitaAutomacao(url) : site.test(url)
    this.paginas.set(perfil.id, { wc, flags: nenhumModulo(), css: [], aceita: false, auto })
    this.atualizarEnergia()
    if (!auto) return null
    const raiz = join(dirname(this.d.raiz), pasta)
    return { scripts: [{ codigo: this.ler(join(raiz, 'auto.js'), true, raiz, `${pasta}/`), quando: 'start' }] }
  }

  private inserirCss(perfilId: string, wc: WebContents): void {
    const p = this.paginas.get(perfilId)
    if (!p || p.wc !== wc || wc.isDestroyed()) return
    for (const arq of p.css) {
      wc.insertCSS(this.ler(arq, false)).catch((e: Error) => console.warn(`Módulos PokeIdle: CSS ${arq} não entrou:`, e.message))
    }
  }

  private soltar(perfilId: string): void {
    const p = this.paginas.get(perfilId)
    this.paginas.delete(perfilId)
    if (p) this.liberarPendentes(p.wc)
    this.atualizarEnergia()
  }

  private liberarPendentes(wc: WebContents): void {
    for (const [id, x] of this.pendentes) if (x.wc === wc) { this.pendentes.delete(id); clearTimeout(x.timer); x.ok(undefined) }
  }

  /** Lido uma vez e guardado; os scripts ganham sourceURL (aparecem pelo nome no DevTools da conta). */
  private ler(arquivo: string, script: boolean, raiz = this.d.raiz, prefixo = ''): string {
    let c = this.codigos.get(arquivo)
    if (c === undefined) {
      c = readFileSync(arquivo, 'utf8').replace(/^\uFEFF/, '')
      if (script) c += `\n//# sourceURL=bogo-modulos://${prefixo}${relative(raiz, arquivo).replace(/\\/g, '/')}`
      this.codigos.set(arquivo, c)
    }
    return c
  }

  /** O background da extensão segurava o PC acordado com ≥ 1 aba do jogo; aqui, com ≥ 1 página PokeIdle com módulos. */
  private atualizarEnergia(): void {
    const precisa = [...this.paginas.values()].some((p) => !p.wc.isDestroyed() && temModulos(p))
    if (precisa && this.bloqueio === undefined) this.bloqueio = powerSaveBlocker.start('prevent-app-suspension')
    else if (!precisa && this.bloqueio !== undefined) {
      powerSaveBlocker.stop(this.bloqueio)
      this.bloqueio = undefined
    }
  }
}

function algumLigado(f: FlagsModulos): boolean { return Object.values(f).some(Boolean) }
/** A página recebeu algum script do Hub (módulos PokeIdle ou a automação do jogo). */
function temModulos(p: Pagina): boolean { return p.auto || algumLigado(p.flags) }
