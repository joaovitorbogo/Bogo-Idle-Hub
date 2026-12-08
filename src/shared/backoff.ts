export const SEQ_WATCHDOG = [5_000, 15_000, 60_000, 300_000]
export const SEQ_FARM = [1_000, 5_000, 30_000, 300_000]
/** Rate limit: 30 s dobrando até 30 min. */
export const SEQ_RATE_LIMIT = [30_000, 60_000, 120_000, 240_000, 480_000, 960_000, 1_800_000]

export function backoff(seq: number[], tentativa: number): number {
  return seq[Math.min(tentativa, seq.length - 1)]
}

/** min(base * 2^(n-1), teto), n começa em 1 — igual ao reconnect do Kick miner. */
export function exponencial(base: number, n: number, teto: number): number {
  return Math.min(base * 2 ** (n - 1), teto)
}
