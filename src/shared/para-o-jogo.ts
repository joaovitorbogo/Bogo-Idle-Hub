// Passa as automações do Hub para a janela "Automações" do próprio PokeIdle (botão "Passar para o jogo"). Aqui fica só a
// conversão, pura: a página tira o retrato da conta e manda os comandos (modulos/pokeidle-hub/para-o-jogo/para-o-jogo.js)
// e o main junta as duas pontas (src/main/modulos/para-o-jogo.ts). Os limites são os do jogo 1.588 (shared/reposicao.mjs,
// fila-xp.mjs e radar-mercado.mjs); antes de enviar, a página confere de novo com o validador que está no ar.
import { CHAVE_AUTO_HUNT, CHAVE_AUTO_LOJA, normalizarAutoHunt, type AutoHuntCfg } from './auto-hunt'
import { CHAVE_CHOCADEIRA, OVOS_CHOCADEIRA, normalizarChocadeiraCfg, type ChocadeiraCfg } from './chocadeira'
import type { FlagsModulos, ModuloPokeIdle } from './modulos'
import { CHAVE_TREINADOR, metasTreinador, normalizarTreinador, type TreinadorCfg } from './treinador'

/** `{ grupo: quando }` do que o jogo já confirmou: o botão volta a funcionar depois que a do Hub foi desligada. */
export const CHAVE_PARA_O_JOGO = 'hub_para_o_jogo'
const CHAVE_REGRAS_ROTOM = 'rotom_sniper_rules'
const CHAVE_RADAR_ROTOM = 'rotom_sniper_config'

/** Um grupo = uma caixa na tela. */
export const GRUPOS_PARA_O_JOGO = ['compras', 'treino', 'chocadeira', 'captura', 'radar'] as const
export type GrupoParaOJogo = (typeof GRUPOS_PARA_O_JOGO)[number]

/** O Hub não tem limite de gasto por dia e o jogo exige um. Sem nenhum gravado lá, vale o que o jogo sugere. */
export const TETO_DIA_PADRAO = 5_000_000
export const COINS_MAX = 1_000_000_000_000
const ITEM_MAX = 99_999
const FILA_MAX = 200
const ALVO_MIN = 2
const OVOS_DIA_MAX = 40
const BUSCAS_MAX = 5
const COMPRAR_MAX = { pokemon: 20, item: 1_000_000 }

export interface PokemonFoto {
  id: number; nivel: number; local: 'equipe' | 'colecao'; shiny: boolean
  /** null = o jogo não deu a nota (ou ela não foi pedida). */
  nota: number | null
  qualidade: number; potencia: number; iv: number
  /** Segura o EXP Share / está num posto de casa. */
  comXp: boolean; noPosto: boolean
}
type OvoDoJogo = 'p4' | 'p3' | 'p2'
/** Do mais valioso ao mais barato. O Ovo Shiny o jogo só choca à mão. */
const OVOS_DO_JOGO: readonly OvoDoJogo[] = ['p4', 'p3', 'p2']

/** O retrato que a página devolve: a conta e o que já está gravado na janela Automações. */
export interface FotoConta {
  vip: boolean
  gold: number
  /** Os itens que o jogo sabe repor (`ball:1`, `item:200`…); null = o jogo mudou e a lista não veio. */
  refs: string[] | null
  /** Pokébolas do Market, da mais fraca para a mais forte (a ordem do catálogo do jogo). */
  bolas: number[]
  /** Equipe e Coleção ★ (o Depot não recebe XP de item nem de casa). */
  pokemons: PokemonFoto[]
  /** Casas em uso e chocadeiras liberadas. */
  casas: number
  chocadeiras: number
  ovos: Record<OvoDoJogo, number>
  auto: { semParar: boolean; bolasMarcadas: number[]; reposicao?: unknown; filaXp?: unknown; filaCasa?: unknown; chocaAuto?: unknown; radar?: unknown }
  /** Dos ids que `precisaDe` pediu, os que o catálogo do jogo não tem. */
  desconhecidos?: { itens: number[]; especies: number[] }
}

