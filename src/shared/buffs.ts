// Buffs e parceiros da Twitch/Kick no PokeIdle. O jogo manda no estado do jogador (WebSocket) `eu.twitch` e
// `eu.kick`: `bonus` = {xp, captura, shiny} com a hora em que cada buff acaba (epoch ms), `minutos` que cada
// resgate soma (a duração acumula), `vinculado` e `oficiais` = os canais parceiros. O preload do jogo lê isso
// (observador-plataformas.ts) e o main saneia aqui; o farm usa para "manter no mínimo X horas de buff".
import type { CanalFarm, Plataforma } from './types'
import { eventoXpDoJogo, type EventoXp } from './evento-xp'

export type TipoBuff = 'xp' | 'captura' | 'shiny'
export const TIPOS_BUFF: TipoBuff[] = ['xp', 'captura', 'shiny']

export interface Parceiro { canal: string; nome: string; aoVivo: boolean; espectadores: number; ativo: boolean }
export interface PlataformaJogo {
  /** Fim de cada buff ativo (epoch ms); o que falta não está ativo. */
  fim: Partial<Record<TipoBuff, number>>
  /** Minutos que cada resgate soma ao buff. */
  minutos: number
  /** A conta da plataforma está vinculada ao jogo (undefined = o jogo não disse). */
  vinculado?: boolean
  parceiros: Parceiro[]
}
export interface DadosPlataformas { lidoEm: number; twitch?: PlataformaJogo; kick?: PlataformaJogo; evento?: EventoXp }
/** O que o farm precisa para decidir uma troca. */
/** xpAte: o evento de XP pede o buff de XP até esta hora (AutoBoost; ver evento-xp.ts). */
export interface BuffsConta { fim: Partial<Record<TipoBuff, number>>; minutos: number; lidoEm: number; xpAte?: number }

/** Leitura mais velha que isso não decide troca (o jogo pode ter fechado). */
export const VALIDADE_BUFF_MS = 15 * 60_000
const MINUTOS_PADRAO = 60
const MAX_PARCEIROS = 100
const RE_CANAL = /^[a-z0-9_][a-z0-9_-]{0,39}$/

const obj = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined

function plataforma(v: unknown, campoCanal: 'login' | 'slug'): PlataformaJogo | undefined {
  const o = obj(v)
  if (!o) return undefined
  const fim: PlataformaJogo['fim'] = {}
  const bonus = obj(o.bonus) ?? {}
  for (const t of TIPOS_BUFF) {
    const n = Number(bonus[t])
    if (typeof bonus[t] === 'number' && Number.isFinite(n) && n > 0) fim[t] = n
  }
  const min = Number(o.minutos)
  const parceiros: Parceiro[] = []
  for (const x of Array.isArray(o.oficiais) ? o.oficiais : []) {
    const p = obj(x)
    const canal = typeof p?.[campoCanal] === 'string' ? (p[campoCanal] as string).trim().toLowerCase() : ''
    if (!p || !RE_CANAL.test(canal)) continue
    const esp = Number(p.espectadores)
    parceiros.push({
      canal,
      nome: (typeof p.nome === 'string' && p.nome.trim() ? p.nome.trim() : canal).slice(0, 60),
      aoVivo: p.aoVivo === true,
      espectadores: Number.isFinite(esp) && esp > 0 ? Math.round(esp) : 0,
      ativo: p.ativo === true
    })
    if (parceiros.length >= MAX_PARCEIROS) break
  }
  const r: PlataformaJogo = { fim, minutos: Number.isFinite(min) && min >= 1 && min <= 24 * 60 ? min : MINUTOS_PADRAO, parceiros }
  if (typeof o.vinculado === 'boolean') r.vinculado = o.vinculado
  return r
}

/** Saneia o que o preload do jogo mandou ({twitch, kick} já recortados de `eu`). */
export function sanearPlataformas(v: unknown, agora: number): DadosPlataformas | undefined {
  const o = obj(v)
  if (!o) return undefined
  const twitch = plataforma(o.twitch, 'login')
  const kick = plataforma(o.kick, 'slug')
  if (!twitch && !kick) return undefined
  const r: DadosPlataformas = { lidoEm: agora }
  if (twitch) r.twitch = twitch
  if (kick) r.kick = kick
  const evento = eventoXpDoJogo(o.evento, agora)
  if (evento) r.evento = evento
  return r
}

