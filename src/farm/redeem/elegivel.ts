// Decide se uma regra de troca pode trocar agora (§6.3: relê o estado da recompensa antes de cada troca).
import type { Recompensa, RegraTroca } from '../../shared/types'

/** Na ordem em que os checks são feitos: o primeiro que falha é o motivo. */
export type Motivo =
  | 'regra_inativa' | 'sem_vinculo' | 'nao_encontrada' | 'desativada' | 'pausada' | 'sem_estoque'
  | 'cooldown' | 'limite_stream' | 'limite_usuario' | 'limite_dia' | 'saldo' | 'pede_texto'

export type Avaliacao = { ok: true } | { ok: false; motivo: Motivo }

/** Texto curto (pt-BR) de cada motivo, para os eventos e o diagnóstico. */
export const TEXTO_MOTIVO: Record<Motivo, string> = {
  regra_inativa: 'regra desligada',
  sem_vinculo: 'vínculo com o jogo não confirmado',
  nao_encontrada: 'recompensa não encontrada no canal',
  desativada: 'recompensa desativada pelo canal',
  pausada: 'recompensa pausada pelo canal',
  sem_estoque: 'recompensa sem estoque',
  cooldown: 'recompensa em cooldown',
  limite_stream: 'limite por stream atingido',
  limite_usuario: 'limite por usuário atingido',
  limite_dia: 'limite por dia da regra atingido',
  saldo: 'saldo insuficiente',
  pede_texto: 'recompensa pede texto (não suportado)'
}

export function avaliar(d: { regra: RegraTroca; recompensa?: Recompensa; saldo: number; trocasHoje: number; podeTrocar: boolean; agora: number }): Avaliacao {
  const nao = (motivo: Motivo): Avaliacao => ({ ok: false, motivo })
  const { regra, recompensa: r } = d
  if (!regra.ativa) return nao('regra_inativa')
  if (!d.podeTrocar) return nao('sem_vinculo')
  if (!r) return nao('nao_encontrada')
  if (!r.ativa) return nao('desativada')
  if (r.pausada) return nao('pausada')
  if (!r.emEstoque) return nao('sem_estoque')
  if (r.cooldownAte !== undefined && r.cooldownAte > d.agora) return nao('cooldown')
  if (r.maxPorStream !== undefined && (r.resgatadasNoStream ?? 0) >= r.maxPorStream) return nao('limite_stream')
  if (r.maxPorUsuarioPorStream !== undefined && (r.resgatadasPorMimNoStream ?? 0) >= r.maxPorUsuarioPorStream) return nao('limite_usuario')
  if (regra.maxPorDia !== undefined && regra.maxPorDia !== null && d.trocasHoje >= regra.maxPorDia) return nao('limite_dia')
  const precisa = r.custo + (regra.modo === 'manter_reserva' ? regra.reserva ?? 0 : 0)
  if (!(d.saldo >= precisa)) return nao('saldo')
  if (r.pedeTexto) return nao('pede_texto')
  return { ok: true }
}
