import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'
import { FRAGMENTOS_OUTLAND } from '../../src/shared/auto-hunt'

const CODIGO = readFileSync(join(__dirname, '../../modulos/pokeidle-hub/auto-capture/src/auto.js'), 'utf8')

type Ouvinte = (c: Record<string, { newValue?: unknown }>) => void
/** Carrega o auto.js num contexto isolado com localStorage e um chrome.storage falsos. */
function carregar(opts: { local?: Record<string, string>; storage?: Record<string, unknown>; semChrome?: boolean; getAtrasado?: boolean; jogo?: unknown; origem?: string; agora?: () => number } = {}) {
  const local = { ...(opts.local ?? {}) }
  const storage: Record<string, unknown> = { ...(opts.storage ?? {}) }
  const ouvintes: Ouvinte[] = []
  const sets: Record<string, unknown>[] = []
  const timeouts: (() => void)[] = []
  let liberar: () => void = () => {}
  const porta = opts.getAtrasado ? new Promise<void>((r) => { liberar = r }) : Promise.resolve()
  const chrome = {
    storage: {
      local: {
        get: (k: string) => porta.then(() => (k in storage ? { [k]: structuredClone(storage[k]) } : {})),
        set: (o: Record<string, unknown>) => { sets.push(structuredClone(o)); Object.assign(storage, o); return Promise.resolve() }
      },
      onChanged: { addListener: (cb: Ouvinte) => { ouvintes.push(cb) } }
    }
  }
  const ctx: Record<string, unknown> = {
    localStorage: { getItem: (k: string) => local[k] ?? null, setItem: (k: string, v: string) => { local[k] = v } },
    setInterval: () => 0, setTimeout: (fn: () => void) => { timeouts.push(fn); return timeouts.length }, clearTimeout: () => {},
    console, Intl, Date, JSON, Math, Number, String, Object, Array, Map, Set, Promise, URL
  }
  ctx.globalThis = ctx
  const reports: unknown[] = []
  ctx.idleHub = { report: (r: unknown) => { reports.push(r) } }
  if (opts.origem) ctx.location = { origin: opts.origem }
  if (opts.agora) ctx.Date = { now: opts.agora }
  const handlers: Record<string, (m: unknown) => void> = {}
  ctx.__pokeidleHunt = { on: (ev: string, cb: (m: unknown) => void) => { handlers[ev] = cb }, enviar: () => true, carregarJogo: () => Promise.resolve(opts.jogo ?? null) }
  if (!opts.semChrome) ctx.chrome = chrome
  vm.createContext(ctx)
  vm.runInContext(CODIGO, ctx)
  const auto = (ctx.__pokeidleHunt as any).auto
  return { reports, auto, local, storage, ouvintes, sets, timeouts, liberar, handlers, interno: auto._interno, pih: ctx.__pokeidleHunt as Record<string, unknown> }
}
const tick = () => new Promise((r) => setImmediate(r))

describe('auto.js: escolha do topo', () => {
  const linhas = [
    { slug: 'kanto-a', regiao: 'kanto' },
    { slug: 'outland-inv', regiao: 'outland', inviavel: true },
    { slug: 'outland-b', regiao: 'outland' },
    { slug: 'outland-c', regiao: 'outland' }
  ]
  it('sem soOutland, o topo geral', () => {
    expect(carregar().interno.escolherTopo(linhas, false).slug).toBe('kanto-a')
  })
  it('com soOutland, a primeira de Outland viável', () => {
    expect(carregar().interno.escolherTopo(linhas, true).slug).toBe('outland-b')
  })
  it('com soOutland e nenhuma de Outland, nada (não troca)', () => {
    expect(carregar().interno.escolherTopo([{ slug: 'k', regiao: 'kanto' }], true)).toBeUndefined()
  })
  it('com soOutland, a de Outland viável com mais abates/h (não a de mais XP/h)', () => {
    const l = [
      { slug: 'kanto-a', regiao: 'kanto', kph: 9000, xpPokemonH: 9e6 },
      { slug: 'outland-xp', regiao: 'outland', kph: 400, xpPokemonH: 5e6 },
      { slug: 'outland-inv', regiao: 'outland', inviavel: true, kph: 0, xpPokemonH: 0 },
      { slug: 'outland-kills', regiao: 'outland', kph: 1200, xpPokemonH: 2e6 }
    ]
    expect(carregar().interno.escolherTopo(l, true).slug).toBe('outland-kills')
  })
  it('com soOutland e abates/h empatados, a de mais XP/h', () => {
    const l = [
      { slug: 'outland-a', regiao: 'outland', kph: 800, xpPokemonH: 1e6 },
      { slug: 'outland-b', regiao: 'outland', kph: 800, xpPokemonH: 3e6 }
    ]
    expect(carregar().interno.escolherTopo(l, true).slug).toBe('outland-b')
  })
})

describe('auto.js: o ranking pedido para a hunt normal e para o Só Outland', () => {
  async function pedidoCom(cfg: Record<string, unknown>) {
    const pedidos: unknown[] = []
    const t = carregar({ storage: { hub_auto_hunt: { trocarHunt: true, ...cfg } } })
    await tick(); await tick()
    ;(t.pih as any).analisarAtivo = async (extra: unknown) => { pedidos.push(extra); return { linhas: [] } }
    t.handlers.estado({ huntSlug: 'kanto-a' })
    await t.interno.decidirHunt()
    return pedidos.at(-1)
  }
  it('hunt normal: sempre por XP/h, seja qual for a ordem salva no painel', async () => {
    expect(await pedidoCom({ soOutland: false })).toEqual({ soLiberadas: true, ordem: 'xp' })
  })
  it('Só Outland: só as hunts de Outland, qualquer que seja a aba salva no painel', async () => {
    expect(await pedidoCom({ soOutland: true })).toEqual({ soLiberadas: true, ordem: 'xp', regiao: 'outland' })
  })
})

