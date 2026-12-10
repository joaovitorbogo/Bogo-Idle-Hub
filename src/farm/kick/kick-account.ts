// Conta Kick: port do AccountWorker (account_manager.py) do Kick Channel Points Miner.
// Ciclo: checa quem está ao vivo (1–2,5 s entre canais) → rebalanceia até 2 canais por prioridade
// (3–8 s entre inícios: canal → token do WebSocket → socket) → dorme 120 s ± 20 %.
// Cada canal assistido lê o saldo a cada 120–180 s.
import type { Relogio } from '../../shared/relogio'
import { aleatorio } from '../../shared/relogio'
import type { ContaFarm } from '../../shared/farm-protocol'
import type { CanalFarm, CanalStatus, EstadoStream, MoldeTroca, Recompensa } from '../../shared/types'
import { selecionarCanais } from '../../shared/selecionar'
import { evento, type Emitir } from '../log'
import { ErroAuth, ErroCloudflare, pedidoTrocaKick, type KickApi, type RespostaPonte } from './kick-api'
import { randomBytes } from 'node:crypto'
import type { ResultadoTroca } from '../redeem/redeemer'
import { aplicarMolde } from '../redeem/molde'
import { KickSocket } from './kick-socket'

/** max_concurrent do miner; o Hub limita a 2 por conta. */
export const MAX_CANAIS_KICK = 2
const CHECK_INTERVAL_MS = 120_000
const ERRO_A_CADA_MS = 5 * 60_000
/** ErroCloudflare seguidos até a conta pedir atenção. */
const CLOUDFLARE_LIMITE = 2

export interface SocketKick { conectar(): void; parar(): void }
export type AbrirSocketKick = (slug: string, d: { token: string; channelId: number; livestreamId: number; aoDesistir: () => void }) => SocketKick
type ApiKick = Pick<KickApi, 'canal' | 'livestreamId' | 'wsToken' | 'saldo' | 'recompensas'> & Partial<Pick<KickApi, 'enviar'>>

const MAX_BRUTO = 4000

/** Só https://kick.com e subdomínios (a ponte recusa o resto de qualquer jeito). */
function ehKick(url: string): boolean {
  try { const u = new URL(url); return u.protocol === 'https:' && (u.hostname === 'kick.com' || u.hostname.endsWith('.kick.com')) } catch { return false }
}

/** Classifica a resposta da troca: 400/404/405 (ou HTML) = protocolo (pede o modo aprender); o resto é falha comum. */
export function classificarTrocaKick(r: RespostaPonte): ResultadoTroca {
  const bruto = `HTTP ${r.status}${r.erro ? ` (${r.erro})` : ''}
${(r.corpo ?? '').slice(0, MAX_BRUTO)}`
  if (r.status === 0) return { ok: false, erro: r.erro ?? 'sem resposta da Kick', protocolo: false, bruto, transitorio: true }
  if (r.status === 400 || r.status === 404 || r.status === 405) return { ok: false, erro: `HTTP ${r.status}`, protocolo: true, bruto }
  const t = (r.corpo ?? '').trim()
  let j: any
  if (t) { try { j = JSON.parse(t) } catch { j = undefined } }
  const mensagem = (): string | undefined => {
    const m = j?.status?.message ?? j?.message ?? j?.error ?? j?.data?.message
    return m === undefined || m === null ? undefined : String(typeof m === 'object' ? JSON.stringify(m) : m)
  }
  if (r.status >= 200 && r.status < 300) {
    if (t && j === undefined) return { ok: false, erro: 'resposta da Kick não é JSON', protocolo: true, bruto }
    if (j?.status?.error === true || j?.success === false) return { ok: false, erro: mensagem() ?? 'a Kick recusou a troca', protocolo: false, bruto }
    return { ok: true, bruto }
  }
  if (r.status === 401) return { ok: false, erro: 'sessão da Kick expirada (401)', protocolo: false, bruto, transitorio: true }
  if (r.status === 403) return { ok: false, erro: 'a Kick (Cloudflare) recusou a troca (403)', protocolo: false, bruto, transitorio: true }
  const m = mensagem()
  // 422 de validação (Laravel: "The given data was invalid." + errors): o corpo do pedido não serve. É formato,
  // não regra do canal: pede o modo aprender em vez de desativar a regra depois de 3 tentativas.
  const campos = r.status === 422 ? errosValidacao(j?.errors) : ''
  if (r.status === 422 && (campos || /given data was invalid/i.test(m ?? ''))) {
    return { ok: false, erro: `HTTP 422: ${m ?? 'dados recusados'}${campos ? ` (${campos})` : ''}`, protocolo: true, bruto }
  }
  return { ok: false, erro: `HTTP ${r.status}${m ? `: ${m}` : ''}`, protocolo: false, bruto, transitorio: r.status === 429 || r.status >= 500 }
}

