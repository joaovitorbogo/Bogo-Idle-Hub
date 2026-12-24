// Estatísticas da "sessão de hunt" que o próprio PokeIdle guarda no localStorage (`sessao-hunt:<nick>`,
// regravada a cada 2 s pelo cliente do jogo: contadores + `ms` de duração). O preload da conta lê, o main guarda as
// amostras da última hora e o painel/relatório mostram total, média por hora e ritmo da última hora.
// O One Piece Idle guarda a dele em `oip-ana-<id>` ({ ses, pausada }); sanearSessao converte para as mesmas métricas.
// O Rubinidle não guarda nenhuma: o modulos/rubinidle/auto.js soma e grava uma pronta em `hub-ri-sessao` ({ ri: 1, … }).

import type { ValorDrops } from './valor-drops'

export type GrupoMetrica = 'principal' | 'shiny' | 'drop' | 'estrela'
/** De que jogo veio a sessão (muda os rótulos e o que o cartão mostra). */
export type FormatoSessao = 'pokeidle' | 'onepiece' | 'rubinidle'
export interface MetricaSessao { chave: string; grupo: GrupoMetrica }

/** As métricas da sessão, na ordem em que aparecem (a mesma do jogo: `sessaoNova` + `DROPS_SESSAO`). */
export const METRICAS_SESSAO: readonly MetricaSessao[] = [
  { chave: 'xpTreinador', grupo: 'principal' },
  { chave: 'xpPokemon', grupo: 'principal' },
  { chave: 'gold', grupo: 'principal' },
  { chave: 'abates', grupo: 'principal' },
  { chave: 'capturas', grupo: 'principal' },
  { chave: 'shiniesVistos', grupo: 'shiny' },
  { chave: 'shinies', grupo: 'shiny' },
  { chave: 'bossTokens', grupo: 'drop' },
  { chave: 'fragChave', grupo: 'drop' },
  { chave: 'fragShiny', grupo: 'drop' },
  { chave: 'fragBicicleta', grupo: 'drop' },
  { chave: 'ossoSacrificio', grupo: 'drop' },
  { chave: 'fragMega', grupo: 'drop' },
  { chave: 'fragMegaShiny', grupo: 'drop' },
  { chave: 'tmPeca', grupo: 'drop' },
  { chave: 'tmPecaAoe', grupo: 'drop' },
  { chave: 'ticketMistico', grupo: 'drop' },
  { chave: 'ticketSafari', grupo: 'drop' },
  { chave: 'fragOvoShiny', grupo: 'drop' },
  // One Piece Idle: sombras seladas por raridade (fraco = 1★ … mítico = 7★).
  ...[1, 2, 3, 4, 5, 6, 7].map((n) => ({ chave: `selados${n}`, grupo: 'estrela' as const }))
]
const CHAVES = METRICAS_SESSAO.map((m) => m.chave)
const METRICAS_RI = ['xpTreinador', 'gold', 'abates', 'shinies']

/** Contadores da sessão (uma chave por métrica) + `ms` de duração. */
export type SessaoJogo = Record<string, number> & { ms: number }
export interface Amostra { ts: number; s: SessaoJogo }
export interface Ritmo { total: number; mediaH: number | null; recenteH: number | null }
export type Ritmos = Record<string, Ritmo>

/**
 * O que o main manda ao painel por conta. `nivel`: o nível da conta lido na página; `niveisSessao`: quantos subiram
 * desde o começo da sessão (ou desde que o Hub viu a conta pela primeira vez nela).
 */
export interface ResumoSessao {
  nick: string; ms: number; atualizadoEm: number; ritmos: Ritmos; formato?: FormatoSessao
  nivel?: number; niveisSessao?: number
  /** Gemas/h e US$/h dos drops pelo menor preço do Mercado (PokeIdle; ver shared/valor-drops.ts). */
  valor?: ValorDrops
}

/**
 * O nível da conta no texto do elemento da página: o último número ("45" no PokeIdle, "Nv 45" ou "nick · Nv 45" no
 * One Piece). Texto longo, sem número ou fora de 1..9999: null.
 */
export function nivelDoTexto(t: unknown): number | null {
  if (typeof t !== 'string' || t.length > 64) return null
  const m = /(\d+)\s*$/.exec(t.trim())
  const n = m ? Number(m[1]) : 0
  return n >= 1 && n <= 9999 ? n : null
}

