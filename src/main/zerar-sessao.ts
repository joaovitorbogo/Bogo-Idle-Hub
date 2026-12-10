// Zera a sessão de hunt das contas pelos botões do jogo (ver shared/zerar-sessao.ts) e limpa o que o Hub guarda.
import type { EventoHub, Game, Profile } from '../shared/types'
import { scriptZerarSessao, type ResultadoZerar } from '../shared/zerar-sessao'

export interface DepsZerar {
  perfis: () => Pick<Profile, 'id' | 'gameId' | 'ligado'>[]
  catalogo: Pick<Game, 'id' | 'sessao'>[]
  estados: () => Record<string, string>
  /** Roda o script na página da conta; undefined = sem página aberta. */
  executar: (perfilId: string) => ((script: string) => Promise<unknown>) | undefined
  zerarEstatisticas: (perfilId: string) => void
  registrar: (e: Omit<EventoHub, 'ts'>) => void
}

/** Limite da chamada ao jogo: a conta pode recarregar no meio e a promessa nunca resolver. */
const TEMPO_LIMITE_MS = 5000
const ONLINE = new Set(['conectada', 'voltou_sozinha'])
const RESULTADOS = new Set<ResultadoZerar>(['ok', 'espera', 'sem_botao', 'pulada'])

/** `perfilIds` ausente = todas as contas ligadas de jogo com reset. Ids inválidos são ignorados. */
export async function zerarSessoes(d: DepsZerar, perfilIds?: string[]): Promise<Record<string, ResultadoZerar>> {
  const estados = d.estados()
  const alvos = d.perfis().filter((p) => p.ligado && (!perfilIds || perfilIds.includes(p.id)))
  const out: Record<string, ResultadoZerar> = {}
  await Promise.all(alvos.map(async (p) => {
    const reset = d.catalogo.find((g) => g.id === p.gameId)?.sessao?.reset
    if (!reset) return
    const executar = d.executar(p.id)
    if (!ONLINE.has(estados[p.id] ?? '') || !executar) { out[p.id] = 'pulada'; return }
    let r: ResultadoZerar = 'pulada'
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      // A conta pode recarregar no meio da chamada e a promessa nunca resolver: limite de tempo.
      const v = await Promise.race([
        executar(scriptZerarSessao(reset)),
        new Promise<undefined>((res) => { timer = setTimeout(() => res(undefined), TEMPO_LIMITE_MS) })
      ])
      if (RESULTADOS.has(v as ResultadoZerar)) r = v as ResultadoZerar
    } catch { /* página recarregando ou fechada */ } finally { clearTimeout(timer) }
    out[p.id] = r
    if (r === 'ok') d.zerarEstatisticas(p.id)
  }))
  const ok = Object.values(out).filter((r) => r === 'ok').length
  if (ok) d.registrar({ tipo: 'info', texto: `Sessão de hunt zerada (${ok} ${ok === 1 ? 'conta' : 'contas'})` })
  return out
}
