// Funções tipadas finas sobre window.hub.
import { IPC, type EstadoRelatorio, type PedidoRelatorio, type AcaoExtensao, type PedidoPopup, type AreaViews, type FiltroRecentes, type InfoMolde, type PedidoAcaoPerfil, type PedidoAprender, type PedidoDiagnostico, type ResultadoArquivo, type ResultadoDiagnostico, type ResultadoTeste, type SiteLogin } from '../../shared/ipc'
import type { DadosPlataformas } from '../../shared/buffs'
import type { EstadoUltra } from '../../shared/ultra-pokeidle'
import type { AcaoAtualizacao, EstadoAtualizacao } from '../../shared/atualizacao'
import type { CanalStatus, Configuracoes, EstadoConta, EstadoStream, EventoHub, ExtensaoInfo, Game, HubData, Profile, Recompensa, StreamAccount } from '../../shared/types'
import type { ResumoDia } from './tipos'
import type { ResumoSessao } from '../../shared/sessao-jogo'
import type { ResultadoZerar } from '../../shared/zerar-sessao'
import type { PedidoParaOJogo, RelatorioParaOJogo } from '../../shared/para-o-jogo'
import { dadosParaIpc } from '../../shared/dados-ipc'

export const hub = (): HubApi => window.hub

export const dados = (): Promise<HubData> => hub().invoke(IPC.dados)
export const jogos = (): Promise<Game[]> => hub().invoke(IPC.jogos)
export const estadosAtuais = (): Promise<Record<string, EstadoConta>> => hub().invoke(IPC.estadosAtuais)
export const estadosStreamAtuais = (): Promise<Record<string, { estado: EstadoStream; canais: CanalStatus[] }>> => hub().invoke(IPC.estadosStreamAtuais)
export const ligadoDesdeAtual = (): Promise<Record<string, number>> => hub().invoke(IPC.ligadoDesde)
export const salvarPerfil = (p: Profile): Promise<void> => hub().invoke(IPC.salvarPerfil, p)
export const removerPerfil = (id: string): Promise<void> => hub().invoke(IPC.removerPerfil, id)
export const salvarConta = (c: StreamAccount): Promise<void> => hub().invoke(IPC.salvarConta, c)
export const removerConta = (id: string): Promise<void> => hub().invoke(IPC.removerConta, id)
export const salvarConfig = (c: Configuracoes): Promise<void> => hub().invoke(IPC.salvarConfig, c)
export const acaoPerfil = (p: PedidoAcaoPerfil): Promise<void> => hub().invoke(IPC.acaoPerfil, p)
/** Modo ULTRA Economia do PokeIdle na conta: lê ou alterna (null = a conta não está com a página aberta). */
export const ultraPokeidle = (perfilId: string, arg: 'estado' | 'alternar'): Promise<EstadoUltra | null> =>
  hub().invoke(IPC.acaoPerfil, { perfilId, acao: 'ultra', arg })
