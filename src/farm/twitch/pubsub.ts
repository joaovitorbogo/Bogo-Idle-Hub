// Port do WebSocketsPool/TwitchWebSocket/Message do TCPMv2 (GPL-3.0).
import type { Relogio } from '../../shared/relogio'
import { aleatorio } from '../../shared/relogio'
import { PUBSUB_URL } from './constants'

export interface SocketLike {
  send(s: string): void
  close(): void
  onopen: (() => void) | null
  onmessage: ((e: { data: string }) => void) | null
  onclose: (() => void) | null
  onerror: ((e: unknown) => void) | null
}

export type MensagemPubSub = {
  topico: string; alvo: string; tipo: string; dados: any; canalId: string; timestamp: string
  /** JSON inteiro de `data.message` (o TCPMv2 lê `message.message["raid"]` direto daqui). */
  bruta?: any
}

export type OpcoesPubSub = {
  token: () => string
  relogio: Relogio
  abrir?: (url: string) => SocketLike
  aoMensagem: (m: MensagemPubSub) => void
  aoEstado?: (s: 'aberto' | 'reconectando') => void
  /** RESPONSE com erro; `badAuth` = ERR_BADAUTH (a conta deve virar 'relogar'). */
  aoErro?: (mensagem: string, badAuth: boolean) => void
  aleatorio?: () => number
}

const TOPICOS_DE_USUARIO = ['community-points-user-v1', 'predictions-user-v1']
const MAX_TOPICOS = 50

export function criarNonce(n = 30): string {
  const cs = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
  let s = ''
  for (let i = 0; i < n; i++) s += cs[Math.floor(Math.random() * cs.length)]
  return s
}

interface Conn {
  idx: number
  sock: SocketLike | null
  topics: string[]
  pending: string[]
  opened: boolean
  closed: boolean
  reconnecting: boolean
  forced: boolean
  substituida: boolean
  lastPong: number
  lastPing: number
  lastTs: string | null
  lastId: string | null
}

export class TwitchPubSub {
  aoMensagem: (m: MensagemPubSub) => void
  aoEstado?: (s: 'aberto' | 'reconectando') => void
  aoErro?: (mensagem: string, badAuth: boolean) => void
  private conns: Conn[] = []
  private iniciado = false
  private parado = false
  private geracao = 0
  private ac: AbortController | null = null
  private readonly rnd: () => number

  constructor(private d: OpcoesPubSub) {
    this.aoMensagem = d.aoMensagem
    this.aoEstado = d.aoEstado
    this.aoErro = d.aoErro
    this.rnd = d.aleatorio ?? Math.random
  }

  inscrever(topico: string): void {
    const ult = this.conns[this.conns.length - 1]
    if (!ult || ult.topics.length >= MAX_TOPICOS) {
      this.conns.push(this.novaConn(this.conns.length, []))
      if (this.iniciado) this.conectar(this.conns[this.conns.length - 1])
    }
    this.enviarTopico(this.conns[this.conns.length - 1], topico)
  }

  iniciar(): void {
    if (this.iniciado) return
    this.iniciado = true; this.parado = false
    const g = ++this.geracao
    this.ac = new AbortController()
    this.conns = this.conns.length === 0 ? [this.novaConn(0, [])] : this.conns.map((c, i) => this.novaConn(i, c.topics))
    for (const c of [...this.conns]) this.conectar(c)
    void this.vigia(g, this.ac.signal)
  }

  parar(): void {
    this.parado = true; this.iniciado = false; this.geracao++
    this.ac?.abort(); this.ac = null
    for (const c of this.conns) {
      c.forced = true; c.closed = true; c.substituida = true
      try { c.sock?.close() } catch { /* já fechado */ }
    }
  }

  private novaConn(idx: number, topics: string[]): Conn {
    const t = this.d.relogio.agora()
    return { idx, sock: null, topics: [...topics], pending: [...topics], opened: false, closed: false, reconnecting: false, forced: false, substituida: false, lastPong: t, lastPing: t, lastTs: null, lastId: null }
  }

  private conectar(c: Conn): void {
    let s: SocketLike
    try {
      const abrir = this.d.abrir ?? ((url: string) => new WebSocket(url) as unknown as SocketLike)
      s = abrir(PUBSUB_URL)
    } catch (e) {
      this.aoErro?.(`WebSocket #${c.idx}: falha ao abrir: ${String(e)}`, false)
      this.reconectar(c)
      return
    }
    c.sock = s
    s.onopen = () => { if (!c.substituida) this.aoAbrir(c) }
    s.onmessage = (e) => { if (!c.substituida) this.aoReceber(c, String(e.data)) }
    s.onerror = (e) => { if (!c.substituida) this.aoErro?.(`WebSocket #${c.idx}: ${String(e)}`, false) }
    // on_close do TCPMv2 sempre tenta reconectar (se não foi fechamento forçado).
    s.onclose = () => { if (!c.substituida) this.reconectar(c) }
  }

  private enviar(c: Conn, req: unknown): void {
    try { c.sock!.send(JSON.stringify(req)) } catch { c.closed = true }
  }

