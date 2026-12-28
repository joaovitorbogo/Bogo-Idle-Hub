import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'
import { normalizarAutoHunt } from '../../src/shared/auto-hunt'
import { normalizarChocadeiraCfg } from '../../src/shared/chocadeira'
import { flagsEfetivas, type ModuloPokeIdle } from '../../src/shared/modulos'
import { normalizarTreinador, type TreinadorCfg } from '../../src/shared/treinador'
import {
  CHAVE_PARA_O_JOGO, COINS_MAX, GRUPOS_PARA_O_JOGO, TETO_DIA_PADRAO, configHubDe, desligarNoHub, filaDoTreinador, fotoDe, pedidoParaOJogo,
  planejarParaOJogo, precisaDaNota, precisaDe, type ConfigHub, type FotoConta, type GrupoParaOJogo, type PokemonFoto
} from '../../src/shared/para-o-jogo'

const REFS = ['ball:1', 'ball:2', 'ball:3', 'ball:4', 'item:200', 'item:201', 'item:205', 'item:206']

const pk = (id: number, nivel: number, x: Partial<PokemonFoto> = {}): PokemonFoto => ({
  id, nivel, local: 'colecao', shiny: false, nota: null, qualidade: 0, potencia: 1, iv: 0, comXp: false, noPosto: false, ...x
})
const foto = (x: Partial<FotoConta> = {}): FotoConta => ({
  vip: true, gold: 2_000_000, refs: REFS, pokemons: [], casas: 0, chocadeiras: 3, ovos: { p2: 0, p3: 0, p4: 0 },
  bolas: [1, 2, 3, 4], auto: { semParar: false, bolasMarcadas: [] }, ...x
})
/** O que o jogo já tem gravado, com o resto vazio. */
const noJogo = (x: Partial<FotoConta['auto']>): FotoConta['auto'] => ({ semParar: false, bolasMarcadas: [], ...x })
/** Config do Hub com só os módulos pedidos ligados. */
function cfg(ligados: ModuloPokeIdle[], x: Partial<ConfigHub> = {}): ConfigHub {
  const todos = flagsEfetivas(undefined)
  return {
    flags: Object.fromEntries(Object.keys(todos).map((k) => [k, ligados.includes(k as ModuloPokeIdle)])) as ConfigHub['flags'],
    autoHunt: normalizarAutoHunt({}), treinador: normalizarTreinador({}), chocadeira: normalizarChocadeiraCfg({}),
    regrasRotom: [], radarRotom: {}, nomes: {}, passou: {}, ...x
  }
}
const plano = (g: GrupoParaOJogo, c: ConfigHub, f: FotoConta, tetoDia = TETO_DIA_PADRAO) => planejarParaOJogo(c, f, { tetoDia }).find((p) => p.grupo === g)!
const chaves = (l: { chave: string }[]) => l.map((x) => x.chave)

describe('planejarParaOJogo', () => {
  it('devolve os cinco grupos, na ordem da tela; nada ligado no Hub = tudo "desligada" e nenhum comando', () => {
    const p = planejarParaOJogo(cfg([]), foto(), { tetoDia: 1 })
    expect(p.map((x) => x.grupo)).toEqual([...GRUPOS_PARA_O_JOGO])
    expect(p.every((x) => x.situacao === 'desligada' && x.comandos.length === 0 && !x.desliga)).toBe(true)
  })
})

