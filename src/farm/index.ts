// Entrada do utilityProcess do FarmEngine. Roda em Node puro: sem import de 'electron'.
import { httpFetch } from './http'
import { relogioReal } from '../shared/relogio'
import { loginDeviceCode, novoDeviceId, usuarioDoToken } from './twitch/auth'
import type { ContaFarm, FarmParaMain, MainParaFarm } from '../shared/farm-protocol'
import type { Recompensa } from '../shared/types'
import type { BuffsConta } from '../shared/buffs'
import { evento } from './log'
import { ContaTwitch } from './twitch/twitch-account'
import { ContaKick } from './kick/kick-account'
import { KickApi } from './kick/kick-api'
import { PontesKick } from './kick/kick-ponte'
import { Redeemer } from './redeem/redeemer'
import { ControlePausa, motivoContaParada, TEXTO_FARM_PAUSADO } from './pausa'

const emitir = (m: FarmParaMain) => process.parentPort.postMessage(m)
let contas: ContaFarm[] = []
const logins = new Map<string, AbortController>()
const twitch = new Map<string, { conta: ContaTwitch; chave: string }>()
const kick = new Map<string, { conta: ContaKick; chave: string }>()
const pontes = new PontesKick(emitir, relogioReal)
/** Um Redeemer por conta rodando; morre junto com a conta. `molde`: JSON do molde atual (para notar molde novo). */
const redeemers = new Map<string, { red: Redeemer; molde: string }>()

const pausa = new ControlePausa<ContaFarm>()
/** Última leitura dos buffs do jogo por conta de stream (vem do main; sobrevive a pausa e reinício do Redeemer). */
const buffs = new Map<string, BuffsConta>()

const cfg = (id: string) => contas.find((c) => c.id === id)
const chaveMolde = (c: ContaFarm) => (c.molde ? JSON.stringify(c.molde) : '')

interface FonteTroca {
  saldo(canal: string): number | undefined
  recompensas(canal: string): import('../shared/types').Recompensa[]
  atualizar(canal: string): Promise<unknown>
  trocar: import('./redeem/redeemer').Trocador['trocar']
}

/** Cria o Redeemer da conta (quem chama liga a varredura com iniciar()). Regras e vínculo são lidos da config
 *  atual a cada passada. */
function ligarRedeemer(c: ContaFarm, fonte: FonteTroca): Redeemer {
  pararRedeemer(c.id)
  const id = c.id
  const red = new Redeemer({
    contaId: id, relogio: relogioReal, emitir,
    trocador: { trocar: (canal, r) => fonte.trocar(canal, r) },
    saldo: (canal) => fonte.saldo(canal),
    recompensas: (canal) => fonte.recompensas(canal),
    atualizarRecompensas: async (canal) => { await fonte.atualizar(canal) },
    regras: () => cfg(id)?.regras ?? [],
    podeTrocar: () => cfg(id)?.podeTrocar ?? false,
    trocasBase: () => cfg(id)?.trocasHoje,
    buffs: () => buffs.get(id),
    canais: () => (cfg(id)?.canais ?? []).filter((c) => c.ativo).map((c) => c.slug)
  })
  redeemers.set(id, { red, molde: chaveMolde(c) })
  return red
}

function pararRedeemer(id: string): void {
  redeemers.get(id)?.red.parar()
  redeemers.delete(id)
}

/** Config nova para uma conta que continua rodando: molde novo libera a conta; regras podem ter mudado. */
function atualizarRedeemer(c: ContaFarm): void {
  const r = redeemers.get(c.id)
  if (!r) return
  const molde = chaveMolde(c)
  if (molde !== r.molde) {
    r.molde = molde
    if (molde) r.red.moldeChegou()
  }
  r.red.gatilho()
}

/** aoSaldo das contas: só dispara o Redeemer quando o saldo do canal muda de fato. */
function gatilhoDeSaldo(id: string): (canal: string, saldo: number) => void {
  const ultimos = new Map<string, number>()
  return (canal, saldo) => {
    if (ultimos.get(canal) === saldo) return
    ultimos.set(canal, saldo)
    redeemers.get(id)?.red.gatilho()
  }
}

const chaveTwitch = (c: ContaFarm) => c.twitch ? [c.twitch.userId, c.twitch.deviceId, c.twitch.token].join('|') : ''

/** Cria/para/atualiza as contas Twitch conforme a config. Conta sem login fica 'parado'. */
function sincronizarTwitch(): void {
  const ids = new Set(contas.filter((c) => c.plataforma === 'twitch').map((c) => c.id))
  for (const [id, t] of twitch) {
    if (!ids.has(id)) { t.conta.parar(); twitch.delete(id); pararRedeemer(id) }
  }
  for (const c of contas) {
    if (c.plataforma !== 'twitch') continue
    const atual = twitch.get(c.id)
    const chave = chaveTwitch(c)
    if (!chave) {
      if (atual) { atual.conta.parar(); twitch.delete(c.id); pararRedeemer(c.id) }
      emitir({ t: 'estado', contaId: c.id, estado: 'parado', canais: [] })
      continue
    }
    if (atual && atual.chave === chave) {
      atual.conta.atualizarCanais(c.canais, c.usuario)
      atual.conta.definirMolde(c.molde)
      atualizarRedeemer(c)
      continue
    }
    atual?.conta.parar()
    // Molde com Client-Integrity: a troca roda numa página twitch.tv oculta, pelo main.
    const pagina = pontes.criar(c.id, 'twitch:pagina')
    const conta = new ContaTwitch({
      conta: c, http: httpFetch, relogio: relogioReal, emitir, aoSaldo: gatilhoDeSaldo(c.id), pagina: pagina.ponte,
      // Parou (troca de config ou relogar): cancela a página oculta e o Redeemer desta conta.
      aoParar: () => { pagina.cancelar(); if (redeemers.get(c.id)?.red === red) pararRedeemer(c.id) }
    })
    twitch.set(c.id, { conta, chave })
    const red = ligarRedeemer(c, {
      saldo: (canal) => conta.saldo(canal), recompensas: (canal) => conta.recompensas(canal),
      atualizar: (canal) => conta.listarRecompensas(canal), trocar: (canal, r) => conta.trocar(canal, r)
    })
    // A varredura do Redeemer começa depois da partida (canais já resolvidos: sem "recompensa não encontrada" à toa).
    void conta.iniciar().then(() => red.iniciar(), (e) => evento(emitir, { tipo: 'erro', texto: 'Twitch: ' + (e as Error).message, contaId: c.id }))
  }
}

