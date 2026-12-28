// Canais e payloads main ⇄ painel. Os nomes são contrato: não renomear.
import type { ModoVisual, TipoEvento } from './types'

export const IPC = {
  dados: 'hub:dados',              // invoke → HubData; o main também envia neste canal quando o ProfileStore muda
  jogos: 'hub:jogos',              // invoke → Game[]
  adicionarJogo: 'hub:adicionarJogo', // invoke {url} → Game: "Outros" no editor (jogo sem automação pelo link)
  salvarPerfil: 'hub:salvarPerfil', removerPerfil: 'hub:removerPerfil',
  salvarConta: 'hub:salvarConta', removerConta: 'hub:removerConta',
  salvarConfig: 'hub:salvarConfig',
  areaViews: 'hub:areaViews',      // send {modo, area: Ret, hoverId?, focoId?, celulas?: Record<perfilId, Ret>}
  acaoPerfil: 'hub:acaoPerfil',    // invoke {perfilId, acao: 'recarregar'|'ligar'|'desligar'|'devtools'|'abrirVinculo'|'abrirAba'|'cockpit'|'ultra', arg?}
  estados: 'hub:estados',          // evento → Record<perfilId, EstadoConta>
  estadosStream: 'hub:estadosStream', // evento → Record<contaId, {estado: EstadoStream; canais: CanalStatus[]}>
  estadosAtuais: 'hub:estadosAtuais',             // invoke → Record<perfilId, EstadoConta> (estado inicial/F5)
  estadosStreamAtuais: 'hub:estadosStreamAtuais', // invoke → Record<contaId, {estado, canais}> ({} até a Task 10)
  ligadoDesde: 'hub:ligadoDesde',  // invoke → Record<perfilId, number> (ms epoch em que o perfil foi ligado); o main também envia neste canal quando muda
  evento: 'hub:evento',            // evento → EventoHub
  recentes: 'hub:recentes', resumo: 'hub:resumo',
  atualizacao: 'hub:atualizacao', // invoke {acao: estado|verificar|instalar} → EstadoAtualizacao; main → painel: o estado novo
  relatorio: 'hub:relatorio',      // invoke PedidoRelatorio → { aberto, mini } (painel: alternar; relatório: focar/mini/fechar/estado)
  focar: 'hub:focar',              // evento → perfilId: o relatório pediu para mostrar esta conta no painel
  estatisticas: 'hub:estatisticas', // invoke → Record<perfilId, ResumoSessao>; main → painel/relatório: o mesmo, a cada mudança
  zerarSessao: 'hub:zerarSessao',  // invoke { perfilIds?: string[] } → Record<perfilId, ResultadoZerar> (painel e relatório)
  plataformas: 'hub:plataformas', // invoke → Record<perfilId, DadosPlataformas>; main → painel/relatório: o mesmo, a cada mudança
  perf: 'hub:perf',                // evento → { total: {ramMB, cpu}, porPerfil: Record<perfilId,{ramMB,cpu}> }
  twitchLogin: 'hub:twitchLogin',  // invoke {contaId}: inicia o login por device code
  twitchLoginCancelar: 'hub:twitchLoginCancelar', // invoke {contaId}
  twitchCodigo: 'hub:twitchCodigo', // evento → PayloadTwitchCodigo | PayloadTwitchResultado
  kickLogin: 'hub:kickLogin',      // invoke {contaId}: abre kick.com/login na partition da conta (login e "Resolver")
  kickToken: 'hub:kickToken',      // invoke {contaId, token} → usuário: grava o session_token colado do navegador (Kick sem Google)
  kickFechou: 'hub:kickFechou',    // evento → {contaId}: a janela de login da Kick fechou
  recompensas: 'hub:recompensas',  // invoke PedidoRecompensas → Recompensa[] (lista fresca do canal, via farm)
  diagnostico: 'hub:diagnostico',  // invoke PedidoDiagnostico → ResultadoDiagnostico (troca REAL ignorando as regras)
  aprender: 'hub:aprender',        // invoke PedidoAprender: abre a janela do modo aprender
  aprendeu: 'hub:aprendeu',        // evento → EventoAprender (janela do modo aprender fechou)
  molde: 'hub:molde',              // invoke {contaId, acao: 'info'|'apagar'} → InfoMolde (nunca o molde em si)
  extInstalar: 'hub:extInstalar',  // invoke {zip: boolean}: abre o seletor (pasta ou .zip) e instala → ExtensaoInfo | null (cancelou)
  extRemover: 'hub:extRemover',    // invoke id: descarrega, apaga e desliga dos perfis
  extAcoes: 'hub:extAcoes',        // invoke perfilId → AcaoExtensao[] (botões da BarraConta)
  extPopup: 'hub:extPopup',        // invoke PedidoPopup: abre o popup da extensão ancorado no botão
  cofreLogin: 'hub:cofreLogin',    // invoke {perfilId, email?, senha?}: grava (ou apaga, sem senha) o login do jogo no cofre
  cofreTem: 'hub:cofreTem',        // invoke perfilId → boolean (só se há login salvo; nunca devolve o segredo)
  exportar: 'hub:exportar',        // invoke → ResultadoArquivo: seletor "Salvar como" e grava o JSON sem segredos
  importar: 'hub:importar',        // invoke → ResultadoArquivo: seletor "Abrir", acrescenta perfis/contas e recarrega as views
  exportarAtividade: 'hub:exportarAtividade', // invoke {nome, texto} → ResultadoArquivo: seletor "Salvar como" e grava o .txt da Atividade
  notifSegredo: 'hub:notifSegredo', // invoke {canal, valor: string|null}: grava (ou apaga, com null) webhook/token no cofre; nunca devolve o segredo
  testarNotificacao: 'hub:testarNotificacao', // invoke → ResultadoTeste[]: manda um aviso de teste a cada canal ligado
  modulosGet: 'hub:modulosGet',    // invoke {perfilId, chaves}: lê o storage dos módulos PokeIdle do perfil (semântica do chrome.storage.local.get)
  modulosSet: 'hub:modulosSet',    // invoke {perfilId, itens}: grava no storage dos módulos PokeIdle do perfil
  modulosMudou: 'hub:modulosMudou', // evento → {perfilId, changes}: só as chaves do storage dos módulos que o editor acompanha (chavesDoEditor)
  paraOJogo: 'hub:paraOJogo',      // invoke PedidoParaOJogo → RelatorioParaOJogo: passa as automações do Hub para a janela "Automações" do PokeIdle (ou só a prévia)
  idlehubLogado: 'hub:idlehubLogado', // invoke {perfilId, site?} → boolean: a conta já entrou no idlehub.io (ou no TopIdle)
  entrarIdlehub: 'hub:entrarIdlehub', // invoke {perfilId, site?}: abre o idlehub.io (ou o TopIdle) numa janela visível na partition da conta (login do voto)
  testarVoto: 'hub:testarVoto',       // invoke {perfilId} → {nick}: abre já a página de voto, à vista, com o nick/link do jogo
} as const

