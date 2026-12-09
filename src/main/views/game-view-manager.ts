import { EventEmitter } from 'node:events'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BrowserWindow, WebContentsView, shell, type BaseWindow, type WebContents } from 'electron'
import type { Game, Profile } from '../../shared/types'
import type { ProfileStore } from '../store/profile-store'
import type { EventLog } from '../store/event-log'
import type { AlvoView } from '../perf/politica'
import type { Ret } from '../../shared/layout'
import { destinoDoPopup } from './popups'
import { uaChrome } from '../ua'

const aqui = dirname(fileURLToPath(import.meta.url))
/** O main é empacotado em out/main/index.js; o preload do jogo fica em out/preload/game.cjs. */
export const PRELOAD_JOGO = join(aqui, '../preload/game.cjs')

interface Entrada {
  view: WebContentsView
  perfil: Profile
  game: Game
  naJanela: boolean
}

/** Host base do jogo (sem "www."): popups desse domínio ou de subdomínios abrem dentro do app. */
export function hostBase(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' }
}

/** Mesmo conjunto de extensões (a ordem não importa). */
export function mesmasExtensoes(a: string[], b: string[]): boolean {
  const sa = new Set(a)
  return sa.size === new Set(b).size && b.every((x) => sa.has(x))
}

/** Preparo da view antes do primeiro loadURL (ex.: carregar as extensões do perfil na sessão). */
export type PrepararView = (perfil: Profile, wc: WebContents) => Promise<void>

export function mesmoDominio(url: string, base: string): boolean {
  if (!base) return false
  try {
    const h = new URL(url).hostname
    return h === base || h.endsWith('.' + base)
  } catch { return false }
}

/**
 * Uma WebContentsView por perfil ligado. Eventos:
 * - 'criada' (perfilId, view, perfil, game) — logo depois do loadURL inicial;
 * - 'destruida' (perfilId) — antes de fechar o webContents.
 */
export class GameViewManager extends EventEmitter {
  private readonly entradas = new Map<string, Entrada>()
  private readonly jogos: Map<string, Game>
  private readonly sessoesPreparadas = new Set<string>()

  constructor(
    private readonly janela: BaseWindow,
    private readonly store: ProfileStore,
    catalogo: Game[],
    private readonly log: EventLog,
    private readonly preparar?: PrepararView
  ) {
    super()
    this.jogos = new Map(catalogo.map((g) => [g.id, g]))
  }

  /** Jogo novo no catálogo ("Outros", pelo link): os perfis dele passam a ter view. */
  registrarJogo(g: Game): void { this.jogos.set(g.id, g) }

  /** Ids dos perfis com view, na ordem do ProfileStore (é a ordem da grade). */
  ids(): string[] {
    return this.store.dados.perfis.filter((p) => this.entradas.has(p.id)).map((p) => p.id)
  }

  view(perfilId: string): WebContentsView | undefined {
    return this.entradas.get(perfilId)?.view
  }

  jogoDe(perfilId: string): Game | undefined {
    return this.entradas.get(perfilId)?.game
  }

  /** Cria views dos perfis ligados que ainda não têm, destrói as de perfis removidos/desligados
   *  e recria as que trocaram de jogo, de partition ou de extensões (content scripts só entram numa página nova). */
  sincronizar(): void {
    const desejados = new Map<string, { perfil: Profile; game: Game }>()
    for (const perfil of this.store.dados.perfis) {
      if (!perfil.ligado) continue
      const game = this.jogos.get(perfil.gameId)
      if (!game) {
        console.warn(`Perfil ${perfil.apelido}: jogo "${perfil.gameId}" não está no catálogo`)
        continue
      }
      desejados.set(perfil.id, { perfil, game })
    }
    for (const [id, e] of [...this.entradas]) {
      const d = desejados.get(id)
      if (!d || d.perfil.partition !== e.perfil.partition || d.game.id !== e.game.id ||
        !mesmasExtensoes(d.perfil.extensoes, e.perfil.extensoes)) this.destruir(id)
      else e.perfil = structuredClone(d.perfil)
    }
    for (const [id, { perfil, game }] of desejados) {
      if (!this.entradas.has(id)) this.criar(perfil, game)
    }
  }

  /** Fecha e reabre a view do perfil (ex.: extensão atualizada). */
  recriar(perfilId: string): void {
    this.destruir(perfilId)
    this.sincronizar()
  }

  /** Mostra as views visíveis nos retângulos dados; as invisíveis saem da janela (sem destruir). */
  aplicar(alvos: AlvoView[], rets: Record<string, Ret>): void {
    const visiveis = new Set<string>()
    for (const a of alvos) {
      const e = this.entradas.get(a.perfilId)
      const ret = rets[a.perfilId]
      if (!e || !a.visivel || !ret || ret.width <= 0 || ret.height <= 0) continue
      visiveis.add(a.perfilId)
      e.view.setBounds(arredondar(ret))
      if (!e.naJanela) {
        this.janela.contentView.addChildView(e.view)
        e.naJanela = true
      }
    }
    for (const [id, e] of this.entradas) {
      if (e.naJanela && !visiveis.has(id)) {
        this.janela.contentView.removeChildView(e.view)
        e.naJanela = false
      }
    }
  }