type Objeto = Record<string, unknown>
export interface ConfigHub {
  flags: FlagsModulos
  autoHunt: AutoHuntCfg
  treinador: TreinadorCfg
  chocadeira: ChocadeiraCfg
  /** Regras e radar do Rotom Sniper como estão no storage: ao desligar, os outros campos voltam intactos. */
  regrasRotom: Objeto[]
  radarRotom: Objeto
  /** Nome de cada item da loja (`ball:1` → Poké Ball). */
  nomes: Record<string, string>
  passou: Partial<Record<GrupoParaOJogo, number>>
}

/** Texto do i18n com os dados dele; um nome pode ser outro texto do i18n ("qualquer Shiny"). Quem monta é a tela. */
export type DadoDaFrase = string | number | Frase | (string | Frase)[]
export interface Frase { chave: string; dados?: Record<string, DadoDaFrase> }
export type ComandoId = 'compras' | 'expShare' | 'casa' | 'chocadeira' | 'pokebola' | 'radar'
export interface Comando { id: ComandoId; msg: { t: string } & Objeto }
export interface PlanoGrupo {
  grupo: GrupoParaOJogo
  /** desligada: no Hub, nada a passar; vazia: ligada e sem o que passar; igual: o jogo já está assim; vai: há comandos. */
  situacao: 'desligada' | 'vazia' | 'semVip' | 'igual' | 'vai'
  comandos: Comando[]
  /** O que fica no jogo e o que não passou. */
  frases: Frase[]
  avisos: Frase[]
  /** Confirmado pelo jogo, a automação do Hub pode ser desligada sem perder nada. */
  desliga: boolean
  /** Rotom Sniper: as regras (id) e os radares globais (campo) que passaram. */
  regras?: unknown[]
  globais?: string[]
}

const objeto = (v: unknown): Objeto => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Objeto) : {})
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const entre = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
/** Inteiro >= 0; o que não for número vira 0. */
const contagem = (v: unknown): number => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(n, Number.MAX_SAFE_INTEGER) : 0 }
/** O número que já está no jogo, se ele ainda vale; senão, o padrão. */
const guardado = (v: unknown, min: number, max: number, padrao: number) => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : padrao)
const ids = (v: unknown): number[] => lista(v).filter((x): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x > 0)

/** Compara por conteúdo: o jogo devolve os campos na ordem dele. */
function ordenado(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(ordenado)
  if (!v || typeof v !== 'object') return v
  return Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, ordenado(x)])
}
const iguais = (a: unknown, b: unknown) => JSON.stringify(ordenado(a)) === JSON.stringify(ordenado(b))
/** O jogo já tem gravado tudo o que `campos` pede? */
const jaTem = (gravado: unknown, campos: Objeto) => iguais(campos, Object.fromEntries(Object.keys(campos).map((k) => [k, objeto(gravado)[k]])))

const plano = (grupo: GrupoParaOJogo, situacao: PlanoGrupo['situacao'], x: Partial<PlanoGrupo> = {}): PlanoGrupo =>
  ({ grupo, situacao, comandos: [], frases: [], avisos: [], desliga: false, ...x })
/** `vai` com comandos, `igual` sem nenhum (o jogo já está assim). */
const pronto = (grupo: GrupoParaOJogo, comandos: Comando[], x: Partial<PlanoGrupo>) => plano(grupo, comandos.length ? 'vai' : 'igual', { comandos, ...x })
const JOGO_MUDOU: Frase = { chave: 'pj.a.jogo_mudou' }

