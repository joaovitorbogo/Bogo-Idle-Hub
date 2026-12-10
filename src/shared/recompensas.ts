import type { RegraTroca, Recompensa } from './types'
import { buffDoTitulo } from './buffs'
// Lista de recompensas do canal ("Buscar recompensas"): do mais barato para o mais caro, para achar rápido.
export function porCustoCrescente<T extends { titulo: string; custo: number }>(lista: T[]): T[] {
  return [...lista].sort((a, b) => a.custo - b.custo || a.titulo.localeCompare(b.titulo, undefined, { sensitivity: 'base' }))
}

/** Canal de regra que vale para todos os canais da conta de stream. */
export const CANAL_TODOS = '*'

const tituloNorm = (s: string) => s.toLowerCase().trim().replace(/\s+/g, ' ')

/** Dá para trocar agora, olhando só a recompensa (o saldo e as regras ficam para o `avaliar`). */
function trocavel(r: Recompensa, agora?: number): boolean {
  if (!r.ativa || r.pausada || !r.emEstoque || r.pedeTexto) return false
  if (agora !== undefined && r.cooldownAte !== undefined && r.cooldownAte > agora) return false
  if (r.maxPorStream !== undefined && (r.resgatadasNoStream ?? 0) >= r.maxPorStream) return false
  if (r.maxPorUsuarioPorStream !== undefined && (r.resgatadasPorMimNoStream ?? 0) >= r.maxPorUsuarioPorStream) return false
  return true
}

/**
 * A recompensa da regra na lista do canal: pelo id (canal fixo) ou pelo título (todos os canais).
 * Regra com buff (PokeIdle) é "inteligente": vale só recompensa daquele tipo (pelo nome: XP, captura, shiny).
 * A escolhida (id/título) vem primeiro se não for de outro tipo; senão, ou se ela não existe no canal, a mais barata do tipo
 * que dá para trocar agora. Nenhuma trocável: a primeira do tipo, para o motivo (pausada, cooldown…) aparecer.
 */
export function casarRecompensa(
  lista: Recompensa[], regra: Pick<RegraTroca, 'canal' | 'rewardId' | 'rewardTitulo' | 'buff'>, agora?: number
): Recompensa | undefined {
  const escolhida = regra.canal !== CANAL_TODOS
    ? lista.find((x) => x.id === regra.rewardId)
    : lista.find((x) => tituloNorm(x.titulo) === tituloNorm(regra.rewardTitulo))
  if (!regra.buff) return escolhida
  const doTipo = (r: Recompensa) => buffDoTitulo(r.titulo) === regra.buff
  // A escolhida com nome que o Hub não reconhece continua valendo (a pessoa disse o tipo); só um nome claramente
  // de OUTRO tipo (ex.: "Shiny Boost" numa regra de XP) é trocado pela recompensa certa.
  const tipoEscolhida = escolhida && buffDoTitulo(escolhida.titulo)
  const valeEscolhida = !!escolhida && (tipoEscolhida === undefined || tipoEscolhida === regra.buff)
  if (valeEscolhida && trocavel(escolhida!, agora)) return escolhida
  const candidatas = porCustoCrescente(lista.filter(doTipo))
  return candidatas.find((r) => trocavel(r, agora)) ?? (valeEscolhida ? escolhida : candidatas[0])
}
