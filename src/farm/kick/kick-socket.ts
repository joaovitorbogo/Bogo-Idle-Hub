// WebSocket de "assistindo" da Kick: port de _websockets/ws_connect.py (KickWebSocket) do Kick Channel Points Miner.
// O transporte fica atrás de `abrir` (padrão: WebSocket global do Node) para poder trocar depois.
import type { Relogio } from '../../shared/relogio'
import { aleatorio } from '../../shared/relogio'
import { exponencial } from '../../shared/backoff'

/** O mínimo de um WebSocket do DOM/Node que o KickSocket usa. */
export interface SocketLike {
  onopen: ((e?: unknown) => void) | null
  onmessage: ((e: { data: unknown }) => void) | null
  onclose: ((e?: unknown) => void) | null
  onerror: ((e?: unknown) => void) | null
  send(s: string): void
  close(): void
}

export const MAX_RECONEXOES = 5
export const TIMEOUT_ABERTURA_MS = 20_000

const abrirPadrao = (url: string): SocketLike => new WebSocket(url) as unknown as SocketLike

export class KickSocket {
  private sock: SocketLike | null = null
  private conexao: AbortController | null = null
  private readonly ac = new AbortController()
  private tentativas = 0
  private parado = false
  private desistiu = false
  private readonly abrir: (url: string) => SocketLike

  constructor(private readonly d: {
    token: string; channelId: number; livestreamId: number; relogio: Relogio
    abrir?: (url: string) => SocketLike
    aoDesistir: () => void
  }) {
    this.abrir = d.abrir ?? abrirPadrao
  }

  conectar(): void {
    if (this.parado) return
    const url = `wss://websockets.kick.com/viewer/v1/connect?token=${this.d.token}`
    let s: SocketLike
    try { s = this.abrir(url) } catch { void this.reconectar(); return }
    this.sock = s
    let caiu = false
    const queda = () => {
      abertura.abort()
      if (caiu || this.sock !== s) return
      caiu = true
      this.derrubar()
      void this.reconectar()
    }
    const abertura = new AbortController()
    void this.d.relogio.esperar(TIMEOUT_ABERTURA_MS, AbortSignal.any([abertura.signal, this.ac.signal])).then(queda, () => {})
    s.onopen = () => {
      abertura.abort()
      if (this.sock !== s || this.parado) return
      this.tentativas = 0
      const c = new AbortController()
      this.conexao = c
      const sinal = AbortSignal.any([this.ac.signal, c.signal])
      // _send_initial_messages + _start_background_tasks
      if (!this.handshake()) return
      void this.laco(sinal, 25_000, 35_000, () => this.handshake())
      void this.laco(sinal, 9_500, 12_500, () => this.enviar({
        type: 'user_event',
        data: { message: { name: 'tracking.user.watch.livestream', channel_id: this.d.channelId, livestream_id: this.d.livestreamId } }
      }))
    }
    s.onmessage = (e) => { if (this.sock === s) this.aoMensagem(e?.data) }
    s.onclose = queda
    s.onerror = queda
  }

  parar(): void {
    if (this.parado) return
    this.parado = true
    this.ac.abort()
    this.derrubar()
  }

  // ---------- internos ----------

  private handshake(): boolean {
    return this.enviar({ type: 'channel_handshake', data: { message: { channelId: this.d.channelId } } }) && this.enviar({ type: 'ping' })
  }

  private async laco(sinal: AbortSignal, min: number, max: number, acao: () => boolean): Promise<void> {
    while (!sinal.aborted) {
      try { await this.d.relogio.esperar(aleatorio(min, max), sinal) } catch { return }
      if (sinal.aborted || !acao()) return
    }
  }

  /** _handle_message: "ping" em texto ou {"type":"ping"} → pong; o resto só é lido. */
  private aoMensagem(dado: unknown): void {
    const msg = typeof dado === 'string' ? dado : String(dado ?? '')
    if (!msg.trim()) return
    if (msg.trim() === 'ping') { this.enviar({ type: 'pong' }); return }
    let m: any
    try { m = JSON.parse(msg) } catch { return }
    if (m?.type === 'ping') this.enviar({ type: 'pong' })
  }

  /** Envio que falha derruba a conexão (no miner a conexão ficava morta até o servidor fechar). */
  private enviar(m: unknown): boolean {
    const s = this.sock
    if (!s || this.parado) return false
    try { s.send(JSON.stringify(m)); return true } catch {
      s.onclose?.()
      return false
    }
  }

  /** Cancela os laços da conexão atual e fecha o socket sem disparar nova reconexão. */
  private derrubar(): void {
    this.conexao?.abort()
    this.conexao = null
    const s = this.sock
    this.sock = null
    if (!s) return
    // Eventos atrasados do socket velho caem no vazio.
    s.onopen = s.onmessage = s.onclose = s.onerror = () => {}
    try { s.close() } catch { /* já fechado */ }
  }

  /** _handle_reconnection: até 5 tentativas com min(5·2^(n-1), 120) s; depois desiste. */
  private async reconectar(): Promise<void> {
    if (this.parado) return
    if (this.tentativas < MAX_RECONEXOES) {
      this.tentativas++
      try { await this.d.relogio.esperar(exponencial(5_000, this.tentativas, 120_000), this.ac.signal) } catch { return }
      this.conectar()
      return
    }
    if (this.desistiu) return
    this.desistiu = true
    this.parar()
    this.d.aoDesistir()
  }
}