describe('auto.js: config no storage do perfil', () => {
  it('soOutland começa falso', () => { expect(carregar().auto.cfg.soOutland).toBe(false) })

  it('storage vence o localStorage ao fundir', async () => {
    const { auto } = carregar({
      local: { 'pokeidle-hunt:auto:v2': JSON.stringify({ trocarHunt: false, reservaOuro: 1 }) },
      storage: { hub_auto_hunt: { trocarHunt: true, soOutland: true, reservaOuro: 900, regras: { 'ball:2': { min: 5, alvo: 20 } } } }
    })
    await tick(); await tick()
    expect(auto.cfg.trocarHunt).toBe(true)
    expect(auto.cfg.soOutland).toBe(true)
    expect(auto.cfg.reservaOuro).toBe(900)
    expect(auto.cfg.regras['ball:2']).toEqual({ min: 5, alvo: 20 })
  })

  it('sem a chave no storage, migra o localStorage para lá', async () => {
    const { storage } = carregar({ local: { 'pokeidle-hunt:auto:v2': JSON.stringify({ reporEstoque: true, reservaOuro: 777 }) } })
    await tick(); await tick()
    expect((storage.hub_auto_hunt as any).reporEstoque).toBe(true)
    expect((storage.hub_auto_hunt as any).reservaOuro).toBe(777)
  })

  it('onChanged atualiza o cfg ao vivo sem regravar o eco', async () => {
    const { auto, ouvintes, sets } = carregar({ storage: { hub_auto_hunt: { soOutland: false } } })
    await tick(); await tick()
    const gravacoes = sets.length
    const novo = { trocarHunt: true, soOutland: true, reservaOuro: 42, regras: {} }
    for (const cb of ouvintes) cb({ hub_auto_hunt: { newValue: novo } })
    expect(auto.cfg.soOutland).toBe(true)
    expect(auto.cfg.reservaOuro).toBe(42)
    expect(sets.length).toBe(gravacoes) // não regravou o eco
  })

  it('gravarCfg grava nos dois', async () => {
    const { auto, local, storage } = carregar()
    await tick(); await tick()
    auto.cfg.soOutland = true
    auto._interno.gravarCfg()
    await tick()
    expect(JSON.parse(local['pokeidle-hunt:auto:v2']).soOutland).toBe(true)
    expect((storage.hub_auto_hunt as any).soOutland).toBe(true)
  })

  it('sem chrome, funciona como antes', () => {
    const { auto } = carregar({ semChrome: true })
    expect(auto.cfg.modo).toBe('melhor')
  })
})

describe('auto.js: sincronização por campo (revisão)', () => {
  const CHAVE = 'pokeidle-hunt:auto:v2'
  it('I1: storage parcial não apaga as regras só do localStorage', async () => {
    const { auto } = carregar({
      local: { [CHAVE]: JSON.stringify({ regras: { 'ball:2': { min: 5, alvo: 9 } }, reservaOuro: 300 }) },
      storage: { hub_auto_hunt: { soOutland: true } }
    })
    await tick(); await tick()
    expect(auto.cfg.soOutland).toBe(true)
    expect(auto.cfg.regras['ball:2']).toEqual({ min: 5, alvo: 9 })
    expect(auto.cfg.reservaOuro).toBe(300)
  })
  it('I1: regras fundem item a item', async () => {
    const { auto } = carregar({
      local: { [CHAVE]: JSON.stringify({ regras: { 'ball:2': { min: 5, alvo: 9 } } }) },
      storage: { hub_auto_hunt: { regras: { 'item:1': { min: 1, alvo: 2 } } } }
    })
    await tick(); await tick()
    expect(Object.keys(auto.cfg.regras).sort()).toEqual(['ball:2', 'item:1'])
  })
  it('I3: antes do get voltar, gravarCfg não escreve no storage; depois funde e grava só o alterado', async () => {
    const { auto, sets, storage, liberar } = carregar({ getAtrasado: true, storage: { hub_auto_hunt: { trocarHunt: true, reservaOuro: 111 } } })
    auto.cfg.soOutland = true
    auto._interno.gravarCfg()
    expect(sets).toHaveLength(0)
    liberar(); await tick(); await tick()
    expect(auto.cfg.trocarHunt).toBe(true)
    expect(auto.cfg.reservaOuro).toBe(111)
    expect(auto.cfg.soOutland).toBe(true)
    expect(sets).toHaveLength(1)
    expect(sets[0].hub_auto_hunt).toMatchObject({ soOutland: true })
    expect(sets[0].hub_auto_hunt).not.toHaveProperty('trocarHunt')
    expect(sets[0].hub_auto_hunt).not.toHaveProperty('reservaOuro')
    expect(storage.hub_auto_hunt).toMatchObject({ soOutland: true })
  })
  it('gravarCfg depois do init manda só os campos alterados', async () => {
    const { auto, sets } = carregar({ storage: { hub_auto_hunt: { trocarHunt: true } } })
    await tick(); await tick()
    sets.length = 0
    auto.cfg.reservaOuro = 12
    auto._interno.gravarCfg()
    expect(sets).toEqual([{ hub_auto_hunt: { reservaOuro: 12 } }])
  })
  it('minor a: eco igual ao cfg atual não reavalia', async () => {
    const { auto, ouvintes, timeouts } = carregar({ storage: { hub_auto_hunt: { soOutland: true } } })
    await tick(); await tick()
    const antes = timeouts.length
    for (const cb of ouvintes) cb({ hub_auto_hunt: { newValue: { soOutland: true } } })
    await tick()
    expect(timeouts.length).toBe(antes)
    expect(auto.cfg.soOutland).toBe(true)
  })
  it('minor b: normaliza o que chega do storage', async () => {
    const { auto } = carregar({ storage: { hub_auto_hunt: { reservaOuro: -5, regras: { 'ball:1': { min: 10, alvo: 2 }, x: 'lixo' } } } })
    await tick(); await tick()
    expect(auto.cfg.reservaOuro).toBe(0)
    expect(auto.cfg.regras['ball:1']).toEqual({ min: 10, alvo: 10 })
    expect(auto.cfg.regras.x).toBeUndefined()
  })
  it('publicarLoja grava (sem ícone fora do jogo) e só se mudou', async () => {
    const { auto, sets } = carregar()
    await tick(); await tick()
    sets.length = 0
    const itens = [{ chave: 'ball:2', nome: 'Great', preco: 600, grupo: 'Bolas', icone: '/x.png', kind: 'ball', id: 2 }]
    auto._interno.publicarLoja(itens)
    auto._interno.publicarLoja(itens)
    expect(sets).toEqual([{ hub_auto_loja: [{ chave: 'ball:2', nome: 'Great', preco: 600, grupo: 'Bolas' }] }])
    auto._interno.publicarLoja([{ ...itens[0], preco: 700 }])
    expect(sets).toHaveLength(2)
  })
})