describe('Repor itens (Auto Hunt → compras.auto)', () => {
  const repor = (regras: Record<string, { min: number; alvo: number }>, x: Record<string, unknown> = {}) =>
    cfg(['ondeCacar'], { autoHunt: normalizarAutoHunt({ reporEstoque: true, reservaOuro: 7000, regras, ...x }), nomes: { 'ball:2': 'Great Ball', 'item:999': 'Poção Rara' } })

  it('as regras viram itens, a reserva vira o piso e o limite do dia vem da tela', () => {
    const p = plano('compras', repor({ 'ball:2': { min: 200, alvo: 1000 }, 'item:205': { min: 20, alvo: 100 } }), foto(), 9_000_000)
    expect(p.situacao).toBe('vai')
    expect(p.comandos).toEqual([{ id: 'compras', msg: {
      t: 'compras.auto', on: true, itens: { 'ball:2': { on: true, min: 200, max: 1000 }, 'item:205': { on: true, min: 20, max: 100 } }, piso: 7000, teto: 9_000_000
    } }])
    expect(p.frases[0]).toEqual({ chave: 'pj.f.item', dados: { nome: 'Great Ball', min: 200, max: 1000 } })
    expect(p.desliga).toBe(true)
  })
  it('o jogo exige máximo acima do mínimo e números dentro dos limites dele', () => {
    const p = plano('compras', repor({ 'ball:1': { min: 50, alvo: 50 }, 'ball:3': { min: 500_000, alvo: 900_000 } }, { reservaOuro: 5e15 }), foto(), 0)
    expect(p.comandos[0].msg).toMatchObject({
      itens: { 'ball:1': { on: true, min: 50, max: 51 }, 'ball:3': { on: true, min: 99_998, max: 99_999 } }, piso: COINS_MAX, teto: 1
    })
  })
  it('limite do dia: o da tela; sem ele, o que já está no jogo (nunca aumenta em silêncio); sem nenhum, o padrão', () => {
    const teto = (gravado: unknown, tela?: number) =>
      planejarParaOJogo(repor({ 'ball:2': { min: 10, alvo: 20 } }), foto({ auto: noJogo({ reposicao: gravado }) }), { tetoDia: tela })[0].comandos[0].msg.teto
    expect(teto(undefined)).toBe(TETO_DIA_PADRAO)
    expect(teto({ on: true, itens: {}, piso: 0, teto: 900_000 })).toBe(900_000)
    expect(teto({ on: true, itens: {}, piso: 0, teto: 900_000 }, 7)).toBe(7)
    expect(teto({ teto: 'x' })).toBe(TETO_DIA_PADRAO)
  })
  it('regra com mínimo 0 não compra; item que o jogo não repõe fica no Hub e é avisado', () => {
    const p = plano('compras', repor({ 'ball:1': { min: 0, alvo: 0 }, 'ball:2': { min: 10, alvo: 20 }, 'item:999': { min: 5, alvo: 9 } }), foto())
    expect(Object.keys(p.comandos[0].msg.itens as object)).toEqual(['ball:2'])
    expect(p.avisos).toContainEqual({ chave: 'pj.a.itens_fora', dados: { nomes: ['Poção Rara'] } })
    expect(p.desliga).toBe(false)
  })
  it('item ligado no jogo e sem regra no Hub é desligado lá, sem perder os números', () => {
    const reposicao = { on: true, itens: { 'ball:1': { on: true, min: 30, max: 60 } }, piso: 1, teto: 2 }
    const p = plano('compras', repor({ 'ball:2': { min: 10, alvo: 20 } }), foto({ auto: noJogo({ reposicao }) }))
    expect(p.comandos[0].msg.itens).toEqual({ 'ball:1': { on: false, min: 30, max: 60 }, 'ball:2': { on: true, min: 10, max: 20 } })
    expect(p.avisos).toContainEqual({ chave: 'pj.a.itens_desliga', dados: { nomes: ['ball:1'] } })
  })
  it('sem nenhuma regra: vazia, e nada é enviado', () => {
    const p = plano('compras', repor({}), foto())
    expect([p.situacao, p.comandos.length, chaves(p.avisos)]).toEqual(['vazia', 0, ['pj.a.sem_regra']])
  })
  it('sem VIP as escolhas vão desligadas e o Hub continua comprando', () => {
    const p = plano('compras', repor({ 'ball:2': { min: 10, alvo: 20 } }), foto({ vip: false }))
    expect(p.comandos[0].msg.on).toBe(false)
    // Quem avisa da falta de VIP é a tela, uma vez por conta.
    expect([p.avisos, p.desliga]).toEqual([[], false])
  })
  it('o jogo já está igual: não manda de novo, mas ainda pode desligar no Hub', () => {
    const c = repor({ 'ball:2': { min: 10, alvo: 20 } })
    const reposicao = { on: true, piso: 7000, teto: 5, itens: { 'ball:2': { max: 20, min: 10, on: true } } }
    const p = plano('compras', c, foto({ auto: noJogo({ reposicao }) }), 5)
    expect([p.situacao, p.comandos.length, p.desliga]).toEqual(['igual', 0, true])
  })
  it('o jogo não informou a lista de itens (mudou): não manda', () => {
    const p = plano('compras', repor({ 'ball:2': { min: 10, alvo: 20 } }), foto({ refs: null }))
    expect([p.situacao, p.comandos.length, chaves(p.avisos)]).toEqual(['vazia', 0, ['pj.a.jogo_mudou']])
  })
  it('já passou antes e foi desligada no Hub: pode passar de novo', () => {
    const c = repor({ 'ball:2': { min: 10, alvo: 20 } }, { reporEstoque: false })
    expect(plano('compras', c, foto()).situacao).toBe('desligada')
    const de = plano('compras', { ...c, passou: { compras: 123 } }, foto())
    expect([de.situacao, de.desliga]).toEqual(['vai', false])
  })
})

