// Estatísticas da "sessão de hunt" que o próprio PokeIdle guarda no localStorage (`sessao-hunt:<nick>`,
// regravada a cada 2 s pelo cliente do jogo: contadores + `ms` de duração). O preload da conta lê, o main guarda as
// amostras da última hora e o painel/relatório mostram total, média por hora e ritmo da última hora.

export type GrupoMetrica = 'principal' | 'shiny' | 'drop'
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
  { chave: 'fragOvoShiny', grupo: 'drop' }
]
const CHAVES = METRICAS_SESSAO.map((m) => m.chave)

/** Contadores da sessão (uma chave por métrica) + `ms` de duração. */
export type SessaoJogo = Record<string, number> & { ms: number }
export interface Amostra { ts: number; s: SessaoJogo }
export interface Ritmo { total: number; mediaH: number | null; recenteH: number | null }
export type Ritmos = Record<string, Ritmo>

/** O que o main manda ao painel por conta. */
export interface ResumoSessao { nick: string; ms: number; atualizadoEm: number; ritmos: Ritmos }

/** Opções do relatório: `'drops'` = todos os drops com valor > 0. */
export type RitmoRelatorio = 'media' | 'recente' | 'ambos'
export interface ConfigRelatorio { metricas: string[]; ritmo: RitmoRelatorio }
export const RELATORIO_PADRAO: ConfigRelatorio = { metricas: ['xpTreinador', 'gold', 'abates', 'shiniesVistos', 'shinies', 'drops'], ritmo: 'ambos' }
export const OPCOES_METRICAS = [...METRICAS_SESSAO.filter((m) => m.grupo !== 'drop').map((m) => m.chave), 'drops']

const H = 3_600_000
const JANELA_RECENTE = 60 * 60_000
const MIN_RECENTE = 5 * 60_000
const MIN_MEDIA = 60_000

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** Só as métricas conhecidas, números finitos >= 0; null se não for um objeto. */
export function sanearSessao(bruto: unknown): SessaoJogo | null {
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return null
  const o = bruto as Record<string, unknown>
  const s = { ms: num(o.ms) } as SessaoJogo
  for (const k of CHAVES) s[k] = num(o[k])
  return s
}

/** Entre as sessões guardadas (uma por nick que já jogou nesta conta), a do nick atual; senão a de maior duração. */
export function escolherSessao(entradas: { chave: string; valor: string | null }[], prefixo: string, nick?: string): { nick: string; sessao: SessaoJogo } | null {
  const validas: { nick: string; sessao: SessaoJogo }[] = []
  for (const e of entradas) {
    if (!e.chave.startsWith(prefixo) || !e.valor) continue
    let j: unknown
    try { j = JSON.parse(e.valor) } catch { continue }
    const s = sanearSessao(j)
    if (s) validas.push({ nick: e.chave.slice(prefixo.length), sessao: s })
  }
  if (!validas.length) return null
  const alvo = nick?.trim().toLowerCase()
  return validas.find((v) => alvo && v.nick === alvo) ?? validas.reduce((a, b) => (b.sessao.ms > a.sessao.ms ? b : a))
}

/** Alguma métrica (ou a duração) diminuiu: o jogador zerou a sessão no jogo. */
function reiniciou(antes: SessaoJogo, depois: SessaoJogo): boolean {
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

/** As métricas que o relatório mostra, na ordem do jogo; `'drops'` expande para os drops com valor. */
export function metricasVisiveis(escolhidas: readonly string[], r: Ritmos): string[] {
  const drops = escolhidas.includes('drops')
  return METRICAS_SESSAO
    .filter((m) => escolhidas.includes(m.chave) || (drops && m.grupo === 'drop' && (r[m.chave]?.total ?? 0) > 0))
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