/** Opções do relatório: `'drops'` = todos os drops com valor > 0. */
export type RitmoRelatorio = 'media' | 'recente' | 'ambos'
export interface ConfigRelatorio { metricas: string[]; ritmo: RitmoRelatorio }
export const RELATORIO_PADRAO: ConfigRelatorio = { metricas: ['xpTreinador', 'gold', 'abates', 'shiniesVistos', 'shinies', 'drops'], ritmo: 'ambos' }
export const OPCOES_METRICAS = [...METRICAS_SESSAO.filter((m) => m.grupo !== 'drop' && m.grupo !== 'estrela').map((m) => m.chave), 'drops']

const H = 3_600_000
const JANELA_RECENTE = 60 * 60_000
const MIN_RECENTE = 5 * 60_000
const MIN_MEDIA = 60_000

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) && n > 0 ? n : 0
}

const objeto = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

/** Raridades do One Piece Idle na ordem do jogo (TORD): a posição + 1 é o número de estrelas. */
const RARIDADES_OP = ['fraco', 'comum', 'incomum', 'raro', 'epico', 'lendario', 'mitico']

/**
 * A sessão do One Piece Idle (`{ ses, pausada }`) nas métricas do Hub. Como no painel do jogo, vale a pausada
 * quando existe. XP da conta → xpTreinador, XP do pirata → xpPokemon, berries (caçada + vendas) → gold,
 * sombras seladas → capturas, cromas selados/vistos → shinies/shiniesVistos, selados por raridade → seladosN.
 */
function converterOnePiece(o: Record<string, unknown>): Record<string, unknown> | null {
  const s = objeto(o.pausada) ?? objeto(o.ses)
  if (!s) return null
  const porTier = objeto(s.porTier) ?? {}
  const r: Record<string, unknown> = {
    ms: num(s.tCaca) * 1000, xpTreinador: s.xp, xpPokemon: s.xpN, gold: num(s.gold) + num(s.venda), abates: s.kills,
    capturas: s.capt, shinies: s.skinsC, shiniesVistos: s.skinsV
  }
  RARIDADES_OP.forEach((t, i) => { r[`selados${i + 1}`] = objeto(porTier[t])?.c })
  return r
}

/** Campos da sessão do One Piece que converterOnePiece lê (o resto, como as 300 últimas capturas, fica no jogo). */
const CAMPOS_OP = ['tCaca', 'xp', 'xpN', 'gold', 'venda', 'kills', 'capt', 'skinsC', 'skinsV']

/**
 * O preload manda ao main só o necessário: a sessão do One Piece guarda listas de capturas e falhas que passam
 * fácil dos 50 KB que o main aceita por entrada. PokeIdle e texto que não é JSON passam como estão.
 */
export function compactarSessao(valor: string): string {
  let j: unknown
  try { j = JSON.parse(valor) } catch { return valor }
  const o = objeto(j)
  if (!o || formatoDe(o) !== 'onepiece') return valor
  const enxuta = (v: unknown): Record<string, unknown> | null => {
    const s = objeto(v)
    if (!s) return null
    const r: Record<string, unknown> = {}
    for (const k of CAMPOS_OP) if (k in s) r[k] = s[k]
    const porTier: Record<string, unknown> = {}
    for (const [t, x] of Object.entries(objeto(s.porTier) ?? {})) porTier[t] = { c: objeto(x)?.c }
    r.porTier = porTier
    return r
  }
  return JSON.stringify({ ses: enxuta(o.ses), pausada: enxuta(o.pausada) })
}

/** O formato da sessão crua: a do Rubinidle tem `ri`, a do One Piece é um objeto com `ses`. */
function formatoDe(o: Record<string, unknown>): FormatoSessao { return o.ri === 1 ? 'rubinidle' : objeto(o.ses) ? 'onepiece' : 'pokeidle' }

/** Só as métricas conhecidas, números finitos >= 0; null se não for um objeto. */
export function sanearSessao(bruto: unknown): SessaoJogo | null {
  const cru = objeto(bruto)
  if (!cru) return null
  const o = formatoDe(cru) === 'onepiece' ? converterOnePiece(cru) : cru
  if (!o) return null
  const s = { ms: num(o.ms) } as SessaoJogo
  for (const k of CHAVES) s[k] = num(o[k])
  return s
}

/** `nivel`: só no Rubinidle, que leva o level da conta (e o nick) dentro da sessão. */
export interface SessaoEscolhida { nick: string; sessao: SessaoJogo; formato: FormatoSessao; nivel?: number }

