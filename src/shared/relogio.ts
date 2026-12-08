export interface Relogio {
  agora(): number
  esperar(ms: number, sinal?: AbortSignal): Promise<void>
}

export const relogioReal: Relogio = {
  agora: () => Date.now(),
  esperar: (ms, sinal) =>
    new Promise((ok, falha) => {
      if (sinal?.aborted) return falha(new Error('abortado'))
      const t = setTimeout(ok, ms)
      sinal?.addEventListener('abort', () => { clearTimeout(t); falha(new Error('abortado')) }, { once: true })
    })
}

/** Relógio para testes: o tempo só anda com avancar(). */
export class RelogioFalso implements Relogio {
  private t: number
  private fila: { quando: number; ok: () => void }[] = []
  constructor(inicio = 1_700_000_000_000) { this.t = inicio }
  agora() { return this.t }
  esperar(ms: number) {
    return new Promise<void>((ok) => { this.fila.push({ quando: this.t + ms, ok }) })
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