/** Auto Hunt (repor estoque) → "Repor itens". */
function compras(c: ConfigHub, f: FotoConta, tetoDia?: number): PlanoGrupo {
  const ligada = c.flags.ondeCacar && c.autoHunt.reporEstoque
  if (!ligada && !c.passou.compras) return plano('compras', 'desligada')
  if (!f.refs) return plano('compras', 'vazia', { avisos: [JOGO_MUDOU] })
  const gravado = objeto(f.auto.reposicao)
  const nome = (ref: string) => c.nomes[ref] ?? ref
  const itens: Record<string, unknown> = {}
  const frases: Frase[] = [], avisos: Frase[] = [], fora: string[] = [], desligar: string[] = []
  for (const [ref, r] of Object.entries(c.autoHunt.regras)) {
    if (r.min <= 0) continue
    if (!f.refs.includes(ref)) { fora.push(nome(ref)); continue }
    const min = Math.min(ITEM_MAX - 1, r.min)
    const max = entre(r.alvo, min + 1, ITEM_MAX)
    itens[ref] = { on: true, min, max }
    frases.push({ chave: 'pj.f.item', dados: { nome: nome(ref), min, max } })
  }
  if (fora.length) avisos.push({ chave: 'pj.a.itens_fora', dados: { nomes: fora } })
  if (!frases.length) return plano('compras', 'vazia', { avisos: avisos.length ? avisos : [{ chave: 'pj.a.sem_regra' }] })
  // O Hub é a lista de compras: o que só o jogo tem para de ser comprado lá, com os números guardados.
  for (const [ref, r] of Object.entries(objeto(gravado.itens))) {
    if (itens[ref] || !f.refs.includes(ref)) continue
    const { on, min, max } = objeto(r)
    itens[ref] = { on: false, min, max }
    if (on === true) desligar.push(nome(ref))
  }
  if (desligar.length) avisos.push({ chave: 'pj.a.itens_desliga', dados: { nomes: desligar } })
  const teto = tetoDia === undefined ? guardado(gravado.teto, 1, COINS_MAX, TETO_DIA_PADRAO) : entre(tetoDia, 1, COINS_MAX)
  const campos = { on: f.vip || gravado.on === true, itens, piso: Math.min(COINS_MAX, c.autoHunt.reservaOuro), teto }
  frases.push({ chave: 'pj.f.limites', dados: { piso: campos.piso, teto } })
  return pronto('compras', jaTem(gravado, campos) ? [] : [{ id: 'compras', msg: { t: 'compras.auto', ...campos } }],
    { frases, avisos, desliga: ligada && f.vip && !fora.length })
}

export const precisaDaNota = (t: TreinadorCfg): boolean => t.notaMin > 0 || t.ordem === 'nota'

/** Os mesmos filtros e a mesma ordem de `candidatos` do treinador.js (o teste compara os dois). */
export function filaDoTreinador(pokemons: PokemonFoto[], c: TreinadorCfg): PokemonFoto[] {
  const valor = (p: PokemonFoto) => ({
    nivel: p.nivel, nota: p.nota ?? -1, qualidade: p.qualidade, potencia: p.potencia, iv: p.iv, recentes: p.id
  })[c.ordem]
  const sinal = c.direcao === 'desc' ? -1 : 1
  return pokemons
    .filter((p) => (c.local === 'ambos' || p.local === c.local) && (c.shiny === 'todos' || p.shiny === (c.shiny === 'so')) &&
      (c.notaMin <= 0 || (p.nota !== null && p.nota >= c.notaMin)))
    .sort((a, b) => (valor(a) - valor(b)) * sinal || a.id - b.id)
}