describe('Treino de XP (Treinador → filas do EXP Share e da Casa)', () => {
  const treinar = (t: Partial<TreinadorCfg> = {}) => cfg(['treinador'], { treinador: normalizarTreinador(t) })

  it('a fila sai na ordem do Treinador, só com quem está abaixo da meta', () => {
    const p = plano('treino', treinar(), foto({ casas: 2, pokemons: [pk(1, 40), pk(2, 10), pk(3, 100), pk(4, 99)] }))
    expect(p.situacao).toBe('vai')
    expect(p.comandos).toEqual([
      { id: 'expShare', msg: { t: 'xpfila.salvar', on: true, alvo: 100, fila: [2, 1, 4], alvos: {}, nunca: [] } },
      { id: 'casa', msg: { t: 'casafila.salvar', on: true, alvo: 100, fila: [2, 1, 4], alvos: {}, nunca: [] } }
    ])
    expect(p.desliga).toBe(true)
  })
  it('quem já segura o item sai da fila do item; quem já está num posto sai da fila da Casa', () => {
    const p = plano('treino', treinar(), foto({ casas: 1, pokemons: [pk(1, 10, { comXp: true }), pk(2, 20, { noPosto: true }), pk(3, 30)] }))
    expect(p.comandos.map((c) => c.msg.fila)).toEqual([[2, 3], [1, 3]])
  })
  it('sem casa em uso, só a fila do EXP Share', () => {
    expect(plano('treino', treinar(), foto({ pokemons: [pk(1, 10)] })).comandos.map((c) => c.id)).toEqual(['expShare'])
  })
  it('com mais de uma meta, cada um vai até a próxima dele, primeiro quem está abaixo da primeira', () => {
    const p = plano('treino', treinar({ nivelAlvo: 100, nivelAlvo2: 200, nivelAlvo3: 500 }),
      foto({ pokemons: [pk(1, 150), pk(2, 90), pk(3, 300), pk(4, 20), pk(5, 500)] }))
    expect(p.comandos[0].msg).toMatchObject({ alvo: 100, fila: [4, 2, 1, 3], alvos: { 1: 200, 3: 500 } })
    expect(chaves(p.avisos)).toContain('pj.a.metas')
    expect(p.frases).toEqual([{ chave: 'pj.f.fila_expShare', dados: { n: 4, nivel: '100/200/500' } }])
  })
  it('todos passaram da primeira meta: a meta geral vira a seguinte', () => {
    const p = plano('treino', treinar({ nivelAlvo: 100, nivelAlvo2: 200 }), foto({ pokemons: [pk(1, 150), pk(2, 120)] }))
    expect(p.comandos[0].msg).toMatchObject({ alvo: 200, fila: [2, 1], alvos: {} })
  })
  it('o jogo aceita alvo de 2 para cima e até 200 na fila (o resto é avisado)', () => {
    expect(plano('treino', treinar({ nivelAlvo: 1 }), foto({ pokemons: [pk(1, 1)] })).comandos[0].msg.alvo).toBe(2)
    const p = plano('treino', treinar(), foto({ pokemons: Array.from({ length: 230 }, (_, i) => pk(i + 1, 5)) }))
    expect((p.comandos[0].msg.fila as number[]).length).toBe(200)
    expect(p.avisos).toContainEqual({ chave: 'pj.a.fila_cheia', dados: { n: 30 } })
  })
  it('respeita o "Nunca receber" que já está no jogo, em cada fila', () => {
    const filaXp = { on: false, alvo: 50, fila: [9], alvos: {}, nunca: [2] }
    const p = plano('treino', treinar(), foto({ casas: 1, pokemons: [pk(1, 10), pk(2, 20)], auto: noJogo({ filaXp }) }))
    expect(p.comandos[0].msg).toMatchObject({ fila: [1], nunca: [2] })
    expect(p.comandos[1].msg).toMatchObject({ fila: [1, 2], nunca: [] })
  })
  it('ninguém abaixo da meta: vazia, sem mexer na fila do jogo', () => {
    const p = plano('treino', treinar(), foto({ pokemons: [pk(1, 100)] }))
    expect([p.situacao, p.comandos.length, chaves(p.avisos)]).toEqual(['vazia', 0, ['pj.a.ninguem_abaixo']])
  })
  it('filtro ou ordem por nota sem a nota do jogo: não passa uma fila errada', () => {
    for (const t of [{ notaMin: 5 }, { ordem: 'nota' as const }]) {
      expect(precisaDaNota(normalizarTreinador(t))).toBe(true)
      const p = plano('treino', treinar(t), foto({ pokemons: [pk(1, 10)] }))
      expect([p.situacao, chaves(p.avisos)]).toEqual(['vazia', ['pj.a.sem_nota']])
    }
    expect(precisaDaNota(normalizarTreinador({}))).toBe(false)
  })
  it('só a rotação da equipe ligada: não há o que passar; com as duas, a rotação é avisada', () => {
    expect(plano('treino', treinar({ postosXp: false, equipe: true }), foto({ pokemons: [pk(1, 10)] })).situacao).toBe('desligada')
    expect(chaves(plano('treino', treinar({ equipe: true }), foto({ pokemons: [pk(1, 10)] })).avisos)).toContain('pj.a.rotacao')
  })
  it('sem VIP vai desligada; se já estava ligada no jogo (VIP vencido), continua ligada', () => {
    const f = (filaXp?: unknown) => foto({ vip: false, pokemons: [pk(1, 10)], auto: noJogo({ filaXp }) })
    expect(plano('treino', treinar(), f()).comandos[0].msg.on).toBe(false)
    const p = plano('treino', treinar(), f({ on: true, alvo: 9, fila: [], alvos: {}, nunca: [] }))
    expect([p.comandos[0].msg.on, p.desliga]).toEqual([true, false])
  })
})