/** Cria/para/atualiza as contas Kick. Conta que nunca logou (sem kick.userId) fica 'parado'. */
function sincronizarKick(): void {
  const ids = new Set(contas.filter((c) => c.plataforma === 'kick').map((c) => c.id))
  for (const [id, k] of kick) {
    if (!ids.has(id)) { k.conta.parar(); kick.delete(id); pararRedeemer(id) }
  }
  for (const c of contas) {
    if (c.plataforma !== 'kick') continue
    const atual = kick.get(c.id)
    const chave = c.kick?.userId ?? ''
    if (!chave) {
      if (atual) { atual.conta.parar(); kick.delete(c.id); pararRedeemer(c.id) }
      emitir({ t: 'estado', contaId: c.id, estado: 'parado', canais: [] })
      continue
    }
    if (atual && atual.chave === chave) {
      atual.conta.atualizarCanais(c.canais, c.usuario)
      atual.conta.definirMolde(c.molde)
      atualizarRedeemer(c)
      continue
    }
    atual?.conta.parar()
    const { ponte, cancelar } = pontes.criar(c.id)
    const conta = new ContaKick({
      conta: c, api: new KickApi(ponte), relogio: relogioReal, emitir, aoSaldo: gatilhoDeSaldo(c.id),
      aoParar: () => { cancelar(); if (redeemers.get(c.id)?.red === red) pararRedeemer(c.id) }
    })
    kick.set(c.id, { conta, chave })
    const red = ligarRedeemer(c, {
      saldo: (canal) => conta.saldo(canal), recompensas: (canal) => conta.recompensas(canal),
      atualizar: (canal) => conta.prepararTroca(canal), trocar: (canal, r) => conta.trocar(canal, r)
    })
    conta.iniciar()
    red.iniciar()
  }
}

async function listarRecompensas(contaId: string, canal: string): Promise<void> {
  let recompensas: Recompensa[] = []
  // A lista vazia não diz por quê: avisa no histórico que foi a pausa.
  if (pausa.pausado) evento(emitir, { tipo: 'info', texto: TEXTO_FARM_PAUSADO, contaId })
  try {
    recompensas = (await (twitch.get(contaId)?.conta ?? kick.get(contaId)?.conta)?.listarRecompensas(canal)) ?? []
  } catch { /* responde vazio */ }
  emitir({ t: 'recompensas', contaId, canal, recompensas })
}

async function diagnosticar(contaId: string, canal: string, rewardId: string): Promise<void> {
  const r = redeemers.get(contaId)
  if (!r) {
    emitir({ t: 'diagnostico:resultado', contaId, ok: false, detalhe: motivoContaParada(pausa.pausado) })
    return
  }
  try {
    const x = await r.red.diagnosticar(canal, rewardId)
    emitir({ t: 'diagnostico:resultado', contaId, ok: x.ok, detalhe: x.detalhe })
  } catch (e) {
    emitir({ t: 'diagnostico:resultado', contaId, ok: false, detalhe: 'Erro no diagnóstico: ' + ((e as Error)?.message ?? String(e)) })
  }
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

/** Aplica a lista de contas: o que sumiu dela (conta removida ou farm pausado) para, junto com o Redeemer. */
function aplicarContas(lista: ContaFarm[]): void {
  contas = lista
  sincronizarTwitch()
  sincronizarKick()
}

function rotear(m: MainParaFarm): void {
  if (m.t === 'config') {
    const lista = pausa.config(m.contas)
    if (lista) aplicarContas(lista) // pausado: fica guardada e entra na retomada
  } else if (m.t === 'pausar') {
    const antes = [...twitch.keys(), ...kick.keys()]
    const lista = pausa.pausar(m.pausado)
    if (!lista) return
    aplicarContas(lista)
    // Contas paradas pela pausa aparecem como paradas na UI (a retomada reemite o estado real ao reconectar).
    if (m.pausado) for (const id of antes) emitir({ t: 'estado', contaId: id, estado: 'parado', canais: [] })
  } else if (m.t === 'kick:resposta' || m.t === 'twitch:pagina:resposta') {
    pontes.resposta(m)
  } else if (m.t === 'buffs') {
    if (m.buffs) buffs.set(m.contaId, m.buffs); else buffs.delete(m.contaId)
    redeemers.get(m.contaId)?.red.gatilho() // o buff pode ter caído abaixo do mínimo
  } else if (m.t === 'diagnostico:trocar') {
    void diagnosticar(m.contaId, m.canal, m.rewardId)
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
