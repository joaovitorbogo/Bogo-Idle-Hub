import type { EventoHub } from '../shared/types'
import type { FarmParaMain } from '../shared/farm-protocol'

export type Emitir = (m: FarmParaMain) => void

export function evento(emitir: Emitir, e: Omit<EventoHub, 'ts'>): void {
  emitir({ t: 'evento', evento: { ...e, ts: Date.now() } })
}