/** Treinador (postos e Exp. Share) → filas do EXP Share e da Casa: cada um vai até a próxima meta dele. */
function treino(c: ConfigHub, f: FotoConta): PlanoGrupo {
  const t = c.treinador
  const ligada = c.flags.treinador && t.postosXp
  if (!ligada && !c.passou.treino) return plano('treino', 'desligada')
  // O mesmo freio do treinador.js: sem a nota da maioria, a fila sairia errada.
  if (precisaDaNota(t) && f.pokemons.filter((p) => p.nota === null).length > f.pokemons.length / 2) {
    return plano('treino', 'vazia', { avisos: [{ chave: 'pj.a.sem_nota' }] })
  }
  const metas = metasTreinador(t).map((m) => Math.max(ALVO_MIN, m))
  const meta = (p: PokemonFoto) => metas.find((m) => p.nivel < m) ?? 0
  const todos = filaDoTreinador(f.pokemons, t).filter((p) => meta(p) > 0)
  if (!todos.length) return plano('treino', 'vazia', { avisos: [{ chave: 'pj.a.ninguem_abaixo' }] })
  // Primeiro quem está abaixo da meta mais baixa, como no Hub; dentro de cada meta, a ordem do Treinador (sort é estável).
  const pendentes = [...todos].sort((a, b) => meta(a) - meta(b))
  const alvo = meta(pendentes[0])

  const comandos: Comando[] = [], frases: Frase[] = [], avisos: Frase[] = []
  let sobra = 0
  const passar = (id: 'expShare' | 'casa', comando: string, gravado: unknown, jaRecebe: (p: PokemonFoto) => boolean) => {
    const nunca = ids(objeto(gravado).nunca)
    const cabem = pendentes.filter((p) => !jaRecebe(p) && !nunca.includes(p.id))
    const vao = cabem.slice(0, FILA_MAX)
    sobra = Math.max(sobra, cabem.length - vao.length)
    const campos = {
      on: f.vip || objeto(gravado).on === true, alvo, fila: vao.map((p) => p.id),
      alvos: Object.fromEntries(vao.filter((p) => meta(p) !== alvo).map((p) => [p.id, meta(p)])), nunca
    }
    frases.push({ chave: `pj.f.fila_${id}`, dados: { n: vao.length, nivel: [...new Set(pendentes.map(meta))].join('/') } })
    if (!jaTem(gravado, campos)) comandos.push({ id, msg: { t: comando, ...campos } })
  }
  passar('expShare', 'xpfila.salvar', f.auto.filaXp, (p) => p.comXp)
  if (f.casas > 0) passar('casa', 'casafila.salvar', f.auto.filaCasa, (p) => p.noPosto)

  if (sobra) avisos.push({ chave: 'pj.a.fila_cheia', dados: { n: sobra } })
  if (pendentes.some((p) => meta(p) !== metas[metas.length - 1])) avisos.push({ chave: 'pj.a.metas' })
  if (c.flags.treinador && t.equipe) avisos.push({ chave: 'pj.a.rotacao' })
  return pronto('treino', comandos, { frases, avisos, desliga: ligada && f.vip })
}

/** A sugestão do jogo para o ouro que a chocadeira não gasta: metade do que a conta tem, arredondada para baixo. */
function metadeRedonda(gold: number): number {
  const metade = Math.min(COINS_MAX, Math.floor(gold / 2))
  const casa = 10 ** Math.max(0, String(metade).length - 2)
  return Math.floor(metade / casa) * casa
}

/** Chocadeira → "Chocadeira", que choca um tipo de ovo por vez. */
function chocadeira(c: ConfigHub, f: FotoConta): PlanoGrupo {
  const ligada = c.flags.chocadeira
  if (!ligada && !c.passou.chocadeira) return plano('chocadeira', 'desligada')
  const permitidos = OVOS_DO_JOGO.filter((o) => c.chocadeira.ovos[o])
  if (!permitidos.length) return plano('chocadeira', 'vazia', { avisos: [{ chave: 'pj.a.so_shiny' }] })
  const ovo = permitidos.find((o) => f.ovos[o] > 0) ?? permitidos[0]
  const g = objeto(f.auto.chocaAuto)
  const campos = {
    on: f.vip || g.on === true, ovo,
    // O Hub nunca compra ovos: a compra só continua se o jogador já a tinha ligada, e com o mesmo ovo.
    comprar: g.on === true && g.comprar === true && g.ovo === ovo,
    piso: guardado(g.piso, 0, COINS_MAX, metadeRedonda(f.gold)),
    max: guardado(g.max, 1, OVOS_DIA_MAX, entre(f.chocadeiras, 1, OVOS_DIA_MAX))
  }
  const frases: Frase[] = [{ chave: 'pj.f.ovo', dados: { ovo: ovo.toUpperCase(), n: f.ovos[ovo] } }]
  if (campos.comprar) frases.push({ chave: 'pj.f.ovo_compra', dados: { max: campos.max, piso: campos.piso } })
  const soEste = OVOS_CHOCADEIRA.filter((o) => c.chocadeira.ovos[o]).length === 1
  const avisos: Frase[] = soEste ? [] : [{ chave: 'pj.a.um_ovo' }]
  return pronto('chocadeira', jaTem(g, campos) ? [] : [{ id: 'chocadeira', msg: { t: 'chocadeira.auto', ...campos } }],
    { frases, avisos, desliga: ligada && f.vip && soEste })
}

/**
 * Auto capturar → "Pokebola", no modo Sem parar. Sem nenhuma marcada o jogo gasta a MELHOR bola da conta, e o Hub gasta a
 * mais fraca: marca da mais fraca para a mais forte. O que o jogador já marcou no jogo fica como está.
 */