describe('filaDoTreinador = candidatos do treinador.js', () => {
  // O mesmo critério, escrito duas vezes (a página não importa TS): roda os dois com as mesmas contas e compara.
  const PIH: Record<string, any> = { on: () => {}, enviar: () => true }
  const ctx: Record<string, unknown> = { console, setTimeout: () => 0, clearTimeout: () => {}, chrome: { storage: { local: { get: () => new Promise(() => {}), set: () => Promise.resolve() }, onChanged: { addListener: () => {} } } }, __pokeidleHunt: PIH }
  ctx.globalThis = ctx
  vm.createContext(ctx)
  vm.runInContext(readFileSync(join(__dirname, '../../modulos/pokeidle-hub/treinador/treinador.js'), 'utf8'), ctx)
  const { candidatos } = PIH.treinador._interno

  // Conta determinística: 60 pokémons entre equipe, Coleção ★ e Depot, com empates em todos os critérios.
  const crus = Array.from({ length: 60 }, (_, i) => ({
    id: ((i * 37) % 61) + 1, level: (i * 13) % 40 + 1, slot: i < 5 ? i : null, shiny: i % 7 === 0, quality: (i % 5) / 4, potencia: (i % 5) + 1,
    ivs: { hp: i % 32, atk: (i * 3) % 32 }, nota: i % 9 === 0 ? null : (i * 7) % 11
  }))
  const travados = crus.filter((_, i) => i % 3 !== 0).map((p) => p.id)
  const eu = { activeId: null, pokemons: crus, automation: { pokemonTravado: travados } }
  const nota = (p: { nota: number | null }) => p.nota
  const daFoto = crus.filter((p) => p.slot !== null || travados.includes(p.id)).map((p) => pk(p.id, p.level, {
    local: p.slot !== null ? 'equipe' : 'colecao', shiny: p.shiny, nota: p.nota, qualidade: p.quality, potencia: p.potencia, iv: p.ivs.hp + p.ivs.atk
  }))

  it('dá a mesma lista em todas as combinações de ordem, direção, shiny, local e nota', () => {
    let n = 0
    for (const ordem of ['nivel', 'nota', 'qualidade', 'potencia', 'iv', 'recentes'] as const)
      for (const direcao of ['asc', 'desc'] as const) for (const shiny of ['todos', 'so', 'sem'] as const)
        for (const local of ['ambos', 'equipe', 'colecao'] as const) for (const notaMin of [0, 5]) {
          const c = normalizarTreinador({ ordem, direcao, shiny, local, notaMin })
          expect(filaDoTreinador(daFoto, c).map((p) => p.id)).toEqual(candidatos(eu, c, nota).map((p: { id: number }) => p.id))
          n++
        }
    expect(n).toBe(216)
  })
})

describe('Chocadeira (→ chocadeira.auto)', () => {
  const chocar = (ovos: Record<string, boolean> = {}) => cfg(['chocadeira'], { chocadeira: normalizarChocadeiraCfg({ ovos }) })

  it('vai o ovo mais valioso permitido que tem na Bolsa, sem comprar ovos', () => {
    const p = plano('chocadeira', chocar(), foto({ ovos: { p2: 4, p3: 2, p4: 0 } }))
    expect(p.comandos).toEqual([{ id: 'chocadeira', msg: { t: 'chocadeira.auto', on: true, ovo: 'p3', comprar: false, piso: 1_000_000, max: 3 } }])
    expect(p.frases).toEqual([{ chave: 'pj.f.ovo', dados: { ovo: 'P3', n: 2 } }])
  })
  it('Bolsa vazia: o mais valioso permitido; só Shiny permitido: nada a passar', () => {
    expect(plano('chocadeira', chocar({ p4: false }), foto()).comandos[0].msg.ovo).toBe('p3')
    const p = plano('chocadeira', chocar({ p4: false, p3: false, p2: false }), foto())
    expect([p.situacao, chaves(p.avisos)]).toEqual(['vazia', ['pj.a.so_shiny']])
  })
  it('o jogo choca um tipo só: com outros tipos permitidos a do Hub continua; com só aquele, pode desligar', () => {
    const p = plano('chocadeira', chocar(), foto({ ovos: { p2: 0, p3: 0, p4: 1 } }))
    expect([p.desliga, chaves(p.avisos)]).toEqual([false, ['pj.a.um_ovo']])
    const so = plano('chocadeira', chocar({ shiny: false, p3: false, p2: false }), foto({ ovos: { p2: 0, p3: 0, p4: 1 } }))
    expect([so.desliga, so.avisos]).toEqual([true, []])
  })
  it('nunca liga a compra de ovos por conta própria: só mantém a que já estava ligada, e do mesmo ovo', () => {
    const com = (on: boolean, ovo: string) => foto({ auto: noJogo({ chocaAuto: { on, ovo, comprar: true, piso: 9, max: 7 } }), ovos: { p2: 0, p3: 0, p4: 1 } })
    expect(plano('chocadeira', chocar(), com(false, 'p4')).comandos[0].msg).toMatchObject({ on: true, ovo: 'p4', comprar: false, piso: 9, max: 7 })
    // O P4 custa 12 vezes o P2: trocar o ovo sem desligar a compra gastaria o que o jogador não escolheu.
    expect(plano('chocadeira', chocar(), com(true, 'p2')).comandos[0].msg).toMatchObject({ on: true, ovo: 'p4', comprar: false })
    const p = plano('chocadeira', chocar(), com(true, 'p4'))
    expect(p.situacao).toBe('igual')
    expect(p.frases).toContainEqual({ chave: 'pj.f.ovo_compra', dados: { max: 7, piso: 9 } })
  })
})