/** Das contas de jogo que usam uma conta de stream, a leitura mais recente de quem não está desvinculado. */
export function plataformaDaConta(leituras: DadosPlataformas[], p: Plataforma): { dados: PlataformaJogo; lidoEm: number } | undefined {
  let melhor: { dados: PlataformaJogo; lidoEm: number } | undefined
  for (const l of leituras) {
    const x = l[p]
    if (!x || x.vinculado === false) continue
    if (!melhor || l.lidoEm > melhor.lidoEm) melhor = { dados: x, lidoEm: l.lidoEm }
  }
  return melhor
}

export function buffsDaConta(leituras: DadosPlataformas[], p: Plataforma): BuffsConta | undefined {
  const m = plataformaDaConta(leituras, p)
  return m && { fim: m.dados.fim, minutos: m.dados.minutos, lidoEm: m.lidoEm }
}

/** "2 h 05 min", "40 min" ou "—" (sem buff). */
export function textoDuracao(ms: number): string {
  const min = Math.floor(ms / 60_000)
  if (min <= 0) return '—'
  const h = Math.floor(min / 60)
  return h > 0 ? `${h} h ${String(min % 60).padStart(2, '0')} min` : `${min} min`
}

/**
 * Quanto falta do buff, contando as trocas feitas depois da leitura (cada uma soma `minutos`: o jogo ainda não
 * refletiu). Sem leitura, ou leitura velha, é desconhecido (undefined).
 */
export function restanteMs(b: BuffsConta | undefined, tipo: TipoBuff, agora: number, trocas: number[]): number | undefined {
  if (!b || agora - b.lidoEm > VALIDADE_BUFF_MS) return undefined
  const base = Math.max(0, (b.fim[tipo] ?? 0) - agora)
  return base + trocas.filter((ts) => ts > b.lidoEm).length * b.minutos * 60_000
}

/** Sugere o buff pelo nome da recompensa no canal (o jogo não conhece os nomes; a pessoa pode trocar). */
export function buffDoTitulo(titulo: string): TipoBuff | undefined {
  const t = titulo.toLowerCase()
  if (/shiny|brilhante/.test(t)) return 'shiny'
  if (/captur|catch/.test(t)) return 'captura'
  if (/\bx\s?p\b|\bexp\b|experi/.test(t)) return 'xp'
  return undefined
}

/** Parceiros com as recompensas do jogo ativas que ainda não estão nos canais da conta. */
export function parceirosNovos(parceiros: Parceiro[], canais: CanalFarm[]): Parceiro[] {
  const tem = new Set(canais.map((c) => c.slug.toLowerCase()))
  return parceiros.filter((p) => p.ativo && !tem.has(p.canal))
}

/** Parceiros da leitura mais recente da plataforma que trouxe algum (a lista é a mesma para todo jogador). */
export function parceirosMaisRecentes(leituras: DadosPlataformas[], p: Plataforma): Parceiro[] {
  let melhor: { lidoEm: number; lista: Parceiro[] } | undefined
  for (const l of leituras) {
    const x = l[p]
    if (x?.parceiros.length && (!melhor || l.lidoEm > melhor.lidoEm)) melhor = { lidoEm: l.lidoEm, lista: x.parceiros }
  }
  return melhor?.lista ?? []
}

/**
 * "Atualizar com os parceiros": os parceiros com recompensas ativas que faltam entram no fim (ligados), o canal que
 * já estava e é parceiro ganha a marca (posição e ligado/desligado ficam), e os marcados que saíram da lista ou
 * desligaram as recompensas saem. Os canais da pessoa não são tocados. Sem leitura de parceiros (lista vazia) não
 * mexe em nada; sem mudança devolve a mesma lista (quem chama não regrava).
 */
export function sincronizarParceiros(canais: CanalFarm[], parceiros: Parceiro[]): CanalFarm[] {
  if (!parceiros.length) return canais
  const ativos = new Set(parceiros.filter((p) => p.ativo).map((p) => p.canal))
  let mudou = false
  const nova: CanalFarm[] = []
  for (const c of canais) {
    const eh = ativos.has(c.slug.toLowerCase())
    if (eh && !c.parceiro) { nova.push({ ...c, parceiro: true }); mudou = true }
    else if (!eh && c.parceiro) mudou = true
    else nova.push(c)
  }
  const tem = new Set(nova.map((c) => c.slug.toLowerCase()))
  for (const p of parceiros) {
    if (!p.ativo || tem.has(p.canal)) continue
    tem.add(p.canal)
    nova.push({ slug: p.canal, ativo: true, parceiro: true })
    mudou = true
  }
  return mudou ? nova : canais
}
