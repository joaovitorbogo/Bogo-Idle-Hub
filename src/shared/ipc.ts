// Canais e payloads main ⇄ painel. Os nomes são contrato: não renomear.
import type { ModoVisual, TipoEvento } from './types'

export const IPC = {
  dados: 'hub:dados',              // invoke → HubData; o main também envia neste canal quando o ProfileStore muda
  jogos: 'hub:jogos',              // invoke → Game[]
  salvarPerfil: 'hub:salvarPerfil', removerPerfil: 'hub:removerPerfil',
  salvarConta: 'hub:salvarConta', removerConta: 'hub:removerConta',
  salvarConfig: 'hub:salvarConfig',
  areaViews: 'hub:areaViews',      // send {modo, area: Ret, hoverId?, focoId?, celulas?: Record<perfilId, Ret>}
  acaoPerfil: 'hub:acaoPerfil',    // invoke {perfilId, acao: 'recarregar'|'ligar'|'desligar'|'devtools'|'abrirVinculo'|'abrirAba', arg?}
  estados: 'hub:estados',          // evento → Record<perfilId, EstadoConta>
  estadosStream: 'hub:estadosStream', // evento → Record<contaId, {estado: EstadoStream; canais: CanalStatus[]}>
  estadosAtuais: 'hub:estadosAtuais',             // invoke → Record<perfilId, EstadoConta> (estado inicial/F5)
  estadosStreamAtuais: 'hub:estadosStreamAtuais', // invoke → Record<contaId, {estado, canais}> ({} até a Task 10)
  ligadoDesde: 'hub:ligadoDesde',  // invoke → Record<perfilId, number> (ms epoch em que o perfil foi ligado); o main também envia neste canal quando muda
  evento: 'hub:evento',            // evento → EventoHub
  recentes: 'hub:recentes', resumo: 'hub:resumo',
  perf: 'hub:perf',                // evento → { total: {ramMB, cpu}, porPerfil: Record<perfilId,{ramMB,cpu}> }
  // Tasks seguintes acrescentam: twitchLogin, kickLogin, recompensas, diagnostico, extensoes, exportar, importar, cofreLogin
} as const

export interface Ret { x: number; y: number; width: number; height: number }

export interface AreaViews {
  modo: ModoVisual
  area: Ret
  hoverId?: string
  focoId?: string
  celulas?: Record<string, Ret>
}

export type AcaoPerfil = 'recarregar' | 'ligar' | 'desligar' | 'devtools' | 'abrirVinculo' | 'abrirAba'

export interface PedidoAcaoPerfil {
  perfilId: string
  acao: AcaoPerfil
  /** abrirVinculo: 'twitch' | 'kick'; abrirAba: índice em abasExtras. */
  arg?: string | number
}

export interface FiltroRecentes { perfilId?: string; contaId?: string; tipos?: TipoEvento[]; limite?: number }

export interface Uso { ramMB: number; cpu: number }

export interface AmostraPerf { total: Uso; porPerfil: Record<string, Uso> }
