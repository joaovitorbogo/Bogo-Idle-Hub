// Botão "Passar para o jogo": leva as automações do Hub de uma conta para a janela "Automações" do PokeIdle. Lê a config
// do Hub, pede o retrato da conta à página, converte (shared/para-o-jogo.ts), manda e, se pedido, desliga no Hub só o que
// o jogo confirmou. O script da página entra nela apenas nesta hora (modulos/pokeidle-hub/para-o-jogo/para-o-jogo.js).
import type { FlagsModulos, ModuloPokeIdle } from '../../shared/modulos'
import {
  CHAVE_PARA_O_JOGO, MOTIVOS_PARA_O_JOGO, SITUACOES_PARA_O_JOGO, configHubDe, desligarNoHub, fotoDe, planejarParaOJogo, precisaDe,
  type ComandoId, type GrupoParaOJogo, type MotivoParaOJogo, type PedidoParaOJogo, type RelatorioParaOJogo, type ResultadoGrupo, type SituacaoParaOJogo
} from '../../shared/para-o-jogo'
import type { EventoHub } from '../../shared/types'

export interface DepsParaOJogo {
  /** O código do para-o-jogo.js. */
  codigo: () => string
  flags: (perfilId: string) => FlagsModulos
  estados: () => Record<string, string>
  /** Roda o script na página da conta; undefined = sem página aberta. */
  executar: (perfilId: string) => ((script: string) => Promise<unknown>) | undefined
  /** Storage dos módulos da conta. */
  ler: (perfilId: string) => Record<string, unknown>
  gravar: (perfilId: string, itens: Record<string, unknown>) => void
  /** Liga/desliga módulos no perfil (o resto dos módulos fica como está). */
  salvarModulos: (perfilId: string, modulos: Partial<Record<ModuloPokeIdle, boolean>>) => void
  registrar: (e: Omit<EventoHub, 'ts'>) => void
  agora?: () => number
}

/** Limites da página: ela pode recarregar no meio e a promessa nunca resolver. No envio, até 6 comandos de ~10 s. */
const LIMITE_LER_MS = 30_000
const LIMITE_ENVIAR_MS = 90_000
const ONLINE = new Set(['conectada', 'voltou_sozinha'])
const NOMES: Record<GrupoParaOJogo, string> = { compras: 'Repor itens', treino: 'Treino de XP', chocadeira: 'Chocadeira', captura: 'Pokebola', radar: 'Radar do RMT' }
const TEXTO_MOTIVO: Record<MotivoParaOJogo, string> = {
  invalido: 'o jogo não aceita mais este formato', recusado: 'o jogo recusou', sem_vip: 'precisa de VIP', sem_resposta: 'o jogo não respondeu',
  sem_conexao: 'a conta caiu', humano: 'o jogo pediu a verificação de humano', jogo_mudou: 'o jogo mudou'
}

interface ResultadoComando { ok: boolean; motivo: MotivoParaOJogo; detalhe: string }
const SEM_RESPOSTA: ResultadoComando = { ok: false, motivo: 'sem_resposta', detalhe: '' }

/** O que a página devolveu do envio, por comando; o que faltar ou vier torto conta como sem resposta. */
function resultadosDe(v: unknown): Map<unknown, ResultadoComando> {
  const out = new Map<unknown, ResultadoComando>()
  for (const x of Array.isArray(v) ? v : []) {
    if (!x || typeof x !== 'object') continue
    const { id, ok, motivo, detalhe } = x as Record<string, unknown>
    out.set(id, {
      ok: ok === true,
      motivo: MOTIVOS_PARA_O_JOGO.find((m) => m === motivo) ?? 'sem_resposta',
      detalhe: typeof detalhe === 'string' && /^[\w.]{1,60}$/.test(detalhe) ? detalhe : ''
    })
  }
  return out
}

