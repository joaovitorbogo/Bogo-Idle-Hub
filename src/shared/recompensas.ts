// Lista de recompensas do canal ("Buscar recompensas"): do mais barato para o mais caro, para achar rápido.
export function porCustoCrescente<T extends { titulo: string; custo: number }>(lista: T[]): T[] {
  return [...lista].sort((a, b) => a.custo - b.custo || a.titulo.localeCompare(b.titulo, undefined, { sensitivity: 'base' }))
}
