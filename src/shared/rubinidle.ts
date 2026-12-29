// Automação do Rubinidle (modulos/rubinidle/auto.js): config por conta no storage dos módulos e o estado que a página
// publica para o editor. O script lê `hub_ri_auto` ao vivo (chrome.storage.onChanged).
// Ao contrário dos outros jogos, aqui as partes nascem LIGADAS: conta nova já joga sozinha, e o editor serve para desligar.
// Isso inclui o tier e o primeiro sorteio do status (Mystic Dust, pedido do usuário). A exceção é a parte `evoluir`: gasta a
// Lucky Stone e sorteia por cima de um status que já saiu, então só liga quando o usuário marca.

export const JOGO_RUBINIDLE = 'rubinidle'
/** Páginas que recebem o script: só o site do jogo. */
export const URL_RUBINIDLE = /^https:\/\/rubini\.live\//
export const CHAVE_RI_AUTO = 'hub_ri_auto'
/** `EstadoRi` publicado pela página, com freio de alguns segundos; fica só na memória do Hub (StoreModulos). */
export const CHAVE_RI_ESTADO = 'hub_ri_estado'

export type VocacaoRi = 'Knight' | 'Paladin' | 'Sorcerer' | 'Druid' | 'Monk'
/** Os três ramos da árvore de cada vocação, na ordem em que a automação gasta os pontos quando não consegue calcular a melhor. */
export const RAMOS_RI: Readonly<Record<VocacaoRi, readonly string[]>> = {
  Knight: ['lamina', 'muralha', 'furia'],
  Paladin: ['mira', 'saraivada', 'cacador'],
  Sorcerer: ['fogo', 'energia', 'gelo'],
  Druid: ['companheiro', 'cura', 'terra'],
  Monk: ['punhos', 'vento', 'espirito']
}
export const VOCACOES_RI = Object.keys(RAMOS_RI) as VocacaoRi[]
/** O grupo padrão (o jogo tem três espaços de herói): preenche os espaços vazios nesta ordem. */
export const TRIO_RI_PADRAO: readonly VocacaoRi[] = ['Knight', 'Sorcerer', 'Druid']

/** As raridades que a automação pode tirar da bolsa (dourado aparece como Legendary); as secretas nunca saem sozinhas. */
export const GRADES_RI = ['comum', 'incomum', 'raro', 'epico', 'dourado'] as const
export type GradeRi = (typeof GRADES_RI)[number]
/** O que fazer com o item que não serve para ninguém: auto = moedas, ou pó quando falta pó para a próxima melhoria ou a missão pede. */
export type SobraRi = 'auto' | 'vender' | 'desmanchar' | 'guardar'
export const SOBRAS_RI: readonly SobraRi[] = ['auto', 'vender', 'desmanchar', 'guardar']
export type FuriaRi = 'boss' | 'sempre' | 'desligada'
export const FURIAS_RI: readonly FuriaRi[] = ['boss', 'sempre', 'desligada']
/** Avisar quando cai um item desta grade para cima (dourado = Legendary; sanguine = as grades secretas). */
export type AvisoItemRi = 'desligado' | 'epico' | 'dourado' | 'sanguine'
export const AVISOS_ITEM_RI: readonly AvisoItemRi[] = ['desligado', 'epico', 'dourado', 'sanguine']

/**
 * Onde o grupo caça: mista (o padrão, a que mais fortalece o grupo) = farma na indicada, avança enquanto a fase da frente rende
 * pelo menos metade dela e, a cada queda, volta e tenta de novo mais forte; indicada = a "melhor fase para farmar" que o jogo
 * calcula, acompanhando quando ela muda; forte = sempre na fase mais alta (o "avançar sozinho" do jogo); livre = quem escolhe é
 * o usuário, no jogo.
 */
export type HuntRi = 'mista' | 'indicada' | 'forte' | 'livre'
export const HUNTS_RI: readonly HuntRi[] = ['mista', 'indicada', 'forte', 'livre']
/** Muda quando um padrão muda para contas que já existem: `normalizarRiAuto` converte a config sem ela (ou com uma menor). */
export const VERSAO_RI_CFG = 2

/** As partes que são só liga/desliga, todas ligadas por padrão. */
export const PARTES_RI = ['ligado', 'entrar', 'chao', 'abrir', 'equipar', 'tier', 'status', 'missoes', 'pontos', 'grupo', 'comprar', 'bencaos', 'bags',
  'bauBoss', 'bauLive', 'raid', 'avisoLive'] as const
export type ParteRi = (typeof PARTES_RI)[number]

/**
 * - ligado: a automação inteira; entrar: voltar pela Twitch quando a sessão do jogo cai
 * - chao: pegar o que aparece na faixa (baú perdido, brilho azul, altar, ladrão) e clicar no monstro raro
 * - abrir: bags e baús (também o do Campeão); equipar: vestir o melhor item e a melhor outfit
 * - tier: subir o tier dos vestidos e passá-lo para o item novo; status: o primeiro sorteio de cada status vazio (Mystic Dust)
 * - missoes: receber as missões e trocar a do dia que ia ficar aberta
 * - pontos: árvore dos heróis (gastar e refazer) e Legacy; grupo: comprar espaço de herói, preencher e arrumar a ordem
 * - comprar: outfits, addons, melhorias e linhas da bolsa; bencaos / bags: bênçãos e bags da loja (moedas)
 * - bauBoss: buscar o Baú do boss recarregado; bauLive / raid: Baú da live e Raid; avisoLive: Palavra, "Ainda está aí?" e live no ar
 */
