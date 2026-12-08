// Conta Twitch completa: port do run loop do TwitchChannelPointsMiner.py + WebSocketsPool.on_message
// + load_channel_points_context/claim_bonus/update_raid do Twitch.py (TCPMv2, GPL-3.0).
import type { Http } from '../http'
import type { Relogio } from '../../shared/relogio'
import { aleatorio, relogioReal } from '../../shared/relogio'
import type { ContaFarm } from '../../shared/farm-protocol'
import type { CanalFarm, CanalStatus, EstadoStream, Recompensa } from '../../shared/types'
import { evento, type Emitir } from '../log'
import { ErroAuth, TwitchGql } from './gql'
import { TwitchWatcher, type CanalTwitch } from './watcher'
import { TwitchPubSub, type MensagemPubSub } from './pubsub'

interface CanalConta extends CanalTwitch {
  saldo?: number
  recompensas: Recompensa[]
  /** stream_up do Streamer.py: quando chegou o stream-up do PubSub (0 = nunca). */
  streamUp: number
  /** streamer.raid do TCPMv2: só entra de novo numa raid com outro id. */
  raidId?: string
}

const REFRESH_CONTEXTO_MIN = 30
const ERRO_A_CADA_MS = 5 * 60_000
const RETENTA_RESOLVER_MS = 5 * 60_000

/** Converte um item de `communityPointsSettings.customRewards` do ChannelPointsContext. */
export function mapearRecompensa(r: any, agora: number): Recompensa {
  const cooldown = r.cooldownExpiresAt ? Date.parse(r.cooldownExpiresAt) : undefined
  return {
    id: String(r.id),
    titulo: r.title,
    custo: r.cost,
    ativa: !!r.isEnabled,
    pausada: !!r.isPaused,
    emEstoque: !!r.isInStock,
    // Cooldown que já venceu não conta mais.
    cooldownAte: cooldown !== undefined && !Number.isNaN(cooldown) && cooldown > agora ? cooldown : undefined,
    maxPorStream: r.maxPerStreamSetting?.isEnabled ? r.maxPerStreamSetting.maxPerStream : undefined,
    maxPorUsuarioPorStream: r.maxPerUserPerStreamSetting?.isEnabled ? r.maxPerUserPerStreamSetting.maxPerUserPerStream : undefined,
    resgatadasNoStream: r.redemptionsRedeemedCurrentStream ?? undefined,
    pedeTexto: !!r.isUserInputRequired
  }
}

type PubSubLike = Pick<TwitchPubSub, 'inscrever' | 'iniciar' | 'parar'> & {
  aoMensagem: (m: MensagemPubSub) => void
  aoErro?: (mensagem: string, badAuth: boolean) => void
}

export class ContaTwitch {
  private conta: ContaFarm
  private readonly _gql?: TwitchGql
  private readonly pubsub?: PubSubLike
  private readonly watcher?: TwitchWatcher
  private readonly canais = new Map<string, CanalConta>()
  private ordem: string[] = []
  private assistidos = new Set<string>()
  private resolvendo = new Set<string>()
  /** Logins confirmados inexistentes na Twitch (até o login sair da lista). */
  private inexistentes = new Set<string>()
  /** Quando falhou a última resolução (erro transitório) de cada login. */
  private falhouResolver = new Map<string, number>()
  /** Canais com checagem de live em andamento (no TCPMv2 elas rodam serializadas). */
  private checando = new Set<string>()
  private iniciado = false
  private parado = false
  private relogando = false
  private ultimoErro = -Infinity
  private readonly ac = new AbortController()
  private readonly pausa: (ms: number) => Promise<void>