  private ping(c: Conn): void {
    this.enviar(c, { type: 'PING' })
    c.lastPing = this.d.relogio.agora()
  }

  private listen(c: Conn, topico: string): void {
    const data: any = { topics: [topico] }
    if (TOPICOS_DE_USUARIO.some((p) => topico.startsWith(p + '.'))) {
      const tok = this.d.token()
      if (tok) data.auth_token = tok
    }
    this.enviar(c, { type: 'LISTEN', nonce: criarNonce(), data })
  }

  private enviarTopico(c: Conn, topico: string): void {
    if (!c.topics.includes(topico)) c.topics.push(topico)
    if (!c.opened) { if (!c.pending.includes(topico)) c.pending.push(topico) }
    else this.listen(c, topico)
  }

  private aoAbrir(c: Conn): void {
    c.opened = true
    this.aoEstado?.('aberto')
    this.ping(c)
    for (const t of c.pending) this.listen(c, t)
    if (this.ac) void this.lacoPing(c, this.ac.signal)
  }

  /** Thread do on_open: PING, espera 25-30 s, confere o PONG (minutos inteiros > 5). */
  private async lacoPing(c: Conn, sinal: AbortSignal): Promise<void> {
    while (!c.closed && !this.parado && !sinal.aborted) {
      if (c.reconnecting) return
      this.ping(c)
      try { await this.d.relogio.esperar(aleatorio(25000, 30000, this.rnd), sinal) } catch { return }
      if (this.parado || sinal.aborted || c.closed) return
      if (Math.floor((this.d.relogio.agora() - c.lastPong) / 60000) > 5) this.reconectar(c)
    }
  }

  /** Vigia externo (TwitchChannelPointsMiner.py): último PING há mais de 10 min reconecta. */
  private async vigia(g: number, sinal: AbortSignal): Promise<void> {
    while (g === this.geracao && !this.parado) {
      try { await this.d.relogio.esperar(aleatorio(20000, 60000, this.rnd), sinal) } catch { return }
      if (g !== this.geracao || this.parado) return
      for (const c of [...this.conns]) {
        if (!c.reconnecting && Math.floor((this.d.relogio.agora() - c.lastPing) / 60000) > 10) this.reconectar(c)
      }
    }
  }

  private reconectar(c: Conn): void {
    if (c.reconnecting) return
    c.closed = true
    c.reconnecting = true
    if (c.forced || this.parado || !this.ac) return
    const sinal = this.ac.signal; const g = this.geracao
    c.substituida = true
    try { c.sock?.close() } catch { /* já fechado */ }
    this.aoEstado?.('reconectando')
    void (async () => {
      try { await this.d.relogio.esperar(30000, sinal) } catch { return }
      if (this.parado || g !== this.geracao || this.conns[c.idx] !== c) return
      const n = this.novaConn(c.idx, c.topics)
      this.conns[c.idx] = n
      this.conectar(n)
    })()
  }

  private aoReceber(c: Conn, texto: string): void {
    let r: any
    try { r = JSON.parse(texto) } catch { return }
    if (r.type === 'MESSAGE') {
      let m: MensagemPubSub
      try { m = this.parse(r.data) } catch (e) { this.aoErro?.(`mensagem inválida: ${String(e)}`, false); return }
      const id = `${m.tipo}.${m.topico}.${m.canalId}`
      const dup = c.lastId !== null && c.lastTs !== null && c.lastTs === m.timestamp && c.lastId === id
      c.lastTs = m.timestamp; c.lastId = id
      if (dup) return
      this.aoMensagem(m)
    } else if (r.type === 'RESPONSE' && typeof r.error === 'string' && r.error.length > 0) {
      this.aoErro?.(r.error, r.error.includes('ERR_BADAUTH'))
    } else if (r.type === 'RECONNECT') {
      this.reconectar(c)
    } else if (r.type === 'PONG') {
      c.lastPong = this.d.relogio.agora()
    }
  }

  private serverTime(o: any): string {
    const s = o != null && 'server_time' in o ? o.server_time * 1000 : this.d.relogio.agora()
    return new Date(s).toISOString()
  }

  /** Message.py */
  private parse(data: any): MensagemPubSub {
    const i = String(data.topic).indexOf('.')
    const topico = String(data.topic).slice(0, i); const alvo = String(data.topic).slice(i + 1)
    const msg = JSON.parse(data.message)
    const dados = 'data' in msg ? msg.data : null
    const timestamp = dados == null ? this.serverTime(msg) : ('timestamp' in dados ? dados.timestamp : this.serverTime(dados))
    const canalId = dados == null ? alvo
      : 'prediction' in dados ? (dados.prediction?.channel_id ?? alvo)
      : 'claim' in dados ? (dados.claim?.channel_id ?? alvo)
      : 'channel_id' in dados ? (dados.channel_id ?? alvo)
      : 'balance' in dados ? (dados.balance?.channel_id ?? alvo)
      : alvo
    return { topico, alvo, tipo: msg.type, dados, canalId: String(canalId), timestamp, bruta: msg }
  }
}
