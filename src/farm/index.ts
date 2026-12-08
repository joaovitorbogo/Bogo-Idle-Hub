// Entrada do utilityProcess do FarmEngine. Roda em Node puro: sem import de 'electron'.
import { httpFetch } from './http'
import { relogioReal } from '../shared/relogio'
import { loginDeviceCode, novoDeviceId, usuarioDoToken } from './twitch/auth'
import type { ContaFarm, FarmParaMain, MainParaFarm } from '../shared/farm-protocol'

const emitir = (m: FarmParaMain) => process.parentPort.postMessage(m)
let contas: ContaFarm[] = []
const logins = new Map<string, AbortController>()

async function loginTwitch(contaId: string): Promise<void> {
  logins.get(contaId)?.abort()
  const ac = new AbortController()
  logins.set(contaId, ac)
  try {
    const deviceId = novoDeviceId()
    const token = await loginDeviceCode(httpFetch, deviceId, {
      codigo: (userCode, verificationUri, expiraEm) => emitir({ t: 'twitch:codigo', contaId, userCode, verificationUri, expiraEm })
    }, relogioReal, ac.signal)
    if (ac.signal.aborted) return
    const u = await usuarioDoToken(httpFetch, token)
    if (ac.signal.aborted) return
    emitir({ t: 'twitch:ok', contaId, token, deviceId, userId: u.userId, usuario: u.login })
  } catch (e) {
    if (!ac.signal.aborted) emitir({ t: 'twitch:falhou', contaId, erro: (e as Error).message })
  } finally {
    if (logins.get(contaId) === ac) logins.delete(contaId)
  }
}

function rotear(m: MainParaFarm): void {
  if (m.t === 'config') {
    contas = m.contas
    // Os clientes reais de Twitch/Kick entram nas Tasks 11–16.
    for (const c of contas) emitir({ t: 'estado', contaId: c.id, estado: 'parado', canais: [] })
  } else if (m.t === 'twitch:login') {
    void loginTwitch(m.contaId)
  } else if (m.t === 'twitch:login:cancelar') {
    logins.get(m.contaId)?.abort()
    logins.delete(m.contaId)
  }
}

process.parentPort.on('message', (e) => rotear(e.data as MainParaFarm))
emitir({ t: 'pronto' })