  constructor(private readonly d: {
    conta: ContaFarm; http: Http; relogio: Relogio; emitir: Emitir
    gql?: TwitchGql; pubsub?: TwitchPubSub
    aoSaldo?: (canal: string, saldo: number) => void
    /** Pausa entre canais na partida (random.uniform(0.3, 0.7) do TCPMv2). Padrão: tempo real. */
    pausa?: (ms: number) => Promise<void>
  }) {
    this.conta = d.conta
    this.ordem = logins(d.conta.canais)
    this.pausa = d.pausa ?? ((ms) => relogioReal.esperar(ms, this.ac.signal))
    const tw = d.conta.twitch
    if (!tw) return
    this._gql = d.gql ?? new TwitchGql(d.http, { token: tw.token, deviceId: tw.deviceId })
    const aoMensagem = (m: MensagemPubSub) => this.aoMensagem(m)
    const aoErro = (mensagem: string, badAuth: boolean) => {
      if (badAuth) this.relogar()
      else this.falha(new Error(mensagem), 'PubSub')
    }
    if (d.pubsub) {
      this.pubsub = d.pubsub as unknown as PubSubLike
      this.pubsub.aoMensagem = aoMensagem
      this.pubsub.aoErro = aoErro
    } else {
      this.pubsub = new TwitchPubSub({ token: () => tw.token, relogio: d.relogio, aoMensagem, aoErro })
    }
    this.watcher = new TwitchWatcher({
      gql: this._gql, http: d.http, relogio: d.relogio, userId: tw.userId,
      canais: () => this.ativos(),
      aoErro: (e) => this.falha(e, 'minute-watched'),
      aoCiclo: (a) => { this.assistidos = new Set(a); this.emitirEstado() }
    })
  }

  get gql(): TwitchGql {
    if (!this._gql) throw new Error('Conta Twitch sem login')
    return this._gql
  }

  saldo(login: string): number | undefined { return this.canais.get(norm(login))?.saldo }
  recompensas(login: string): Recompensa[] { return this.canais.get(norm(login))?.recompensas ?? [] }
  channelId(login: string): string | undefined { return this.canais.get(norm(login))?.channelId }

  /** CanalStatus[] dos canais ativos, na ordem de prioridade. */
  estadoCanais(): CanalStatus[] {
    return this.ativos().map((c) => ({ slug: c.login, aoVivo: c.aoVivo, assistindo: c.aoVivo && this.assistidos.has(c.login), saldo: c.saldo }))
  }

  /** Recarrega o ChannelPointsContext do canal (custos/cooldowns frescos) e devolve as recompensas. */
  async listarRecompensas(login: string): Promise<Recompensa[]> {
    const c = this.canais.get(norm(login))
    if (!c) return []
    if (!this.parado && this.iniciado) {
      try { await this.carregarContexto(c) } catch (e) { this.falha(e, 'recompensas de ' + c.login) }
    }
    return c.recompensas
  }

  /** Partida na ordem do TCPMv2: IDs → contexto + online por canal → minute watcher → tópicos do PubSub → laço. */
  async iniciar(): Promise<void> {
    if (this.iniciado || this.parado) return
    const tw = this.conta.twitch
    if (!tw || !this._gql || !this.pubsub || !this.watcher) {
      this.d.emitir({ t: 'estado', contaId: this.conta.id, estado: 'parado', canais: [] })
      return
    }
    this.iniciado = true
    const naPartida = this.ordemAtiva()
    for (const l of naPartida) this.resolvendo.add(l)
    try {
      const novos: CanalConta[] = []
      for (const login of this.ordemAtiva()) {
        if (!(await this.jitter())) return
        const c = await this.resolver(login)
        if (this.parado) return
        if (c) novos.push(c)
      }
      for (const c of novos) {
        if (!(await this.jitter())) return
        await this.prepararCanal(c)
        if (this.parado) return
      }
      this.watcher.iniciar()
      this.pubsub.inscrever(`community-points-user-v1.${tw.userId}`)
      for (const c of novos) this.inscrever(c)
      this.pubsub.iniciar()
      this.emitirEstado()
      void this.laco()
    } catch (e) {
      this.falha(e, 'partida')
    } finally {
      for (const l of naPartida) this.resolvendo.delete(l)
    }
  }

