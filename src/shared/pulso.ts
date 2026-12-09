// "Pulso" das automações (Auto Hunt do PokeIdle e auto.js do One Piece): a página grava `hub_pulso` no storage dos
// módulos a cada minuto. O Hub (MonitorPulso) percebe quando a automação parou mesmo com a página no ar: o script
// deixou de rodar, ou a página perdeu o servidor do jogo e não voltou. Primeiro recarrega; se continuar, avisa.

export const CHAVE_PULSO = 'hub_pulso'
/** Sem pulso novo (ou sem o servidor do jogo) por mais que isso é "parado"; também é a espera depois de abrir/recarregar. */
export const LIMITE_PULSO_MS = 10 * 60_000

export interface Pulso {
  /** Quando a página gravou este pulso. */
  em: number
  /** Alguma automação ligada (e, no One Piece, na página do jogo): sem isso, nada a vigiar. */
  ativo: boolean
  /** Desde quando a página está sem o servidor do jogo (0 = conectada). */
  semJogoDesde: number
}

export type MotivoPulso = 'script' | 'jogo'
export interface EstadoPulso { fase: 'ok' | 'recarregou' | 'avisou'; desde: number }
export interface PassoPulso { estado: EstadoPulso; acao?: 'recarregar' | 'avisar'; motivo?: MotivoPulso }

const numero = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

export function pulsoDe(v: unknown): Pulso | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  const em = numero(o.em)
  if (em === undefined) return null
  return { em, ativo: !!o.ativo, semJogoDesde: Math.max(0, numero(o.semJogoDesde) ?? 0) }
}

export function problemaDoPulso(p: Pulso | null, agora: number): MotivoPulso | null {
  if (!p || !p.ativo) return null
  if (agora - p.em > LIMITE_PULSO_MS) return 'script'
  if (p.semJogoDesde > 0 && agora - p.semJogoDesde > LIMITE_PULSO_MS) return 'jogo'
  return null
}

/**
 * Um passo da vigia de uma conta. `desde` = quando a vigia começou (conta aberta) ou quando o Hub recarregou: antes do
 * limite nada é decidido (o pulso velho da sessão anterior não conta, e o script recarregado tem tempo de voltar).
 */
export function passoPulso(e: EstadoPulso, p: Pulso | null, agora: number): PassoPulso {
  if (agora - e.desde < LIMITE_PULSO_MS) return { estado: e }
  const motivo = problemaDoPulso(p, agora)
  if (!motivo) return { estado: e.fase === 'ok' ? e : { fase: 'ok', desde: e.desde } }
  if (e.fase === 'ok') return { estado: { fase: 'recarregou', desde: agora }, acao: 'recarregar', motivo }
  if (e.fase === 'recarregou') return { estado: { fase: 'avisou', desde: e.desde }, acao: 'avisar', motivo }
  return { estado: e }
}
