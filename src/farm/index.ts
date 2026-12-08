// Entrada do utilityProcess do FarmEngine. Roda em Node puro: sem import de 'electron'.
import { httpFetch } from './http'
import { relogioReal } from '../shared/relogio'
import { loginDeviceCode, novoDeviceId, usuarioDoToken } from './twitch/auth'
import type { ContaFarm, FarmParaMain, MainParaFarm } from '../shared/farm-protocol'
import type { Recompensa } from '../shared/types'
import { evento } from './log'
import { ContaTwitch } from './twitch/twitch-account'
import { ContaKick } from './kick/kick-account'
import { KickApi } from './kick/kick-api'
import { PontesKick } from './kick/kick-ponte'

const emitir = (m: FarmParaMain) => process.parentPort.postMessage(m)
let contas: ContaFarm[] = []
const logins = new Map<string, AbortController>()
const twitch = new Map<string, { conta: ContaTwitch; chave: string }>()
const kick = new Map<string, { conta: ContaKick; chave: string }>()
const pontes = new PontesKick(emitir, relogioReal)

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

/** Cria/para/atualiza as contas Kick. Conta que nunca logou (sem kick.userId) fica 'parado'. */
function sincronizarKick(): void {
  const ids = new Set(contas.filter((c) => c.plataforma === 'kick').map((c) => c.id))
  for (const [id, k] of kick) {
    if (!ids.has(id)) { k.conta.parar(); kick.delete(id) }
  }
  for (const c of contas) {
    if (c.plataforma !== 'kick') continue
    const atual = kick.get(c.id)
    const chave = c.kick?.userId ?? ''
    if (!chave) {
      if (atual) { atual.conta.parar(); kick.delete(c.id) }
      emitir({ t: 'estado', contaId: c.id, estado: 'parado', canais: [] })
      continue
    }
    if (atual && atual.chave === chave) { atual.conta.atualizarCanais(c.canais, c.usuario); continue }
    atual?.conta.parar()
    const { ponte, cancelar } = pontes.criar(c.id)
    const conta = new ContaKick({ conta: c, api: new KickApi(ponte), relogio: relogioReal, emitir, aoParar: cancelar })
    kick.set(c.id, { conta, chave })
    conta.iniciar()
  }
}

async function listarRecompensas(contaId: string, canal: string): Promise<void> {
  let recompensas: Recompensa[] = []
  try {
    recompensas = (await (twitch.get(contaId)?.conta ?? kick.get(contaId)?.conta)?.listarRecompensas(canal)) ?? []
  } catch { /* responde vazio */ }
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
    sincronizarKick()
  } else if (m.t === 'kick:resposta') {
    pontes.resposta(m)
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
