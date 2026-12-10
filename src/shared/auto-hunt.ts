// Config do Auto Hunt (chave `hub_auto_hunt` do storage dos módulos do perfil) e a loja publicada pela página.
export const CHAVE_AUTO_HUNT = 'hub_auto_hunt'
export const CHAVE_AUTO_LOJA = 'hub_auto_loja'
/** `{ chave: quantidade }` dos itens da loja, publicado pela página (com freio de 5 s). */
export const CHAVE_AUTO_ESTOQUE = 'hub_auto_estoque'
/** % mínima do evento de XP para o Auto Hunt inteligente agir (padrão). */
export const EVENTO_MIN_PADRAO = 50

export interface RegraCompra { min: number; alvo: number }
export interface AutoHuntCfg {
  trocarHunt: boolean
  soOutland: boolean
  /** Auto Hunt inteligente: com evento de XP >= eventoMinPct, vai para a melhor hunt de XP. */
  inteligente: boolean
  eventoMinPct: number
  /** Subopção do inteligente: resgata o XP da Twitch/Kick até o fim do evento. */
  autoBoostXp: boolean
  reporEstoque: boolean
  modo: 'melhor' | 'pokedex'
  reservaOuro: number
  regras: Record<string, RegraCompra>
  pokedexAntes: unknown
}
export interface ItemLoja { chave: string; nome: string; preco: number; grupo: string; icone?: string }

/** O ícone vem do storage que a página grava: o painel só carrega URL https (nada de javascript:, file: ou relativo). */
export function iconeSeguro(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  try { return new URL(v).protocol === 'https:' ? v : undefined } catch { return undefined }
}

/** Quantidades publicadas pela página: só números finitos >= 0, arredondados. */
export function estoqueDe(v: unknown): Record<string, number> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  const out: Record<string, number> = {}
  for (const [k, n] of Object.entries(v)) if (typeof n === 'number' && Number.isFinite(n) && n >= 0) out[k] = Math.round(n)
  return out
}

const inteiro = (v: unknown): number => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0 }
/** % do evento: inteiro de 1 a 1000; inválido = padrão. */
const pctMin = (v: unknown): number => {
  const n = Math.round(Number(v))
  return v === undefined || v === null || v === '' || !Number.isFinite(n) ? EVENTO_MIN_PADRAO : Math.min(1000, Math.max(1, n))
}

/** Valida a config: booleanos, números inteiros >= 0 e `alvo` nunca menor que `min`. */
export function normalizarAutoHunt(v: unknown): AutoHuntCfg {
  const o = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>
  const regras: Record<string, RegraCompra> = {}
  const bruto = o.regras && typeof o.regras === 'object' && !Array.isArray(o.regras) ? (o.regras as Record<string, unknown>) : {}
  for (const [k, r] of Object.entries(bruto)) {
    if (!r || typeof r !== 'object') continue
    const min = inteiro((r as RegraCompra).min)
    regras[k] = { min, alvo: Math.max(min, inteiro((r as RegraCompra).alvo)) }
  }
  return {
    trocarHunt: !!o.trocarHunt,
    soOutland: !!o.soOutland,
    inteligente: !!o.inteligente,
    eventoMinPct: pctMin(o.eventoMinPct),
    autoBoostXp: !!o.autoBoostXp,
    reporEstoque: !!o.reporEstoque,
    modo: o.modo === 'pokedex' ? 'pokedex' : 'melhor',
    reservaOuro: o.reservaOuro === undefined ? 5000 : inteiro(o.reservaOuro),
    regras,
    pokedexAntes: o.pokedexAntes ?? null
  }
}

const objeto = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** Só os campos presentes em `v`, cada um validado (sem preencher padrões): serve de storage parcial. */
export function sanitizarParcial(v: unknown): Partial<AutoHuntCfg> {
  const o = objeto(v)
  const out: Partial<AutoHuntCfg> = {}
  for (const k of ['trocarHunt', 'soOutland', 'reporEstoque', 'inteligente', 'autoBoostXp'] as const) if (k in o) out[k] = !!o[k]
  if ('eventoMinPct' in o) out.eventoMinPct = pctMin(o.eventoMinPct)
  if ('modo' in o) out.modo = o.modo === 'pokedex' ? 'pokedex' : 'melhor'
  if ('reservaOuro' in o) out.reservaOuro = inteiro(o.reservaOuro)
  if ('pokedexAntes' in o) out.pokedexAntes = o.pokedexAntes ?? null
  if ('regras' in o) out.regras = normalizarAutoHunt({ regras: o.regras }).regras
  return out
}

/** Funde `parcial` sobre `atual` por campo; em `regras`, por item. Nunca apaga o que `parcial` não menciona. */
export function mesclarAutoHunt(atual: unknown, parcial: unknown): Partial<AutoHuntCfg> {
  const a = sanitizarParcial(atual)
  const p = sanitizarParcial(parcial)
  const regras = { ...a.regras, ...p.regras }
  const out = { ...a, ...p }
  if (a.regras || p.regras) out.regras = regras
  return out
}
