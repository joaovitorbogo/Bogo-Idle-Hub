import type { RegraTroca, Recompensa } from './types'
// Lista de recompensas do canal ("Buscar recompensas"): do mais barato para o mais caro, para achar rápido.
export function porCustoCrescente<T extends { titulo: string; custo: number }>(lista: T[]): T[] {
  return [...lista].sort((a, b) => a.custo - b.custo || a.titulo.localeCompare(b.titulo, undefined, { sensitivity: 'base' }))
}

/** Canal de regra que vale para todos os canais da conta de stream. */
export const CANAL_TODOS = '*'

const tituloNorm = (s: string) => s.toLowerCase().trim().replace(/\s+/g, ' ')

/** A recompensa da regra na lista do canal: pelo id (canal fixo) ou pelo título (todos os canais). */
export function casarRecompensa(lista: Recompensa[], regra: Pick<RegraTroca, 'canal' | 'rewardId' | 'rewardTitulo'>): Recompensa | undefined {
  if (regra.canal !== CANAL_TODOS) return lista.find((x) => x.id === regra.rewardId)
  const alvo = tituloNorm(regra.rewardTitulo)
  return lista.find((x) => tituloNorm(x.titulo) === alvo)
}
