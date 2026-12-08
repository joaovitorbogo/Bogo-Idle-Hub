export interface Relogio {
  agora(): number
  esperar(ms: number, sinal?: AbortSignal): Promise<void>
}

export const relogioReal: Relogio = {
  agora: () => Date.now(),
  esperar: (ms, sinal) =>
    new Promise((ok, falha) => {
      if (sinal?.aborted) return falha(new Error('abortado'))
      const ao = () => { clearTimeout(t); falha(new Error('abortado')) }
      const t = setTimeout(() => { sinal?.removeEventListener('abort', ao); ok() }, ms)
      sinal?.addEventListener('abort', ao, { once: true })
    })
}

/** Data local AAAA-MM-DD (a "virada do dia" do EventLog e do máx. por dia das regras). */
export function diaLocal(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** Relógio para testes: o tempo só anda com avancar(). */
export class RelogioFalso implements Relogio {
  private t: number
  private fila: { quando: number; ok: () => void }[] = []
  constructor(inicio = 1_700_000_000_000) { this.t = inicio }
  agora() { return this.t }
  esperar(ms: number, sinal?: AbortSignal) {
    return new Promise<void>((ok, falha) => {
      if (sinal?.aborted) return falha(new Error('abortado'))
      const e = { quando: this.t + ms, ok: () => { sinal?.removeEventListener('abort', ao); ok() } }
      const ao = () => {
        const i = this.fila.indexOf(e)
        if (i >= 0) this.fila.splice(i, 1)
        falha(new Error('abortado'))
      }
      sinal?.addEventListener('abort', ao, { once: true })
      this.fila.push(e)
    })
  }
  async avancar(ms: number) {
    const fim = this.t + ms
    for (;;) {
      this.fila.sort((a, b) => a.quando - b.quando)
      const prox = this.fila[0]
      if (!prox || prox.quando > fim) break
      this.fila.shift()
      this.t = prox.quando
      prox.ok()
      await new Promise((r) => setImmediate(r))
    }
    this.t = fim
    await new Promise((r) => setImmediate(r))
  }
}

export function aleatorio(min: number, max: number, rnd: () => number = Math.random) {
  return min + (max - min) * rnd()
}
