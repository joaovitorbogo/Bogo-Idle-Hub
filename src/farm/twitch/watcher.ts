import type { Http } from '../http'
import type { Relogio } from '../../shared/relogio'
import type { TwitchGql } from './gql'
import { UA_CHROME_WIN } from './constants'
import { obterSpadeUrl, payloadMinuteWatched } from './spade'

export interface CanalTwitch {
  login: string; channelId: string; ativo: boolean
  aoVivo: boolean; onlineDesde: number; broadcastId?: string; spadeUrl?: string
  ultimaAtualizacao: number; streakPendente: boolean; minutosAssistidos: number; offlineDesde: number; ultimoMinutoTs?: number
}

const MAX_CANAIS = 2
const TIMEOUT = 20_000
const MIN_ENTRE_CICLOS = 1_000
const validaUrl = (s: string | undefined): s is string => !!s && /^https?:\/\/\S+$/.test(s)

/** Port de send_minute_watched_events do TCPMv2 (até 2 canais por conta). */
export class TwitchWatcher {
  private abort: AbortController | null = null

  constructor(private readonly d: {
    gql: TwitchGql; http: Http; relogio: Relogio; userId: string
    canais: () => CanalTwitch[]; aoMinuto?: (login: string) => void; aoErro?: (e: unknown) => void
    /** Chamado ao fim de cada ciclo do laço de iniciar(), com os logins que receberam o minute-watched. */
    aoCiclo?: (assistidos: string[]) => void
  }) {}

  /**
   * check_streamer_online + update_stream do TCPMv2.
   * Offline: respeita offline_at + 60 s, busca o spade e só então marca online.
   * Sem `data` na resposta = nada muda (lança); só `stream === null` é offline.
   */
  async atualizarStream(c: CanalTwitch, forcar = false): Promise<void> {
    const agora = this.d.relogio.agora()
    if (!c.aoVivo && c.offlineDesde !== 0 && agora < c.offlineDesde + 60_000) return
    if (c.aoVivo && !forcar && c.ultimaAtualizacao !== 0 && agora - c.ultimaAtualizacao < 120_000) return
    const novoOnline = !c.aoVivo
    let spade = c.spadeUrl
    if (novoOnline || !spade) spade = await obterSpadeUrl(this.d.http, c.login)
    const r = await this.d.gql.op('VideoPlayerStreamInfoOverlayChannel', { channel: c.login })
    const user = r?.data?.user
    if (!r?.data || !user) throw new Error('resposta GQL inválida para ' + c.login)
    const stream = user.stream
    if (stream === null) {
      this.marcarOffline(c)
      return
    }
    if (!stream) throw new Error('resposta GQL inválida para ' + c.login)
    c.spadeUrl = spade
    c.broadcastId = String(stream.id)
    c.ultimaAtualizacao = this.d.relogio.agora()
    if (novoOnline) {
      c.aoVivo = true
      c.onlineDesde = c.ultimaAtualizacao
      c.streakPendente = true
      c.minutosAssistidos = 0
      c.ultimoMinutoTs = 0
    }
  }

  /** set_offline do Streamer.py: só vale na transição online→offline. */
  marcarOffline(c: CanalTwitch): void {
    if (!c.aoVivo) return
    c.offlineDesde = this.d.relogio.agora()
    c.aoVivo = false
  }

  /** Task 14 chama quando o PubSub reporta points-earned com reason_code WATCH_STREAK. */
  marcarStreakRecebido(login: string): void {
    for (const c of this.d.canais()) if (c.login === login) c.streakPendente = false
  }