/** Botão de extensão na BarraConta (manifest "action"); ícone como data: URL. */
export interface AcaoExtensao { extId: string; titulo: string; icone?: string }
/** ancora: retângulo do botão em coordenadas do painel (= área de conteúdo da janela). */
export interface PedidoPopup { perfilId: string; extId: string; ancora: Ret }

/** Canal do window.idleHub.report (preload do jogo → main); fora do prefixo "hub:" de propósito. */
export const CANAL_REPORT = 'idleHub:report'
export interface ReportExtensao { tipo: 'info' | 'conquista' | 'alerta'; texto: string; valor?: number }

/** Sessão de hunt (preload do jogo → main): o prefixo vem por sendSync; o perfil vem do webContents remetente. */
export const CANAL_SESSAO = {
  config: 'idleHub:sessao:config', // sendSync(url) → { prefixo, seletorNick?, seletorNivel? } | null
  dados: 'idleHub:sessao:dados'    // send { nick?, nivel?, entradas: {chave, valor}[] }
} as const
/** `nivel`: o texto do elemento do nível da conta (o main tira o número). */
export interface DadosSessaoView { nick?: string; nivel?: string; entradas: { chave: string; valor: string | null }[] }
/** Resposta do CANAL_SESSAO.config. `plataformas`: o jogo manda buffs/parceiros da Twitch e da Kick (shared/buffs.ts). */
export interface ConfigSessaoView { prefixo: string; seletorNick?: string; seletorNivel?: string; plataformas?: boolean }
/** Preload do jogo → main: o recorte de eu.twitch/eu.kick em JSON (texto até 100 KB). */
export const CANAL_PLATAFORMAS = 'idleHub:plataformas'

/**
 * Canais dos módulos PokeIdle (preload do jogo ⇄ main); fora do prefixo "hub:" de propósito.
 * O perfil sempre vem do webContents remetente, nunca do conteúdo.
 */