function captura(c: ConfigHub, f: FotoConta): PlanoGrupo {
  const ligada = c.flags.autoCaptura
  if (!ligada && !c.passou.captura) return plano('captura', 'desligada')
  if (!f.vip) return plano('captura', 'semVip')
  // O Modo Pokédex põe a Pokebola em "até capturar" e, ao sair, devolve a de antes dele (auto.js, restaurarAntes): o Sem
  // parar se perderia, e com o Auto capturar já desligado no Hub a conta ficaria sem captura.
  const { trocarHunt, modo, pokedexAntes } = c.autoHunt
  if (pokedexAntes || (c.flags.ondeCacar && trocarHunt && modo === 'pokedex')) return plano('captura', 'vazia', { avisos: [{ chave: 'pj.a.pokedex' }] })
  const marcadas = f.auto.bolasMarcadas.length > 0
  const x = { frases: [{ chave: marcadas || f.auto.semParar ? 'pj.f.sem_parar_marcadas' : 'pj.f.sem_parar' }], desliga: ligada }
  if (f.auto.semParar) return pronto('captura', [], x)
  if (!marcadas && !f.bolas.length) return plano('captura', 'vazia', { avisos: [JOGO_MUDOU] })
  const msg = { t: 'auto.set', autoBallAteCapturar: false, autoBallSemParar: true, ...(marcadas ? {} : { ballIds: f.bolas }) }
  return pronto('captura', [{ id: 'pokebola', msg }], x)
}

/** Os radares globais do Rotom Sniper: o campo que liga, o prefixo dos preços, o filtro da busca do jogo e o nome dela. */
const GLOBAIS_ROTOM: { liga: string; preco: string; busca: (r: Objeto) => { filtro: Objeto; nome: Frase } | null }[] = [
  { liga: 'snipeAnyShiny', preco: 'maxPriceShiny', busca: () => ({ filtro: { soShiny: true }, nome: { chave: 'pj.n.shiny' } }) },
  { liga: 'snipeAnyP5', preco: 'maxPriceP5', busca: () => ({ filtro: { soP5: true }, nome: { chave: 'pj.n.p5' } }) },
  {
    liga: 'snipeByNote', preco: 'maxPriceNote',
    busca: (r) => {
      // O jogo aceita até 3 casas; arredonda para cima, para nunca comprar abaixo da nota pedida.
      const nota = Math.ceil(Number(r.minNote) * 1000 - 1e-6) / 1000
      return nota > 0 && nota <= 10 ? { filtro: { notaMin: nota }, nome: { chave: 'pj.n.nota', dados: { nota } } } : null
    }
  }
]
interface Alvo { filtro: Objeto; tipo: 'item' | 'pokemon'; gold: number; gemas: number; falta: number; nome: string | Frase; regra?: unknown; global?: string }

const precoDe = (o: Objeto, prefixo: string) => ({ gold: contagem(o[`${prefixo}Gold`]), gemas: contagem(o[`${prefixo}Gems`] ?? o[`${prefixo}Diamonds`]) })
const regraAtiva = (r: Objeto) => !!r.active && faltaComprar(r) > 0
/** Quanto falta da regra (a mesma leitura do injected.js: 0 ou 99999 = sem limite). */
function faltaComprar(r: Objeto): number {
  const max = contagem(r.maxQty)
  return r.infinite || max <= 0 || max >= 99_999 ? Infinity : max - contagem(r.totalBought)
}

/**
 * O nome como o jogo aceita numa busca (nomeParaRadar), ou '' quando não dá. Sem nome a busca casaria com QUALQUER pokémon
 * até o preço; o `+` fica de fora porque lá ele procura a família inteira.
 */