describe('auto.js: a loja chega ao Hub assim que o jogo conecta', () => {
  it('o welcome publica hub_auto_loja mesmo com "Repor o estoque" desligado', async () => {
    const jogo = { itens: [{ id: 7, name: 'Potion', category: 'heal', npcPrice: 50 }, { id: 9, name: 'Stone', category: 'stone', npcPrice: 10 }] }
    const { handlers, storage } = carregar({ jogo })
    await tick()
    handlers.welcome?.({ catalogoBolas: [{ id: 1, nome: 'Poke Ball', compravel: true, priceGold: 100 }] })
    await tick(); await tick()
    expect(storage.hub_auto_loja).toEqual([
      { chave: 'ball:1', nome: 'Poke Ball', preco: 100, grupo: 'Bolas' },
      { chave: 'item:7', nome: 'Potion', preco: 50, grupo: 'Poções' }
    ])
  })
})

describe('auto.js: ícone e estoque para o editor do Hub', () => {
  const jogo = { itens: [{ id: 7, name: 'Potion', category: 'heal', npcPrice: 50, icon: 'items/potion.png' }] }
  const welcome = { catalogoBolas: [{ id: 1, nome: 'Poke Ball', compravel: true, priceGold: 100 }] }

  it('publicarLoja manda o ícone como URL absoluta do jogo', async () => {
    const { auto, sets } = carregar({ origem: 'https://pokeidle.io' })
    await tick(); await tick()
    sets.length = 0
    auto._interno.publicarLoja([{ chave: 'item:7', nome: 'Potion', preco: 50, grupo: 'Poções', icone: '/assets/items/potion.png' }])
    expect(sets).toEqual([{ hub_auto_loja: [{ chave: 'item:7', nome: 'Potion', preco: 50, grupo: 'Poções', icone: 'https://pokeidle.io/assets/items/potion.png' }] }])
  })

  it('o estado publica hub_auto_estoque com a quantidade de cada item da loja', async () => {
    const { handlers, storage } = carregar({ jogo })
    await tick()
    handlers.welcome?.(welcome)
    await tick(); await tick()
    handlers.estado?.({ balls: { 1: 12 }, items: { 7: 3 }, gold: 0 })
    expect(storage.hub_auto_estoque).toEqual({ 'ball:1': 12, 'item:7': 3 })
  })

  it('estoque: só grava se mudou e no máximo a cada 5 s (a última mudança sai depois)', async () => {
    let agora = 1_000_000
    const { handlers, sets, timeouts } = carregar({ jogo, agora: () => agora })
    await tick()
    handlers.welcome?.(welcome)
    await tick(); await tick()
    const estoque = () => sets.filter((x) => 'hub_auto_estoque' in x)
    handlers.estado?.({ balls: { 1: 12 }, items: {}, gold: 0 })
    handlers.estado?.({ balls: { 1: 12 }, items: {}, gold: 0 })
    expect(estoque()).toHaveLength(1)
    agora += 1000
    const antes = timeouts.length
    handlers.estado?.({ balls: { 1: 11 }, items: {}, gold: 0 })
    expect(estoque()).toHaveLength(1)
    expect(timeouts.length).toBeGreaterThan(antes)
    agora += 4000
    timeouts.slice(antes).forEach((fn) => fn())
    expect(estoque()).toHaveLength(2)
    expect(estoque()[1]).toEqual({ hub_auto_estoque: { 'ball:1': 11, 'item:7': 0 } })
  })
})

describe('auto.js: pulso para o Hub (PATCH Hub)', () => {
  it('grava hub_pulso: ativo com a troca de hunt ou a reposição ligada; semJogoDesde enquanto sem o servidor', async () => {
    let agora = 1000
    const { interno, storage, handlers, pih } = carregar({ storage: { hub_auto_hunt: { trocarHunt: true } }, agora: () => agora })
    await tick(); await tick()
    interno.pulso()
    expect(storage.hub_pulso).toEqual({ em: 1000, ativo: true, semJogoDesde: 1000 }) // sem conexão e sem estado
    pih.socket = { readyState: 1 }
    handlers.estado({})
    agora = 2000
    interno.pulso()
    expect(storage.hub_pulso).toEqual({ em: 2000, ativo: true, semJogoDesde: 0 })
    pih.socket = { readyState: 3 }
    agora = 3000
    interno.pulso()
    agora = 4000
    interno.pulso()
    expect(storage.hub_pulso).toEqual({ em: 4000, ativo: true, semJogoDesde: 3000 })
  })
  it('tudo desligado: ativo false', async () => {
    const { interno, storage } = carregar({ storage: { hub_auto_hunt: { trocarHunt: false, reporEstoque: false } } })
    await tick(); await tick()
    interno.pulso()
    expect(storage.hub_pulso).toMatchObject({ ativo: false, semJogoDesde: 0 })
  })
})

describe('auto.js: o tipo do dia mudou, a hunt é reavaliada na hora', () => {
  const linhas = [{ slug: 'kanto-a', regiao: 'kanto' }, { slug: 'kanto-b', regiao: 'kanto' }]
  const dia = (tipo: string | null) => ({ diaSazonal: { tipo } })

  async function montar() {
    const t = carregar({ storage: { hub_auto_hunt: { trocarHunt: true } } })
    await tick(); await tick()
    const pedidos: unknown[] = []
    ;(t.pih as any).tipoDoDia = (e: any) => e?.diaSazonal?.tipo ?? null
    ;(t.pih as any).analisarAtivo = async (extra: unknown) => { pedidos.push(extra); return { linhas } }
    t.handlers.welcome({ hunts: [] })
    return { ...t, pedidos }
  }
  /** Roda os setTimeout agendados até aqui (o avaliar entra por eles). */
  async function rodarAgendados(t: { timeouts: (() => void)[] }) {
    for (const fn of t.timeouts.splice(0)) fn()
    for (let i = 0; i < 6; i++) await tick()
  }

  it('o primeiro estado só anota o tipo; a troca DARK → FIRE reavalia e avisa o Hub', async () => {
    const t = await montar()
    t.handlers.estado({ huntSlug: 'kanto-b', ...dia('DARK') })
    await rodarAgendados(t)
    const antes = t.pedidos.length
    t.handlers.estado({ huntSlug: 'kanto-b', ...dia('DARK') })
    await rodarAgendados(t)
    expect(t.pedidos.length).toBe(antes)
    t.handlers.estado({ huntSlug: 'kanto-b', ...dia('FIRE') })
    await rodarAgendados(t)
    expect(t.pedidos.length).toBe(antes + 1)
    expect(t.reports.map((r: any) => r.texto)).toContain('Auto Hunt: o tipo do dia mudou (DARK → FIRE), reavaliando a hunt')
  })

  it('tipo que chega depois (null → DARK) reavalia sem aviso', async () => {
    const t = await montar()
    t.handlers.estado({ huntSlug: 'kanto-b', ...dia(null) })
    await rodarAgendados(t)
    const antes = t.pedidos.length
    t.handlers.estado({ huntSlug: 'kanto-b', ...dia('DARK') })
    await rodarAgendados(t)
    expect(t.pedidos.length).toBe(antes + 1)
    expect(t.reports).toEqual([])
  })

  it('troca no meio de uma avaliação: avalia de novo quando ela termina', async () => {
    const t = await montar()
    t.handlers.estado({ huntSlug: 'kanto-b', ...dia('DARK') })
    await rodarAgendados(t)
    let soltar: () => void = () => {}
    ;(t.pih as any).analisarAtivo = (extra: unknown) => { t.pedidos.push(extra); return new Promise((r) => { soltar = () => r({ linhas }) }) }
    const antes = t.pedidos.length
    const emCurso = t.auto.avaliar()
    await tick()
    t.handlers.estado({ huntSlug: 'kanto-b', ...dia('FIRE') })
    await rodarAgendados(t) // o avaliar agendado esbarra no que está em curso
    soltar(); await emCurso
    ;(t.pih as any).analisarAtivo = async (extra: unknown) => { t.pedidos.push(extra); return { linhas } }
    await rodarAgendados(t)
    expect(t.pedidos.length).toBe(antes + 2)
  })

  it('com a troca de hunt desligada, não avisa', async () => {
    const t = carregar()
    await tick(); await tick()
    ;(t.pih as any).tipoDoDia = (e: any) => e?.diaSazonal?.tipo ?? null
    t.handlers.estado({ huntSlug: 'kanto-b', ...dia('DARK') })
    t.handlers.estado({ huntSlug: 'kanto-b', ...dia('FIRE') })
    expect(t.reports).toEqual([])
  })
})

