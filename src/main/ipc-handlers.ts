import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { CANAL_REPORT, IPC, type AreaViews, type FiltroRecentes, type InfoMolde, type PedidoAcaoPerfil, type PedidoAprender, type PedidoDiagnostico, type PedidoPopup, type PedidoRecompensas, type ResultadoDiagnostico } from '../shared/ipc'
import type { Configuracoes, ExtensaoInfo, Game, Profile, Recompensa, StreamAccount } from '../shared/types'
import type { ExtensionHost } from './extensions/extension-host'
import type { ProfileStore } from './store/profile-store'
import type { EventLog } from './store/event-log'
import type { Vault } from './store/vault'
import type { GameViewManager } from './views/game-view-manager'
import type { PerfGovernor } from './perf/perf-governor'
import type { Watchdog } from './watchdog/watchdog'

export interface DepsHandlers {
  /** Só o painel pode chamar estes canais (as views de jogo também têm preload). */
  painel: () => WebContents | undefined
  store: ProfileStore
  log: EventLog
  vault: Vault | null
  catalogo: Game[]
  gvm: GameViewManager
  governor: PerfGovernor
  watchdog: Watchdog
  /** Últimos estados de stream reportados pelo farm. */
  estadosStream?: () => Record<string, unknown>
  /** Login Twitch por device code (inicia/cancela no farm). */
  twitchLogin?: (contaId: string) => void
  twitchLoginCancelar?: (contaId: string) => void
  /** Abre a janela da partition da conta Kick em kick.com/login (login e "Resolver"). */
  kickLogin?: (contaId: string) => void
  /** Conta removida (a Kick apaga a sessão da partition). */
  contaRemovida?: (c: StreamAccount) => void
  /** Lista fresca de recompensas do canal (pede ao farm). */
  recompensas?: (contaId: string, canal: string) => Promise<Recompensa[]>
  /** Troca real de diagnóstico (farm). */
  diagnostico?: (p: PedidoDiagnostico) => Promise<ResultadoDiagnostico>
  /** Abre a janela do modo aprender. */
  aprender?: (conta: StreamAccount, p: PedidoAprender) => void
  /** Metadados do molde / apagar o molde da conta. */
  molde?: (contaId: string, acao: 'info' | 'apagar') => InfoMolde
  /** Extensões MV3 (instalar/remover/ações/popup). */
  ext?: ExtensionHost
  /** Seletor nativo: pasta com manifest.json, ou arquivo .zip. undefined = cancelou. */
  escolherExtensao?: (zip: boolean) => Promise<string | undefined>
  /** Aviso do Windows para um report 'alerta' de extensão. */
  avisar?: (texto: string, perfilId: string) => void
}

const TIPOS_REPORT = new Set(['info', 'conquista', 'alerta'])

/** Canal da Twitch/Kick: letras, números, _ . - (vai para URLs). */
const CANAL_OK = /^[A-Za-z0-9_.-]{1,40}$/

const MODOS = new Set(['grade', 'foco', 'painel'])

function ehTexto(v: unknown): v is string { return typeof v === 'string' && v !== '' }

function ehRet(v: unknown): boolean {
  const r = v as Record<string, unknown> | null
  return !!r && ['x', 'y', 'width', 'height'].every((k) => typeof r[k] === 'number' && Number.isFinite(r[k]))
}