/** `{campo: [mensagens]}` do Laravel → "campo: mensagem; outro: mensagem". */
function errosValidacao(e: unknown): string {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return ''
  return Object.entries(e as Record<string, unknown>)
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.map(String).join(' ') : String(v)}`).join('; ')
}

interface CanalKick {
  slug: string
  aoVivo: boolean
  streamId?: number
  assistindo: boolean
  socket?: SocketKick
  /** Cancela o laço de saldo do canal. */
  acSaldo?: AbortController
  saldo?: number
  recompensas: Recompensa[]
}

export class ContaKick {
  private conta: ContaFarm
  private readonly canais = new Map<string, CanalKick>()
  private iniciado = false
  private parado = false
  private readonly ac = new AbortController()
  private despertador: AbortController | null = null
  private pendente = false
  private cloudflare = 0
  private atencao = false
  private relogando = false
  private ultimoErro = -Infinity
  private readonly abrirSocket: AbrirSocketKick

  constructor(private readonly d: {
    conta: ContaFarm; api: ApiKick; relogio: Relogio; emitir: Emitir
    abrirSocket?: AbrirSocketKick
    /** Chamado no parar(): cancela as requisições pendentes na ponte. */
    aoParar?: () => void
    /** Saldo de um canal lido (o farm dispara o Redeemer quando muda). */
    aoSaldo?: (slug: string, saldo: number) => void
  }) {
    this.conta = d.conta
    this.abrirSocket = d.abrirSocket ?? ((_slug, x) => new KickSocket({ ...x, relogio: d.relogio }))
  }

  saldo(slug: string): number | undefined { return this.canais.get(norm(slug))?.saldo }
  recompensas(slug: string): Recompensa[] { return this.canais.get(norm(slug))?.recompensas ?? [] }

  /** Lista fresca de recompensas do canal (o cache fica para saldo/recompensas()). */
  async listarRecompensas(slug: string): Promise<Recompensa[]> {
    const s = norm(slug)
    if (!s || this.parado) return this.recompensas(s)
    const lista = await this.chamar(() => this.d.api.recompensas(s))
    this.canal(s).recompensas = lista
    return lista
  }

  /** Antes de uma passada do Redeemer: recompensas e saldo frescos do canal (assistido ou não). */
  async prepararTroca(slug: string): Promise<void> {
    const s = norm(slug)
    if (!s || this.parado) return
    await this.listarRecompensas(s)
    const v = await this.chamar(() => this.d.api.saldo(s), true)
    if (v !== null && !this.parado) this.definirSaldo(this.canal(s), v)
  }

  /** Molde de troca (modo aprender) novo ou apagado. */
  definirMolde(m?: MoldeTroca): void {
    this.conta = { ...this.conta, molde: m }
  }

  /** Trocador do Redeemer: o molde pela ponte, ou o POST suposto de /rewards/<id>/redeem. */
  async trocar(slug: string, r: Recompensa): Promise<ResultadoTroca> {
    const s = norm(slug)
    if (!this.d.api.enviar) return { ok: false, erro: 'sem ponte da Kick', protocolo: false }
    const molde = this.conta.molde
    const p = molde
      ? aplicarMolde(molde, { rewardId: r.id, cost: r.custo, transactionId: ulid(), title: r.titulo })
      : pedidoTrocaKick(s, r.id, ulid())
    if (!ehKick(p.url)) return { ok: false, erro: 'molde com endereço fora da Kick', protocolo: true }
    if (this.parado) return { ok: false, erro: 'conta Kick parada', protocolo: false, transitorio: true }
    try {
      return classificarTrocaKick(await this.d.api.enviar(p))
    } catch (e) {
      return { ok: false, erro: (e as Error)?.message ?? String(e), protocolo: false, transitorio: true }
    }
  }

  /** CanalStatus[] dos canais ativos, na ordem de prioridade. */
  estadoCanais(): CanalStatus[] {
    return this.ordemAtiva().map((s) => {
      const c = this.canais.get(s)
      return { slug: s, aoVivo: !!c?.aoVivo, assistindo: !!c?.assistindo, saldo: c?.saldo }
    })
  }

  iniciar(): void {
    if (this.iniciado || this.parado) return
    this.iniciado = true
    this.emitirEstado()
    void this.laco()
  }

  parar(): void {
    if (this.parado) return
    this.parado = true
    this.ac.abort()
    for (const c of this.canais.values()) this.pararCanal(c)
    this.d.aoParar?.()
  }

  /** Nova lista de canais da config: canal que saiu/desligou para na hora; canal novo é checado já. */
  atualizarCanais(canais: CanalFarm[], usuario?: string): void {
    const antes = new Set(this.ordemAtiva())
    this.conta = { ...this.conta, canais, ...(usuario ? { usuario } : {}) }
    const agora = this.ordemAtiva()
    for (const c of this.canais.values()) {
      if (!agora.includes(c.slug) && (c.assistindo || c.socket)) this.pararCanal(c)
    }
    if (!this.iniciado || this.parado) return
    // Config reenviada depois de "Resolver"/login também acorda a conta parada em atenção/relogar.
    if (agora.some((s) => !antes.has(s)) || this.atencao || this.relogando) this.despertar()
    this.emitirEstado()
  }

  // ---------- internos ----------

  private ordemAtiva(): string[] {
    const r: string[] = []
    for (const c of this.conta.canais) {
      const s = norm(c.slug)
      if (c.ativo && s && !r.includes(s)) r.push(s)
    }
    return r
  }

  private canal(slug: string): CanalKick {
    let c = this.canais.get(slug)
    if (!c) { c = { slug, aoVivo: false, assistindo: false, recompensas: [] }; this.canais.set(slug, c) }
    return c
  }

  /** AccountWorker.start: checa, rebalanceia e dorme check_interval ± 20 %. */
  private async laco(): Promise<void> {
    // Cede a vez antes da primeira chamada (o relógio injetado começa a contar daqui).
    if (!(await this.pausa(0, 0))) return
    while (!this.parado) {
      this.pendente = false
      await this.checarTodos()
      if (this.parado) return
      await this.rebalancear()
      if (this.parado) return
      if (this.pendente) continue
      const despertador = new AbortController()
      this.despertador = despertador
      try {
        await this.d.relogio.esperar(aleatorio(CHECK_INTERVAL_MS * 0.8, CHECK_INTERVAL_MS * 1.2), AbortSignal.any([this.ac.signal, despertador.signal]))
      } catch { /* acordado ou parado */ }
      this.despertador = null
    }
  }

  private despertar(): void {
    if (this.despertador) this.despertador.abort()
    else this.pendente = true
  }

  /** _check_all_online: erro mantém o estado anterior do canal e segue sem pausa. */
  private async checarTodos(): Promise<void> {
    for (const slug of this.ordemAtiva()) {
      if (this.parado) return
      const c = this.canal(slug)
      let id: number | null
      try { id = await this.chamar(() => this.d.api.livestreamId(slug)) } catch (e) { this.falha(e, 'live de ' + slug); continue }
      if (this.parado) return
      c.aoVivo = id !== null
      c.streamId = id ?? undefined
      if (!(await this.pausa(1_000, 2_500))) return
    }
    this.emitirEstado()
  }

  /** _rebalance: os primeiros ao vivo por prioridade; para quem saiu e inicia quem entrou. */
  private async rebalancear(): Promise<void> {
    const ordem = this.ordemAtiva()
    const desejados = selecionarCanais(ordem.map((slug) => ({ slug, aoVivo: this.canal(slug).aoVivo, ativo: true, streakPendente: false })), MAX_CANAIS_KICK)
    for (const c of this.canais.values()) {
      if (c.assistindo && !desejados.includes(c.slug)) this.pararCanal(c)
    }
    this.emitirEstado()
    for (const slug of desejados) {
      if (this.parado) return
      const c = this.canal(slug)
      if (c.assistindo) continue
      await this.iniciarCanal(c)
      if (this.parado) return
      this.emitirEstado()
      if (!(await this.pausa(3_000, 8_000))) return
    }
  }

  /** _start_streamer: canal (id, user_id) → token do WebSocket → socket + laço de saldo. */
  private async iniciarCanal(c: CanalKick): Promise<void> {
    try {
      const ch = await this.chamar(() => this.d.api.canal(c.slug))
      if (!ch) throw new Error(`não achei o canal ${c.slug}`)
      if (!(await this.pausa(500, 1_500))) return
      const token = await this.chamar(() => this.d.api.wsToken(c.slug, ch.id, ch.userId), true)
      if (!token) throw new Error(`sem token do WebSocket para ${c.slug}`)
      if (this.parado || !this.ordemAtiva().includes(c.slug) || c.assistindo) return
      const sock: SocketKick = this.abrirSocket(c.slug, {
        token, channelId: ch.id, livestreamId: c.streamId ?? 0,
        // on_disconnect: o canal sai de "assistindo" e volta no próximo rebalanceamento.
        aoDesistir: () => {
          if (c.socket !== sock || this.parado) return
          this.pararCanal(c)
          this.emitirEstado()
        }
      })
      c.socket = sock
      c.assistindo = true
      const acSaldo = new AbortController()
      c.acSaldo = acSaldo
      sock.conectar()
      void this.lacoSaldo(c, AbortSignal.any([this.ac.signal, acSaldo.signal]))
      try {
        const s = await this.chamar(() => this.d.api.saldo(c.slug), true)
        if (s !== null && !acSaldo.signal.aborted) this.definirSaldo(c, s)
      } catch (e) { this.falha(e, 'pontos de ' + c.slug) }
    } catch (e) {
      this.falha(e, 'início de ' + c.slug)
    }
  }

  /** _points_loop: saldo a cada 120–180 s; evento 'pontos' com a diferença quando sobe. */
  private async lacoSaldo(c: CanalKick, sinal: AbortSignal): Promise<void> {
    while (!sinal.aborted) {
      try { await this.d.relogio.esperar(aleatorio(120_000, 180_000), sinal) } catch { return }
      if (sinal.aborted || !c.assistindo) return
      try {
        const s = await this.chamar(() => this.d.api.saldo(c.slug), true)
        if (sinal.aborted) return
        if (s === null) continue
        const antes = c.saldo
        this.definirSaldo(c, s)
        if (antes !== undefined && s > antes) {
          const ganho = s - antes
          evento(this.d.emitir, { tipo: 'pontos', texto: `+${ganho} · ${c.slug} (total ${s})`, valor: ganho, contaId: this.conta.id, canal: c.slug })
        }
        this.emitirEstado()
      } catch (e) { this.falha(e, 'pontos de ' + c.slug) }
    }
  }

  private definirSaldo(c: CanalKick, s: number): void {
    c.saldo = s
    this.d.aoSaldo?.(c.slug, s)
  }

  /** _stop_streamer */
  private pararCanal(c: CanalKick): void {
    c.acSaldo?.abort()
    c.acSaldo = undefined
    const s = c.socket
    c.socket = undefined
    c.assistindo = false
    try { s?.parar() } catch { /* já parado */ }
  }

  /** Chamada à API que conta Cloudflare/login: resposta boa zera o contador (e, se autenticada, tira o relogar). */
  private async chamar<T>(fn: () => Promise<T>, autenticada = false): Promise<T> {
    try {
      const r = await fn()
      this.sucesso(autenticada)
      return r
    } catch (e) {
      if (e instanceof ErroCloudflare) this.cloudflareFalhou()
      else if (e instanceof ErroAuth) this.relogar()
      throw e
    }
  }

  private sucesso(autenticada: boolean): void {
    if (this.parado) return
    this.cloudflare = 0
    let mudou = false
    if (this.atencao) {
      this.atencao = false; mudou = true
      evento(this.d.emitir, { tipo: 'info', texto: `A Kick voltou a responder para ${this.conta.usuario}`, contaId: this.conta.id })
    }
    if (autenticada && this.relogando) { this.relogando = false; mudou = true }
    if (mudou) this.emitirEstado()
  }

  private cloudflareFalhou(): void {
    if (this.parado) return
    this.cloudflare++
    if (this.cloudflare < CLOUDFLARE_LIMITE || this.atencao) return
    this.atencao = true
    this.emitirEstado()
    evento(this.d.emitir, { tipo: 'precisa_atencao', texto: `A Kick (Cloudflare) bloqueou ${this.conta.usuario}; clique em Resolver`, contaId: this.conta.id })
  }

  /** ErroAuth: para de assistir e avisa uma vez; o laço segue e volta sozinho quando a sessão funcionar. */
  private relogar(): void {
    if (this.parado || this.relogando) return
    this.relogando = true
    for (const c of this.canais.values()) this.pararCanal(c)
    this.emitirEstado()
    evento(this.d.emitir, { tipo: 'relogar', texto: `A Kick recusou o login de ${this.conta.usuario}; entre de novo`, contaId: this.conta.id })
  }

  /** Erros fora de Cloudflare/login: no máximo um evento a cada 5 min. */
  private falha(e: unknown, onde: string): void {
    if (this.parado || e instanceof ErroCloudflare || e instanceof ErroAuth) return
    const agora = this.d.relogio.agora()
    if (agora - this.ultimoErro < ERRO_A_CADA_MS) return
    this.ultimoErro = agora
    evento(this.d.emitir, { tipo: 'erro', texto: `Kick (${onde}): ${(e as Error)?.message ?? String(e)}`, contaId: this.conta.id })
  }

  private async pausa(min: number, max: number): Promise<boolean> {
    if (this.parado) return false
    try { await this.d.relogio.esperar(aleatorio(min, max), this.ac.signal) } catch { return false }
    return !this.parado
  }

  private emitirEstado(): void {
    if (this.parado) return
    const canais = this.estadoCanais()
    const estado: EstadoStream = this.relogando ? 'relogar'
      : this.atencao ? 'precisa_atencao'
        : canais.some((c) => c.assistindo || c.aoVivo) ? 'farmando' : 'sem_live'
    this.d.emitir({ t: 'estado', contaId: this.conta.id, estado, canais })
  }
}

function norm(s: string): string { return s.toLowerCase().trim() }

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
/** ULID (26 caracteres Crockford: 48 bits de tempo + 80 aleatórios), o formato de transaction_id da Kick. */
export function ulid(agora = Date.now()): string {
  let t = ''
  for (let i = 0, n = agora; i < 10; i++, n = Math.floor(n / 32)) t = CROCKFORD[n % 32] + t
  return t + Array.from(randomBytes(16), (b) => CROCKFORD[b % 32]).join('')
}
