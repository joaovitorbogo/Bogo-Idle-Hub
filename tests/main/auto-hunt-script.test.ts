import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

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
