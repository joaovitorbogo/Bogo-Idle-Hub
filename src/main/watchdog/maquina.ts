import type { EstadoConta, TipoEvento } from '../../shared/types'
import { SEQ_WATCHDOG, backoff } from '../../shared/backoff'

export type SinalWatchdog =
  | { tipo: 'carregou' }
  | { tipo: 'falhou_carga'; erro: string }
  | { tipo: 'processo_morreu'; motivo: string }
  | { tipo: 'heartbeat' }
  | { tipo: 'tick' }
  | { tipo: 'login_expirado' }

export type AcaoWatchdog =
  | { tipo: 'recarregar'; emMs: number }
  | { tipo: 'notificar'; texto: string }
  | { tipo: 'nada' }

export interface ResultadoWatchdog {
  estado: EstadoConta
  acoes: AcaoWatchdog[]
  evento?: { tipo: TipoEvento; texto: string }
}

const MAX_TENTATIVAS = 6
const VOLTOU_PARA_CONECTADA_MS = 300_000

/** Máquina pura: sem timers e sem electron; só devolve estado, ações e evento. */
export class MaquinaWatchdog {
  private _estado: EstadoConta = 'recarregando'
  private _tentativas = 0
  private ultimoHeartbeat = 0
  private momentoCarregou = 0
  private inicioQueda: number | null = null
  private readonly maxSilencioMin?: number
  private readonly agora: () => number

  constructor(opts: { maxSilencioMin?: number; agora: () => number }) {
    this.maxSilencioMin = opts.maxSilencioMin
    this.agora = opts.agora
  }

  get estado(): EstadoConta { return this._estado }
  get tentativas(): number { return this._tentativas }

  receber(s: SinalWatchdog): ResultadoWatchdog {
    const r = this.processar(s)
    this._estado = r.estado
    return r
  }

  private processar(s: SinalWatchdog): ResultadoWatchdog {
    const t = this.agora()
    switch (s.tipo) {
      case 'carregou': {
        this.ultimoHeartbeat = t
        this.momentoCarregou = t
        this._tentativas = 0
        if (this.inicioQueda !== null) {
          const seg = Math.round((t - this.inicioQueda) / 1000)
          this.inicioQueda = null
          return { estado: 'voltou_sozinha', acoes: [], evento: { tipo: 'voltou', texto: `Voltou em ${seg} s` } }
        }
        return { estado: 'conectada', acoes: [] }
      }
      case 'falhou_carga': {
        const primeira = this.inicioQueda === null
        if (primeira) this.inicioQueda = t
        const emMs = backoff(SEQ_WATCHDOG, this._tentativas)
        this._tentativas++
        const acoes: AcaoWatchdog[] = [{ tipo: 'recarregar', emMs }]
        if (this._tentativas === MAX_TENTATIVAS) {
          return { estado: 'precisa_atencao', acoes, evento: { tipo: 'precisa_atencao', texto: `Sem conseguir carregar após ${MAX_TENTATIVAS} tentativas (${s.erro})` } }
        }
        if (this._tentativas > MAX_TENTATIVAS) return { estado: 'precisa_atencao', acoes }
        return { estado: 'sem_conexao', acoes, evento: primeira ? { tipo: 'caiu', texto: `Sem conexão: ${s.erro}` } : undefined }
      }
      case 'processo_morreu':
        if (this.inicioQueda === null) this.inicioQueda = t
        return { estado: 'recarregando', acoes: [{ tipo: 'recarregar', emMs: 0 }], evento: { tipo: 'caiu', texto: `Processo da página encerrou: ${s.motivo}` } }
      case 'heartbeat':
        this.ultimoHeartbeat = t
        return { estado: this._estado === 'voltou_sozinha' ? 'conectada' : this._estado, acoes: [] }
      case 'tick': {
        const ativo = this._estado === 'conectada' || this._estado === 'voltou_sozinha'
        if (ativo && this.maxSilencioMin !== undefined && t - this.ultimoHeartbeat > this.maxSilencioMin * 60_000) {
          const min = Math.round((t - this.ultimoHeartbeat) / 60_000)
          if (this.inicioQueda === null) this.inicioQueda = t
          return { estado: 'recarregando', acoes: [{ tipo: 'recarregar', emMs: 0 }], evento: { tipo: 'caiu', texto: `Página travada: sem atividade há ${min} min` } }
        }
        if (this._estado === 'voltou_sozinha' && t - this.momentoCarregou >= VOLTOU_PARA_CONECTADA_MS) {
          return { estado: 'conectada', acoes: [] }
        }
        return { estado: this._estado, acoes: [] }
      }
      case 'login_expirado':
        return {
          estado: 'precisa_atencao',
          acoes: [{ tipo: 'notificar', texto: 'Login expirado: entre novamente na conta' }],
          evento: { tipo: 'precisa_atencao', texto: 'Login expirado' }
        }
    }
  }
}