describe('auto.js: Auto Hunt inteligente (evento de XP)', () => {
  const linhas = [
    { slug: 'kanto-a', regiao: 'kanto' },
    { slug: 'outland-b', regiao: 'outland' }
  ]
  const base = { soOutland: true, inteligente: true, eventoMinPct: 50 }

  it('pctEventoXp: a mesma regra do Hub (maior das duas, só ativo)', () => {
    const { interno } = carregar()
    expect(interno.pctEventoXp({ xpTreinadorPct: 20, xpPokemonPct: 75, terminaEm: 2000 }, 1000)).toBe(75)
    expect(interno.pctEventoXp({ xpTreinadorPct: 100, xpPokemonPct: 100, terminaEm: 1000 }, 1000)).toBe(0)
    expect(interno.pctEventoXp(null, 1000)).toBe(0)
  })
  it('evento >= X%: o topo geral, ignorando Só Outland', () => {
    expect(carregar().interno.escolherTopoComEvento(linhas, base, 50).slug).toBe('kanto-a')
  })
  it('evento abaixo de X% ou inteligente desligado: o caminho normal (Só Outland)', () => {
    const { interno } = carregar()
    expect(interno.escolherTopoComEvento(linhas, base, 49).slug).toBe('outland-b')
    expect(interno.escolherTopoComEvento(linhas, { ...base, inteligente: false }, 100).slug).toBe('outland-b')
  })
  it('evento: pula a hunt inviável do topo', () => {
    const l = [{ slug: 'x', regiao: 'kanto', inviavel: true }, ...linhas]
    expect(carregar().interno.escolherTopoComEvento(l, base, 80).slug).toBe('kanto-a')
  })

  it('decidirHunt no evento pede o ranking por XP e avisa o Hub só na virada', async () => {
    const pedidos: unknown[] = []
    const t = carregar({ storage: { hub_auto_hunt: { trocarHunt: true, soOutland: true, inteligente: true, eventoMinPct: 50 } } })
    await tick(); await tick()
    ;(t.pih as any).analisarAtivo = async (extra: unknown) => { pedidos.push(extra); return { linhas } }
    t.handlers.estado({ huntSlug: 'outland-b', evento: { xpTreinadorPct: 100, xpPokemonPct: 100, terminaEm: Date.now() + 3_600_000 } })
    await t.interno.decidirHunt()
    expect(pedidos.at(-1)).toEqual({ soLiberadas: true, ordem: 'xp', regiao: 'todas' })
    expect(t.interno.modoEvento()).toBe(100)
    await t.interno.decidirHunt()
    t.handlers.estado({ huntSlug: 'kanto-a', evento: null })
    await t.interno.decidirHunt()
    expect(pedidos.at(-1)).toEqual({ soLiberadas: true, ordem: 'xp', regiao: 'outland' })
    expect(t.interno.modoEvento()).toBe(0)
    expect(t.reports.map((r: any) => r.texto)).toEqual([
      'Auto Hunt: evento de +100% XP, indo para a melhor hunt de XP',
      'Auto Hunt: evento de XP acabou, voltando para a hunt normal'
    ])
  })
})

