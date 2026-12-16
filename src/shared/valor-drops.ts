// Valor dos drops da sessão de hunt do PokeIdle (Boss Token, Key Fragment, Sacrifice Bone…): o script da página
// (`modulos/pokeidle-hub/precos-drops/precos-drops.js`) consulta o Mercado e grava no localStorage o menor anúncio em
// gemas de cada drop e a cotação de saque das gemas (US$ por gema, a mesma do "≈ $" do jogo). Aqui isso vira gemas/h e
// US$/h da sessão inteira, a partir da média/h que o Hub já calcula (ver shared/sessao-jogo.ts).
import { METRICAS_SESSAO, type Ritmos } from './sessao-jogo'

/** Chave do localStorage da conta onde o script da página grava os preços. */
export const CHAVE_PRECOS_DROPS = 'hub-precos-drops'

/** `gemas`: menor preço em gemas por métrica de drop (bossTokens, fragChave…); `ts`: quando foi consultado. */
export interface PrecosDrops { ts: number; usdPorGema: number | null; gemas: Record<string, number> }

export interface ItemValor { chave: string; total: number; mediaH: number | null; preco: number | null }
export interface ValorDrops {
  gemasH: number | null; gemasTotal: number; usdH: number | null; usdTotal: number | null
  porItem: ItemValor[]; semPreco: string[]; precosEm: number; usdPorGema: number | null
}

const DROPS = METRICAS_SESSAO.filter((m) => m.grupo === 'drop').map((m) => m.chave)

const positivo = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}

/** O JSON gravado pela página, saneado: só drops conhecidos com preço > 0; cotação inválida vira null. */
export function sanearPrecos(texto: string | null | undefined): PrecosDrops | null {
  if (typeof texto !== 'string') return null
  let j: unknown
  try { j = JSON.parse(texto) } catch { return null }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null
  const o = j as Record<string, unknown>
  const g = o.gemas
  if (!g || typeof g !== 'object' || Array.isArray(g)) return null
  const gemas: Record<string, number> = {}
  for (const k of DROPS) {
    const p = positivo((g as Record<string, unknown>)[k])
    if (p !== null) gemas[k] = p
  }
  return { ts: positivo(o.ts) ?? 0, usdPorGema: positivo(o.usdPorGema), gemas }
}

/**
 * Gemas/h = soma de (média/h do drop × menor preço em gemas); US$ = gemas × cotação. Drop que caiu sem preço conhecido
 * fica em `semPreco` (não soma). null quando nenhum drop caiu na sessão.
 */
export function valorDosDrops(r: Ritmos, p: PrecosDrops): ValorDrops | null {
  const porItem: ItemValor[] = []
  for (const k of DROPS) {
    const x = r[k]
    if (!x || x.total <= 0) continue
    porItem.push({ chave: k, total: x.total, mediaH: x.mediaH, preco: p.gemas[k] ?? null })
  }
  if (!porItem.length) return null
  const comPreco = porItem.filter((i) => i.preco !== null)
  const gemasTotal = comPreco.reduce((s, i) => s + i.total * (i.preco as number), 0)
  const temMedia = porItem.some((i) => i.mediaH !== null)
  const gemasH = temMedia ? comPreco.reduce((s, i) => s + (i.mediaH ?? 0) * (i.preco as number), 0) : null
  const usd = (g: number | null) => (g !== null && p.usdPorGema !== null ? g * p.usdPorGema : null)
  return {
    gemasH, gemasTotal, usdH: usd(gemasH), usdTotal: usd(gemasTotal),
    porItem, semPreco: porItem.filter((i) => i.preco === null).map((i) => i.chave), precosEm: p.ts, usdPorGema: p.usdPorGema
  }
}

/** Soma de várias contas (a linha de total do relatório). */
export function somarValores(lista: readonly ValorDrops[]): { gemasH: number | null; usdH: number | null } {
  const soma = (vs: (number | null)[]) => {
    const ns = vs.filter((v): v is number => v !== null)
    return ns.length ? ns.reduce((a, b) => a + b, 0) : null
  }
  return { gemasH: soma(lista.map((v) => v.gemasH)), usdH: soma(lista.map((v) => v.usdH)) }
}