  parar(): void {
    if (this.parado) return
    this.parado = true
    this.ac.abort()
    this.watcher?.parar()
    this.pubsub?.parar()
  }

  /** Nova lista de canais da config: ativa/desativa os conhecidos e resolve os novos. */
  atualizarCanais(canais: CanalFarm[], usuario?: string): void {
    this.conta = { ...this.conta, canais, ...(usuario ? { usuario } : {}) }
    this.ordem = logins(canais)
    for (const l of [...this.inexistentes, ...this.falhouResolver.keys()]) {
      if (!this.ordem.includes(l)) { this.inexistentes.delete(l); this.falhouResolver.delete(l) }
    }
    const ativos = new Set(this.ordemAtiva())
    const religados: CanalConta[] = []
    for (const c of this.canais.values()) {
      const ativo = ativos.has(c.login)
      if (ativo && !c.ativo) religados.push(c)
      c.ativo = ativo
    }
    if (!this.iniciado || this.parado) return
    // Canal religado: as mensagens do PubSub foram ignoradas enquanto estava desligado; confere a live de novo.
    for (const c of religados) this.checarOnline(c)
    const agora = this.d.relogio.agora()
    const faltam = [...ativos].filter((l) => !this.canais.has(l) && !this.resolvendo.has(l) && !this.inexistentes.has(l) &&
      agora - (this.falhouResolver.get(l) ?? -Infinity) >= RETENTA_RESOLVER_MS)
    for (const l of faltam) this.resolvendo.add(l)
    void (async () => {
      for (const l of faltam) {
        try {
          if (!(await this.jitter())) return
          const c = await this.resolver(l)
          if (!c || this.parado) continue
          if (!(await this.jitter())) return
          await this.prepararCanal(c)
          if (this.parado) return
          this.inscrever(c)
        } catch (e) {
          this.falha(e, 'canal ' + l)
        } finally {
          this.resolvendo.delete(l)
        }
      }
      this.emitirEstado()
    })()
    this.emitirEstado()
  }

  // ---------- internos ----------

  private ordemAtiva(): string[] {
    return logins(this.conta.canais.filter((c) => c.ativo))
  }

  private ativos(): CanalConta[] {
    const r: CanalConta[] = []
    for (const l of this.ordem) {
      const c = this.canais.get(l)
      if (c && c.ativo && !r.includes(c)) r.push(c)
    }
    return r
  }

  private async jitter(): Promise<boolean> {
    if (this.parado) return false
    try { await this.pausa(aleatorio(300, 700)) } catch { return false }
    return !this.parado
  }

  /** get_channel_id: usuário inexistente → pula o canal (StreamerDoesNotExistException). */
  private async resolver(login: string): Promise<CanalConta | undefined> {
    let r: any
    try { r = await this.gql.op('GetIDFromLogin', { login }) } catch (e) {
      this.falhouResolver.set(login, this.d.relogio.agora())
      this.falha(e, 'canal ' + login)
      return undefined
    }
    const id = r?.data?.user?.id
    if (!id) {
      if (this.inexistentes.has(login)) return undefined
      this.inexistentes.add(login)
      evento(this.d.emitir, { tipo: 'info', texto: `Canal ${login} não existe na Twitch`, contaId: this.conta.id, canal: login })
      return undefined
    }
    const c: CanalConta = {
      login, channelId: String(id), ativo: this.ordemAtiva().includes(login),
      aoVivo: false, onlineDesde: 0, ultimaAtualizacao: 0, streakPendente: false, minutosAssistidos: 0, offlineDesde: 0,
      recompensas: [], streamUp: 0
    }
    this.canais.set(login, c)
    return c
  }

  /** load_channel_points_context + check_streamer_online da partida. */
  private async prepararCanal(c: CanalConta): Promise<void> {
    try { await this.carregarContexto(c) } catch (e) { this.falha(e, 'pontos de ' + c.login) }
    if (this.parado) return
    try { await this.watcher!.atualizarStream(c) } catch (e) { this.falha(e, 'live de ' + c.login) }
  }