describe('auto.js: limite de drops por dia da Outland', () => {
  const linhas = [
    { slug: 'kanto-ruim', nome: 'Kanto Ruim', regiao: 'kanto', inviavel: true },
    { slug: 'kanto-a', nome: 'Kanto A', regiao: 'kanto' },
    { slug: 'outland-b', nome: 'Outland B', regiao: 'outland', kph: 900 },
    { slug: 'kanto-c', nome: 'Kanto C', regiao: 'kanto' }
  ]
  const MIN = 60_000
  const DUAS_HORAS = 120 * MIN
  const CHAVE = 70011, SHINY_STONE = 70012, BICICLETA = 70013, OVO_SHINY = 70017, BOSS_TOKEN = 70000
  /** O `tetosDoDia` do servidor, com quanto caiu hoje de cada item (0 no que não vier). */
  const contagem = (hoje: Record<number, number> = {}, faltaMs: number | null = DUAS_HORAS) => ({
    t: 'tetosDoDia', faltaMs,
    tetos: [[OVO_SHINY, 1000], [CHAVE, 5000], [BICICLETA, 5000], [SHINY_STONE, 5000], [BOSS_TOKEN, 200_000]]
      .map(([itemId, teto]) => ({ itemId, hoje: hoje[itemId] ?? 0, teto }))
  })

  async function montar(cfg: Record<string, unknown> = {}, opts: { estado?: Record<string, unknown>; hunts?: unknown[]; jogo?: unknown; local?: Record<string, string>; agora?: number } = {}) {
    let agora = opts.agora ?? 1_000_000_000
    const t = carregar({ agora: () => agora, jogo: opts.jogo, local: opts.local, storage: { hub_auto_hunt: { trocarHunt: true, soOutland: true, outlandLimite: true, ...cfg } } })
    await tick(); await tick()
    const enviados: any[] = []
    const pedidos: any[] = []
    const pih = t.pih as any
    pih.enviar = (m: unknown) => { enviados.push(m); return true }
    pih.analisarAtivo = async (extra: any) => { pedidos.push(extra); return { linhas: linhas.filter((l) => extra.regiao !== 'outland' || l.regiao === 'outland') } }
    t.handlers.welcome({ hunts: opts.hunts ?? [] })
    t.handlers.estado({ huntSlug: 'johto-z', level: 100, ...opts.estado })
    agora += MIN // já passou da porta de 12 s da última entrada
    return {
      ...t, enviados, pedidos, pih,
      agora: () => agora,
      avancar: (ms: number) => { agora += ms },
      consultas: () => enviados.filter((m) => m.t === 'wiki.economia').length,
      responder: (m: unknown) => t.handlers.tetosDoDia(m),
      textos: () => t.reports.map((r: any) => r.texto),
      /** Um ciclo: decide e tenta trocar. Devolve a hunt para onde mandou ir, ou null. */
      ciclo: async () => {
        const antes = enviados.length
        await t.interno.decidirHunt()
        t.interno.tentarTrocarHunt()
        return enviados.slice(antes).find((m) => m.t === 'hunt.select')?.slug ?? null
      }
    }
  }
  /** Já com a contagem de hoje em mãos. */
  async function montarCom(hoje: Record<number, number>, cfg: Record<string, unknown> = {}, faltaMs: number | null = DUAS_HORAS) {
    const t = await montar(cfg)
    await t.ciclo()
    t.responder(contagem(hoje, faltaMs))
    return t
  }

  it('começa desligado e valida os dois campos', async () => {
    expect(carregar().auto.cfg).toMatchObject({ outlandLimite: false, outlandDepois: '' })
    const a = carregar({ storage: { hub_auto_hunt: { outlandLimite: 1, outlandDepois: '  rota-1 ' } } })
    const b = carregar({ storage: { hub_auto_hunt: { outlandDepois: 5 } } })
    await tick(); await tick()
    expect(a.auto.cfg).toMatchObject({ outlandLimite: true, outlandDepois: 'rota-1' })
    expect(b.auto.cfg.outlandDepois).toBe('')
  })

  it('só consulta o servidor com a troca, o Só Outland e a opção ligados', async () => {
    for (const desligado of ['trocarHunt', 'soOutland', 'outlandLimite']) {
      const t = await montar({ [desligado]: false })
      await t.auto.avaliar()
      expect(t.consultas(), desligado).toBe(0)
    }
    const t = await montar()
    await t.auto.avaliar()
    expect(t.enviados).toEqual([{ t: 'wiki.economia' }])
  })

  it.each([CHAVE, SHINY_STONE, BICICLETA])('fragmento %i no limite: vai para a melhor hunt de XP viável, de qualquer região', async (id) => {
    const t = await montarCom({ [id]: 5000 })
    expect(await t.ciclo()).toBe('kanto-a') // no mesmo instante da consulta: ela não gasta o freio das trocas
    expect(t.pedidos).toEqual([{ soLiberadas: true, ordem: 'xp', regiao: 'todas' }])
  })

  it('abaixo do limite, continua na Outland', async () => {
    const t = await montarCom({ [CHAVE]: 4999, [SHINY_STONE]: 4999, [BICICLETA]: 4999 })
    expect(await t.ciclo()).toBe('outland-b')
    expect(t.pedidos).toEqual([{ soLiberadas: true, ordem: 'xp', regiao: 'outland' }])
  })

  it('conta os mesmos fragmentos que o editor do Hub mostra', () => {
    expect(Object.keys(carregar().interno.FRAGMENTOS_OUTLAND).map(Number).sort()).toEqual([...FRAGMENTOS_OUTLAND].sort())
  })

  it('Boss Token e Fragmento de Ovo Shiny no limite não contam', async () => {
    const t = await montarCom({ [BOSS_TOKEN]: 200_000, [OVO_SHINY]: 1000 })
    expect(await t.ciclo()).toBe('outland-b')
  })

  it('com uma hunt escolhida, vai para ela; se não der para caçar lá, para a melhor de XP', async () => {
    expect(await (await montarCom({ [CHAVE]: 5000 }, { outlandDepois: 'kanto-c' })).ciclo()).toBe('kanto-c')
    expect(await (await montarCom({ [CHAVE]: 5000 }, { outlandDepois: 'nao-liberada' })).ciclo()).toBe('kanto-a')
    expect(await (await montarCom({ [CHAVE]: 5000 }, { outlandDepois: 'kanto-ruim' })).ciclo()).toBe('kanto-a')
  })

  it('a contagem zerou (passou o faltaMs): consulta de novo e volta para a Outland', async () => {
    const t = await montarCom({ [CHAVE]: 5000 })
    expect(await t.ciclo()).toBe('kanto-a')
    t.avancar(DUAS_HORAS - 1)
    expect(await t.ciclo()).toBe('kanto-a') // ainda é o mesmo dia; já passaram 5 min, então consulta de novo
    t.responder(contagem({ [CHAVE]: 5000 }, 1))
    t.avancar(MIN)
    const antes = t.consultas()
    expect(await t.ciclo()).toBeNull() // venceu: pergunta e espera a contagem nova
    expect(t.consultas()).toBe(antes + 1)
    t.responder(contagem({ [CHAVE]: 3 }, 24 * 60 * MIN))
    expect(await t.ciclo()).toBe('outland-b')
  })

  it('espera a primeira contagem por até 10 s, em vez de ir à Outland e voltar; sem resposta, segue como antes', async () => {
    const t = await montar()
    expect(await t.ciclo()).toBeNull()
    t.avancar(9_000)
    expect(await t.ciclo()).toBeNull()
    expect(t.pedidos).toEqual([])
    t.avancar(21_000) // o ciclo seguinte, 30 s depois da consulta
    expect(await t.ciclo()).toBe('outland-b')
    expect(t.consultas()).toBe(1)
    t.avancar(30_000) // servidor calado: consulta a cada minuto, sem segurar mais a troca
    expect(await t.ciclo()).toBe('outland-b')
    expect(t.consultas()).toBe(2)
  })

  it('com a contagem em mãos, consulta a cada 5 minutos', async () => {
    const t = await montarCom({})
    t.avancar(4 * MIN)
    await t.ciclo()
    expect(t.consultas()).toBe(1)
    t.avancar(MIN)
    await t.ciclo()
    expect(t.consultas()).toBe(2)
  })

  it('com a conexão fechada, a consulta não conta e a troca não fica esperando', async () => {
    const t = await montar()
    const enviar = t.pih.enviar
    t.pih.enviar = () => false
    await t.ciclo()
    expect(t.pedidos).toEqual([{ soLiberadas: true, ordem: 'xp', regiao: 'outland' }])
    t.pih.enviar = enviar
    await t.ciclo()
    expect(t.consultas()).toBe(1)
  })

  it('a contagem que faltava, ou que muda a decisão, reavalia na hora; a de rotina não refaz o ranking', async () => {
    const t = await montar()
    await t.auto.avaliar()
    const agendados = () => t.timeouts.length
    let n = agendados()
    t.responder(contagem({ [CHAVE]: 4000 })) // a primeira, que a troca esperava
    expect(agendados()).toBe(n + 1)
    n = agendados()
    t.responder(contagem({ [CHAVE]: 4100 })) // rotina
    expect(agendados()).toBe(n)
    t.responder(contagem({ [CHAVE]: 5000 })) // acabou
    expect(agendados()).toBe(n + 1)
    t.responder(contagem({ [CHAVE]: 5000 }))
    expect(agendados()).toBe(n + 1)
    t.timeouts.at(-1)!()
    for (let i = 0; i < 6; i++) await tick()
    expect(t.enviados.at(-1)).toEqual({ t: 'hunt.select', slug: 'kanto-a' })
  })

  it('o evento de XP continua mandando: nem consulta', async () => {
    const evento = { xpTreinadorPct: 100, xpPokemonPct: 100, terminaEm: 9e15 }
    const t = await montar({ inteligente: true, eventoMinPct: 50 }, { estado: { evento } })
    expect(await t.ciclo()).toBe('kanto-a')
    expect(t.consultas()).toBe(0)
  })

  it('o Modo Pokédex continua mandando, mesmo com o limite acabado', async () => {
    const hunts = [{ slug: 'johto-dex', nome: 'Dex', nivel: 1, especies: [{ pokeId: 7 }] }]
    const t = await montar({ modo: 'pokedex' }, {
      hunts, jogo: { mod: { pokedex: { chavePokedex: (id: number) => id } } },
      estado: { loja: { vip: true }, pokemons: [{ id: 1, slot: 0, nome: 'Squirtle', stats: {} }] }
    })
    t.pih.analisarPokemon = async () => ({ linhas: [{ slug: 'johto-dex', nome: 'Dex', nivel: 1, regiao: 'johto', kph: 100 }] })
    t.responder(contagem({ [CHAVE]: 5000 }))
    expect(await t.ciclo()).toBe('johto-dex')
    expect(t.consultas()).toBe(0)
  })

  it('avisa o Hub só na virada: quando acaba (com o fragmento e o destino) e quando renova', async () => {
    const t = await montarCom({ [SHINY_STONE]: 5000 })
    await t.ciclo()
    t.avancar(30_000)
    await t.ciclo()
    t.avancar(DUAS_HORAS)
    await t.ciclo()
    t.responder(contagem({}, 24 * 60 * MIN))
    await t.ciclo()
    await t.ciclo()
    expect(t.textos()).toEqual([
      'Auto Hunt: acabou o limite de hoje do Fragmento de Shiny Stone na Outland, indo para Kanto A',
      'Auto Hunt: o limite de drops da Outland renovou, voltando para lá'
    ])
  })

  it('recarregar a página não repete o aviso, e "renovou" só sai com a contagem nova em mãos', async () => {
    const t = await montarCom({ [CHAVE]: 5000 })
    await t.ciclo()
    expect(t.textos()).toHaveLength(1)
    const r = await montar({}, { local: t.local, agora: t.agora() }) // a mesma conta, recarregada
    await r.ciclo()
    r.avancar(30_000)
    expect(await r.ciclo()).toBe('outland-b') // sem resposta não dá para saber: segue como antes, calado
    r.responder(contagem({ [CHAVE]: 5000 }))
    r.avancar(5000)
    expect(await r.ciclo()).toBe('kanto-a')
    expect(r.textos()).toEqual([])
    r.responder(contagem())
    r.avancar(5000)
    expect(await r.ciclo()).toBe('outland-b')
    expect(r.textos()).toEqual(['Auto Hunt: o limite de drops da Outland renovou, voltando para lá'])
  })

  it('servidor calado: depois de 3 consultas sem resposta, pergunta só a cada 5 minutos', async () => {
    const t = await montar()
    for (let i = 0; i < 4; i++) { await t.ciclo(); t.avancar(MIN) }
    expect(t.consultas()).toBe(3)
    t.avancar(3 * MIN) // 5 minutos depois da última
    await t.ciclo()
    expect(t.consultas()).toBe(4)
  })

  it('desligar a opção com o limite acabado volta para a Outland, sem dizer que renovou', async () => {
    const t = await montarCom({ [CHAVE]: 5000 })
    await t.ciclo()
    t.auto.cfg.outlandLimite = false
    t.avancar(30_000)
    expect(await t.ciclo()).toBe('outland-b')
    expect(t.textos()).toHaveLength(1)
  })

  it('o rótulo do bloco no jogo mostra o motivo de estar fora da Outland', async () => {
    const t = await montarCom({ [CHAVE]: 4999 })
    const rotulo = () => /data-auto="rotulo">([^<]*)</.exec(t.auto.blocoPainel(null))![1]
    expect(rotulo()).toBe('parcial')
    t.responder(contagem({ [CHAVE]: 5000 }))
    expect(rotulo()).toBe('limite da Outland')
    t.avancar(DUAS_HORAS)
    expect(rotulo()).toBe('parcial')
  })

  it('resposta estranha não derruba nada nem tira a conta da Outland', async () => {
    const t = await montar()
    await t.ciclo()
    for (const m of [null, {}, { tetos: 'x' }, { faltaMs: 1000, tetos: [] },
      { faltaMs: 1000, tetos: [null, {}, { itemId: CHAVE }, { itemId: CHAVE, hoje: 'x', teto: 5000 }, { itemId: CHAVE, hoje: 9, teto: 0 }] }]) t.responder(m)
    t.avancar(30_000)
    expect(await t.ciclo()).toBe('outland-b')
    expect(t.storage.hub_auto_limite).toBeUndefined()
  })

  it('contagem sem o faltaMs vale até a próxima consulta', async () => {
    const t = await montarCom({ [CHAVE]: 5000 }, {}, null)
    expect(await t.ciclo()).toBe('kanto-a')
    t.avancar(MIN)
    expect(await t.ciclo()).toBeNull()
    expect(t.consultas()).toBe(2)
  })

  it('publica a contagem de hoje para o editor do Hub, só dos fragmentos da Outland', async () => {
    const t = await montarCom({ [CHAVE]: 1200, [BICICLETA]: 1300, [SHINY_STONE]: 1100, [BOSS_TOKEN]: 9 })
    expect(t.storage.hub_auto_limite).toEqual({
      ate: t.agora() + DUAS_HORAS,
      itens: [{ id: CHAVE, hoje: 1200, teto: 5000 }, { id: BICICLETA, hoje: 1300, teto: 5000 }, { id: SHINY_STONE, hoje: 1100, teto: 5000 }]
    })
  })

  it('publica as hunts do jogo para o editor escolher: por região do mapa e nível, só se mudou', async () => {
    const t = await montar()
    t.pih.engine = { REGIOES_DO_MAPA: [{ id: 'kanto' }, { id: 'outland' }], regiaoDoMapa: (h: any) => h.area }
    t.sets.length = 0
    const hunts = [
      { slug: 'o1', nome: 'Outland Norte', nivel: 300, area: 'outland', especies: [{ pokeId: 1 }] },
      { slug: 'k2', nome: 'Rota 2', nivel: 20, area: 'kanto' },
      { slug: 'k1', nome: 'Rota 1', nivel: 5, area: 'kanto' },
      { nome: 'sem slug', area: 'kanto' }
    ]
    t.handlers.welcome({ hunts })
    t.handlers.welcome({ hunts })
    expect(t.sets.filter((s) => 'hub_auto_hunts' in s)).toEqual([{ hub_auto_hunts: [
      { slug: 'k1', nome: 'Rota 1', nivel: 5, grupo: 'Kanto' },
      { slug: 'k2', nome: 'Rota 2', nivel: 20, grupo: 'Kanto' },
      { slug: 'o1', nome: 'Outland Norte', nivel: 300, grupo: 'Outland' }
    ] }])
  })
})