describe('Captura (Auto capturar → Pokebola "Sem parar")', () => {
  const c = cfg(['autoCaptura'])
  it('sem bola marcada no jogo ele usaria a melhor: marca da mais fraca para a mais forte, como o Hub faz', () => {
    const p = plano('captura', c, foto())
    expect(p.comandos).toEqual([{ id: 'pokebola', msg: { t: 'auto.set', autoBallAteCapturar: false, autoBallSemParar: true, ballIds: [1, 2, 3, 4] } }])
    expect([p.frases, p.desliga]).toEqual([[{ chave: 'pj.f.sem_parar' }], true])
  })
  it('as bolas que o jogador já marcou no jogo ficam como estão', () => {
    const p = plano('captura', c, foto({ auto: noJogo({ bolasMarcadas: [3] }) }))
    expect(p.comandos[0].msg).toEqual({ t: 'auto.set', autoBallAteCapturar: false, autoBallSemParar: true })
    expect(p.frases).toEqual([{ chave: 'pj.f.sem_parar_marcadas' }])
  })
  it('sem saber as bolas do jogo, não liga (usaria a melhor)', () => {
    const p = plano('captura', c, foto({ bolas: [] }))
    expect([p.situacao, p.comandos.length, chaves(p.avisos)]).toEqual(['vazia', 0, ['pj.a.jogo_mudou']])
  })
  it('já ligado = igual; sem VIP = não dá', () => {
    const ja = plano('captura', c, foto({ auto: noJogo({ semParar: true }) }))
    expect([ja.situacao, ja.comandos.length, ja.desliga]).toEqual(['igual', 0, true])
    const sem = plano('captura', c, foto({ vip: false }))
    expect([sem.situacao, sem.comandos.length, sem.desliga]).toEqual(['semVip', 0, false])
  })
  it('com o Modo Pokédex usando a Pokebola do jogo não passa: ao sair ele devolveria a de antes e a conta ficaria sem captura', () => {
    const comAutoHunt = (autoHunt: Record<string, unknown>, modulos: ModuloPokeIdle[] = ['autoCaptura', 'ondeCacar'], f = foto()) =>
      plano('captura', cfg(modulos, { autoHunt: normalizarAutoHunt(autoHunt) }), f)
    const presa = ['vazia', 0, false, ['pj.a.pokedex']]
    const resumo = (p: ReturnType<typeof plano>) => [p.situacao, p.comandos.length, p.desliga, chaves(p.avisos)]
    expect(resumo(comAutoHunt({ trocarHunt: true, modo: 'pokedex' }))).toEqual(presa)
    // Mesmo com o Sem parar já ligado no jogo: o Auto capturar do Hub não pode ser desligado.
    expect(resumo(comAutoHunt({ trocarHunt: true, modo: 'pokedex' }, undefined, foto({ auto: noJogo({ semParar: true }) })))).toEqual(presa)
    // Acabou de ser desligado e ainda está devolvendo a Pokebola.
    expect(resumo(comAutoHunt({ trocarHunt: true, modo: 'melhor', pokedexAntes: { ateCapturar: false, semParar: false, activeId: 7 } }))).toEqual(presa)
    // Escolhido, mas parado: sem a troca de hunt, ou com o "Onde caçar?" desligado, ele não mexe em nada.
    expect(comAutoHunt({ trocarHunt: false, modo: 'pokedex' }).situacao).toBe('vai')
    expect(comAutoHunt({ trocarHunt: true, modo: 'pokedex' }, ['autoCaptura']).situacao).toBe('vai')
  })
})

