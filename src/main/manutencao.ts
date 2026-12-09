// Recarga automática periódica das contas e "Impedir o repouso do PC" (Configurações).
// Verificado a cada minuto e a cada mudança da config.
import type { EventEmitter } from 'node:events'
import { deveRecarregar, recargaValida } from '../shared/recarga'

export interface DepsManutencao {
  gvm: EventEmitter & { ids(): string[]; naTela(id: string): boolean; recarregar(id: string): void }
  blocker: { start(tipo: 'prevent-app-suspension'): number; stop(id: number): void; isStarted(id: number): boolean }
  config: () => { recargaMinutos: number; impedirRepouso: boolean }
  registrar: (e: { tipo: 'recarregou'; texto: string; perfilId: string }) => void
  agora?: () => number
}

export class Manutencao {
  /** Última carga de cada conta (a view nasceu ou foi recarregada por aqui). */
  private readonly ultima = new Map<string, number>()
  private bloqueio?: number
  private timer?: ReturnType<typeof setInterval>
  private readonly agora: () => number

  constructor(private readonly d: DepsManutencao) {
    this.agora = d.agora ?? Date.now
    d.gvm.on('criada', (id: string) => this.ultima.set(id, this.agora()))
    d.gvm.on('destruida', (id: string) => this.ultima.delete(id))
  }

  iniciar(): void { this.timer ??= setInterval(() => this.verificar(), 60_000); this.verificar() }

  parar(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
    this.soltar()
  }

  verificar(): void {
    const cfg = this.d.config()
    const ids = this.d.gvm.ids()
    const minutos = recargaValida(cfg.recargaMinutos)
    const agora = this.agora()
    for (const id of ids) {
      const ultima = this.ultima.get(id) ?? agora
      if (!this.ultima.has(id)) this.ultima.set(id, agora)
      if (!deveRecarregar({ agora, ultima, minutos, visivel: this.d.gvm.naTela(id) })) continue
      this.ultima.set(id, agora)
      this.d.registrar({ tipo: 'recarregou', texto: `Recarga automática (a cada ${minutos} min)`, perfilId: id })
      this.d.gvm.recarregar(id)
    }
    if (cfg.impedirRepouso && ids.length > 0) {
      if (this.bloqueio === undefined || !this.d.blocker.isStarted(this.bloqueio)) this.bloqueio = this.d.blocker.start('prevent-app-suspension')
    } else this.soltar()
  }

  private soltar(): void {
    if (this.bloqueio !== undefined && this.d.blocker.isStarted(this.bloqueio)) this.d.blocker.stop(this.bloqueio)
    this.bloqueio = undefined
  }
}
