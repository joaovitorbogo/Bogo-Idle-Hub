// Evento de XP do PokeIdle (`eu.evento` no estado do jogador): { xpTreinadorPct, xpPokemonPct, farmPct, minutos,
// terminaEm }, um por vez, ativo enquanto terminaEm > agora. A % é a que o jogo mostra na faixa do evento
// (`textoCurtoDoEvento` no app.js): o número único quando treinador = pokémon; quando diferem, vale o maior.
// O `auto.js` tem uma cópia de `pctEventoXp` (o script do jogo não importa TS): mudou aqui, muda lá.

import type { DadosPlataformas } from './buffs'
import type { Plataforma, Profile } from './types'
import { normalizarAutoHunt } from './auto-hunt'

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

/**
 * AutoBoost: até quando o buff de XP desta conta de stream deve durar. Entre as contas de jogo ligadas que a usam
 * com Trocar de hunt + Auto Hunt inteligente + AutoBoost e evento lido >= eventoMinPct, o maior fim. `cfgs`:
 * `hub_auto_hunt` cru de cada perfil.
 */
export function xpAtePorConta(d: { contaId: string; plataforma: Plataforma; perfis: Profile[]; leituras: Record<string, DadosPlataformas>; cfgs: Record<string, unknown>; agora: number }): number | undefined {
  let ate: number | undefined
  for (const p of d.perfis) {
    if (!p.ligado || (d.plataforma === 'twitch' ? p.twitchId : p.kickId) !== d.contaId) continue
    const c = normalizarAutoHunt(d.cfgs[p.id])
    const ev = d.leituras[p.id]?.evento
    if (!c.trocarHunt || !c.inteligente || !c.autoBoostXp || !ev || ev.terminaEm <= d.agora || ev.pct < c.eventoMinPct) continue
    if (ate === undefined || ev.terminaEm > ate) ate = ev.terminaEm
  }
  return ate
}
