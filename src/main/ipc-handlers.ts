import { readFileSync, writeFileSync } from 'node:fs'
import { fpsMaximoValido } from '../shared/fps'
import { recargaValida } from '../shared/recarga'
import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { CANAL_PLATAFORMAS, CANAL_REPORT, CANAL_SESSAO, IPC, type DadosSessaoView, type ConfigSessaoView, type AreaViews, type FiltroRecentes, type InfoMolde, type PedidoAcaoPerfil, type PedidoCofreLogin, type ResultadoArquivo, type ResultadoTeste, type PedidoAprender, type PedidoDiagnostico, type PedidoPopup, type PedidoRecompensas, type ResultadoDiagnostico, type PedidoRelatorio, type EstadoRelatorio, type SiteLogin } from '../shared/ipc'
import type { Configuracoes, ExtensaoInfo, Game, Profile, Recompensa, StreamAccount } from '../shared/types'
import type { ExtensionHost } from './extensions/extension-host'
import type { StoreModulos } from './modulos/store-modulos'
import type { ProfileStore } from './store/profile-store'
import type { EventLog } from './store/event-log'
import type { Vault } from './store/vault'
import { dadosParaPainel, definirSegredoNotificacao } from './notify/segredos'
import { exportar, importar } from './store/export'
import type { AcaoAtualizacao, EstadoAtualizacao } from '../shared/atualizacao'
import { jogoDeLink } from '../shared/jogo-link'
import { JOGO_POKEIDLE } from '../shared/modulos'
import { scriptUltra, type EstadoUltra } from '../shared/ultra-pokeidle'
import { configRelatorioValida } from '../shared/sessao-jogo'
import { objetivosValidos } from '../shared/objetivos'
import { pedidoParaOJogo, type PedidoParaOJogo, type RelatorioParaOJogo } from '../shared/para-o-jogo'
import { sanearPlataformas } from '../shared/buffs'
import type { EstatisticasJogo } from './estatisticas'
import type { ResultadoZerar } from '../shared/zerar-sessao'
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
  /** Estatísticas da sessão de hunt das contas (relatório). */
  estatisticas?: EstatisticasJogo
  zerarSessao?: (perfilIds?: string[]) => Promise<Record<string, ResultadoZerar>>
  /** Últimos estados de stream reportados pelo farm. */
  estadosStream?: () => Record<string, unknown>
  /** Login Twitch por device code (inicia/cancela no farm). */
  twitchLogin?: (contaId: string) => void
  twitchLoginCancelar?: (contaId: string) => void
  /** Abre a janela da partition da conta Kick em kick.com/login (login e "Resolver"). */
  kickLogin?: (contaId: string) => void
  /** Kick sem Google: session_token colado do navegador (devolve o usuário; erro sem ecoar o token). */
  kickToken?: (contaId: string, token: string) => Promise<string>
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
  /** Seletor "Salvar como"/"Abrir" do exportar/importar. undefined = cancelou. */
  escolherArquivo?: (modo: 'salvar' | 'abrir') => Promise<string | undefined>
  /** Seletor "Salvar como" de um .txt (Atividade). undefined = cancelou. */
  escolherTxt?: (nomePadrao: string) => Promise<string | undefined>
  /** Aviso de teste em cada canal de notificação ligado. */
  testarNotificacao?: () => Promise<ResultadoTeste[]>
  /** Aviso (canais de notificação) para um report 'alerta' de extensão. */
  avisar?: (texto: string, perfilId: string) => void
  /** Storage dos módulos PokeIdle (o editor lê/grava o intervalo do auto capturar). */
  modulos?: StoreModulos
  /** "Passar para o jogo": leva as automações do Hub da conta para as Automações do PokeIdle (ou só mostra a prévia). */
  paraOJogo?: (p: PedidoParaOJogo) => Promise<RelatorioParaOJogo>
  /** Abre (ou foca) o Cockpit do Rotom Sniper da conta. */
  cockpit?: (perfilId: string, aba: 'sniper' | 'market') => void
  /** Abre o idlehub.io (ou o TopIdle) numa janela visível na partition do perfil (login para o voto automático). */
  entrarIdlehub?: (perfilId: string, site: SiteLogin) => void
  /** "Outros": guarda o jogo do link no store, no catálogo e no GameViewManager. */
  registrarJogo?: (g: Game) => void
  idlehubLogado?: (perfilId: string, site: SiteLogin) => Promise<boolean>
  /** "Testar voto agora": abre a página de voto à vista, fora do horário, com o nick/link lidos do jogo. */
  testarVoto?: (perfilId: string) => Promise<{ nick: string }>
  /** Relatório flutuante: o webContents dele (só lê) e as ações dele/do botão do painel. */
  relatorio?: () => WebContents | undefined
  relatorioAcao?: (p: PedidoRelatorio, doRelatorio: boolean) => EstadoRelatorio
  /** Atualização automática: estado, verificar agora ou reiniciar e instalar a versão baixada. */
  atualizacao?: (acao: AcaoAtualizacao) => Promise<EstadoAtualizacao>
}