  private inscrever(c: CanalConta): void {
    this.pubsub!.inscrever(`video-playback-by-id.${c.channelId}`)
    this.pubsub!.inscrever(`raid.${c.channelId}`)
  }

  /** Twitch.load_channel_points_context (+ lista de recompensas, que o TCPMv2 não lê). */
  private async carregarContexto(c: CanalConta): Promise<void> {
    const r = await this.gql.op('ChannelPointsContext', { channelLogin: c.login })
    if (this.parado) return
    if (!r?.data) return // resposta inválida: o TCPMv2 só avisa e segue
    const channel = r.data.community?.channel
    if (!channel) return // community null = StreamerDoesNotExistException (só loga no TCPMv2)
    const cp = channel.self?.communityPoints
    if (cp && typeof cp.balance === 'number') this.definirSaldo(c, cp.balance)
    const rewards = channel.communityPointsSettings?.customRewards
    if (Array.isArray(rewards)) {
      const agora = this.d.relogio.agora()
      c.recompensas = rewards.map((x: any) => mapearRecompensa(x, agora))
    }
    if (cp?.availableClaim) await this.resgatarBonus(c, cp.availableClaim.id)
  }

  /** Twitch.claim_bonus. O evento 'bonus' sai quando chega o points-earned com CLAIM. */
  private async resgatarBonus(c: CanalConta, claimID: string): Promise<void> {
    await this.gql.op('ClaimCommunityPoints', { input: { channelID: c.channelId, claimID } })
  }

  /** Twitch.update_raid */
  private async entrarRaid(c: CanalConta, raid: { id: string; target_login: string }): Promise<void> {
    if (c.raidId === raid.id) return
    c.raidId = raid.id
    try { await this.gql.op('JoinRaid', { input: { raidID: raid.id } }) } catch (e) { this.falha(e, 'raid de ' + c.login) }
    if (this.parado) return
    evento(this.d.emitir, { tipo: 'raid', texto: `Entrando na raid de ${c.login} para ${raid.target_login}`, contaId: this.conta.id, canal: c.login })
  }

  private definirSaldo(c: CanalConta, saldo: number): void {
    c.saldo = saldo
    this.d.aoSaldo?.(c.login, saldo)
  }

  /** check_streamer_online disparado por mensagem do PubSub (o ciclo do watcher só revisa quem está ao vivo). */
  private checarOnline(c: CanalConta): void {
    if (this.checando.has(c.login)) return
    this.checando.add(c.login)
    const antes = c.aoVivo
    this.watcher!.atualizarStream(c)
      .then(() => { if (c.aoVivo !== antes) this.emitirEstado() })
      .catch((e) => this.falha(e, 'live de ' + c.login))
      .finally(() => this.checando.delete(c.login))
  }

