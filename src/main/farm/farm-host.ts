import { EventEmitter } from 'node:events'
import { utilityProcess } from 'electron'
import type { FarmParaMain, MainParaFarm } from '../../shared/farm-protocol'
import { relogioReal, type Relogio } from '../../shared/relogio'
import { backoff, SEQ_FARM } from '../../shared/backoff'

export interface ProcessoFilho {
  postMessage(m: MainParaFarm): void
  on(ev: 'message', cb: (m: FarmParaMain) => void): void
  on(ev: 'exit', cb: (code: number) => void): void
  kill(): void
}

export interface OpcoesFarmHost {
  fork?: (caminho: string) => ProcessoFilho
  relogio?: Relogio
}

function forkPadrao(caminho: string): ProcessoFilho {
  const p = utilityProcess.fork(caminho, [], { serviceName: 'Bogo-Idle-Hub Farm' })
  return {
    postMessage: (m) => p.postMessage(m),
    on: ((ev: string, cb: (x: never) => void) => { p.on(ev as 'message', cb as never) }) as ProcessoFilho['on'],
    kill: () => { p.kill() }
  }
}

export class FarmHost extends EventEmitter {
  private proc: ProcessoFilho | null = null
  private pronto = false
  private parado = false
  private tentativa = 0
  private ultimaConfig: MainParaFarm | null = null
  private fila: MainParaFarm[] = []
  private pausado = false
  private readonly fork: (c: string) => ProcessoFilho
  private readonly relogio: Relogio

  constructor(private readonly caminhoFarm: string, opts: OpcoesFarmHost = {}) {
    super()
    this.fork = opts.fork ?? forkPadrao
    this.relogio = opts.relogio ?? relogioReal
  }

  iniciar(): void {
    this.parado = false
    this.subir()
  }

  private subir(): void {
    this.pronto = false
    const p = this.fork(this.caminhoFarm)
    this.proc = p
    p.on('message', (m) => {
      if (this.proc !== p) return
      if (m.t === 'pronto') {
        this.pronto = true
        this.tentativa = 0
        // Farm reiniciado enquanto pausado continua pausado (o estado não é do processo, é do host).
        // A pausa vai ANTES da config: senão as contas subiriam (PubSub/Kick/ponte) só para cair em seguida.
        if (this.pausado) p.postMessage({ t: 'pausar', pausado: true })
        if (this.ultimaConfig) p.postMessage(this.ultimaConfig)
        const fila = this.fila; this.fila = []
        for (const f of fila) p.postMessage(f)
      }
      this.emit('mensagem', m)
    })
    p.on('exit', (code) => {
      if (this.proc !== p) return
      this.proc = null
      this.pronto = false
      if (this.parado) return
      this.emit('caiu', code)
      const espera = backoff(SEQ_FARM, this.tentativa++)
      void this.relogio.esperar(espera).then(() => { if (!this.parado && !this.proc) this.subir() })
    })
  }

  enviar(m: MainParaFarm): void {
    if (m.t === 'config') {
      this.ultimaConfig = m
      this.fila = this.fila.filter((f) => f.t !== 'config')
    }
    if (m.t === 'pausar') {
      this.pausado = m.pausado
      this.fila = this.fila.filter((f) => f.t !== 'pausar')
      // Fora do ar ou ainda subindo: o 'pronto' reaplica a pausa a partir de this.pausado.
      if (this.proc && this.pronto) this.proc.postMessage(m)
      return
    }
    if (this.proc && this.pronto) this.proc.postMessage(m)
    else if (m.t !== 'config') this.fila.push(m)
    // config pendente: enviada ao receber 'pronto' (via ultimaConfig).
  }

  on(ev: 'mensagem', cb: (m: FarmParaMain) => void): this
  on(ev: 'caiu', cb: (code: number) => void): this
  on(ev: string, cb: (...a: never[]) => void): this { return super.on(ev, cb as (...a: unknown[]) => void) }

  parar(): void {
    this.parado = true
    const p = this.proc
    this.proc = null
    this.pronto = false
    p?.kill()
  }
}