export function registrarHandlers(d: DepsHandlers): void {
  const doPainel = (e: IpcMainEvent | IpcMainInvokeEvent): boolean => e.sender === d.painel()

  const handle = <A extends unknown[], R>(canal: string, fn: (...a: A) => R) => {
    ipcMain.handle(canal, (e, ...a) => {
      if (!doPainel(e)) throw new Error(`Canal ${canal} recusado: remetente não é o painel`)
      return fn(...(a as A))
    })
  }

  handle(IPC.dados, () => d.store.dados)
  handle(IPC.jogos, () => d.catalogo)
  handle(IPC.estadosAtuais, () => d.watchdog.estados())
  handle(IPC.ligadoDesde, () => d.watchdog.ligadoDesde())
  handle(IPC.estadosStreamAtuais, () => d.estadosStream?.() ?? {})

  handle(IPC.twitchLogin, ({ contaId }: { contaId: string }) => {
    const c = d.store.dados.contas.find((x) => x.id === contaId)
    if (!c || c.plataforma !== 'twitch') throw new Error('Conta Twitch não encontrada')
    d.twitchLogin?.(contaId)
  })
  handle(IPC.twitchLoginCancelar, ({ contaId }: { contaId: string }) => {
    if (!ehTexto(contaId)) throw new Error('Id inválido')
    d.twitchLoginCancelar?.(contaId)
  })
  handle(IPC.kickLogin, ({ contaId }: { contaId: string }) => {
    const c = d.store.dados.contas.find((x) => x.id === contaId)
    if (!c || c.plataforma !== 'kick') throw new Error('Conta Kick não encontrada')
    d.kickLogin?.(contaId)
  })

  const contaStream = (contaId: unknown): StreamAccount => {
    const c = d.store.dados.contas.find((x) => x.id === contaId)
    if (!c) throw new Error('Conta de streaming não encontrada')
    return c
  }
  const canalValido = (canal: unknown): string => {
    if (typeof canal !== 'string' || !CANAL_OK.test(canal.trim())) throw new Error('Canal inválido')
    return canal.trim().toLowerCase()
  }
  handle(IPC.recompensas, async ({ contaId, canal }: PedidoRecompensas) => {
    contaStream(contaId)
    if (!d.recompensas) return []
    return d.recompensas(contaId, canalValido(canal))
  })
  handle(IPC.diagnostico, async (p: PedidoDiagnostico) => {
    contaStream(p?.contaId)
    if (!ehTexto(p.rewardId)) throw new Error('Recompensa inválida')
    if (!d.diagnostico) throw new Error('Diagnóstico indisponível')
    return d.diagnostico({ contaId: p.contaId, canal: canalValido(p.canal), rewardId: p.rewardId })
  })
  handle(IPC.aprender, (p: PedidoAprender) => {
    const c = contaStream(p?.contaId)
    if (!ehTexto(p.rewardId) || typeof p.custo !== 'number' || !Number.isFinite(p.custo)) throw new Error('Recompensa inválida')
    if (!d.aprender) throw new Error('Modo aprender indisponível')
    d.aprender(c, { contaId: c.id, canal: canalValido(p.canal), rewardId: p.rewardId, custo: p.custo, titulo: String(p.titulo ?? '').slice(0, 100) })
  })
  handle(IPC.molde, ({ contaId, acao }: { contaId: string; acao: 'info' | 'apagar' }) => {
    contaStream(contaId)
    if (acao !== 'info' && acao !== 'apagar') throw new Error('Ação inválida')
    return d.molde?.(contaId, acao) ?? { tem: false }
  })

  handle(IPC.salvarPerfil, (p: Profile) => {
    if (!p || !ehTexto(p.id) || !ehTexto(p.gameId) || !ehTexto(p.partition)) throw new Error('Perfil inválido')
    d.store.salvarPerfil(p)
  })
  handle(IPC.removerPerfil, (id: string) => {
    if (!ehTexto(id)) throw new Error('Id inválido')
    d.store.removerPerfil(id)
    // Credenciais do auto-relogin não ficam órfãs no cofre.
    if (d.vault?.get(`game:${id}`) !== undefined) d.vault.apagar(`game:${id}`)
  })
  handle(IPC.salvarConta, (c: StreamAccount) => {
    if (!c || !ehTexto(c.id) || (c.plataforma !== 'twitch' && c.plataforma !== 'kick')) throw new Error('Conta inválida')
    d.store.salvarConta(c)
  })
  handle(IPC.removerConta, (id: string) => {
    if (!ehTexto(id)) throw new Error('Id inválido')
    const c = d.store.dados.contas.find((x) => x.id === id)
    d.store.removerConta(id)
    if (c) d.contaRemovida?.(c)
  })
  handle(IPC.salvarConfig, (c: Configuracoes) => {
    if (!c || !MODOS.has(c.modo)) throw new Error('Configuração inválida')
    d.store.salvarConfig(c)
  })

  ipcMain.on(IPC.areaViews, (e, a: AreaViews) => {
    if (!doPainel(e) || !a || !MODOS.has(a.modo) || !ehRet(a.area)) return
    const celulas = a.celulas && Object.values(a.celulas).every(ehRet) ? a.celulas : undefined
    d.governor.aplicar(a.modo, a.area, { hoverId: a.hoverId, focoId: a.focoId, celulas })
  })

  handle(IPC.acaoPerfil, ({ perfilId, acao, arg }: PedidoAcaoPerfil) => {
    const perfil = d.store.dados.perfis.find((p) => p.id === perfilId)
    if (!perfil) throw new Error('Perfil não encontrado')
    switch (acao) {
      case 'recarregar':
        d.log.registrar({ tipo: 'recarregou', texto: 'Recarregada pelo usuário', perfilId })
        d.gvm.recarregar(perfilId)
        return
      case 'ligar':
      case 'desligar':
        // O 'mudou' do store faz o GameViewManager criar/destruir a view.
        d.store.salvarPerfil({ ...perfil, ligado: acao === 'ligar' })
        return
      case 'devtools':
        d.gvm.abrirDevTools(perfilId)
        return
      case 'abrirVinculo': {
        if (arg !== 'twitch' && arg !== 'kick') throw new Error('Vínculo inválido')
        const url = d.catalogo.find((g) => g.id === perfil.gameId)?.urlVinculo?.[arg]
        if (!url) throw new Error('Este jogo não tem página de vínculo')
        d.gvm.abrirJanela(perfilId, url, `${perfil.apelido} — vincular ${arg === 'twitch' ? 'Twitch' : 'Kick'}`)
        return
      }
      case 'abrirAba': {
        const aba = perfil.abasExtras[Number(arg)]
        if (!aba) throw new Error('Aba não encontrada')
        d.gvm.abrirJanela(perfilId, aba.url, `${perfil.apelido} — ${aba.titulo}`)
        return
      }
      default:
        throw new Error(`Ação desconhecida: ${String(acao)}`)
    }
  })

  const ext = (): ExtensionHost => {
    if (!d.ext) throw new Error('Extensões indisponíveis')
    return d.ext
  }
  handle(IPC.extInstalar, async (p?: { zip?: boolean }): Promise<ExtensaoInfo | null> => {
    const origem = await d.escolherExtensao?.(p?.zip === true)
    if (!origem) return null
    const info = await ext().instalar(origem)
    // Atualização: as contas que já usam a extensão reabrem com a versão nova.
    for (const perfil of d.store.dados.perfis) if (perfil.extensoes.includes(info.id)) d.gvm.recriar(perfil.id)
    return info
  })
  handle(IPC.extRemover, (id: string) => {
    if (!ehTexto(id)) throw new Error('Id inválido')
    ext().remover(id) // o 'mudou' do store dispara o sincronizar, que recria as views dos perfis que a usavam (compara com o instantâneo da view)
  })
  handle(IPC.extAcoes, (perfilId: string) => (ehTexto(perfilId) ? ext().acoes(perfilId) : []))
  handle(IPC.extPopup, (p: PedidoPopup) => {
    if (!p || !ehTexto(p.perfilId) || !ehTexto(p.extId) || !ehRet(p.ancora)) throw new Error('Pedido de popup inválido')
    ext().abrirPopup(p.perfilId, p.extId, p.ancora)
  })

  // window.idleHub.report das views de jogo: o perfil vem do webContents remetente, nunca do conteúdo.
  ipcMain.on(CANAL_REPORT, (e, r: { tipo?: unknown; texto?: unknown; valor?: unknown }) => {
    const perfilId = d.gvm.ids().find((id) => d.gvm.view(id)?.webContents === e.sender)
    if (!perfilId || !r || !TIPOS_REPORT.has(r.tipo as string) || typeof r.texto !== 'string') return
    const texto = r.texto.trim().slice(0, 500)
    if (!texto) return
    const valor = typeof r.valor === 'number' && Number.isFinite(r.valor) ? r.valor : undefined
    d.log.registrar({ tipo: 'ext', perfilId, texto, ...(valor !== undefined ? { valor } : {}) })
    if (r.tipo === 'alerta' && d.store.dados.config.notificacoes.tipos.ext) d.avisar?.(texto, perfilId)
  })

  handle(IPC.recentes, (filtro?: FiltroRecentes) => d.log.recentes(filtro ?? {}))
  handle(IPC.resumo, () => d.log.resumoDoDia())
}