function nomeDaBusca(v: unknown): string {
  const nome = String(v ?? '').normalize('NFC').replace(/\s+/g, ' ').trim()
  return nome.length <= 40 && /[\p{L}\p{N}]/u.test(nome) && /^[\p{L}\p{M}\p{N} .,'’:()♀♂-]+$/u.test(nome) ? nome : ''
}

/** Rotom Sniper → "Radar do RMT", com compra. Junta com as buscas que a conta já tem no jogo. */
function radar(c: ConfigHub, f: FotoConta): PlanoGrupo {
  if (!c.flags.rotomSniper) return plano('radar', 'desligada')
  if (!f.vip) return plano('radar', 'semVip')
  const fora: string[] = [], cheio: Alvo['nome'][] = []
  const alvos: Alvo[] = []
  for (const r of c.regrasRotom.filter(regraAtiva)) {
    const tipo = r.targetType === 'pokemon' ? 'pokemon' : 'item'
    const id = contagem(r.targetId)
    const nome = String(r.targetName || `#${id}`).trim()
    const preco = precoDe(r, 'maxPrice')
    const some = f.desconhecidos?.[tipo === 'item' ? 'itens' : 'especies'].includes(id)
    // Pokémon sem espécie o jogo procura pelo nome; item, só pelo id.
    const busca = tipo === 'pokemon' ? nomeDaBusca(r.targetName) : ''
    const filtro = some ? null : id > 0 ? (tipo === 'item' ? { itemId: id } : { especieId: id }) : busca ? { busca } : null
    if (!filtro || (!preco.gold && !preco.gemas)) { fora.push(nome); continue }
    alvos.push({ filtro, tipo, ...preco, falta: faltaComprar(r), nome, regra: r.id })
  }
  for (const g of GLOBAIS_ROTOM) {
    if (!c.radarRotom[g.liga]) continue
    const preco = precoDe(c.radarRotom, g.preco)
    const busca = g.busca(c.radarRotom)
    if (!busca || (!preco.gold && !preco.gemas)) continue // sem teto, o Hub também não compra
    alvos.push({ filtro: { ...busca.filtro, ...(c.radarRotom.ignoreOutland ? { semOutland: true } : {}) }, tipo: 'pokemon', ...preco, falta: Infinity, nome: busca.nome, global: g.liga })
  }

  const gravado = objeto(f.auto.radar)
  const buscas = lista(gravado.buscas).map(objeto)
  const frases: Frase[] = [], regras: unknown[] = [], globais: string[] = []
  for (const a of alvos) {
    const filtro = { tipo: a.tipo, ...a.filtro }
    const i = buscas.findIndex((b) => iguais(soFiltros(b), filtro))
    if (i < 0 && buscas.length >= BUSCAS_MAX) { cheio.push(a.nome); continue }
    const antiga = i < 0 ? {} : buscas[i]
    const compradas = contagem(antiga.compradas)
    // O que o jogo já comprou desta busca conta: sem isso, passar de novo compraria tudo outra vez.
    const n = Math.min(a.falta - compradas, COMPRAR_MAX[a.tipo], Math.floor(Number.MAX_SAFE_INTEGER / Math.max(a.gold, a.gemas)))
    if (a.regra !== undefined) regras.push(a.regra)
    if (a.global) globais.push(a.global)
    if (n < 1) { frases.push({ chave: 'pj.f.busca_feita', dados: { nome: a.nome } }); continue }
    const preco = a.gold && a.gemas ? 'pj.n.coins_ou_gemas' : a.gold ? 'pj.n.coins' : 'pj.n.gemas'
    frases.push({ chave: 'pj.f.busca', dados: { n, nome: a.nome, preco: { chave: preco, dados: { gold: a.gold, gemas: a.gemas } } } })
    const nova = {
      id: i < 0 ? idLivre(buscas) : antiga.id, on: true, ...filtro,
      // Moeda sem teto casaria com qualquer preço: com um preço só, a busca fica presa à moeda dele.
      ...(a.gold && a.gemas ? {} : { moeda: a.gold ? 'gold' : 'orb' }),
      ...(a.gold ? { precoGold: a.gold } : {}), ...(a.gemas ? { precoOrb: a.gemas } : {}),
      comprar: n, ...(compradas ? { compradas } : {})
    }
    if (i < 0) buscas.push(nova)
    else buscas[i] = nova
  }
  const avisos: Frase[] = []
  if (fora.length) avisos.push({ chave: 'pj.a.radar_fora', dados: { nomes: fora } })
  if (cheio.length) avisos.push({ chave: 'pj.a.radar_cheio', dados: { nomes: cheio } })
  if (!frases.length) return plano('radar', 'vazia', { avisos: avisos.length ? avisos : [{ chave: 'pj.a.sem_busca' }] })
  const novo = { on: true, som: gravado.som !== false, buscas, ...(gravado.semJanela === true ? { semJanela: true } : {}) }
  return pronto('radar', jaTem(gravado, novo) ? [] : [{ id: 'radar', msg: { t: 'radar.salvar', radar: novo } }],
    { frases, avisos, regras, globais, desliga: true })
}
/** A busca sem o que não a identifica (número, liga/desliga, preços e compras). */
function soFiltros(b: Objeto): Objeto {
  const { id: _id, on: _on, moeda: _moeda, precoGold: _g, precoOrb: _o, comprar: _c, compradas: _d, comprando: _e, ...filtros } = b
  return filtros
}
function idLivre(buscas: Objeto[]): number {
  let id = 1
  while (buscas.some((b) => b.id === id)) id++
  return id
}

/** O que mandar para o jogo nesta conta, um plano por grupo. */
export function planejarParaOJogo(c: ConfigHub, f: FotoConta, o: { tetoDia?: number }): PlanoGrupo[] {
  return [compras(c, f, o.tetoDia), treino(c, f), chocadeira(c, f), captura(c, f), radar(c, f)]
}

/** O que a página precisa trazer além do básico: a nota dos pokémons e se o catálogo tem estes ids. */
export function precisaDe(c: ConfigHub): { nota: boolean; itens: number[]; especies: number[] } {
  const doTipo = (pokemon: boolean) => ids(c.flags.rotomSniper ? c.regrasRotom.filter((r) => regraAtiva(r) && (r.targetType === 'pokemon') === pokemon).map((r) => contagem(r.targetId)) : [])
  return { nota: precisaDaNota(c.treinador), itens: doTipo(false), especies: doTipo(true) }
}

/** O que desligar no Hub depois que o jogo confirmou (`c` relido na hora, para não desfazer uma edição recente). */
export function desligarNoHub(c: ConfigHub, planos: PlanoGrupo[], confirmados: readonly GrupoParaOJogo[]): { modulos: Partial<Record<ModuloPokeIdle, boolean>>; storage: Objeto; grupos: GrupoParaOJogo[] } {
  const modulos: Partial<Record<ModuloPokeIdle, boolean>> = {}
  const storage: Objeto = {}
  const vale = planos.filter((p) => p.desliga && confirmados.includes(p.grupo))
  for (const p of vale) {
    if (p.grupo === 'compras') storage[CHAVE_AUTO_HUNT] = { reporEstoque: false }
    if (p.grupo === 'chocadeira') modulos.chocadeira = false
    if (p.grupo === 'captura') modulos.autoCaptura = false
    if (p.grupo === 'treino') {
      // A rotação da equipe só existe no Hub: com ela ligada, desliga só os postos e o Exp. Share.
      if (c.treinador.equipe) storage[CHAVE_TREINADOR] = { ...c.treinador, postosXp: false }
      else modulos.treinador = false
    }
    if (p.grupo === 'radar') {
      if (p.regras?.length) storage[CHAVE_REGRAS_ROTOM] = c.regrasRotom.map((r) => (p.regras!.includes(r.id) ? { ...r, active: false } : r))
      if (p.globais?.length) storage[CHAVE_RADAR_ROTOM] = { ...c.radarRotom, ...Object.fromEntries(p.globais.map((g) => [g, false])) }
    }
  }
  return { modulos, storage, grupos: vale.map((p) => p.grupo) }
}

/** A config do Hub desta conta, a partir do storage dos módulos. */
export function configHubDe(flags: FlagsModulos, storage: Objeto): ConfigHub {
  const passou = objeto(storage[CHAVE_PARA_O_JOGO])
  return {
    flags,
    autoHunt: normalizarAutoHunt(storage[CHAVE_AUTO_HUNT]),
    treinador: normalizarTreinador(storage[CHAVE_TREINADOR]),
    chocadeira: normalizarChocadeiraCfg(storage[CHAVE_CHOCADEIRA]),
    regrasRotom: lista(storage[CHAVE_REGRAS_ROTOM]).filter((r): r is Objeto => !!r && typeof r === 'object'),
    radarRotom: objeto(storage[CHAVE_RADAR_ROTOM]),
    nomes: Object.fromEntries(lista(storage[CHAVE_AUTO_LOJA]).map(objeto)
      .filter((i) => typeof i.chave === 'string' && typeof i.nome === 'string').map((i) => [i.chave, i.nome])) as Record<string, string>,
    passou: Object.fromEntries(GRUPOS_PARA_O_JOGO.filter((g) => typeof passou[g] === 'number').map((g) => [g, passou[g]])) as ConfigHub['passou']
  }
}

/** Valida o retrato que veio da página do jogo; null = não é um retrato. */
export function fotoDe(v: unknown): FotoConta | null {
  const o = objeto(v)
  if (typeof o.vip !== 'boolean' || !Array.isArray(o.pokemons) || !o.auto || typeof o.auto !== 'object') return null
  const auto = objeto(o.auto), ovos = objeto(o.ovos), sem = objeto(o.desconhecidos)
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0)
  return {
    vip: o.vip,
    gold: contagem(o.gold),
    refs: Array.isArray(o.refs) ? o.refs.filter((r): r is string => typeof r === 'string') : null,
    bolas: ids(o.bolas),
    pokemons: o.pokemons.map(objeto).filter((p) => ids([p.id]).length).map((p) => ({
      id: p.id as number, nivel: num(p.nivel), local: p.local === 'equipe' ? 'equipe' : 'colecao', shiny: !!p.shiny,
      nota: typeof p.nota === 'number' && Number.isFinite(p.nota) ? p.nota : null,
      qualidade: num(p.qualidade), potencia: num(p.potencia), iv: num(p.iv), comXp: !!p.comXp, noPosto: !!p.noPosto
    })),
    casas: contagem(o.casas),
    chocadeiras: contagem(o.chocadeiras),
    ovos: { p2: contagem(ovos.p2), p3: contagem(ovos.p3), p4: contagem(ovos.p4) },
    auto: {
      semParar: !!auto.semParar, bolasMarcadas: ids(auto.bolasMarcadas),
      reposicao: auto.reposicao, filaXp: auto.filaXp, filaCasa: auto.filaCasa, chocaAuto: auto.chocaAuto, radar: auto.radar
    },
    desconhecidos: { itens: ids(sem.itens), especies: ids(sem.especies) }
  }
}

