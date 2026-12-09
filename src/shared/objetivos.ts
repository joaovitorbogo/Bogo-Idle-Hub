// Objetivos por jogo (painel ao lado das contas): tarefas diárias e semanais que o jogador marca e que voltam a
// ficar pendentes sozinhas no reset (hora do computador). Uma tarefa "auto" é marcada pelo próprio Hub
// (ex.: o voto no idlehub.io quando o voto automático dá certo).

export type TipoAuto = 'voto'
export interface Tarefa { id: string; texto: string; feitoEm?: number; auto?: TipoAuto }
export interface ObjetivosJogo { diarias: Tarefa[]; semanais: Tarefa[]; resetHora: number; resetDia: number }
export type Periodo = 'dia' | 'semana'

const MAX_TAREFAS = 40
const MAX_TEXTO = 120

/** Início do período em vigor: hoje (ou ontem) na hora do reset; na semana, o último `dia` (0 = domingo). */
export function ultimoReset(agora: number, periodo: Periodo, hora: number, dia: number): number {
  const d = new Date(agora)
  d.setHours(hora, 0, 0, 0)
  if (periodo === 'dia') {
    if (d.getTime() > agora) d.setDate(d.getDate() - 1)
    return d.getTime()
  }
  d.setDate(d.getDate() - ((d.getDay() - dia + 7) % 7))
  if (d.getTime() > agora) d.setDate(d.getDate() - 7)
  return d.getTime()
}

/** O próximo reset (setDate respeita o horário de verão). */
export function proximoReset(agora: number, periodo: Periodo, hora: number, dia: number): number {
  const d = new Date(ultimoReset(agora, periodo, hora, dia))
  d.setDate(d.getDate() + (periodo === 'dia' ? 1 : 7))
  return d.getTime()
}

export const feita = (t: Tarefa, desde: number): boolean => (t.feitoEm ?? 0) >= desde

export function objetivosPadrao(gameId: string): ObjetivosJogo {
  return {
    diarias: gameId === 'pokeidle' ? [{ id: 'voto', texto: 'Votar no idlehub.io', auto: 'voto' }] : [],
    semanais: [], resetHora: 0, resetDia: 1
  }
}

/** Marca como feitas agora as tarefas automáticas daquele tipo. */
export function marcarAuto(o: ObjetivosJogo, auto: TipoAuto, agora: number): ObjetivosJogo {
  const marcar = (l: Tarefa[]) => l.map((t) => (t.auto === auto ? { ...t, feitoEm: agora } : t))
  return { ...o, diarias: marcar(o.diarias), semanais: marcar(o.semanais) }
}

function tarefas(v: unknown): Tarefa[] {
  if (!Array.isArray(v)) return []
  const r: Tarefa[] = []
  for (const x of v) {
    if (!x || typeof x !== 'object') continue
    const o = x as Record<string, unknown>
    const id = typeof o.id === 'string' ? o.id.slice(0, 64) : ''
    const texto = typeof o.texto === 'string' ? o.texto.trim().slice(0, MAX_TEXTO) : ''
    if (!id || !texto) continue
    const t: Tarefa = { id, texto }
    if (typeof o.feitoEm === 'number' && Number.isFinite(o.feitoEm) && o.feitoEm > 0) t.feitoEm = o.feitoEm
    if (o.auto === 'voto') t.auto = 'voto'
    r.push(t)
    if (r.length >= MAX_TAREFAS) break
  }
  return r
}

/** Saneia o mapa jogo → objetivos que vem do painel. */
export function objetivosValidos(v: unknown): Record<string, ObjetivosJogo> {
  const r: Record<string, ObjetivosJogo> = {}
  if (!v || typeof v !== 'object' || Array.isArray(v)) return r
  for (const [gameId, o] of Object.entries(v as Record<string, unknown>)) {
    if (!gameId || gameId.length > 64 || !o || typeof o !== 'object' || Array.isArray(o)) continue
    const x = o as Record<string, unknown>
    const hora = Number(x.resetHora), dia = Number(x.resetDia)
    r[gameId] = {
      diarias: tarefas(x.diarias), semanais: tarefas(x.semanais),
      resetHora: Number.isInteger(hora) && hora >= 0 && hora <= 23 ? hora : 0,
      resetDia: Number.isInteger(dia) && dia >= 0 && dia <= 6 ? dia : 1
    }
  }
  return r
}