/** Entre as sessões guardadas (uma por nick que já jogou nesta conta), a do nick atual; senão a de maior duração. */
export function escolherSessao(entradas: { chave: string; valor: string | null }[], prefixo: string, nick?: string): SessaoEscolhida | null {
  const validas: SessaoEscolhida[] = []
  for (const e of entradas) {
    if (!e.chave.startsWith(prefixo) || !e.valor) continue
    let j: unknown
    try { j = JSON.parse(e.valor) } catch { continue }
    const s = sanearSessao(j)
    if (!s) continue
    const o = j as Record<string, unknown>
    const formato = formatoDe(o)
    if (formato !== 'rubinidle') { validas.push({ nick: e.chave.slice(prefixo.length), sessao: s, formato }); continue }
    const nivel = typeof o.nivel === 'number' ? nivelDoTexto(String(o.nivel)) : null
    validas.push({ nick: typeof o.nick === 'string' && o.nick.length <= 64 ? o.nick : '', sessao: s, formato, ...(nivel ? { nivel } : {}) })
  }
  if (!validas.length) return null
  const alvo = nick?.trim().toLowerCase()
  return validas.find((v) => alvo && v.nick === alvo) ?? validas.reduce((a, b) => (b.sessao.ms > a.sessao.ms ? b : a))
}

/** Alguma métrica (ou a duração) diminuiu: o jogador zerou a sessão no jogo. */
export function reiniciou(antes: SessaoJogo, depois: SessaoJogo): boolean {
  if (depois.ms < antes.ms) return true
  return CHAVES.some((k) => depois[k] < antes[k])
}

/** Total, média por hora da sessão e ritmo da última hora (depois do último reinício) por métrica. */
export function ritmos(amostras: readonly Amostra[], agora: number): Ritmos {
  if (!amostras.length) return {}
  let inicio = 0
  for (let i = 1; i < amostras.length; i++) if (reiniciou(amostras[i - 1].s, amostras[i].s)) inicio = i
  const atual = amostras[amostras.length - 1]
  const base = amostras.slice(inicio).find((a) => a.ts >= agora - JANELA_RECENTE)
  const dt = base ? atual.ts - base.ts : 0
  const r: Ritmos = {}
  for (const k of CHAVES) {
    const total = atual.s[k]
    r[k] = {
      total,
      mediaH: atual.s.ms >= MIN_MEDIA ? (total / atual.s.ms) * H : null,
      recenteH: base && dt >= MIN_RECENTE ? ((total - base.s[k]) / dt) * H : null
    }
  }
  return r
}

const somaNula = (vs: (number | null)[]): number | null => {
  const ns = vs.filter((v): v is number => v !== null)
  return ns.length ? ns.reduce((a, b) => a + b, 0) : null
}

/** Soma de várias contas (o total do relatório). */
export function somarRitmos(lista: readonly Ritmos[]): Ritmos {
  const r: Ritmos = {}
  for (const k of CHAVES) {
    const de = lista.map((x) => x[k]).filter((x): x is Ritmo => !!x)
    if (!de.length) continue
    r[k] = { total: de.reduce((a, x) => a + x.total, 0), mediaH: somaNula(de.map((x) => x.mediaH)), recenteH: somaNula(de.map((x) => x.recenteH)) }
  }
  return r
}

/**
 * As métricas que o relatório mostra, na ordem do jogo; `'drops'` expande para os drops com valor.
 * No One Piece os cromas selados e as sombras por estrela (1★ a 7★) aparecem sempre; fora dele, nunca as estrelas.
 * No Rubinidle, só as que o jogo tem (shinies = itens Legendary encontrados).
 */
export function metricasVisiveis(escolhidas: readonly string[], r: Ritmos, formato: FormatoSessao = 'pokeidle'): string[] {
  if (formato === 'rubinidle') return METRICAS_RI.filter((k) => escolhidas.includes(k))
  const drops = escolhidas.includes('drops')
  const op = formato === 'onepiece'
  return METRICAS_SESSAO
    .filter((m) => m.grupo === 'estrela' ? op
      : escolhidas.includes(m.chave) || (op && m.chave === 'shinies') || (drops && m.grupo === 'drop' && (r[m.chave]?.total ?? 0) > 0))
    .map((m) => m.chave)
}

/** O que veio do painel, saneado (métricas conhecidas e sem repetir; ritmo válido). */
export function configRelatorioValida(c: unknown): ConfigRelatorio {
  const o = (c && typeof c === 'object' ? c : {}) as Partial<Record<keyof ConfigRelatorio, unknown>>
  const metricas = Array.isArray(o.metricas)
    ? [...new Set(o.metricas.filter((m): m is string => typeof m === 'string' && OPCOES_METRICAS.includes(m)))]
    : [...RELATORIO_PADRAO.metricas]
  const ritmo = o.ritmo === 'media' || o.ritmo === 'recente' || o.ritmo === 'ambos' ? o.ritmo : 'ambos'
  return { metricas, ritmo }
}