describe('Radar do RMT (Rotom Sniper → radar.salvar)', () => {
  const regra = (x: Record<string, unknown>) => ({ id: 'r1', active: true, targetType: 'item', targetId: 70050, targetName: 'EXP Share', maxPriceGold: 0, maxPriceGems: 0, maxQty: 1, totalBought: 0, ...x })
  const sniper = (regras: unknown[], radarRotom: Record<string, unknown> = {}) =>
    cfg(['rotomSniper'], { regrasRotom: configHubDe(flagsEfetivas({}), { rotom_sniper_rules: regras }).regrasRotom, radarRotom })
  const radarDe = (p: ReturnType<typeof plano>) => p.comandos[0].msg.radar as { on: boolean; som: boolean; buscas: Record<string, unknown>[] }

  it('regra de item e de pokémon viram buscas que compram até a quantidade que falta', () => {
    const p = plano('radar', sniper([
      regra({ maxPriceGold: 900, maxQty: 5, totalBought: 2 }),
      regra({ id: 'r2', targetType: 'pokemon', targetId: 25, targetName: 'Pikachu', maxPriceGold: 10, maxPriceGems: 3, maxQty: 50 }),
      regra({ id: 'r3', targetType: 'pokemon', targetId: 0, targetName: 'Mewtwo', maxPriceGems: 7, maxQty: 1 })
    ]), foto())
    expect(p.situacao).toBe('vai')
    expect(p.comandos[0].msg.t).toBe('radar.salvar')
    expect(radarDe(p)).toEqual({ on: true, som: true, buscas: [
      { id: 1, on: true, tipo: 'item', itemId: 70050, moeda: 'gold', precoGold: 900, comprar: 3 },
      { id: 2, on: true, tipo: 'pokemon', especieId: 25, precoGold: 10, precoOrb: 3, comprar: 20 },
      { id: 3, on: true, tipo: 'pokemon', busca: 'Mewtwo', moeda: 'orb', precoOrb: 7, comprar: 1 }
    ] })
  })
  it('o radar global de shiny, P5 e nota vira busca; "ignorar Outland" vale para eles', () => {
    const p = plano('radar', sniper([], { snipeAnyShiny: true, maxPriceShinyGems: 4, snipeAnyP5: true, maxPriceP5Gold: 100, snipeByNote: true, minNote: 7.25, maxPriceNoteGold: 50, ignoreOutland: true }), foto())
    expect(radarDe(p).buscas).toEqual([
      { id: 1, on: true, tipo: 'pokemon', soShiny: true, semOutland: true, moeda: 'orb', precoOrb: 4, comprar: 20 },
      { id: 2, on: true, tipo: 'pokemon', soP5: true, semOutland: true, moeda: 'gold', precoGold: 100, comprar: 20 },
      { id: 3, on: true, tipo: 'pokemon', notaMin: 7.25, semOutland: true, moeda: 'gold', precoGold: 50, comprar: 20 }
    ])
  })
  it('regra pausada, já completa, sem preço ou de item sem id não passa', () => {
    const p = plano('radar', sniper([
      regra({ active: false, maxPriceGold: 5 }), regra({ id: 'r2', maxPriceGold: 5, maxQty: 2, totalBought: 2 }),
      regra({ id: 'r3' }), regra({ id: 'r4', targetId: 0, targetName: 'Algo', maxPriceGold: 5 }), regra({ id: 'r5', maxPriceGold: 5 })
    ]), foto())
    expect(radarDe(p).buscas.length).toBe(1)
    expect(p.avisos).toContainEqual({ chave: 'pj.a.radar_fora', dados: { nomes: ['EXP Share', 'Algo'] } })
    expect(plano('radar', sniper([regra({ active: false })]), foto()).situacao).toBe('vazia')
  })
  it('mantém as buscas que já estão no jogo; a do mesmo alvo é atualizada; cabem 5', () => {
    const buscas = [
      { id: 4, on: true, tipo: 'pokemon', soMega: true, precoGold: 1 },
      { id: 2, on: false, tipo: 'item', itemId: 70050, precoGold: 1, comprar: 9, compradas: 3 }
    ]
    const regras = [regra({ maxPriceGold: 900, maxQty: 5 }), ...[1, 2, 3, 4].map((n) => regra({ id: 'x' + n, targetId: n, targetName: 'Item ' + n, maxPriceGold: 5 }))]
    const p = plano('radar', sniper(regras, { snipeAnyShiny: true, maxPriceShinyGold: 5 }), foto({ auto: noJogo({ radar: { on: false, som: false, buscas } }) }))
    const r = radarDe(p)
    expect([r.on, r.som, r.buscas.length]).toEqual([true, false, 5])
    expect(r.buscas[0]).toEqual(buscas[0])
    // A regra pede 5 e o jogo já comprou 3: faltam 2.
    expect(r.buscas[1]).toEqual({ id: 2, on: true, tipo: 'item', itemId: 70050, moeda: 'gold', precoGold: 900, comprar: 2, compradas: 3 })
    expect(r.buscas.slice(2).map((b) => b.id)).toEqual([1, 3, 5])
    expect(p.avisos).toContainEqual({ chave: 'pj.a.radar_cheio', dados: { nomes: ['Item 4', { chave: 'pj.n.shiny' }] } })
  })
  it('busca que o jogo já completou não volta a comprar', () => {
    const buscas = [{ id: 1, on: false, tipo: 'item', itemId: 70050, moeda: 'gold', precoGold: 900, compradas: 5 }]
    const p = plano('radar', sniper([regra({ maxPriceGold: 900, maxQty: 5 })]), foto({ auto: noJogo({ radar: { on: true, som: true, buscas } }) }))
    expect(p.situacao).toBe('igual')
    expect(p.frases).toEqual([{ chave: 'pj.f.busca_feita', dados: { nome: 'EXP Share' } }])
  })
  it('as frases dizem quanto, o quê e por quanto; os radares globais têm nome traduzível', () => {
    const globais = { snipeAnyShiny: true, maxPriceShinyGems: 4, snipeAnyP5: true, maxPriceP5Gold: 9, snipeByNote: true, minNote: 7.25, maxPriceNoteGold: 50, maxPriceNoteGems: 2 }
    expect(plano('radar', sniper([regra({ maxPriceGold: 900, maxQty: 5 })], globais), foto()).frases).toEqual([
      { chave: 'pj.f.busca', dados: { n: 5, nome: 'EXP Share', preco: { chave: 'pj.n.coins', dados: { gold: 900, gemas: 0 } } } },
      { chave: 'pj.f.busca', dados: { n: 20, nome: { chave: 'pj.n.shiny' }, preco: { chave: 'pj.n.gemas', dados: { gold: 0, gemas: 4 } } } },
      { chave: 'pj.f.busca', dados: { n: 20, nome: { chave: 'pj.n.p5' }, preco: { chave: 'pj.n.coins', dados: { gold: 9, gemas: 0 } } } },
      { chave: 'pj.f.busca', dados: { n: 20, nome: { chave: 'pj.n.nota', dados: { nota: 7.25 } }, preco: { chave: 'pj.n.coins_ou_gemas', dados: { gold: 50, gemas: 2 } } } }
    ])
  })
  it('regra infinita vai até o máximo que o jogo aceita, sem estourar o total', () => {
    const qtd = (x: Record<string, unknown>) => radarDe(plano('radar', sniper([regra(x)]), foto())).buscas[0].comprar
    expect(qtd({ maxPriceGold: 10, infinite: true, maxQty: 99_999 })).toBe(1_000_000)
    expect(qtd({ maxPriceGold: 10, maxQty: 0 })).toBe(1_000_000)
    expect(qtd({ maxPriceGold: 1e12, infinite: true, maxQty: 99_999 })).toBe(9007)
  })
  it('item ou espécie que o jogo não conhece mais fica de fora (o jogo recusaria a lista inteira)', () => {
    const c = sniper([regra({ maxPriceGold: 5 }), regra({ id: 'r2', targetId: 7, targetName: 'Item velho', maxPriceGold: 5 }),
      regra({ id: 'r3', targetType: 'pokemon', targetId: 9999, targetName: 'Sumido', maxPriceGold: 5 })])
    expect(precisaDe(c)).toEqual({ nota: false, itens: [70050, 7], especies: [9999] })
    const p = plano('radar', c, foto({ desconhecidos: { itens: [7], especies: [9999] } }))
    expect(radarDe(p).buscas.map((b) => b.itemId)).toEqual([70050])
    expect(p.avisos).toContainEqual({ chave: 'pj.a.radar_fora', dados: { nomes: ['Item velho', 'Sumido'] } })
  })
  it('pokémon só pelo nome: sem um nome que o jogo aceite, a busca casaria com qualquer pokémon ou seria recusada', () => {
    const porNome = (targetName: unknown) => regra({ id: String(targetName), targetType: 'pokemon', targetId: 0, targetName, maxPriceGold: 5 })
    const p = plano('radar', sniper(['   ', '', undefined, '...', 'a<b', 'Pichu+', 'x'.repeat(41), '  Mr.  Mime '].map(porNome)), foto())
    expect(radarDe(p).buscas).toEqual([{ id: 1, on: true, tipo: 'pokemon', busca: 'Mr. Mime', moeda: 'gold', precoGold: 5, comprar: 1 }])
    expect(p.regras).toEqual(['  Mr.  Mime '])
  })
  it('sem VIP não passa', () => {
    expect(plano('radar', sniper([regra({ maxPriceGold: 5 })]), foto({ vip: false })).situacao).toBe('semVip')
  })
})

