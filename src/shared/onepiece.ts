// Automação do One Piece Idle (modulos/onepiece/auto.js): config por conta no storage dos módulos, a loja e o
// estado que a página publica para o editor. O script lê `hub_op_auto` ao vivo (chrome.storage.onChanged).
import type { RegraCompra } from './auto-hunt'

export const JOGO_ONEPIECE = 'oneidlepiece'
/** Páginas que recebem o script: só o site do jogo. */
export const URL_ONEPIECE = /^https:\/\/oneidlepiece\.com\//
export const CHAVE_OP_AUTO = 'hub_op_auto'
/** `ItemLojaOp[]` lido do próprio jogo pela página (com uma cópia de reserva no script). */
export const CHAVE_OP_LOJA = 'hub_op_loja'
/** `EstadoOp` publicado pela página (berries, itens, nível, ilha, última ação), com freio de alguns segundos. */
export const CHAVE_OP_ESTADO = 'hub_op_estado'

export interface OpAutoCfg {
  /** Repor os itens da loja (regras "abaixo de X, comprar até Y"). */
  comprar: boolean
  /** Ir para a ilha mais adequada ao nível (do porto ou subindo de ilha durante a caçada). */
  zarpar: boolean
  /** Ligar o Modo Economia do jogo sempre que ele puder ligar (durante a caçada). */
  economia: boolean
  /** Nível de referência: o menor da tripulação (todos podem lutar) ou o maior. */
  base: 'menor' | 'maior'
  /** Somada ao nível de referência ao escolher a ilha (o jogo sugere +2 para a party). */
  margem: number
  /** Berries que as compras nunca gastam. */
  reserva: number
  regras: Record<string, RegraCompra>
}

export interface ItemLojaOp { nome: string; preco: number; grupo: string; ic?: string }

/**
 * A loja do Mercador como estava em 09/12/2026 (a mesma cópia de reserva do auto.js): o editor mostra esta lista
 * até a página publicar a lida do jogo (CHAVE_OP_LOJA).
 */
export const LOJA_OP_PADRAO: readonly ItemLojaOp[] = [
  { nome: 'Onigiri', preco: 30, grupo: 'Comida', ic: '🍙' },
  { nome: 'Carne', preco: 60, grupo: 'Comida', ic: '🍖' },
  { nome: 'Carne Grande', preco: 120, grupo: 'Comida', ic: '🍗' },
  { nome: 'Banquete', preco: 250, grupo: 'Comida', ic: '🍱' },
  { nome: 'Banquete do Baratie', preco: 600, grupo: 'Comida', ic: '🍲' },
  { nome: 'Carne de Rei do Mar', preco: 1500, grupo: 'Comida', ic: '🥩' },
  { nome: 'Remédio do Chopper', preco: 600, grupo: 'Revives', ic: '💊' },
  { nome: 'Elixir da Doutora', preco: 5000, grupo: 'Revives', ic: '🧪' },
  { nome: 'Frasco de Sombra', preco: 5, grupo: 'Frascos' },
  { nome: 'Frasco Reforçado', preco: 60, grupo: 'Frascos' },
  { nome: 'Frasco de Kairoseki', preco: 250, grupo: 'Frascos' },
  { nome: 'Frasco Real', preco: 750, grupo: 'Frascos' }
]

export interface EstadoOp {
  berries?: number
  nivel?: number
  itens: Record<string, number>
  local?: string
  ilha?: string
  sugerida?: string
  msg?: string
  em?: number
}

const objeto = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const inteiro = (v: unknown): number => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0 }
const texto = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : undefined)
const numero = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

export function normalizarOpAuto(v: unknown): OpAutoCfg {
  const o = objeto(v)
  const regras: Record<string, RegraCompra> = {}
  for (const [k, r] of Object.entries(objeto(o.regras))) {
    if (!r || typeof r !== 'object' || !k || k.length > 60) continue
    const min = inteiro((r as RegraCompra).min)
    regras[k] = { min, alvo: Math.max(min, inteiro((r as RegraCompra).alvo)) }
  }
  const margem = Math.round(Number(o.margem))
  return {
    comprar: !!o.comprar,
    zarpar: !!o.zarpar,
    economia: !!o.economia,
    base: o.base === 'maior' ? 'maior' : 'menor',
    margem: Number.isFinite(margem) ? Math.max(-10, Math.min(10, margem)) : 0,
    reserva: inteiro(o.reserva),
    regras
  }
}

export function lojaOpDe(v: unknown): ItemLojaOp[] {
  if (!Array.isArray(v)) return []
  const out: ItemLojaOp[] = []
  for (const x of v.slice(0, 100)) {
    const o = objeto(x)
    const nome = texto(o.nome, 60), grupo = texto(o.grupo, 30), preco = numero(o.preco)
    if (!nome || !grupo || !preco || preco <= 0) continue
    const ic = texto(o.ic, 8)
    out.push(ic ? { nome, preco, grupo, ic } : { nome, preco, grupo })
  }
  return out
}

export function estadoOpDe(v: unknown): EstadoOp {
  const o = objeto(v)
  const itens: Record<string, number> = {}
  for (const [k, n] of Object.entries(objeto(o.itens))) if (typeof n === 'number' && Number.isFinite(n) && n >= 0) itens[k] = Math.round(n)
  const out: EstadoOp = { itens }
  for (const k of ['berries', 'nivel', 'em'] as const) { const n = numero(o[k]); if (n !== undefined) out[k] = n }
  for (const k of ['local', 'ilha', 'sugerida', 'msg'] as const) { const s = texto(o[k], 200); if (s) out[k] = s }
  return out
}