  async enviarMinuto(c: CanalTwitch): Promise<boolean> {
    const { gql, http } = this.d
    const headers = { 'User-Agent': UA_CHROME_WIN }
    const t = await gql.op('PlaybackAccessToken', { login: c.login, isLive: true, isVod: false, vodID: '', playerType: 'site', platform: 'web' })
    const tok = t?.data?.streamPlaybackAccessToken
    if (!tok?.signature || !tok?.value) return false
    const usher = `https://usher.ttvnw.net/api/channel/hls/${c.login}.m3u8?sig=${tok.signature}&token=${encodeURIComponent(tok.value)}`
    const m = await http.request({ method: 'GET', url: usher, headers, timeoutMs: TIMEOUT })
    if (m.status !== 200) return false
    const urlLista = m.text.split('\n').at(-1)?.trim()
    if (!validaUrl(urlLista)) return false
    const l = await http.request({ method: 'GET', url: urlLista, headers, timeoutMs: TIMEOUT })
    if (l.status !== 200) return false
    const linhas = l.text.split('\n')
    const urlSeg = linhas.length >= 2 ? linhas[linhas.length - 2].trim() : undefined
    if (!validaUrl(urlSeg)) return false
    const h = await http.request({ method: 'HEAD', url: urlSeg, headers, timeoutMs: TIMEOUT })
    if (h.status !== 200) return false
    if (!c.spadeUrl || !c.broadcastId) return false
    const p = await http.request({
      method: 'POST', url: c.spadeUrl, timeoutMs: TIMEOUT,
      headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: payloadMinuteWatched({ channelId: c.channelId, broadcastId: c.broadcastId, userId: this.d.userId, login: c.login })
    })
    if (p.status !== 204) return false
    const ts = this.d.relogio.agora()
    if (c.ultimoMinutoTs) c.minutosAssistidos += Math.round(((ts - c.ultimoMinutoTs) / 60_000) * 1e5) / 1e5
    c.ultimoMinutoTs = ts
    this.d.aoMinuto?.(c.login)
    return true
  }

  private escolher(vivos: CanalTwitch[]): CanalTwitch[] {
    const agora = this.d.relogio.agora()
    const escolhidos: CanalTwitch[] = []
    for (const c of vivos) {
      if (escolhidos.length >= MAX_CANAIS) break
      if (c.streakPendente && (c.offlineDesde === 0 || Math.floor((agora - c.offlineDesde) / 60_000) > 30) && c.minutosAssistidos < 7) escolhidos.push(c)
    }
    for (const c of vivos) {
      if (escolhidos.length >= MAX_CANAIS) break
      if (!escolhidos.includes(c)) escolhidos.push(c)
    }
    return escolhidos
  }

  async ciclo(): Promise<string[]> {
    const sinal = this.abort?.signal
    const agora = this.d.relogio.agora()
    const vivos = this.d.canais().filter((c) => c.ativo && c.aoVivo && (c.onlineDesde === 0 || agora - c.onlineDesde > 30_000))
    for (const c of vivos) {
      if (c.ultimaAtualizacao !== 0 && (agora - c.ultimaAtualizacao) / 60_000 > 10) {
        try { await this.atualizarStream(c, true) } catch (e) { this.d.aoErro?.(e) }
      }
    }
    const escolhidos = this.escolher(vivos.filter((c) => c.aoVivo))
    const assistidos: string[] = []
    for (const c of escolhidos) {
      const proxima = this.d.relogio.agora() + 20_000 / escolhidos.length
      try { if (!(await this.enviarMinuto(c))) continue; assistidos.push(c.login) } catch (e) { this.d.aoErro?.(e) }
      const falta = proxima - this.d.relogio.agora()
      if (falta > 0) await this.d.relogio.esperar(falta, sinal)
    }
    if (escolhidos.length === 0) await this.d.relogio.esperar(20_000, sinal)
    return assistidos
  }

  iniciar(): void {
    if (this.abort) return
    const ac = new AbortController()
    this.abort = ac
    void (async () => {
      while (!ac.signal.aborted) {
        const inicio = this.d.relogio.agora()
        try {
          const assistidos = await this.ciclo()
          if (!ac.signal.aborted) this.d.aoCiclo?.(assistidos)
        } catch (e) {
          if (ac.signal.aborted) break
          this.d.aoErro?.(e)
          try { await this.d.relogio.esperar(20_000, ac.signal) } catch { break }
        }
        // Proteção contra laço quente (não existe no TCPMv2, onde a latência de rede segura o ritmo):
        // se todo passo falhar sem dormir (`continue`), espera ao menos 1 s entre ciclos.
        const falta = MIN_ENTRE_CICLOS - (this.d.relogio.agora() - inicio)
        if (falta > 0 && !ac.signal.aborted) {
          try { await this.d.relogio.esperar(falta, ac.signal) } catch { break }
        }
      }
    })()
  }

  parar(): void {
    this.abort?.abort()
    this.abort = null
  }
}
