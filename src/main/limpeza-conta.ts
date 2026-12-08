// Limpeza de uma conta de streaming removida (lógica pura: quem chama injeta as ações do Electron).
// Remover a conta apaga TUDO dela: segredos do cofre, sessão da partition, login em andamento e janelas abertas.
import type { StreamAccount } from '../shared/types'

export interface AlvosLimpeza {
  apagarSegredo(chave: string): void
  fecharAtivacao(contaId: string): void
  cancelarLogin(contaId: string): void
  cancelarAprender(contaId: string): void
  fecharPaginaTwitch(contaId: string): void
  descartarKick(c: StreamAccount): void
  /** Apaga cookies e storage da partition da conta. */
  limparSessao(partition: string): void
  esquecerEstado(contaId: string): void
}

/** Chaves do cofre que pertencem a uma conta. */
export const chavesDaConta = (c: Pick<StreamAccount, 'id'>): string[] => [`twitch:${c.id}`, `kick:${c.id}`, `molde:${c.id}`]

export function limparConta(c: StreamAccount, d: AlvosLimpeza): void {
  // Cada etapa é independente: uma que falha não pode deixar segredo para trás.
  const passo = (f: () => void) => { try { f() } catch { /* segue com o resto */ } }
  for (const chave of chavesDaConta(c)) passo(() => d.apagarSegredo(chave))
  passo(() => d.cancelarAprender(c.id))
  passo(() => d.cancelarLogin(c.id))
  passo(() => d.fecharAtivacao(c.id))
  passo(() => d.fecharPaginaTwitch(c.id))
  if (c.plataforma === 'kick') passo(() => d.descartarKick(c)) // a Kick também limpa a própria partition
  else if (c.partition.startsWith('persist:twitch-')) passo(() => d.limparSessao(c.partition))
  passo(() => d.esquecerEstado(c.id))
}
