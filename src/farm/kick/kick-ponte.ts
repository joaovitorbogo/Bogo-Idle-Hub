// Ponte farm → main: cada requisição REST da Kick vira 'kick:requisicao' e volta como 'kick:resposta'
// (o main executa no KickBridge, dentro da sessão Chromium da conta; o token nunca chega aqui).
import type { FarmParaMain, MainParaFarm } from '../../shared/farm-protocol'
import type { Relogio } from '../../shared/relogio'
import type { Ponte, RespostaPonte } from './kick-api'

export const TIMEOUT_PONTE_MS = 30_000
/** A página oculta da Twitch precisa carregar o site antes de trocar. */
export const TIMEOUT_PAGINA_MS = 60_000

interface Pendente { dono: object; ok: (r: RespostaPonte) => void; ac: AbortController }

export class PontesKick {
  private seq = 0
  private readonly pendentes = new Map<number, Pendente>()

  constructor(private readonly enviar: (m: FarmParaMain) => void, private readonly relogio: Relogio) {}

  /** Uma ponte por conta; cancelar() resolve na hora as requisições pendentes dela e recusa as próximas.
   *  `tipo` 'twitch:pagina': a mesma fila de pedidos, mas o main executa numa página twitch.tv oculta da partition. */
  criar(contaId: string, tipo: 'kick' | 'twitch:pagina' = 'kick'): { ponte: Ponte; cancelar: () => void } {
    const dono = {}
    let cancelada = false
    const ponte: Ponte = (r) => new Promise<RespostaPonte>((ok) => {
      if (cancelada) return ok({ ok: false, status: 0, corpo: '', erro: 'cancelada' })
      const reqId = ++this.seq
      const ac = new AbortController()
      this.pendentes.set(reqId, { dono, ok, ac })
      this.relogio.esperar(tipo === 'twitch:pagina' ? TIMEOUT_PAGINA_MS : TIMEOUT_PONTE_MS, ac.signal)
        .then(() => this.resolver(reqId, { ok: false, status: 0, corpo: '', erro: 'timeout' }), () => {})
      const corpo = r.body !== undefined ? { body: r.body } : {}
      if (tipo === 'twitch:pagina') {
        this.enviar({ t: 'twitch:pagina', reqId, contaId, canal: r.canal ?? '', method: r.method, url: r.url, headers: r.headers, ...corpo })
      } else {
        this.enviar({ t: 'kick:requisicao', reqId, contaId, method: r.method, url: r.url, headers: r.headers, ...corpo })
      }
    })
    const cancelar = () => {
      cancelada = true
      for (const [id, p] of [...this.pendentes]) {
        if (p.dono === dono) this.resolver(id, { ok: false, status: 0, corpo: '', erro: 'cancelada' })
      }
    }
    return { ponte, cancelar }
  }

  resposta(m: Extract<MainParaFarm, { t: 'kick:resposta' | 'twitch:pagina:resposta' }>): void {
    const nota = 'nota' in m && m.nota !== undefined ? { nota: m.nota } : {}
    this.resolver(m.reqId, { ok: m.ok, status: m.status, corpo: m.corpo, ...(m.erro !== undefined ? { erro: m.erro } : {}), ...nota })
  }

  private resolver(reqId: number, r: RespostaPonte): void {
    const p = this.pendentes.get(reqId)
    if (!p) return
    this.pendentes.delete(reqId)
    p.ac.abort()
    p.ok(r)
  }
}
