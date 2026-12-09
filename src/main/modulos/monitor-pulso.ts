import type { EventoHub } from '../../shared/types'
import { passoPulso, pulsoDe, type EstadoPulso, type MotivoPulso } from '../../shared/pulso'

export interface DepsPulso {
  /** Contas com view aberta. */
  ids(): string[]
  /** A página atual da conta recebeu uma automação que grava o pulso (Auto Hunt do PokeIdle, auto.js do One Piece). */
  comAutomacao(perfilId: string): boolean
  /** O `hub_pulso` do storage dos módulos da conta. */
  pulso(perfilId: string): unknown
  recarregar(perfilId: string): void
  registrar(e: Omit<EventoHub, 'ts'>): void
  agora(): number
}

const MOTIVO: Record<MotivoPulso, string> = {
  script: 'a automação parou de responder',
  jogo: 'a página está sem o servidor do jogo'
}

/** Vigia o pulso das automações (shared/pulso.ts): chamar tick() a cada minuto. */
export class MonitorPulso {
  private readonly estados = new Map<string, EstadoPulso>()

  constructor(private readonly d: DepsPulso) {}

  tick(): void {
    const t = this.d.agora()
    const vigiadas = new Set<string>()
    for (const id of this.d.ids()) {
      if (!this.d.comAutomacao(id)) continue
      vigiadas.add(id)
      const r = passoPulso(this.estados.get(id) ?? { fase: 'ok', desde: t }, pulsoDe(this.d.pulso(id)), t)
      this.estados.set(id, r.estado)
      if (!r.acao || !r.motivo) continue
      if (r.acao === 'recarregar') {
        this.d.registrar({ tipo: 'recarregou', texto: `Automação parada (${MOTIVO[r.motivo]}): recarregando`, perfilId: id })
        this.d.recarregar(id)
      } else {
        this.d.registrar({ tipo: 'precisa_atencao', texto: `A automação continua parada depois de recarregar: ${MOTIVO[r.motivo]}`, perfilId: id })
      }
    }
    for (const id of [...this.estados.keys()]) if (!vigiadas.has(id)) this.estados.delete(id)
  }
}