  /** A view está na janela (visível): a recarga automática espera ela sair da tela. */
  naTela(perfilId: string): boolean { return !!this.entradas.get(perfilId)?.naJanela }

  /** Recarrega a página atual se ela é do jogo; senão (erro, página externa, vazia) volta à URL do jogo. */
  recarregar(perfilId: string): void {
    const e = this.entradas.get(perfilId)
    if (!e || e.view.webContents.isDestroyed()) return
    const wc = e.view.webContents
    if (!wc.isCrashed() && mesmoDominio(wc.getURL(), hostBase(e.game.url))) wc.reload()
    else void wc.loadURL(e.game.url).catch(() => { /* o did-fail-load já avisa o Watchdog */ })
  }

  abrirDevTools(perfilId: string): void {
    this.entradas.get(perfilId)?.view.webContents.openDevTools({ mode: 'detach' })
  }

  /** Abre uma URL numa janela filha com a mesma partition do perfil (vínculo Twitch/Kick, abas extras). */
  abrirJanela(perfilId: string, url: string, titulo?: string): BrowserWindow | undefined {
    const e = this.entradas.get(perfilId)
    const perfil = e?.perfil ?? this.store.dados.perfis.find((p) => p.id === perfilId)
    if (!perfil || !/^https?:\/\//i.test(url)) return undefined
    const w = new BrowserWindow({
      parent: this.janela, width: 1100, height: 800, autoHideMenuBar: true,
      title: titulo ?? perfil.apelido,
      webPreferences: { partition: perfil.partition, contextIsolation: true, sandbox: true, spellcheck: false }
    })
    void w.loadURL(url).catch(() => { /* página indisponível: a janela mostra o erro */ })
    return w
  }

  destruirTodas(): void {
    for (const id of [...this.entradas.keys()]) this.destruir(id)
  }

  private criar(perfil: Profile, game: Game): void {
    const view = new WebContentsView({
      webPreferences: {
        partition: perfil.partition,
        preload: PRELOAD_JOGO,
        backgroundThrottling: false,
        contextIsolation: true,
        sandbox: true,
        spellcheck: false
      }
    })
    const wc = view.webContents
    const base = hostBase(game.url)
    // Chrome de verdade para o Google aceitar o login (sem "Electron/x"); uma vez por sessão, antes do loadURL.
    const ses = wc.session
    if (ses && !this.sessoesPreparadas.has(perfil.partition)) {
      this.sessoesPreparadas.add(perfil.partition)
      ses.setUserAgent(uaChrome(ses.getUserAgent()), 'pt-BR,pt,en')
    }
    wc.setWindowOpenHandler(({ url }) => {
      const destino = destinoDoPopup(url, base)
      if (destino === 'janela') {
        // Popup do próprio jogo ou de login social (Google/Discord): janela filha na mesma sessão, com opener.
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            parent: this.janela, autoHideMenuBar: true, title: `${perfil.apelido} — Entrar`,
            webPreferences: { partition: perfil.partition, contextIsolation: true, sandbox: true, spellcheck: false }
          }
        }
      }
      if (destino === 'externo') void shell.openExternal(url)
      return { action: 'deny' }
    })
    // Instantâneo próprio: o store muta o perfil no lugar, e comparar com o mesmo objeto nunca acusaria mudança.
    const entrada: Entrada = { view, perfil: structuredClone(perfil), game, naJanela: false }
    this.entradas.set(perfil.id, entrada)
    const carregar = () => {
      if (!wc.isDestroyed()) void wc.loadURL(game.url).catch(() => { /* o did-fail-load já avisa o Watchdog */ })
    }
    if (this.preparar) {
      this.preparar(perfil, wc).catch((e: Error) => {
        this.log.registrar({ tipo: 'erro', texto: `Falha ao preparar a conta: ${e.message}`, perfilId: perfil.id })
      }).finally(carregar)
    } else carregar()
    this.log.registrar({ tipo: 'info', texto: `Abrindo ${game.nome} (${perfil.apelido})`, perfilId: perfil.id })
    this.emit('criada', perfil.id, view, perfil, game)
  }

  private destruir(perfilId: string): void {
    const e = this.entradas.get(perfilId)
    if (!e) return
    this.emit('destruida', perfilId)
    if (e.naJanela && !this.janela.isDestroyed()) this.janela.contentView.removeChildView(e.view)
    this.entradas.delete(perfilId)
    // O webContents de uma WebContentsView não é liberado sozinho: precisa fechar.
    if (!e.view.webContents.isDestroyed()) e.view.webContents.close()
  }
}

function arredondar(r: Ret): Ret {
  return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }
}