export interface PedidoParaOJogo {
  perfilId: string
  /** false = só a prévia, nada é mandado. */
  enviar: boolean
  grupos: GrupoParaOJogo[]
  /** Limite de Coins por dia do Repor itens; ausente = mantém o que já está no jogo. */
  tetoDia?: number
  /** Desligar no Hub o que o jogo confirmar. */
  desligar: boolean
}
/** Valida o pedido do painel. */
export function pedidoParaOJogo(v: unknown): PedidoParaOJogo {
  const o = objeto(v)
  if (typeof o.perfilId !== 'string' || !o.perfilId) throw new Error('Conta inválida')
  const pedidos = lista(o.grupos)
  return {
    perfilId: o.perfilId, enviar: o.enviar === true,
    grupos: GRUPOS_PARA_O_JOGO.filter((g) => pedidos.includes(g)),
    tetoDia: Math.min(COINS_MAX, contagem(o.tetoDia)) || undefined,
    desligar: o.desligar === true
  }
}

/** Por que a conta não respondeu; `ok` = há planos para mostrar. */
export const SITUACOES_PARA_O_JOGO = ['ok', 'desconectada', 'sem_modulos', 'sem_conexao', 'humano', 'sem_resposta', 'ocupada'] as const
export type SituacaoParaOJogo = (typeof SITUACOES_PARA_O_JOGO)[number]
/** Por que o jogo não ficou com um grupo. */
export const MOTIVOS_PARA_O_JOGO = ['invalido', 'recusado', 'sem_vip', 'sem_resposta', 'sem_conexao', 'humano', 'jogo_mudou'] as const
export type MotivoParaOJogo = (typeof MOTIVOS_PARA_O_JOGO)[number]
export interface ResultadoGrupo { grupo: GrupoParaOJogo; ok: boolean; motivo?: MotivoParaOJogo; /** A do Hub foi desligada. */ desligou: boolean }
export interface RelatorioParaOJogo { situacao: SituacaoParaOJogo; vip: boolean; planos: PlanoGrupo[]; /** Só depois de enviar. */ resultados: ResultadoGrupo[] }
