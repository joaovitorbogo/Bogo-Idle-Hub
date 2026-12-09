// Treinador de XP do PokeIdle (modulos/pokeidle-hub/treinador/treinador.js): config por conta no storage dos módulos e
// o estado que a página publica para o editor. O script repete a validação de normalizarTreinador (não importa TS).

export const CHAVE_TREINADOR = 'hub_treinador'
/** `EstadoTreinador` publicado pela página, com freio de 5 s. */
export const CHAVE_TREINADOR_ESTADO = 'hub_treinador_estado'

export type OrdemTreinador = 'nivel' | 'nota' | 'qualidade' | 'potencia' | 'iv' | 'recentes'
export const ORDENS_TREINADOR: readonly OrdemTreinador[] = ['nivel', 'nota', 'qualidade', 'potencia', 'iv', 'recentes']

/** De onde a rotação da equipe puxa os pokémons (quem sai volta para onde estava: Coleção ★ ou Depot). */
export type OrigemEquipe = 'ambos' | 'depot' | 'colecao'

export interface TreinadorCfg {
  /** Nível até onde cada pokémon da fila sobe (1..200; o teto real do jogo vale). */
  nivelAlvo: number
  /** Critério da fila; empate pelo id do pokémon. `recentes` = id (ordem de captura). */
  ordem: OrdemTreinador
  direcao: 'asc' | 'desc'
  /** 0 = sem filtro; com filtro, nota desconhecida não passa. */
  notaMin: number
  shiny: 'todos' | 'so' | 'sem'
  /** Nunca o Depot: o jogo só aceita Equipe ou Coleção ★ nos postos. */
  local: 'ambos' | 'equipe' | 'colecao'
  /** Postos das casas e Exp. Share (a opção original do Treinador). */
  postosXp: boolean
  /** Rotação da equipe: troca as últimas vagas da equipe no Centro Pokémon. */
  equipe: boolean
  /** Quantas vagas de treino (1..4), contadas a partir da última da equipe; quem luta nunca sai. */
  equipeVagas: number
  equipeOrigem: OrigemEquipe
  /** Intervalo mínimo entre idas ao Centro, em minutos (5..240). */
  equipeIntervaloMin: number
}

export const TREINADOR_PADRAO: TreinadorCfg = {
  nivelAlvo: 100, ordem: 'nivel', direcao: 'asc', notaMin: 0, shiny: 'todos', local: 'ambos',
  postosXp: true, equipe: false, equipeVagas: 2, equipeOrigem: 'ambos', equipeIntervaloMin: 15
}

export function normalizarTreinador(v: unknown): TreinadorCfg {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const n = Math.round(Number(o.nivelAlvo))
  const nota = Number(o.notaMin)
  const vagas = Math.round(Number(o.equipeVagas))
  const intervalo = Math.round(Number(o.equipeIntervaloMin))
  return {
    nivelAlvo: Number.isFinite(n) && n >= 1 ? Math.min(200, n) : TREINADOR_PADRAO.nivelAlvo,
    ordem: ORDENS_TREINADOR.includes(o.ordem as OrdemTreinador) ? (o.ordem as OrdemTreinador) : 'nivel',
    direcao: o.direcao === 'desc' ? 'desc' : 'asc',
    notaMin: Number.isFinite(nota) && nota > 0 ? Math.min(10, Math.round(nota * 10) / 10) : 0,
    shiny: o.shiny === 'so' || o.shiny === 'sem' ? o.shiny : 'todos',
    local: o.local === 'equipe' || o.local === 'colecao' ? o.local : 'ambos',
    postosXp: o.postosXp !== false,
    equipe: o.equipe === true,
    equipeVagas: Number.isFinite(vagas) && vagas > 0 ? Math.min(4, vagas) : TREINADOR_PADRAO.equipeVagas,
    equipeOrigem: o.equipeOrigem === 'depot' || o.equipeOrigem === 'colecao' ? o.equipeOrigem : 'ambos',
    equipeIntervaloMin: Number.isFinite(intervalo) && intervalo > 0 ? Math.min(240, Math.max(5, intervalo)) : TREINADOR_PADRAO.equipeIntervaloMin
  }
}

export interface EstadoTreinador {
  /** Quando a página publicou. */
  em: number
  /** Postos das casas em uso ocupados / total. */
  postos: number
  postosTotal: number
  /** Exp. Share equipados / total (equipados + mochila). */
  xpShare: number
  xpShareTotal: number
  /** Quantos da fila ainda estão abaixo do nível alvo. */
  fila: number
  /** A última ação ou aviso. */
  msg: string
  /** O próximo passo ('' = nada a fazer) e quando ele pode sair (0 = já). */
  proximo: string
  proximoEm: number
  /** Rotação da equipe: vagas de treino com alguém abaixo do nível alvo / vagas de treino (0 = rotação desligada). */
  equipe: number
  equipeTotal: number
  /** Quando a próxima ida ao Centro pode sair (0 = nenhuma prevista). */
  proximaIdaEm: number
}

const contagem = (v: unknown) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0 }
const texto = (v: unknown) => (typeof v === 'string' ? v.slice(0, 200) : '')

export function estadoTreinadorDe(v: unknown): EstadoTreinador | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (typeof o.em !== 'number' || !Number.isFinite(o.em)) return null
  return {
    em: o.em,
    postos: contagem(o.postos), postosTotal: contagem(o.postosTotal),
    xpShare: contagem(o.xpShare), xpShareTotal: contagem(o.xpShareTotal),
    fila: contagem(o.fila),
    msg: texto(o.msg), proximo: texto(o.proximo),
    proximoEm: contagem(o.proximoEm),
    equipe: contagem(o.equipe), equipeTotal: contagem(o.equipeTotal),
    proximaIdaEm: contagem(o.proximaIdaEm)
  }
}