describe('desligarNoHub', () => {
  const tudo = () => {
    const c = cfg(['ondeCacar', 'treinador', 'chocadeira', 'autoCaptura', 'rotomSniper'], {
      autoHunt: normalizarAutoHunt({ reporEstoque: true, regras: { 'ball:2': { min: 1, alvo: 2 } } }),
      chocadeira: normalizarChocadeiraCfg({ ovos: { shiny: false, p3: false, p2: false } }),
      regrasRotom: configHubDe(flagsEfetivas({}), { rotom_sniper_rules: [
        { id: 'a', active: true, targetType: 'item', targetId: 1, targetName: 'A', maxPriceGold: 5, maxQty: 1, extra: 'fica' },
        { id: 'b', active: true, targetType: 'item', targetId: 0, targetName: 'B', maxPriceGold: 5, maxQty: 1 }
      ] }).regrasRotom,
      radarRotom: { snipeAnyShiny: true, maxPriceShinyGold: 9, minNote: 7 }
    })
    return { c, planos: planejarParaOJogo(c, foto({ pokemons: [pk(1, 5)] }), { tetoDia: 1 }) }
  }

  it('desliga o par de cada grupo confirmado e deixa o resto como está', () => {
    const { c, planos } = tudo()
    const r = desligarNoHub(c, planos, ['compras', 'treino', 'chocadeira', 'captura', 'radar'])
    expect(r.modulos).toEqual({ treinador: false, chocadeira: false, autoCaptura: false })
    expect(r.storage.hub_auto_hunt).toEqual({ reporEstoque: false })
    // Rotom: só as regras que passaram; a "B" (sem id) continua ativa e o resto da regra não se perde.
    expect(r.storage.rotom_sniper_rules).toEqual([
      { id: 'a', active: false, targetType: 'item', targetId: 1, targetName: 'A', maxPriceGold: 5, maxQty: 1, extra: 'fica' },
      { id: 'b', active: true, targetType: 'item', targetId: 0, targetName: 'B', maxPriceGold: 5, maxQty: 1 }
    ])
    expect(r.storage.rotom_sniper_config).toEqual({ snipeAnyShiny: false, maxPriceShinyGold: 9, minNote: 7 })
    expect(r.grupos).toEqual(['compras', 'treino', 'chocadeira', 'captura', 'radar'])
  })
  it('grupo não confirmado não é tocado', () => {
    const { c, planos } = tudo()
    expect(desligarNoHub(c, planos, ['captura'])).toEqual({ modulos: { autoCaptura: false }, storage: {}, grupos: ['captura'] })
    expect(desligarNoHub(c, planos, [])).toEqual({ modulos: {}, storage: {}, grupos: [] })
  })
  it('Treinador com a rotação da equipe ligada: desliga só os postos e o Exp. Share', () => {
    const c = cfg(['treinador'], { treinador: normalizarTreinador({ equipe: true, nivelAlvo: 70 }) })
    const planos = planejarParaOJogo(c, foto({ pokemons: [pk(1, 5)] }), { tetoDia: 1 })
    const r = desligarNoHub(c, planos, ['treino'])
    expect(r.modulos).toEqual({})
    expect(r.storage.hub_treinador).toMatchObject({ postosXp: false, equipe: true, nivelAlvo: 70 })
  })
})