  /** WebSocketsPool.on_message (só os tópicos que o Hub assina). */
  private aoMensagem(m: MensagemPubSub): void {
    if (this.parado) return
    let c: CanalConta | undefined
    for (const x of this.canais.values()) if (x.channelId === m.canalId) { c = x; break }
    if (!c || !c.ativo) return
    try {
      const dados = m.dados
      if (m.topico === 'community-points-user-v1') {
        if (m.tipo === 'points-earned' || m.tipo === 'points-spent') this.definirSaldo(c, dados.balance.balance)
        if (m.tipo === 'points-earned') {
          const ganho = Number(dados.point_gain.total_points)
          const motivo = String(dados.point_gain.reason_code)
          // update_history: WATCH_STREAK limpa o watch_streak_missing
          if (motivo === 'WATCH_STREAK') this.watcher!.marcarStreakRecebido(c.login)
          if (motivo === 'CLAIM') evento(this.d.emitir, { tipo: 'bonus', texto: `+${ganho} · bônus resgatado`, valor: ganho, contaId: this.conta.id, canal: c.login })
          else evento(this.d.emitir, { tipo: 'pontos', texto: `+${ganho} · ${motivo}`, valor: ganho, contaId: this.conta.id, canal: c.login })
        } else if (m.tipo === 'claim-available') {
          const alvo = c
          this.resgatarBonus(alvo, dados.claim.id).catch((e) => this.falha(e, 'bônus de ' + alvo.login))
        }
      } else if (m.topico === 'video-playback-by-id') {
        if (m.tipo === 'stream-up') {
          c.streamUp = this.d.relogio.agora()
        } else if (m.tipo === 'stream-down') {
          const era = c.aoVivo; this.watcher!.marcarOffline(c); if (era) this.emitirEstado()
        } else if (m.tipo === 'viewcount') {
          // stream_up_elapsed: nunca houve stream-up ou já faz mais de 120 s
          if (c.streamUp === 0 || this.d.relogio.agora() - c.streamUp > 120_000) this.checarOnline(c)
        }
      } else if (m.topico === 'raid') {
        if (m.tipo === 'raid_update_v2') {
          const raid = m.bruta?.raid
          if (raid?.id) void this.entrarRaid(c, { id: String(raid.id), target_login: String(raid.target_login) })
        }
      }
    } catch (e) {
      this.falha(e, 'mensagem do PubSub')
    }
  }

  /** Laço principal do TCPMv2: dorme 20-60 s; a cada 30 min recarrega o contexto de quem está ao vivo. */
  private async laco(): Promise<void> {
    let refresh = this.d.relogio.agora()
    while (!this.parado) {
      try { await this.d.relogio.esperar(aleatorio(20_000, 60_000), this.ac.signal) } catch { return }
      if (this.parado) return
      if (Math.floor((this.d.relogio.agora() - refresh) / 60_000) >= REFRESH_CONTEXTO_MIN) {
        refresh = this.d.relogio.agora()
        for (const c of this.ativos()) {
          if (!c.aoVivo) continue
          try { await this.carregarContexto(c) } catch (e) { this.falha(e, 'pontos de ' + c.login) }
          if (this.parado) return
        }
      }
    }
  }

  private emitirEstado(): void {
    if (this.parado) return
    const canais = this.estadoCanais()
    const estado: EstadoStream = canais.some((c) => c.assistindo || c.aoVivo) ? 'farmando' : 'sem_live'
    this.d.emitir({ t: 'estado', contaId: this.conta.id, estado, canais })
  }

  private relogar(): void {
    // Conta já parada (ex.: config trocou o token) não pode sobrescrever o estado da conta nova.
    if (this.relogando || this.parado) return
    this.relogando = true
    const canais = this.estadoCanais().map((c) => ({ ...c, assistindo: false }))
    this.parar()
    this.d.emitir({ t: 'estado', contaId: this.conta.id, estado: 'relogar', canais })
    evento(this.d.emitir, { tipo: 'relogar', texto: `A Twitch recusou o login de ${this.conta.usuario}; entre de novo`, contaId: this.conta.id })
  }

  /** ErroAuth em qualquer chamada → relogar. Outros erros: no máximo um evento a cada 5 min. */
  private falha(e: unknown, onde: string): void {
    if (this.parado) return
    if (e instanceof ErroAuth) { this.relogar(); return }
    const agora = this.d.relogio.agora()
    if (agora - this.ultimoErro < ERRO_A_CADA_MS) return
    this.ultimoErro = agora
    evento(this.d.emitir, { tipo: 'erro', texto: `Twitch (${onde}): ${(e as Error)?.message ?? String(e)}`, contaId: this.conta.id })
  }
}

function norm(s: string): string { return s.toLowerCase().trim() }
function logins(canais: CanalFarm[]): string[] {
  const r: string[] = []
  for (const c of canais) { const l = norm(c.slug); if (l && !r.includes(l)) r.push(l) }
  return r
}