export function criarParaOJogo(d: DepsParaOJogo): (p: PedidoParaOJogo) => Promise<RelatorioParaOJogo> {
  const emCurso = new Set<string>()
  const semPlano = (situacao: SituacaoParaOJogo): RelatorioParaOJogo => ({ situacao, vip: false, planos: [], resultados: [] })

  /** Chama uma função do script na página; undefined = não respondeu a tempo. */
  async function chamar(executar: (s: string) => Promise<unknown>, funcao: 'ler' | 'enviar', arg: unknown, limite: number): Promise<unknown> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const script = `${d.codigo()}\n;globalThis.__pokeidleHunt?.paraOJogo ? globalThis.__pokeidleHunt.paraOJogo.${funcao}(${JSON.stringify(arg)}) : { situacao: 'sem_modulos' }`
    try {
      return await Promise.race([executar(script), new Promise<undefined>((res) => { timer = setTimeout(() => res(undefined), limite) })])
    } catch { return undefined /* página recarregando ou fechada */ } finally { clearTimeout(timer) }
  }

  async function passar(p: PedidoParaOJogo): Promise<RelatorioParaOJogo> {
    const id = p.perfilId
    const executar = d.executar(id)
    if (!executar || !ONLINE.has(d.estados()[id] ?? '')) return semPlano('desconectada')
    const config = configHubDe(d.flags(id), d.ler(id))
    const resposta = await chamar(executar, 'ler', precisaDe(config), LIMITE_LER_MS)
    const situacao = SITUACOES_PARA_O_JOGO.find((s) => s === (resposta as { situacao?: unknown } | null | undefined)?.situacao) ?? 'sem_resposta'
    if (situacao !== 'ok') return semPlano(situacao)
    const foto = fotoDe(resposta)
    if (!foto) return semPlano('sem_resposta')
    const planos = planejarParaOJogo(config, foto, { tetoDia: p.tetoDia })
    const relatorio: RelatorioParaOJogo = { situacao: 'ok', vip: foto.vip, planos, resultados: [] }
    if (!p.enviar) return relatorio

    const escolhidos = planos.filter((x) => p.grupos.includes(x.grupo) && (x.situacao === 'vai' || x.situacao === 'igual'))
    const comandos = escolhidos.flatMap((x) => x.comandos)
    const feitos = comandos.length ? resultadosDe(await chamar(executar, 'enviar', comandos, LIMITE_ENVIAR_MS)) : new Map<ComandoId, ResultadoComando>()
    const falhas = new Map(escolhidos.flatMap((x) => {
      const falha = x.comandos.map((c) => feitos.get(c.id) ?? SEM_RESPOSTA).find((r) => !r.ok)
      return falha ? [[x.grupo, falha] as const] : []
    }))
    const passaram = escolhidos.map((x) => x.grupo).filter((g) => !falhas.has(g))
    const desligados = passaram.length ? concluir(id, p, planos, passaram) : []
    relatorio.resultados = escolhidos.map(({ grupo }): ResultadoGrupo => {
      const falha = falhas.get(grupo)
      return falha ? { grupo, ok: false, motivo: falha.motivo, desligou: false } : { grupo, ok: true, desligou: desligados.includes(grupo) }
    })
    registrar(id, passaram, desligados, falhas)
    return relatorio
  }

  /** Marca o que passou e desliga no Hub; a config é relida, porque o envio leva segundos e o jogador pode ter mexido nela. */
  function concluir(id: string, p: PedidoParaOJogo, planos: RelatorioParaOJogo['planos'], passaram: GrupoParaOJogo[]): GrupoParaOJogo[] {
    const config = configHubDe(d.flags(id), d.ler(id))
    const agora = (d.agora ?? Date.now)()
    d.gravar(id, { [CHAVE_PARA_O_JOGO]: { ...config.passou, ...Object.fromEntries(passaram.map((g) => [g, agora])) } })
    if (!p.desligar) return []
    const { modulos, storage, grupos } = desligarNoHub(config, planos, passaram)
    if (Object.keys(storage).length) d.gravar(id, storage)
    if (Object.keys(modulos).length) d.salvarModulos(id, modulos)
    return grupos
  }

  function registrar(perfilId: string, passaram: GrupoParaOJogo[], desligados: GrupoParaOJogo[], falhas: Map<GrupoParaOJogo, ResultadoComando>): void {
    const nomes = (l: GrupoParaOJogo[]) => l.map((g) => NOMES[g]).join(', ')
    if (passaram.length) {
      d.registrar({ tipo: 'info', perfilId, texto: `Passado para as Automações do jogo: ${nomes(passaram)}${desligados.length ? ` (desligado no Hub: ${nomes(desligados)})` : ''}` })
    }
    if (falhas.size) {
      const quais = [...falhas].map(([g, f]) => `${NOMES[g]} (${TEXTO_MOTIVO[f.motivo]}${f.detalhe ? `: ${f.detalhe}` : ''})`)
      d.registrar({ tipo: 'erro', perfilId, texto: `Não passou para as Automações do jogo: ${quais.join(', ')}` })
    }
  }

  return async (p) => {
    if (emCurso.has(p.perfilId)) return semPlano('ocupada')
    emCurso.add(p.perfilId)
    try { return await passar(p) } finally { emCurso.delete(p.perfilId) }
  }
}
