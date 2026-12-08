import type { CanalFarm, RegraTroca, EventoHub, EstadoStream, CanalStatus, Recompensa, MoldeTroca, Plataforma } from './types'

export interface ContaFarm {
  id: string
  plataforma: Plataforma
  usuario: string
  canais: CanalFarm[]
  regras: RegraTroca[]
  podeTrocar: boolean // vinculoConfirmado da plataforma em algum perfil que usa a conta
  twitch?: { token: string; deviceId: string; userId: string }
  /** Kick já logada (userId lido de /api/v1/user). O token fica no main, no cookie da partition. */
  kick?: { userId: string }
  molde?: MoldeTroca
}

export type MainParaFarm =
  | { t: 'config'; contas: ContaFarm[] }
  | { t: 'twitch:login'; contaId: string }
  | { t: 'twitch:login:cancelar'; contaId: string }
  | { t: 'kick:resposta'; reqId: number; ok: boolean; status: number; corpo: string; erro?: string }
  | { t: 'recompensas:listar'; contaId: string; canal: string }
  | { t: 'diagnostico:trocar'; contaId: string; canal: string; rewardId: string }
  | { t: 'pausar'; pausado: boolean }

export type FarmParaMain =
  | { t: 'pronto' }
  | { t: 'evento'; evento: EventoHub }
  | { t: 'estado'; contaId: string; estado: EstadoStream; canais: CanalStatus[] }
  | { t: 'twitch:codigo'; contaId: string; userCode: string; verificationUri: string; expiraEm: number }
  | { t: 'twitch:ok'; contaId: string; token: string; deviceId: string; userId: string; usuario: string }
  | { t: 'twitch:falhou'; contaId: string; erro: string }
  | { t: 'kick:requisicao'; reqId: number; contaId: string; method: string; url: string; headers: Record<string, string>; body?: string }
  | { t: 'recompensas'; contaId: string; canal: string; recompensas: Recompensa[] }
  | { t: 'precisa_molde'; contaId: string; motivo: string }
  | { t: 'diagnostico:resultado'; contaId: string; ok: boolean; detalhe: string }
