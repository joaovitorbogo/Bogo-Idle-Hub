import type { CanalFarm, RegraTroca, EventoHub, EstadoStream, CanalStatus, Recompensa, MoldeTroca, Plataforma } from './types'
import type { BuffsConta } from './buffs'

export interface ContaFarm {
  id: string
  plataforma: Plataforma
  usuario: string
  canais: CanalFarm[]
  regras: RegraTroca[]
  podeTrocar: boolean // alguma conta de jogo ligada usa esta conta de stream (o vínculo é feito no jogo)
  twitch?: { token: string; deviceId: string; userId: string }
  /** Kick já logada (userId lido de /api/v1/user). O token fica no main, no cookie da partition. */
  kick?: { userId: string }
  molde?: MoldeTroca
  /** Trocas ok de hoje por regra (derivadas do EventLog): o "máx. por dia" sobrevive a pausa, queda e reinício. */
  trocasHoje?: { dia: string; porRegra: Record<string, number> }
}

export type MainParaFarm =
  | { t: 'config'; contas: ContaFarm[] }
  | { t: 'twitch:login'; contaId: string }
  | { t: 'twitch:login:cancelar'; contaId: string }
  | { t: 'kick:resposta'; reqId: number; ok: boolean; status: number; corpo: string; erro?: string }
  /** Resposta de um 'twitch:pagina' (troca executada numa página twitch.tv oculta, por causa do Client-Integrity). */
  | { t: 'twitch:pagina:resposta'; reqId: number; ok: boolean; status: number; corpo: string; erro?: string; nota?: string }
  | { t: 'recompensas:listar'; contaId: string; canal: string }
  | { t: 'diagnostico:trocar'; contaId: string; canal: string; rewardId: string }
  | { t: 'pausar'; pausado: boolean }
  /** Buffs do jogo da conta de jogo vinculada (undefined = sem leitura): base de "manter no mínimo X horas". */
  | { t: 'buffs'; contaId: string; buffs?: BuffsConta }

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
  /** 3 falhas seguidas: o main grava ativa=false na regra. */
  | { t: 'regra:desativar'; contaId: string; regraId: string }
  /** Troca da Twitch com molde que exige Client-Integrity: o main executa numa página twitch.tv oculta da partition. */
  | { t: 'twitch:pagina'; reqId: number; contaId: string; canal: string; method: string; url: string; headers: Record<string, string>; body?: string }
  | { t: 'diagnostico:resultado'; contaId: string; ok: boolean; detalhe: string }