export interface RiAutoCfg extends Record<ParteRi, boolean> {
  v: number
  /** Lucky Stone, sortear de novo os status fracos e Grand Sanguine. Desligado por padrão. */
  evoluir: boolean
  hunt: HuntRi
  /** O destino do que sobra na bolsa, por raridade. */
  sobra: Record<GradeRi, SobraRi>
  furia: FuriaRi
  avisoItem: AvisoItemRi
  /** Moedas que as compras nunca gastam. */
  reserva: number
  trio: VocacaoRi[]
  /** auto = a divisão dos pontos que mais fortalece o grupo, calculada; senão, o ramo em que a vocação gasta primeiro. */
  ramo: Record<VocacaoRi, string>
}

/**
 * chao = o que caiu na faixa; raros = cliques no monstro raro; abertos = vezes que abriu bags ou baús; tiers = os que subiram;
 * status = sorteios; live = Baús da live.
 */
export const FEITOS_RI = ['chao', 'raros', 'abertos', 'vendidos', 'desmanchados', 'tiers', 'status', 'missoes', 'raids', 'live'] as const
export type FeitoRi = (typeof FEITOS_RI)[number]

/** jogando = no servidor do jogo; login = na tela de entrar com a Twitch; espera = o servidor do jogo não respondeu. */
export type SituacaoRi = 'jogando' | 'login' | 'espera'
export interface EstadoRi {
  situacao?: SituacaoRi
  fase?: number
  faseMaxima?: number
  /** A "melhor fase para farmar" do jogo (ainda não há nenhuma antes de o grupo vencer a primeira). */
  indicada?: number
  /** Garra (a ajuda do jogo a quem travou num boss): o degrau de agora e o último; parada = há ponto sem gastar. */
  garra?: number
  garraDe?: number
  garraParada?: boolean
  power?: number
  level?: number
  moedas?: number
  po?: number
  live: boolean
  /** Quantas vezes a automação fez cada coisa desde que a página abriu. */
  feito: Partial<Record<FeitoRi, number>>
  /** Última coisa que a automação fez. */
  msg?: string
  em?: number
}

const objeto = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const umDe = <T extends string>(v: unknown, lista: readonly T[], padrao: T): T => (lista.includes(v as T) ? (v as T) : padrao)

/** O ramo escolhido primeiro e os outros dois na ordem padrão (que também vale para o "auto"). */
export function ordemDosRamosRi(voc: VocacaoRi, primeiro: string): string[] {
  const r = RAMOS_RI[voc]
  return r.includes(primeiro) ? [primeiro, ...r.filter((x) => x !== primeiro)] : [...r]
}

/** Lê a config gravada (de qualquer versão do Hub) e completa o que falta. O auto.js tem a mesma conta. */
export function normalizarRiAuto(v: unknown): RiAutoCfg {
  const o = objeto(v)
  // Até a 0.3.27 o padrão era a hunt mais forte e um ramo fixo por vocação, gravados junto com qualquer outra mudança no editor.
  const antiga = !(typeof o.v === 'number' && o.v >= VERSAO_RI_CFG)
  const ramoDe = (voc: VocacaoRi, r: string) => (antiga && r === RAMOS_RI[voc][0] ? 'auto' : r)
  const partes = Object.fromEntries(PARTES_RI.map((k) => [k, o[k] !== false])) as Record<ParteRi, boolean>
  const ramo = objeto(o.ramo), sobra = objeto(o.sobra)
  const pedido = Array.isArray(o.trio) ? o.trio.filter((x): x is VocacaoRi => VOCACOES_RI.includes(x as VocacaoRi)) : []
  const reserva = Math.round(Number(o.reserva))
  return {
    v: VERSAO_RI_CFG,
    ...partes,
    // Nome novo de propósito: a opção antiga (`melhorar`) nascia ligada e ficou gravada assim nas contas.
    evoluir: o.evoluir === true,
    // Quem tinha desligado o "avançar sozinho" (opção antiga) continua escolhendo a fase no jogo.
    hunt: umDe(antiga && o.hunt === 'forte' ? 'mista' : o.hunt, HUNTS_RI, o.avancar === false ? 'livre' : 'mista'),
    sobra: Object.fromEntries(GRADES_RI.map((g) => [g, umDe(sobra[g], SOBRAS_RI, 'auto')])) as Record<GradeRi, SobraRi>,
    furia: umDe(o.furia, FURIAS_RI, 'boss'),
    avisoItem: umDe(o.avisoItem, AVISOS_ITEM_RI, 'dourado'),
    reserva: Number.isFinite(reserva) && reserva > 0 ? reserva : 0,
    trio: [...new Set([...pedido, ...TRIO_RI_PADRAO])].slice(0, 3),
    ramo: Object.fromEntries(VOCACOES_RI.map((voc) => [voc, ramoDe(voc, umDe(ramo[voc], RAMOS_RI[voc], 'auto'))])) as Record<VocacaoRi, string>
  }
}

export function estadoRiDe(v: unknown): EstadoRi {
  const o = objeto(v)
  const out: EstadoRi = { live: !!o.live, feito: {} }
  const feito = objeto(o.feito)
  for (const k of FEITOS_RI) { const n = feito[k]; if (typeof n === 'number' && Number.isFinite(n) && n > 0) out.feito[k] = n }
  if (o.situacao === 'jogando' || o.situacao === 'login' || o.situacao === 'espera') out.situacao = o.situacao
  for (const k of ['fase', 'faseMaxima', 'indicada', 'garra', 'garraDe', 'power', 'level', 'moedas', 'po', 'em'] as const) {
    const n = o[k]
    if (typeof n === 'number' && Number.isFinite(n)) out[k] = n
  }
  if (o.garraParada === true) out.garraParada = true
  if (typeof o.msg === 'string' && o.msg && o.msg.length <= 200) out.msg = o.msg
  return out
}