export const estatisticas = (): Promise<Record<string, ResumoSessao>> => hub().invoke(IPC.estatisticas)
export const zerarSessao = (perfilIds?: string[]): Promise<Record<string, ResultadoZerar>> => hub().invoke(IPC.zerarSessao, { perfilIds })
export const plataformas = (): Promise<Record<string, DadosPlataformas>> => hub().invoke(IPC.plataformas)
export const recentes = (f?: FiltroRecentes): Promise<EventoHub[]> => hub().invoke(IPC.recentes, f)
export const resumo = (): Promise<ResumoDia> => hub().invoke(IPC.resumo)
export const relatorioAcao = (p: PedidoRelatorio): Promise<EstadoRelatorio> => hub().invoke(IPC.relatorio, p)
export const enviarAreaViews = (a: AreaViews): void => hub().send(IPC.areaViews, a)
export const ouvir = (canal: string, cb: (v: any) => void): (() => void) => hub().on(canal, cb)
export const twitchLogin = (contaId: string): Promise<void> => hub().invoke(IPC.twitchLogin, { contaId })
export const twitchLoginCancelar = (contaId: string): Promise<void> => hub().invoke(IPC.twitchLoginCancelar, { contaId })
export const kickLogin = (contaId: string): Promise<void> => hub().invoke(IPC.kickLogin, { contaId })
export const kickToken = (contaId: string, token: string): Promise<string> => hub().invoke(IPC.kickToken, { contaId, token })
export const listarRecompensas = (contaId: string, canal: string): Promise<Recompensa[]> => hub().invoke(IPC.recompensas, { contaId, canal })
export const diagnosticar = (p: PedidoDiagnostico): Promise<ResultadoDiagnostico> => hub().invoke(IPC.diagnostico, p)
export const aprenderTroca = (p: PedidoAprender): Promise<void> => hub().invoke(IPC.aprender, p)
export const infoMolde = (contaId: string): Promise<InfoMolde> => hub().invoke(IPC.molde, { contaId, acao: 'info' })
export const instalarExtensao = (zip: boolean): Promise<ExtensaoInfo | null> => hub().invoke(IPC.extInstalar, { zip })
export const removerExtensao = (id: string): Promise<void> => hub().invoke(IPC.extRemover, id)
export const acoesExtensao = (perfilId: string): Promise<AcaoExtensao[]> => hub().invoke(IPC.extAcoes, perfilId)
export const abrirPopupExtensao = (p: PedidoPopup): Promise<void> => hub().invoke(IPC.extPopup, p)
export const apagarMolde = (contaId: string): Promise<InfoMolde> => hub().invoke(IPC.molde, { contaId, acao: 'apagar' })
export const gravarLoginJogo = (perfilId: string, email?: string, senha?: string): Promise<void> => hub().invoke(IPC.cofreLogin, { perfilId, email, senha })
export const temLoginJogo = (perfilId: string): Promise<boolean> => hub().invoke(IPC.cofreTem, perfilId)
export const exportarDados = (): Promise<ResultadoArquivo> => hub().invoke(IPC.exportar)
export const importarDados = (): Promise<ResultadoArquivo> => hub().invoke(IPC.importar)
export const exportarAtividade = (nome: string, texto: string): Promise<ResultadoArquivo> => hub().invoke(IPC.exportarAtividade, { nome, texto })
export const testarNotificacao = (): Promise<ResultadoTeste[]> => hub().invoke(IPC.testarNotificacao)

export const definirSegredoNotif = (canal: 'discord' | 'telegram', valor: string | null): Promise<void> => hub().invoke(IPC.notifSegredo, { canal, valor })
export const lerModulos = (perfilId: string, chaves: null | string | string[] | Record<string, unknown>): Promise<Record<string, unknown>> => hub().invoke(IPC.modulosGet, { perfilId, chaves })
// Cópia simples: um `$state` (Proxy) passado direto não atravessa o IPC e a gravação falhava em silêncio.
export const gravarModulos = (perfilId: string, itens: Record<string, unknown>): Promise<void> => hub().invoke(IPC.modulosSet, { perfilId, itens: dadosParaIpc(itens) })
export const paraOJogo = (p: PedidoParaOJogo): Promise<RelatorioParaOJogo> => hub().invoke(IPC.paraOJogo, dadosParaIpc(p))
export const atualizacaoAcao = (acao: AcaoAtualizacao): Promise<EstadoAtualizacao> => hub().invoke(IPC.atualizacao, { acao })
export const adicionarJogo = (url: string): Promise<Game> => hub().invoke(IPC.adicionarJogo, { url })
export const idlehubLogado = (perfilId: string, site: SiteLogin = 'idlehub'): Promise<boolean> => hub().invoke(IPC.idlehubLogado, { perfilId, site })
export const entrarIdlehub = (perfilId: string, site: SiteLogin = 'idlehub'): Promise<void> => hub().invoke(IPC.entrarIdlehub, { perfilId, site })
export const testarVoto = (perfilId: string): Promise<{ nick: string }> => hub().invoke(IPC.testarVoto, { perfilId })
