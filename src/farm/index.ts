// Entrada do utilityProcess do FarmEngine. Roda em Node puro: sem import de 'electron'.
import type { ContaFarm, FarmParaMain, MainParaFarm } from '../shared/farm-protocol'

const emitir = (m: FarmParaMain) => process.parentPort.postMessage(m)
let contas: ContaFarm[] = []

function rotear(m: MainParaFarm): void {
  if (m.t === 'config') {
    contas = m.contas
    // Os clientes reais de Twitch/Kick entram nas Tasks 11–16.
    for (const c of contas) emitir({ t: 'estado', contaId: c.id, estado: 'parado', canais: [] })
  }
}

process.parentPort.on('message', (e) => rotear(e.data as MainParaFarm))
emitir({ t: 'pronto' })