describe('entradas de fora', () => {
  it('configHubDe normaliza o storage dos módulos', () => {
    const c = configHubDe(flagsEfetivas({}), {
      hub_auto_hunt: { reporEstoque: true }, hub_treinador: { nivelAlvo: 60 }, hub_auto_loja: [{ chave: 'ball:1', nome: 'Poké Ball' }, null, { chave: 5 }],
      rotom_sniper_rules: 'x', rotom_sniper_config: null, [CHAVE_PARA_O_JOGO]: { compras: 5, treino: 'x', outro: 9 }
    })
    expect(c.autoHunt.reporEstoque).toBe(true)
    expect(c.treinador.nivelAlvo).toBe(60)
    expect([c.nomes, c.regrasRotom, c.radarRotom, c.passou]).toEqual([{ 'ball:1': 'Poké Ball' }, [], {}, { compras: 5 }])
    expect(() => configHubDe(flagsEfetivas({}), {})).not.toThrow()
  })
  it('fotoDe só aceita um retrato completo e descarta o que não entende', () => {
    expect(fotoDe(null)).toBeNull()
    expect(fotoDe({ situacao: 'ok' })).toBeNull()
    const f = fotoDe({ ...foto(), bolas: [1, 'x', -2, 3], auto: noJogo({ bolasMarcadas: [2, null] as number[] }), pokemons: [pk(1, 5), pk(-2, 5), { id: 'x' }, null, pk(2.5, 1)], refs: ['ball:1', 5], ovos: { p2: '3', p3: -1 }, gold: 'x' })!
    expect(f.pokemons.map((p) => p.id)).toEqual([1])
    expect([f.refs, f.ovos, f.gold, f.bolas, f.auto.bolasMarcadas]).toEqual([['ball:1'], { p2: 3, p3: 0, p4: 0 }, 0, [1, 3], [2]])
  })
  it('pedidoParaOJogo valida o que vem do painel', () => {
    expect(pedidoParaOJogo({ perfilId: 'a', enviar: true, grupos: ['compras', 'x', 'compras'], tetoDia: '10', desligar: true }))
      .toEqual({ perfilId: 'a', enviar: true, grupos: ['compras'], tetoDia: 10, desligar: true })
    expect(pedidoParaOJogo({ perfilId: 'a' })).toEqual({ perfilId: 'a', enviar: false, grupos: [], tetoDia: undefined, desligar: false })
    expect(pedidoParaOJogo({ perfilId: 'a', tetoDia: -5 }).tetoDia).toBeUndefined()
    expect(pedidoParaOJogo({ perfilId: 'a', tetoDia: 9e18 }).tetoDia).toBe(COINS_MAX)
    expect(() => pedidoParaOJogo({ perfilId: '' })).toThrow()
    expect(() => pedidoParaOJogo(null)).toThrow()
  })
})
