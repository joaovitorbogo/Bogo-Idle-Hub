import type { WebContents, WebContentsView } from 'electron'
import type { EstadoConta, Game } from '../../shared/types'
import { IPC } from '../../shared/ipc'
import { type Relogio, relogioReal } from '../../shared/relogio'
import { MaquinaWatchdog, type ResultadoWatchdog, type SinalWatchdog } from './maquina'
import { ehUrlDeLogin, acaoDeNavegacao, planoDoLogin, tickValido } from './login'
import { WebRequestHub } from '../web-request-hub'
import { mesmoDominio, hostBase, type GameViewManager } from '../views/game-view-manager'
import type { ProfileStore } from '../store/profile-store'
import type { EventLog } from '../store/event-log'
import type { Vault } from '../store/vault'

const TICK_MS = 30_000
/** Tempo para a página de login (muitas vezes SPA) desenhar o formulário antes de preencher. */
const ATRASO_PREENCHER_MS = 2_000
/** ERR_ABORTED: navegação substituída por outra (redirecionamento, clique); não é queda. */
const ERR_ABORTED = -3

export interface CredencialJogo { email: string; senha: string }

interface Monitor {
  perfilId: string
  game: Game
  wc: WebContents
  maquina: MaquinaWatchdog
  desligar: (() => void)[]
  timerRecarga?: ReturnType<typeof setTimeout>
  timersLogin: ReturnType<typeof setTimeout>[]
  /** Já chegou a carregar uma página do jogo que não é de login. */
  jaCarregouJogo: boolean
  /** A última navegação principal falhou (a página de erro não conta como "carregou"). */
  falhouNav: boolean
  /** Está numa página de login tratada (tentando relogar ou esperando o usuário). */
  noLogin: boolean
}

/** Liga os sinais do webContents e o heartbeat de rede a uma MaquinaWatchdog por perfil
 *  e executa as ações que ela devolve. */
export class Watchdog {
  private readonly monitores = new Map<string, Monitor>()
  private timerTick?: ReturnType<typeof setInterval>
  /** Quando cada perfil ligado (monitor anexado) foi ligado; fonte de "ligada há X" no painel. */
  private readonly desde = new Map<string, number>()

  constructor(
    private readonly gvm: GameViewManager,
    private readonly store: ProfileStore,
    private readonly log: EventLog,
    private readonly vault: Vault | null,
    private readonly enviar: (canal: string, dados: unknown) => void,
    private readonly relogio: Relogio = relogioReal
  ) {
    gvm.on('criada', (perfilId: string, view: WebContentsView, _perfil: unknown, game: Game) =>
      this.anexar(perfilId, view.webContents, game))
    gvm.on('destruida', (perfilId: string) => this.desanexar(perfilId))
  }

  iniciar(): void {
    this.timerTick ??= setInterval(() => {
      for (const m of this.monitores.values()) {
        // Na tela de login não há jogo rodando: silêncio ali não é queda.
        if (!m.wc.isDestroyed() && tickValido(m.wc.getURL(), hostBase(m.game.url))) this.sinal(m, { tipo: 'tick' })
      }
    }, TICK_MS)
  }

  parar(): void {
    if (this.timerTick) clearInterval(this.timerTick)
    this.timerTick = undefined
    for (const id of [...this.monitores.keys()]) this.desanexar(id)
  }

  estados(): Record<string, EstadoConta> {
    const r: Record<string, EstadoConta> = {}
    for (const p of this.store.dados.perfis) r[p.id] = this.monitores.get(p.id)?.maquina.estado ?? 'desligada'
    return r
  }

  ligadoDesde(): Record<string, number> {
    return Object.fromEntries(this.desde)
  }

  emitirEstados(): void {
    this.enviar(IPC.estados, this.estados())
    this.enviar(IPC.ligadoDesde, this.ligadoDesde())
  }

  private anexar(perfilId: string, wc: WebContents, game: Game): void {
    this.desanexar(perfilId)
    const m: Monitor = {
      perfilId, game, wc,
      maquina: new MaquinaWatchdog({ maxSilencioMin: game.heartbeat?.maxSilencioMin, agora: () => this.relogio.agora() }),
      desligar: [], timersLogin: [], jaCarregouJogo: false, falhouNav: false, noLogin: false
    }
    this.monitores.set(perfilId, m)
    this.desde.set(perfilId, this.relogio.agora())

    const ouvir = <A extends unknown[]>(ev: string, fn: (...a: A) => void) => {
      const f = fn as (...a: unknown[]) => void
      wc.on(ev as 'did-finish-load', f)
      m.desligar.push(() => { if (!wc.isDestroyed()) wc.off(ev as 'did-finish-load', f) })
    }

    ouvir('did-start-navigation', (d: { isMainFrame: boolean; isSameDocument: boolean }) => {
      if (d.isMainFrame && !d.isSameDocument) m.falhouNav = false
    })
    ouvir('did-finish-load', () => {
      if (m.falhouNav) return
      this.navegou(m, wc.getURL(), true)
    })
    ouvir('did-navigate-in-page', (_e: unknown, url: string, isMainFrame: boolean) => {
      if (!isMainFrame) return
      this.navegou(m, url, false)
    })
    ouvir('did-fail-load', (_e: unknown, codigo: number, descricao: string, _url: string, isMainFrame: boolean) => {
      if (!isMainFrame || codigo === ERR_ABORTED) return
      m.falhouNav = true
      this.sinal(m, { tipo: 'falhou_carga', erro: `${descricao || 'erro'} (${codigo})` })
    })
    ouvir('render-process-gone', (_e: unknown, d: { reason: string }) => {
      this.sinal(m, { tipo: 'processo_morreu', motivo: d.reason })
    })

    const padrao = game.heartbeat?.urlPattern
    if (padrao) {
      m.desligar.push(WebRequestHub.de(wc.session).aoCompletar([padrao], (d) => {
        // Abas/popups do mesmo domínio não podem manter a view principal "viva".
        if (d.webContentsId !== undefined && d.webContentsId !== wc.id) return
        // Chamado a cada requisição do jogo: só o estado interno muda, sem emitir nada.
        if (this.monitores.get(perfilId) === m) this.sinal(m, { tipo: 'heartbeat' })
      }))
    }
    this.emitirEstados()
  }

