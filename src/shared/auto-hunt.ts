// Config do Auto Hunt (chave `hub_auto_hunt` do storage dos módulos do perfil) e a loja publicada pela página.
export const CHAVE_AUTO_HUNT = 'hub_auto_hunt'
export const CHAVE_AUTO_LOJA = 'hub_auto_loja'
/** `{ chave: quantidade }` dos itens da loja, publicado pela página (com freio de 5 s). */
export const CHAVE_AUTO_ESTOQUE = 'hub_auto_estoque'
/** As hunts do jogo, publicadas pela página, para escolher a de depois do limite da Outland. */
export const CHAVE_AUTO_HUNTS = 'hub_auto_hunts'
/** A contagem de hoje do limite da Outland, publicada pela página a cada consulta (fica só na memória do Hub). */
export const CHAVE_AUTO_LIMITE = 'hub_auto_limite'
/** Os fragmentos da Outland com limite de drops por dia no servidor: Chave, Shiny Stone e Bicicleta. */
export const FRAGMENTOS_OUTLAND = [70011, 70012, 70013] as const
/** % mínima do evento de XP para o Auto Hunt inteligente agir (padrão). */
export const EVENTO_MIN_PADRAO = 50

export interface RegraCompra { min: number; alvo: number }
export interface AutoHuntCfg {
  trocarHunt: boolean
  soOutland: boolean
  /** Caçando na Outland, sobe sozinho para o maior degrau que o nível libera (só muda a chance dos drops raros). */
  outlandDegrau: boolean
  /** Com Só Outland: quando o primeiro fragmento bate o limite do dia, caça fora da Outland até a contagem zerar. */
  outlandLimite: boolean
  /** A hunt (slug) de depois do limite; vazio = a melhor de XP. */
  outlandDepois: string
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
export interface HuntDoJogo { slug: string; nome: string; nivel: number; grupo: string }
export interface LimiteOutland { itens: { id: number; hoje: number; teto: number }[]; acabou: boolean }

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

/** As hunts publicadas pela página: só as que têm slug e nome. */
export function huntsDe(v: unknown): HuntDoJogo[] {
  if (!Array.isArray(v)) return []
  return v.filter((h) => typeof h?.slug === 'string' && h.slug && typeof h.nome === 'string')
    .map((h) => ({ slug: h.slug, nome: h.nome, nivel: Number(h.nivel) || 0, grupo: typeof h.grupo === 'string' ? h.grupo : '' }))
}

/** A contagem de hoje dos fragmentos da Outland; null se a página ainda não publicou ou se o dia já virou. */
export function limiteDe(v: unknown, agora: number): LimiteOutland | null {
  const o = objeto(v)
  if (!(Number(o.ate) > agora) || !Array.isArray(o.itens)) return null
  const itens = o.itens.filter((i) => (FRAGMENTOS_OUTLAND as readonly number[]).includes(i?.id) && i.hoje >= 0 && i.teto > 0)
    .map((i) => ({ id: i.id, hoje: i.hoje, teto: i.teto }))
  return itens.length ? { itens, acabou: itens.some((i) => i.hoje >= i.teto) } : null
}

const inteiro = (v: unknown): number => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0 }
/** O slug de uma hunt; o que não for texto vira vazio. */
const slugDe = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, 80) : '')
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
    outlandDegrau: o.outlandDegrau === undefined ? true : !!o.outlandDegrau,
    outlandLimite: !!o.outlandLimite,
    outlandDepois: slugDe(o.outlandDepois),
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
  for (const k of ['trocarHunt', 'soOutland', 'outlandDegrau', 'outlandLimite', 'reporEstoque', 'inteligente', 'autoBoostXp'] as const) if (k in o) out[k] = !!o[k]
  if ('outlandDepois' in o) out.outlandDepois = slugDe(o.outlandDepois)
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