export const CANAL_MODULOS = {
  scripts: 'modulos:scripts',               // sendSync(urlDaPagina) → RespostaScriptsModulos | null
  storageGet: 'modulos:storage:get',        // invoke chaves → Record<string, unknown>
  storageSet: 'modulos:storage:set',        // invoke itens
  storageRemove: 'modulos:storage:remove',  // invoke chaves
  storageMudou: 'modulos:storage:mudou',    // main → view: changes (chrome.storage.onChanged)
  mensagem: 'modulos:mensagem',             // invoke msg: chrome.runtime.sendMessage da página → resposta do main
  paraView: 'modulos:paraView',             // main → view: {id, msg}, entregue no chrome.runtime.onMessage
  resposta: 'modulos:resposta'              // invoke {id, resposta}: o sendResponse da view
} as const
/** Canais do Cockpit (janela do Hub): o chrome.tabs do shim dele. */
export const CANAL_COCKPIT = {
  tabsQuery: 'cockpit:tabs:query',       // invoke → [{ id, url }] só da view da conta do cockpit
  tabsEnviar: 'cockpit:tabs:enviar'      // invoke { tabId, msg } → resposta da view (ou undefined)
} as const
/** Site em que a conta entra para o voto automático valer: idlehub.io (PokeIdle e One Piece) ou TopIdle (One Piece). */
export type SiteLogin = 'idlehub' | 'topidle'

/** Canais da janela de voto do idlehub.io (preload idlehub ⇄ main); o perfil vem do webContents remetente. */
export const CANAL_VOTO = {
  codigo: 'voto:codigo',     // sendSync → código de voto/idlehub.js ou null (janela que não é de voto)
  mensagem: 'voto:mensagem'  // invoke msg: chrome.runtime.sendMessage da página de voto
} as const
export interface RespostaScriptsModulos { scripts: { codigo: string; quando: 'start' | 'idle' }[] }
export interface MensagemParaView { id: number; msg: unknown }
export interface RespostaDaView { id: number; resposta: unknown }

export interface PedidoCofreLogin { perfilId: string; email?: string; senha?: string }
/** cancelou: o usuário fechou o seletor. perfis/contas: quantos itens entraram (importar). */
export interface ResultadoArquivo { ok: boolean; cancelou?: boolean; erro?: string; perfis?: number; contas?: number }
export interface ResultadoTeste { canal: 'windows' | 'discord' | 'telegram'; ok: boolean; erro?: string }

export interface PedidoRecompensas { contaId: string; canal: string }
export interface PedidoDiagnostico { contaId: string; canal: string; rewardId: string }
export interface ResultadoDiagnostico { ok: boolean; detalhe: string }
export interface PedidoAprender { contaId: string; canal: string; rewardId: string; custo: number; titulo: string }
export interface EventoAprender { contaId: string; ok: boolean; integridade?: boolean }
/** Só metadados do molde (sem headers nem corpo, que podem ter o token). */
export interface InfoMolde { tem: boolean; metodo?: string; host?: string; integridade?: boolean }

/** Eventos de 'hub:twitchCodigo': código a digitar, depois sucesso ou falha. */
export type EventoTwitchLogin =
  | { tipo: 'codigo'; contaId: string; userCode: string; verificationUri: string; expiraEm: number }
  | { tipo: 'ok'; contaId: string; usuario: string }
  | { tipo: 'falhou'; contaId: string; erro: string }

export interface Ret { x: number; y: number; width: number; height: number }

export interface AreaViews {
  modo: ModoVisual
  area: Ret
  hoverId?: string
  focoId?: string
  celulas?: Record<string, Ret>
  /** Aba de jogo da Grade: só estes perfis aparecem (ausente = todos). */
  ids?: string[]
}

export type AcaoPerfil = 'recarregar' | 'ligar' | 'desligar' | 'devtools' | 'abrirVinculo' | 'abrirAba' | 'cockpit' | 'ultra'

export interface PedidoAcaoPerfil {
  perfilId: string
  acao: AcaoPerfil
  /** abrirVinculo: 'twitch' | 'kick'; abrirAba: índice em abasExtras; ultra: 'estado' | 'alternar' (→ EstadoUltra | null). */
  arg?: string | number
}

export interface FiltroRecentes { perfilId?: string; contaId?: string; tipos?: TipoEvento[]; limite?: number }

export interface Uso { ramMB: number; cpu: number }

export interface PedidoRelatorio { acao: 'alternar' | 'focar' | 'mini' | 'fechar' | 'estado' | 'config'; perfilId?: string; relatorio?: unknown }
export interface EstadoRelatorio { aberto: boolean; mini: boolean }

/** RAM (MB, memória privada) por parte do Hub. */
export interface PartesMemoria { jogos: number; painel: number; gpu: number; principal: number; servicos: number; outros: number }

export interface AmostraPerf { total: Uso; porPerfil: Record<string, Uso>; partes?: PartesMemoria }