  private desanexar(perfilId: string): void {
    const m = this.monitores.get(perfilId)
    if (!m) return
    this.monitores.delete(perfilId)
    this.desde.delete(perfilId)
    for (const f of m.desligar) f()
    if (m.timerRecarga) clearTimeout(m.timerRecarga)
    for (const t of m.timersLogin) clearTimeout(t)
    this.emitirEstados()
  }

  private sinal(m: Monitor, s: SinalWatchdog): void {
    const antes = m.maquina.estado
    this.executar(m, m.maquina.receber(s))
    if (m.maquina.estado !== antes) this.emitirEstados()
  }

  private executar(m: Monitor, r: ResultadoWatchdog): void {
    if (r.evento) this.log.registrar({ tipo: r.evento.tipo, texto: r.evento.texto, perfilId: m.perfilId })
    for (const a of r.acoes) {
      if (a.tipo === 'recarregar') {
        if (m.timerRecarga) clearTimeout(m.timerRecarga)
        m.timerRecarga = setTimeout(() => {
          m.timerRecarga = undefined
          if (this.monitores.get(m.perfilId) !== m) return
          this.log.registrar({ tipo: 'recarregou', texto: 'Recarregando a página', perfilId: m.perfilId })
          this.gvm.recarregar(m.perfilId)
        }, a.emMs)
      } else if (a.tipo === 'notificar') {
        // A máquina já devolve o evento precisa_atencao junto; registrar de novo duplicaria.
        if (r.evento?.tipo !== 'precisa_atencao') {
          this.log.registrar({ tipo: 'precisa_atencao', texto: a.texto, perfilId: m.perfilId })
        }
      }
    }
  }

  private navegou(m: Monitor, url: string, completa: boolean): void {
    const acao = acaoDeNavegacao(url, { jaCarregouJogo: m.jaCarregouJogo, noLogin: m.noLogin, completa, base: hostBase(m.game.url) })
    if (acao === 'tratar_login') this.tratarLogin(m)
    else if (acao === 'login_inicial') {
      if (m.noLogin) return
      m.noLogin = true
      this.sinal(m, { tipo: 'carregou' })
    } else if (acao === 'jogo') {
      m.jaCarregouJogo = true
      this.saiuDoLogin(m)
      this.sinal(m, { tipo: 'carregou' })
    }
  }

  private saiuDoLogin(m: Monitor): void {
    m.noLogin = false
    for (const t of m.timersLogin) clearTimeout(t)
    m.timersLogin = []
  }

  /** Sessão expirou: tenta relogar com o cofre (se o perfil permitir); com ou sem relogin, só avisa
   *  login_expirado se a página ainda estiver no login depois da espera (ver planoDoLogin). */
  private tratarLogin(m: Monitor): void {
    if (m.noLogin) return
    m.noLogin = true
    const perfil = this.store.dados.perfis.find((p) => p.id === m.perfilId)
    const cred = this.vault?.get<CredencialJogo>(`game:${m.perfilId}`)
    const seletores = m.game.login
    const plano = planoDoLogin({ autoRelogin: !!perfil?.autoRelogin, temSeletores: !!seletores, temCredencial: !!(cred?.email && cred?.senha) })
    if (plano.preencher && seletores && cred) {
      this.log.registrar({ tipo: 'info', texto: 'Sessão expirou: tentando entrar de novo', perfilId: m.perfilId })
      const base = hostBase(m.game.url)
      m.timersLogin.push(setTimeout(() => {
        // Nunca entrega a senha a uma página fora do domínio do jogo (ex.: login social de terceiros).
        if (m.wc.isDestroyed() || !mesmoDominio(m.wc.getURL(), base)) return
        m.wc.executeJavaScript(scriptPreencher(seletores, cred), true).catch(() => { /* página mudou no meio */ })
      }, ATRASO_PREENCHER_MS))
    }
    m.timersLogin.push(setTimeout(() => {
      if (this.monitores.get(m.perfilId) !== m || m.wc.isDestroyed()) return
      if (ehUrlDeLogin(m.wc.getURL())) this.sinal(m, { tipo: 'login_expirado' })
    }, plano.avisarEmMs))
  }
}

/** Preenche e-mail/senha pelos seletores do jogo (setter nativo + eventos, para frameworks
 *  reativos perceberem) e clica no botão. Valores entram como literais JSON, nunca como código. */
function scriptPreencher(sel: NonNullable<Game['login']>, cred: CredencialJogo): string {
  return `(() => {
  const S = ${JSON.stringify(sel)}, C = ${JSON.stringify({ email: cred.email, senha: cred.senha })};
  const por = (q, v) => {
    const el = document.querySelector(q); if (!el) return false;
    const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
    if (d && d.set) d.set.call(el, v); else el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  };
  if (!por(S.email, C.email) || !por(S.senha, C.senha)) return false;
  const b = document.querySelector(S.botao); if (b) b.click();
  return !!b;
})()`
}