/** O que o relatório flutuante pode chamar: só leitura, mais as ações dele. */
const CANAIS_RELATORIO = new Set<string>([IPC.dados, IPC.jogos, IPC.estadosAtuais, IPC.estadosStreamAtuais, IPC.ligadoDesde, IPC.recentes, IPC.resumo, IPC.relatorio, IPC.estatisticas, IPC.plataformas, IPC.zerarSessao])
const ACOES_RELATORIO = new Set(['alternar', 'focar', 'mini', 'fechar', 'estado', 'config'])

const TIPOS_REPORT = new Set(['info', 'conquista', 'alerta'])

/** Canal da Twitch/Kick: letras, números, _ . - (vai para URLs). */
const CANAL_OK = /^[A-Za-z0-9_.-]{1,40}$/

const MODOS = new Set(['grade', 'colunas', 'foco', 'painel'])

function ehTexto(v: unknown): v is string { return typeof v === 'string' && v !== '' }
/** Teto do .txt da Atividade (5000 eventos com detalhe de até ~4 KB cabem com folga). */
const MAX_TXT = 32 * 1024 * 1024

function ehRet(v: unknown): boolean {
  const r = v as Record<string, unknown> | null
  return !!r && ['x', 'y', 'width', 'height'].every((k) => typeof r[k] === 'number' && Number.isFinite(r[k]))
}

