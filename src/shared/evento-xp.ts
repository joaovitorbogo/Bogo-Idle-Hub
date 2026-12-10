// Evento de XP do PokeIdle (`eu.evento` no estado do jogador): { xpTreinadorPct, xpPokemonPct, farmPct, minutos,
// terminaEm }, um por vez, ativo enquanto terminaEm > agora. A % é a que o jogo mostra na faixa do evento
// (`textoCurtoDoEvento` no app.js): o número único quando treinador = pokémon; quando diferem, vale o maior.
// O `auto.js` tem uma cópia de `pctEventoXp` (o script do jogo não importa TS): mudou aqui, muda lá.

export interface EventoXp { pct: number; terminaEm: number }

const obj = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
const pct = (v: unknown): number => { const n = Number(v); return typeof v === 'number' && Number.isFinite(n) && n > 0 ? n : 0 }

/** A % de XP do evento ativo agora; 0 sem evento, vencido ou sem bônus de XP. */
export function pctEventoXp(ev: unknown, agora: number): number {
  const o = obj(ev)
  if (!o) return 0
  const fim = Number(o.terminaEm)
  if (!Number.isFinite(fim) || fim <= agora) return 0
  return Math.max(pct(o.xpTreinadorPct), pct(o.xpPokemonPct))
}

/** O evento de XP ativo (saneado) ou undefined. */
export function eventoXpDoJogo(ev: unknown, agora: number): EventoXp | undefined {
  const p = pctEventoXp(ev, agora)
  return p > 0 ? { pct: p, terminaEm: Number(obj(ev)!.terminaEm) } : undefined
}
