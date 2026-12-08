// Ponte farm → main: cada requisição REST da Kick vira 'kick:requisicao' e volta como 'kick:resposta'
// (o main executa no KickBridge, dentro da sessão Chromium da conta; o token nunca chega aqui).
import type { FarmParaMain, MainParaFarm } from '../../shared/farm-protocol'
import type { Relogio } from '../../shared/relogio'
import type { Ponte, RespostaPonte } from './kick-api'

export const TIMEOUT_PONTE_MS = 30_000

interface Pendente { dono: object; ok: (r: RespostaPonte) => void; ac: AbortController }

export class PontesKick {
  private seq = 0
  private readonly pendentes = new Map<number, Pendente>()

  constructor(private readonly enviar: (m: FarmParaMain) => void, private readonly relogio: Relogio) {}

  /** Uma ponte por conta; cancelar() resolve na hora as requisições pendentes dela e recusa as próximas. */
  criar(contaId: string): { ponte: Ponte; cancelar: () => void } {
    const dono = {}
    let cancelada = false
    const ponte: Ponte = (r) => new Promise<RespostaPonte>((ok) => {
      if (cancelada) return ok({ ok: false, status: 0, corpo: '', erro: 'cancelada' })
      const reqId = ++this.seq
      const ac = new AbortController()
      this.pendentes.set(reqId, { dono, ok, ac })
      this.relogio.esperar(TIMEOUT_PONTE_MS, ac.signal)
        .then(() => this.resolver(reqId, { ok: false, status: 0, corpo: '', erro: 'timeout' }), () => {})
      this.enviar({
        t: 'kick:requisicao', reqId, contaId, method: r.method, url: r.url, headers: r.headers,
        ...(r.body !== undefined ? { body: r.body } : {})
      })
    })
    const cancelar = () => {
      cancelada = true
      for (const [id, p] of [...this.pendentes]) {
        if (p.dono === dono) this.resolver(id, { ok: false, status: 0, corpo: '', erro: 'cancelada' })
      }
    }
    return { ponte, cancelar }
  }

  resposta(m: Extract<MainParaFarm, { t: 'kick:resposta' }>): void {
    this.resolver(m.reqId, { ok: m.ok, status: m.status, corpo: m.corpo, ...(m.erro !== undefined ? { erro: m.erro } : {}) })
  }

  private resolver(reqId: number, r: RespostaPonte): void {
    const p = this.pendentes.get(reqId)
    if (!p) return
    this.pendentes.delete(reqId)
    p.ac.abort()
    p.ok(r)
  }
}
