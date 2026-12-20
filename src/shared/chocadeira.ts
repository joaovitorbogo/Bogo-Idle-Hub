// Chocadeira automática do PokeIdle (modulos/pokeidle-hub/chocadeira/chocadeira.js): config por conta no storage dos
// módulos e o estado que a página publica para o editor. O script repete a validação de normalizarChocadeiraCfg.

export const CHAVE_CHOCADEIRA = 'hub_chocadeira'
/** `EstadoChocadeira` publicado pela página, com freio de 5 s. */
export const CHAVE_CHOCADEIRA_ESTADO = 'hub_chocadeira_estado'

/** Os ovos do jogo (shared/chocadeira.mjs: TODOS_OS_OVOS), na ordem em que vão para a chocadeira: do mais valioso ao mais barato. */
export type OvoChocadeira = 'shiny' | 'p4' | 'p3' | 'p2'
export const OVOS_CHOCADEIRA: readonly OvoChocadeira[] = ['shiny', 'p4', 'p3', 'p2']

export interface ChocadeiraCfg {
  /** Quais ovos da Bolsa podem ir para a chocadeira (os outros ficam guardados, para vender ou chocar à mão). */
  ovos: Record<OvoChocadeira, boolean>
  /** Fecha sozinho o aviso "ovo chocou" (o OK do jogo). */
  fecharAviso: boolean
}

export const CHOCADEIRA_PADRAO: ChocadeiraCfg = { ovos: { shiny: true, p4: true, p3: true, p2: true }, fecharAviso: true }

export function normalizarChocadeiraCfg(v: unknown): ChocadeiraCfg {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const ovos = (o.ovos && typeof o.ovos === 'object' && !Array.isArray(o.ovos) ? o.ovos : {}) as Record<string, unknown>
  return {
    ovos: Object.fromEntries(OVOS_CHOCADEIRA.map((id) => [id, ovos[id] !== false])) as Record<OvoChocadeira, boolean>,
    fecharAviso: o.fecharAviso !== false
  }
}

export interface EstadoChocadeira {
  em: number
  /** Chocadeiras liberadas na conta e quantas estão com ovo. */
  total: number
  ocupados: number
  /** Quando abre o próximo ovo (ms; 0 = nenhum chocando). */
  proximoFim: number
  /** Ovos na Bolsa. */
  bolsa: Record<OvoChocadeira, number>
  /** Por que parou ou o que espera ('' = nada). */
  proximo: string
}

const naoNeg = (v: unknown) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0 }

export function estadoChocadeiraDe(v: unknown): EstadoChocadeira | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const total = Math.floor(Number(o.total))
  if (!Number.isFinite(total) || total < 0) return null
  const bolsa = (o.bolsa && typeof o.bolsa === 'object' ? o.bolsa : {}) as Record<string, unknown>
  return {
    em: naoNeg(o.em),
    total,
    ocupados: Math.min(total, naoNeg(o.ocupados)),
    proximoFim: naoNeg(o.proximoFim),
    bolsa: Object.fromEntries(OVOS_CHOCADEIRA.map((id) => [id, naoNeg(bolsa[id])])) as Record<OvoChocadeira, number>,
    proximo: typeof o.proximo === 'string' ? o.proximo : ''
  }
}
