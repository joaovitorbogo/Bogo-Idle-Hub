// Abas por jogo no topo do painel do Hub.
import type { Profile } from './types'

export interface AbaJogo { gameId: string; nome: string; total: number }

/** Uma aba por jogo que tem conta, na ordem em que o jogo aparece primeiro na lista de contas. */
export function abasDeJogo(perfis: Pick<Profile, 'gameId'>[], nomeDe: (gameId: string) => string): AbaJogo[] {
  const abas: AbaJogo[] = []
  for (const p of perfis) {
    const a = abas.find((x) => x.gameId === p.gameId)
    if (a) a.total++
    else abas.push({ gameId: p.gameId, nome: nomeDe(p.gameId), total: 1 })
  }
  return abas
}

/** A aba escolhida só vale se ainda existe (o jogo pode ter ficado sem contas); senão, todas. */
export function abaValida(aba: string | undefined, abas: AbaJogo[]): string | undefined {
  return aba && abas.some((a) => a.gameId === aba) ? aba : undefined
}

export function perfisDaAba<T extends Pick<Profile, 'gameId'>>(perfis: T[], aba: string | undefined): T[] {
  return aba ? perfis.filter((p) => p.gameId === aba) : perfis
}
