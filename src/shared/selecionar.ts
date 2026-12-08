export interface CandidatoCanal { slug: string; aoVivo: boolean; ativo: boolean; streakPendente: boolean }

export function selecionarCanais(canais: CandidatoCanal[], max: number): string[] {
  const vivos = canais.filter((c) => c.ativo && c.aoVivo)
  const escolhidos: string[] = []
  for (const c of vivos) if (c.streakPendente && escolhidos.length < max) escolhidos.push(c.slug)
  for (const c of vivos) if (!escolhidos.includes(c.slug) && escolhidos.length < max) escolhidos.push(c.slug)
  return escolhidos
}
