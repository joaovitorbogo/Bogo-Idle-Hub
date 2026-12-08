// Entrada do utilityProcess do FarmEngine. Roda em Node puro: sem import de 'electron'.
import { httpFetch } from './http'
import { relogioReal } from '../shared/relogio'
import { loginDeviceCode, novoDeviceId, usuarioDoToken } from './twitch/auth'
import type { ContaFarm, FarmParaMain, MainParaFarm } from '../shared/farm-protocol'
import type { Recompensa } from '../shared/types'
import { evento } from './log'
import { ContaTwitch } from './twitch/twitch-account'

const emitir = (m: FarmParaMain) => process.parentPort.postMessage(m)
let contas: ContaFarm[] = []
const logins = new Map<string, AbortController>()
const twitch = new Map<string, { conta: ContaTwitch; chave: string }>()

const chaveTwitch = (c: ContaFarm) => c.twitch ? [c.twitch.userId, c.twitch.deviceId, c.twitch.token].join('|') : ''

/** Cria/para/atualiza as contas Twitch conforme a config. Conta sem login fica 'parado'. */
function sincronizarTwitch(): void {
  const ids = new Set(contas.filter((c) => c.plataforma === 'twitch').map((c) => c.id))
  for (const [id, t] of twitch) {
    if (!ids.has(id)) { t.conta.parar(); twitch.delete(id) }
  }
  for (const c of contas) {
    if (c.plataforma !== 'twitch') continue
    const atual = twitch.get(c.id)
    const chave = chaveTwitch(c)
    if (!chave) {
      if (atual) { atual.conta.parar(); twitch.delete(c.id) }
      emitir({ t: 'estado', contaId: c.id, estado: 'parado', canais: [] })
      continue
    }
    if (atual && atual.chave === chave) { atual.conta.atualizarCanais(c.canais, c.usuario); continue }
    atual?.conta.parar()
    const conta = new ContaTwitch({ conta: c, http: httpFetch, relogio: relogioReal, emitir })
    twitch.set(c.id, { conta, chave })
    void conta.iniciar().catch((e) => evento(emitir, { tipo: 'erro', texto: 'Twitch: ' + (e as Error).message, contaId: c.id }))
  }
}

async function listarRecompensas(contaId: string, canal: string): Promise<void> {
  let recompensas: Recompensa[] = []
  try { recompensas = (await twitch.get(contaId)?.conta.listarRecompensas(canal)) ?? [] } catch { /* responde vazio */ }
  emitir({ t: 'recompensas', contaId, canal, recompensas })
}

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
    sincronizarTwitch()
    // O cliente da Kick entra nas Tasks 15–16.
    for (const c of contas) if (c.plataforma !== 'twitch') emitir({ t: 'estado', contaId: c.id, estado: 'parado', canais: [] })
  } else if (m.t === 'twitch:login') {
    void loginTwitch(m.contaId)
  } else if (m.t === 'recompensas:listar') {
    void listarRecompensas(m.contaId, m.canal)
  } else if (m.t === 'twitch:login:cancelar') {
    logins.get(m.contaId)?.abort()
    logins.delete(m.contaId)
  }
}

process.parentPort.on('message', (e) => rotear(e.data as MainParaFarm))
emitir({ t: 'pronto' })
