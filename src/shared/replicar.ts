// "Replicar para todas as outras contas" (editor da conta): leva a configuração desta conta para as outras,
// sem trocar a Twitch/Kick vinculada de cada uma.
// - Para a conta de stream vinculada de cada outra conta: a lista de canais e as regras de resgate (cópia,
//   ids novos). O login (usuário, token, partition) fica como está.
// - Só para as contas do MESMO jogo: módulos ligados/desligados, extensões e abas extras (a config do Auto Hunt,
//   que vive no storage dos módulos, o editor copia à parte com `perfisMesmoJogo`).
import type { Plataforma, Profile, StreamAccount } from './types'

export interface PlanoReplicacao {
  perfis: Profile[]
  contas: StreamAccount[]
  /** Contas sem conta da plataforma vinculada (nada a copiar para elas nessa plataforma). */
  semConta: { perfilId: string; plataforma: Plataforma }[]
  perfisMesmoJogo: string[]
}

export function planoReplicacao(d: { perfis: Profile[]; contas: StreamAccount[] }, origem: Profile, novoId: () => string): PlanoReplicacao {
  const outros = d.perfis.filter((p) => p.id !== origem.id)
  const mesmoJogo = outros.filter((p) => p.gameId === origem.gameId)
  const perfis = mesmoJogo.map((p) => ({
    ...p,
    modulos: origem.modulos ? { ...origem.modulos } : undefined,
    extensoes: [...origem.extensoes],
    abasExtras: origem.abasExtras.map((a) => ({ ...a }))
  }))
  const contas: StreamAccount[] = []
  const semConta: PlanoReplicacao['semConta'] = []
  for (const plataforma of ['twitch', 'kick'] as const) {
    const campo = plataforma === 'twitch' ? 'twitchId' : 'kickId'
    const fonte = d.contas.find((c) => c.id === origem[campo])
    if (!fonte) continue
    for (const p of outros) {
      const alvo = d.contas.find((c) => c.id === p[campo])
      if (!alvo) { semConta.push({ perfilId: p.id, plataforma }); continue }
      if (alvo.id === fonte.id || contas.some((c) => c.id === alvo.id)) continue
      contas.push({
        ...alvo,
        canais: fonte.canais.map((c) => ({ ...c })),
        regras: fonte.regras.map((r) => ({ ...r, id: novoId() }))
      })
    }
  }
  semConta.sort((a, b) => a.plataforma.localeCompare(b.plataforma) || a.perfilId.localeCompare(b.perfilId))
  return { perfis, contas, semConta, perfisMesmoJogo: mesmoJogo.map((p) => p.id) }
}
