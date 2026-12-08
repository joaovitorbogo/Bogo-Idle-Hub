// Config do Auto Hunt (chave `hub_auto_hunt` do storage dos módulos do perfil) e a loja publicada pela página.
export const CHAVE_AUTO_HUNT = 'hub_auto_hunt'
export const CHAVE_AUTO_LOJA = 'hub_auto_loja'

export interface RegraCompra { min: number; alvo: number }
export interface AutoHuntCfg {
  trocarHunt: boolean
  soOutland: boolean
  reporEstoque: boolean
  modo: 'melhor' | 'pokedex'
  reservaOuro: number
  regras: Record<string, RegraCompra>
  pokedexAntes: unknown
}
export interface ItemLoja { chave: string; nome: string; preco: number; grupo: string }

const inteiro = (v: unknown): number => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0 }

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
    reporEstoque: !!o.reporEstoque,
    modo: o.modo === 'pokedex' ? 'pokedex' : 'melhor',
    reservaOuro: o.reservaOuro === undefined ? 5000 : inteiro(o.reservaOuro),
    regras,
    pokedexAntes: o.pokedexAntes ?? null
  }
}