export function registrarHandlers(d: DepsHandlers): void {
  const doPainel = (e: IpcMainEvent | IpcMainInvokeEvent): boolean => e.sender === d.painel()

  const doRelatorio = (e: IpcMainEvent | IpcMainInvokeEvent): boolean => !!d.relatorio && e.sender === d.relatorio()
  const handle = <A extends unknown[], R>(canal: string, fn: (...a: A) => R) => {
    ipcMain.handle(canal, (e, ...a) => {
      if (!doPainel(e) && !(CANAIS_RELATORIO.has(canal) && doRelatorio(e))) throw new Error(`Canal ${canal} recusado: remetente não é o painel`)
      return fn(...(a as A))
    })
  }

  handle(IPC.dados, () => dadosParaPainel(d.store.dados, d.vault))
  ipcMain.handle(IPC.relatorio, (e, p: PedidoRelatorio) => {
    const rel = doRelatorio(e)
    if (!doPainel(e) && !rel) throw new Error('Canal recusado: remetente não é o painel')
    if (!p || !ACOES_RELATORIO.has(p.acao) || (p.perfilId !== undefined && typeof p.perfilId !== 'string')) throw new Error('Pedido inválido')
    // A ⚙ do relatório só mexe no que ele mostra (config.relatorio, saneada), nunca no resto da configuração.
    if (p.acao === 'config') d.store.salvarConfig({ ...d.store.dados.config, relatorio: configRelatorioValida(p.relatorio) })
    if (!d.relatorioAcao) throw new Error('Relatório indisponível')
    return d.relatorioAcao(p, rel)
  })
  handle(IPC.jogos, () => d.catalogo)
  handle(IPC.atualizacao, ({ acao }: { acao: unknown }) => {
    if (acao !== 'estado' && acao !== 'verificar' && acao !== 'instalar') throw new Error('Ação de atualização inválida')
    if (!d.atualizacao) throw new Error('Atualização indisponível')
    return d.atualizacao(acao)
  })
  // "Outros" no editor: o link colado vira um jogo (ou é o mesmo de um que já existe). Devolve o jogo.
  handle(IPC.adicionarJogo, ({ url }: { url: unknown }) => {
    const r = typeof url === 'string' && url.length <= 2000 ? jogoDeLink(url, d.catalogo) : null
    if (!r) throw new Error('Link inválido: cole o endereço do jogo (https://...)')
    if (r.novo) { if (!d.registrarJogo) throw new Error('Não dá para adicionar jogos agora'); d.registrarJogo(r.jogo) }
    return r.jogo
  })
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
  handle(IPC.kickToken, async ({ contaId, token }: { contaId: string; token: unknown }) => {
    const c = d.store.dados.contas.find((x) => x.id === contaId)
    if (!c || c.plataforma !== 'kick') throw new Error('Conta Kick não encontrada')
    if (typeof token !== 'string' || token.length > 4000) throw new Error('Token inválido')
    if (!d.kickToken) throw new Error('Kick indisponível')
    return d.kickToken(contaId, token)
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
    // Os indicadores dos segredos só mudam por notifSegredo: o painel não os controla.
    const atual = d.store.dados.config.notificacoes
    d.store.salvarConfig({ ...c, fpsMaximo: fpsMaximoValido(c.fpsMaximo), aceleracaoGpu: c.aceleracaoGpu === true,
      economiaMaxima: c.economiaMaxima !== false, recargaMinutos: recargaValida(c.recargaMinutos), impedirRepouso: c.impedirRepouso === true,
      relatorio: configRelatorioValida(c.relatorio), objetivos: objetivosValidos(c.objetivos), notificacoes: {
      ...c.notificacoes, discordConfigurado: atual.discordConfigurado, telegramConfigurado: atual.telegramConfigurado
    } })
  })
  handle(IPC.notifSegredo, ({ canal, valor }: { canal: string; valor: string | null }) => {
    if (canal !== 'discord' && canal !== 'telegram') throw new Error('Canal inválido')
    if (valor !== null && typeof valor !== 'string') throw new Error('Valor inválido')
    if (!d.vault) throw new Error('Cofre indisponível: o segredo não teria onde ficar')
    definirSegredoNotificacao(d.store, d.vault, canal, valor)
  })

  ipcMain.on(IPC.areaViews, (e, a: AreaViews) => {
    if (!doPainel(e) || !a || !MODOS.has(a.modo) || !ehRet(a.area)) return
    const celulas = a.celulas && Object.values(a.celulas).every(ehRet) ? a.celulas : undefined
    const ids = Array.isArray(a.ids) && a.ids.every((x) => typeof x === 'string') ? a.ids : undefined
    d.governor.aplicar(a.modo, a.area, { hoverId: a.hoverId, focoId: a.focoId, celulas, ids })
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
      case 'cockpit':
        if (!d.cockpit) throw new Error('Cockpit indisponível')
        d.cockpit(perfilId, arg === 'market' ? 'market' : 'sniper')
        return
      case 'abrirVinculo': {
        if (arg !== 'twitch' && arg !== 'kick') throw new Error('Vínculo inválido')
        const url = d.catalogo.find((g) => g.id === perfil.gameId)?.urlVinculo?.[arg]
        if (!url) throw new Error('Este jogo não tem página de vínculo')
        d.gvm.abrirJanela(perfilId, url, `${perfil.apelido} — vincular ${arg === 'twitch' ? 'Twitch' : 'Kick'}`)
        return
      }
      case 'ultra': {
        // Modo ULTRA Economia do próprio PokeIdle, pelos botões do jogo (scriptUltra); null = conta sem página aberta.
        if (perfil.gameId !== JOGO_POKEIDLE) throw new Error('O Modo ULTRA Economia é do PokeIdle')
        const wc = d.gvm.view(perfilId)?.webContents
        if (!wc || wc.isDestroyed()) return null
        return wc.executeJavaScript(scriptUltra(arg === 'alternar' ? 'alternar' : 'estado')) as Promise<EstadoUltra>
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

  // Sessão de hunt: o preload pergunta o prefixo do jogo da conta e depois manda o que achou no localStorage.
  const jogoDaView = (sender: WebContents): { perfilId: string; jogo: Game } | undefined => {
    const perfilId = d.gvm.ids().find((id) => d.gvm.view(id)?.webContents === sender)
    const perfil = perfilId ? d.store.dados.perfis.find((p) => p.id === perfilId) : undefined
    const jogo = perfil ? d.catalogo.find((g) => g.id === perfil.gameId) : undefined
    return perfilId && jogo ? { perfilId, jogo } : undefined
  }
  ipcMain.on(CANAL_SESSAO.config, (e) => {
    const s = jogoDaView(e.sender)?.jogo.sessao
    e.returnValue = s ? { prefixo: s.prefixo, seletorNick: s.seletorNick, seletorNivel: s.seletorNivel, plataformas: s.plataformas === true } satisfies ConfigSessaoView : null
  })
  ipcMain.on(CANAL_PLATAFORMAS, (_e, s: unknown) => {
    const alvo = jogoDaView(_e.sender)
    if (!alvo?.jogo.sessao?.plataformas || !d.estatisticas || typeof s !== 'string' || s.length > 100_000) return
    let v: unknown
    try { v = JSON.parse(s) } catch { return }
    const dados = sanearPlataformas(v, Date.now())
    if (dados) d.estatisticas.registrarPlataformas(alvo.perfilId, dados)
  })
  handle(IPC.plataformas, () => d.estatisticas?.plataformas() ?? {})
  ipcMain.on(CANAL_SESSAO.dados, (e, v: DadosSessaoView) => {
    const alvo = jogoDaView(e.sender)
    const prefixo = alvo?.jogo.sessao?.prefixo
    if (!alvo || !prefixo || !d.estatisticas || !v || !Array.isArray(v.entradas)) return
    const entradas = v.entradas.slice(0, 20).filter((x) => x && typeof x.chave === 'string' && x.chave.length <= 200 &&
      typeof x.valor === 'string' && x.valor.length <= 50_000).map((x) => ({ chave: x.chave, valor: x.valor }))
    const nick = typeof v.nick === 'string' && v.nick.length <= 64 ? v.nick : undefined
    const nivel = typeof v.nivel === 'string' && v.nivel.length <= 64 ? v.nivel : undefined
    d.estatisticas.registrar(alvo.perfilId, prefixo, entradas, nick, nivel)
  })
  handle(IPC.estatisticas, () => d.estatisticas?.resumo() ?? {})
  handle(IPC.zerarSessao, (p: { perfilIds?: unknown } | undefined) => {
    const ids = p?.perfilIds
    if (ids !== undefined && (!Array.isArray(ids) || ids.length > 200 || !ids.every((x) => typeof x === 'string'))) throw new Error('Pedido inválido')
    if (!d.zerarSessao) throw new Error('Zerar sessão indisponível')
    return d.zerarSessao(ids as string[] | undefined)
  })

  handle(IPC.cofreLogin, (p: PedidoCofreLogin) => {
    if (!p || !ehTexto(p.perfilId) || !d.store.dados.perfis.some((x) => x.id === p.perfilId)) throw new Error('Perfil não encontrado')
    if (!d.vault) throw new Error('Cofre indisponível: o login não teria onde ficar')
    const chave = `game:${p.perfilId}`
    if (typeof p.senha === 'string' && p.senha !== '') {
      if (typeof p.email !== 'string' || p.email.trim() === '') throw new Error('Informe o e-mail')
      d.vault.set(chave, { email: p.email.trim(), senha: p.senha })
    } else if (d.vault.get(chave) !== undefined) d.vault.apagar(chave)
  })
  handle(IPC.cofreTem, (perfilId: string) => ehTexto(perfilId) && d.vault?.get(`game:${perfilId}`) !== undefined)

  handle(IPC.exportar, async (): Promise<ResultadoArquivo> => {
    const arq = await d.escolherArquivo?.('salvar')
    if (!arq) return { ok: false, cancelou: true }
    try { writeFileSync(arq, exportar(d.store.dados), 'utf8'); return { ok: true } } catch (e) { return { ok: false, erro: (e as Error).message } }
  })
  handle(IPC.exportarAtividade, async (p: { nome?: unknown; texto?: unknown }): Promise<ResultadoArquivo> => {
    if (typeof p?.texto !== 'string' || p.texto.length > MAX_TXT) throw new Error('Texto inválido')
    const nome = typeof p.nome === 'string' && /^[\w .-]{1,80}\.txt$/.test(p.nome) ? p.nome : 'atividade.txt'
    const arq = await d.escolherTxt?.(nome)
    if (!arq) return { ok: false, cancelou: true }
    try { writeFileSync(arq, p.texto, 'utf8'); return { ok: true } } catch (e) { return { ok: false, erro: (e as Error).message } }
  })
  handle(IPC.importar, async (): Promise<ResultadoArquivo> => {
    const arq = await d.escolherArquivo?.('abrir')
    if (!arq) return { ok: false, cancelou: true }
    try {
      const atual = d.store.dados
      const novo = importar(readFileSync(arq, 'utf8'), atual)
      for (const g of novo.jogosExtras.slice(atual.jogosExtras.length)) d.registrarJogo?.(g)
      const jogos = new Set(d.catalogo.map((g) => g.id))
      const instaladas = new Set(atual.extensoes.map((x) => x.id))
      const perfisNovos = novo.perfis.slice(atual.perfis.length)
        .filter((p) => jogos.has(p.gameId)) // jogo que não existe aqui não vira view quebrada
        .map((p) => ({ ...p, extensoes: (p.extensoes ?? []).filter((x) => instaladas.has(x)) }))
      const contasNovas = novo.contas.slice(atual.contas.length)
      // Um 'mudou' só: o painel recebe os dados e o GameViewManager cria as views dos perfis ligados.
      d.store.substituirPerfisEContas([...atual.perfis, ...perfisNovos], [...atual.contas, ...contasNovas])
      return { ok: true, perfis: perfisNovos.length, contas: contasNovas.length }
    } catch (e) { return { ok: false, erro: (e as Error).message } }
  })
  handle(IPC.testarNotificacao, () => d.testarNotificacao?.() ?? [])

  const perfilDosModulos = (perfilId: unknown): string => {
    if (!d.modulos) throw new Error('Módulos PokeIdle indisponíveis')
    if (!ehTexto(perfilId) || !d.store.dados.perfis.some((p) => p.id === perfilId)) throw new Error('Perfil não encontrado')
    return perfilId
  }
  handle(IPC.modulosGet, ({ perfilId, chaves }: { perfilId: string; chaves: null | string | string[] | Record<string, unknown> }) =>
    d.modulos!.get(perfilDosModulos(perfilId), chaves ?? null))
  handle(IPC.modulosSet, ({ perfilId, itens }: { perfilId: string; itens: Record<string, unknown> }) => {
    const id = perfilDosModulos(perfilId)
    if (!itens || typeof itens !== 'object' || Array.isArray(itens)) throw new Error('Itens inválidos')
    d.modulos!.set(id, itens)
  })
  handle(IPC.paraOJogo, (p: unknown) => {
    const pedido = pedidoParaOJogo(p)
    perfilDosModulos(pedido.perfilId)
    if (!d.paraOJogo) throw new Error('Passar para o jogo indisponível')
    return d.paraOJogo(pedido)
  })

  // site: só os dois conhecidos; sem ele, o idlehub.io (o painel do PokeIdle não manda).
  const siteLogin = (site: unknown): SiteLogin => {
    if (site === undefined || site === 'idlehub') return 'idlehub'
    if (site === 'topidle') return 'topidle'
    throw new Error('Site de voto desconhecido')
  }
  handle(IPC.idlehubLogado, ({ perfilId, site }: { perfilId: string; site?: unknown }) => d.idlehubLogado?.(perfilDosModulos(perfilId), siteLogin(site)) ?? false)
  handle(IPC.entrarIdlehub, ({ perfilId, site }: { perfilId: string; site?: unknown }) => {
    if (!d.entrarIdlehub) throw new Error('Voto no IdleHub indisponível')
    d.entrarIdlehub(perfilDosModulos(perfilId), siteLogin(site))
  })
  handle(IPC.testarVoto, ({ perfilId }: { perfilId: string }) => {
    if (!d.testarVoto) throw new Error('Voto no IdleHub indisponível')
    return d.testarVoto(perfilDosModulos(perfilId))
  })

  handle(IPC.recentes, (filtro?: FiltroRecentes) => d.log.recentes(filtro ?? {}))
  handle(IPC.resumo, () => d.log.resumoDoDia())
}