describe('auto.js: o maior degrau da Outland', () => {
  const MIN = 60_000
  // Os primeiros dos 40 degraus do jogo, na forma em que ele os manda.
  const ESCADA = [[150, 1], [500, 1.1], [750, 1.15], [1000, 1.25], [1250, 1.3], [1500, 1.5], [1800, 1.65], [2000, 1.85], [2250, 2]]
    .map(([nivel, mult], i) => ({ tier: 101 + i, numero: i + 1, rotulo: `Outland ${i + 1}`, nivel, mult }))
  const HUNTS = [['kanto-a', 'kanto'], ['outland-b', 'outland'], ['outland-c', 'outland']].map(([slug, area]) => ({ slug, nome: slug, nivel: 5, area }))

  describe('degrauParaSubir', () => {
    const subir = (nivel: unknown, atual?: unknown, escada: unknown = ESCADA) => carregar().interno.degrauParaSubir(escada, nivel, atual)?.tier ?? null

    it('o de maior multiplicador que o nível libera', () => {
      expect([500, 1999, 2000, 99_999].map((n) => subir(n, 101))).toEqual([102, 107, 108, 109])
    })
    it('quem nunca escolheu, ou tem um degrau que a lista não conhece, está no primeiro', () => {
      expect([subir(2000), subir(2000, null), subir(2000, 3)]).toEqual([108, 108, 108])
      expect(subir(150)).toBeNull()
    })
    it('nada a subir: já está no maior, está acima dele ou não tem nível para a Outland', () => {
      expect([subir(2000, 108), subir(2000, 109), subir(149), subir(undefined)]).toEqual([null, null, null, null])
    })
    it('não depende da ordem da lista nem cai com uma lista estranha', () => {
      expect(subir(2000, 101, [ESCADA[7], ESCADA[0], ESCADA[3]])).toBe(108)
      for (const escada of [null, {}, 'x', [], [null, {}, { tier: 108 }, { tier: 'x', mult: 2, nivel: 1 }]]) expect(subir(2000, 101, escada)).toBeNull()
    })
  })

  async function montar(cfg: Record<string, unknown> = {}, opts: { estado?: Record<string, unknown>; escada?: unknown; jogo?: unknown; melhor?: string } = {}) {
    let agora = 1_000_000_000
    const t = carregar({ agora: () => agora, jogo: opts.jogo, storage: { hub_auto_hunt: { trocarHunt: true, ...cfg } } })
    await tick(); await tick()
    const pih = t.pih as any
    const enviados: any[] = []
    let eu: Record<string, unknown> = { huntSlug: 'outland-b', level: 2000, ...opts.estado }
    pih.enviar = (m: unknown) => { enviados.push(m); return true }
    pih.engine = { regiaoDoMapa: (h: any) => h.area }
    pih.analisarAtivo = async () => ({ linhas: [{ slug: opts.melhor ?? eu.huntSlug, regiao: 'outland', kph: 1 }] })
    /** O estado que o jogo manda, com o que mudou desde o último. */
    const estado = (mudou: Record<string, unknown> = {}) => { eu = { ...eu, ...mudou }; t.handlers.estado(eu) }
    t.handlers.welcome({ hunts: HUNTS, outlandTiers: 'escada' in opts ? opts.escada : ESCADA })
    estado()
    agora += MIN // já passou da porta de 12 s da última entrada
    return {
      ...t, enviados, estado, agora: () => agora, avancar: (ms: number) => { agora += ms },
      /** Em combate: a saída da hunt está fechada. */
      lutar: () => estado({ ondaSeq: 7, combateOndaSeq: 7, centroLivreEm: agora + 60 * MIN }),
      degraus: () => enviados.filter((m) => m.t === 'outland.tier').map((m) => m.tier),
      textos: () => t.reports.map((r: any) => r.texto)
    }
  }

  it('vem ligado, também na conta de antes da opção, e respeita quem desligar', async () => {
    const antiga = carregar({ storage: { hub_auto_hunt: { trocarHunt: true } } })
    const desligada = carregar({ storage: { hub_auto_hunt: { outlandDegrau: false } } })
    await tick(); await tick()
    expect([carregar(), antiga, desligada].map((t) => t.auto.cfg.outlandDegrau)).toEqual([true, true, false])
  })

  it.each([true, false])('caçando na Outland, sobe para o maior que o nível libera (Só Outland: %s)', async (soOutland) => {
    const t = await montar({ soOutland })
    await t.auto.avaliar()
    expect(t.enviados).toEqual([{ t: 'outland.tier', tier: 108 }])
  })

  it('já no maior, fora da Outland, com a opção desligada ou sem a troca automática: não manda nada', async () => {
    const casos = {
      'já no maior': await montar({}, { estado: { outlandTier: 108 } }),
      'fora da Outland': await montar({}, { estado: { huntSlug: 'kanto-a' } }),
      'opção desligada': await montar({ outlandDegrau: false }),
      'sem a troca automática': await montar({ trocarHunt: false })
    }
    for (const [nome, t] of Object.entries(casos)) {
      await t.auto.avaliar()
      t.estado()
      expect(t.enviados, nome).toEqual([])
    }
  })

  it.each<[string, (t: Awaited<ReturnType<typeof montar>>) => void]>([
    ['a onda acabou', (t) => t.handlers.campo({ mobs: [{ s: 1, x: true }, { s: 2, x: true }] })],
    ['a onda nova ainda não levou golpe', (t) => t.estado({ ondaSeq: 8 })]
  ])('em combate, espera a hora em que o jogo deixa sair da hunt: %s', async (_nome, liberar) => {
    const t = await montar()
    t.lutar()
    await t.auto.avaliar()
    t.handlers.campo({ mobs: [{ s: 1 }, { s: 2 }] })
    t.estado()
    expect(t.enviados).toEqual([])
    liberar(t)
    expect(t.degraus()).toEqual([108])
  })

  it('logo depois de entrar na hunt, espera os 12 s', async () => {
    const t = await montar()
    t.estado({ huntSlug: 'outland-c' })
    t.avancar(5_000)
    await t.auto.avaliar()
    expect(t.enviados).toEqual([])
    t.avancar(7_000)
    t.estado()
    expect(t.degraus()).toEqual([108])
  })

  it.each([
    ['no centro', { noCentro: true }], ['no Safari', { safari: { dentro: true } }], ['em casa', { casa: { dentro: 'c1' } }], ['no boss', { boss: { arena: { key: 'b1' } } }]
  ])('%s, espera voltar para a hunt', async (_onde, estado) => {
    const t = await montar({}, { estado })
    await t.auto.avaliar()
    expect(t.enviados).toEqual([])
    t.estado({ noCentro: false, safari: null, casa: null, boss: null })
    expect(t.degraus()).toEqual([108])
  })

  it('avisa quando o jogo confirma, uma vez só, e não pede de novo', async () => {
    const t = await montar()
    await t.auto.avaliar()
    expect(t.textos()).toEqual([]) // pedir ainda não é subir
    t.estado({ outlandTier: 108 })
    for (let i = 0; i < 10; i++) { t.avancar(30_000); await t.auto.avaliar() }
    expect(t.textos()).toEqual(['Auto Hunt: subiu para a Outland 8 (drops raros ×1,85)'])
    expect(t.degraus()).toEqual([108])
  })

  it('passou de nível: pede o próximo já no ciclo seguinte', async () => {
    const t = await montar()
    await t.auto.avaliar()
    t.estado({ outlandTier: 108, level: 2250 })
    t.avancar(30_000)
    await t.auto.avaliar()
    expect(t.degraus()).toEqual([108, 109])
  })

  it('o jogo não aceitou: insiste cada vez menos e avisa uma vez só', async () => {
    const t = await montar()
    const quando: number[] = [] // em minutos
    const avisouEm: number[] = []
    for (let s = 0; s < 3600; s += 30) {
      const [mandados, avisos] = [t.enviados.length, t.textos().length]
      await t.auto.avaliar()
      if (t.enviados.length > mandados) quando.push(s / 60)
      if (t.textos().length > avisos) avisouEm.push(s / 60)
      t.avancar(30_000)
    }
    expect(quando).toEqual([0, 1, 3, 7, 15, 25, 35, 45, 55])
    expect(avisouEm).toEqual([7]) // depois de três pedidos sem efeito
    expect(t.textos()).toEqual(['Auto Hunt: o jogo não aceitou subir para a Outland 8; sigo tentando de tempos em tempos'])
  })

  it('com uma troca de hunt pendente, ela vai na frente', async () => {
    const t = await montar({}, { melhor: 'outland-c' })
    await t.auto.avaliar()
    expect(t.enviados).toEqual([{ t: 'hunt.select', slug: 'outland-c' }])
    t.estado({ huntSlug: 'outland-c' })
    t.avancar(30_000)
    await t.auto.avaliar()
    expect(t.enviados.slice(1)).toEqual([{ t: 'outland.tier', tier: 108 }])
  })

  it('saiu da Outland antes de mandar: o pedido não sai', async () => {
    const t = await montar()
    t.lutar()
    await t.auto.avaliar()
    t.estado({ huntSlug: 'kanto-a', ondaSeq: 8 })
    t.avancar(MIN)
    t.estado()
    expect(t.enviados).toEqual([])
  })

  it.each([{ outlandDegrau: false }, { trocarHunt: false }])('desligou no Hub antes de mandar (%o): o pedido não sai', async (mudou) => {
    const t = await montar()
    t.lutar()
    await t.auto.avaliar()
    for (const cb of t.ouvintes) cb({ hub_auto_hunt: { newValue: { trocarHunt: true, ...mudou } } })
    t.estado({ ondaSeq: 8 })
    expect(t.enviados).toEqual([])
  })

  it('se o servidor não manda a lista, usa a do próprio jogo', async () => {
    const t = await montar({}, { escada: undefined, jogo: { mod: { degraus: { OUTLAND_TIERS: ESCADA } } } })
    await t.auto.avaliar()
    expect(t.degraus()).toEqual([108])
  })

  it('sem lista nenhuma, ou com a carga do jogo falhando, o resto do ciclo segue igual', async () => {
    const erro = vi.spyOn(console, 'error').mockImplementation(() => {})
    const semLista = await montar({}, { escada: null, jogo: { mod: { degraus: null } }, melhor: 'outland-c' })
    await semLista.auto.avaliar()
    expect(erro).not.toHaveBeenCalled() // um erro aqui pularia a compra, que vem depois
    const semJogo = await montar({}, { escada: null, melhor: 'outland-c' })
    semJogo.pih.carregarJogo = () => Promise.reject(new Error('fora do ar'))
    await semJogo.auto.avaliar()
    erro.mockRestore()
    for (const t of [semLista, semJogo]) expect(t.enviados).toEqual([{ t: 'hunt.select', slug: 'outland-c' }])
  })
})
