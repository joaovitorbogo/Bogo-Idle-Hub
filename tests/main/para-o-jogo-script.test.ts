import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'
import { fotoDe } from '../../src/shared/para-o-jogo'

const CODIGO = readFileSync(join(__dirname, '../../modulos/pokeidle-hub/para-o-jogo/para-o-jogo.js'), 'utf8')
type Msg = Record<string, any>

/** Os módulos `shared/` do jogo, de mentira (os de verdade não entram no repositório): `null` = formato recusado. */
const MODULOS: Record<string, Msg> = {
  'shared/reposicao.mjs': {
    ITENS_DE_REPOSICAO: [{ ref: 'ball:1' }, { ref: 'item:200' }],
    comprasValidas: ({ on, itens, piso, teto }: Msg) => (itens ? { on, itens, piso, teto } : null),
    chocadeiraAutoValida: ({ on, ovo, comprar, piso, max }: Msg) => (ovo ? { on, ovo, comprar, piso, max } : null)
  },
  'shared/fila-xp.mjs': { pedidoDeFilaXp: ({ on, alvo, fila, alvos, nunca }: Msg) => (alvo > 1 ? { on, alvo, fila, alvos, nunca } : null) },
  'shared/radar-mercado.mjs': {
    radarValido: (r: Msg, cat: { temItem: (id: number) => boolean; temEspecie: (id: number) => boolean }) =>
      (r.buscas.every((b: Msg) => (b.itemId ? cat.temItem(b.itemId) : cat.temEspecie(b.especieId))) ? r : null)
  },
  'shared/auto-set.mjs': { pacoteAutoSet: (a: Msg, patch: Msg) => ({ t: 'auto.set', autoPotion: a.autoPotion, ...patch }) },
  'shared/nota-pokemon.mjs': { notaDePokemon: (pk: Msg, esp: Msg) => (esp ? { nota: pk.id / 10 + esp.bonus } : null) }
}

function conta(x: Msg = {}): Msg {
  return {
    servidorAgora: 1000, gold: 500, loja: { vipAte: 2000 }, items: { 70091: 2, 70093: 1 }, chocadeira: { total: 4 },
    casa: { lista: [{ id: 1, raridade: 'comum', postos: [11] }, { id: 2, anunciada: true, postos: [12] }, { id: 3, emUso: false, postos: [13] }] },
    pokemons: [
      { id: 10, speciesId: 25, slot: 0, level: 5, shiny: true, quality: 0.5, potencia: 3, ivs: { hp: 10, atk: 5 }, heldItemId: 70050 },
      { id: 11, speciesId: 25, slot: null, level: 7 }, { id: 12, speciesId: 1, slot: null, level: 9 }, { id: 99, speciesId: 25, slot: null, level: 1 }
    ],
    automation: { pokemonTravado: [11, 12], autoPotion: true, ballIds: [2], reposicao: { on: false }, filaXp: { on: true }, radar: { on: false, buscas: [] } }, ...x
  }
}
const WELCOME = {
  catalogoBolas: [{ id: 1, compravel: true }, { id: 2, compravel: true }, { id: 5, compravel: false }],
  mercado: { catalogo: [{ id: 70050 }, { id: 7 }] }
}

interface Opcoes { eu?: Msg | null; modulos?: Record<string, Msg>; responder?: (m: Msg, s: Servidor) => void; semPih?: boolean }
interface Servidor { evento: (e: Msg) => void; mandar: (m: Msg) => void; estado: (parte: Msg) => void }

function carregar(o: Opcoes = {}) {
  const enviados: Msg[] = []
  const importados: string[] = []
  const doSocket = new Set<(e: { data: unknown }) => void>()
  const ouvintes: Record<string, Set<(m: unknown) => void>> = {}
  const retido: Record<string, unknown> = { welcome: WELCOME, ...(o.eu === null ? {} : { estado: o.eu ?? conta() }) }
  const pagina = { desafio: false, aberto: true }
  const servidor: Servidor = {
    mandar: (m) => { for (const f of [...doSocket]) f({ data: JSON.stringify(m) }) },
    evento: (e) => servidor.mandar({ t: 'batalha', ev: [{ k: 'dano' }, e] }),
    estado: (parte) => { retido.estado = { ...(retido.estado as Msg), ...parte }; for (const f of [...(ouvintes.estado ?? [])]) f(retido.estado) }
  }
  const PIH: Msg = {
    socket: {
      get readyState() { return pagina.aberto ? 1 : 3 },
      addEventListener: (_: string, f: (e: { data: unknown }) => void) => doSocket.add(f), removeEventListener: (_: string, f: (e: { data: unknown }) => void) => doSocket.delete(f)
    },
    on: (tipo: string, f: (m: unknown) => void) => {
      (ouvintes[tipo] ??= new Set()).add(f)
      if (tipo in retido) f(retido[tipo])
      return () => ouvintes[tipo].delete(f)
    },
    enviar: (m: Msg) => {
      if (!pagina.aberto) return false
      enviados.push(structuredClone(m))
      if (o.responder) setTimeout(() => o.responder!(m, servidor), 50)
      return true
    },
    carregarJogo: async () => ({ especies: new Map([[25, { bonus: 1 }]]) }),
    _importar: async (c: string) => { importados.push(c); const m = (o.modulos ?? MODULOS)[c]; if (!m) throw new Error('404 ' + c); return m }
  }
  const ctx: Msg = {
    console, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout: (t: never) => clearTimeout(t), Date: { now: () => Date.now() },
    document: { getElementById: (id: string) => (id === 'desafio-humano' && pagina.desafio ? {} : null) }, ...(o.semPih ? {} : { __pokeidleHunt: PIH })
  }
  ctx.globalThis = ctx
  vm.createContext(ctx)
  vm.runInContext(CODIGO, ctx)
  const enviar = async (comandos: Msg[]) => {
    let r: Msg[] | undefined
    void PIH.paraOJogo.enviar(comandos).then((x: Msg[]) => { r = structuredClone(x) })
    for (let i = 0; i < 900 && !r; i++) await vi.advanceTimersByTimeAsync(100)
    return r
  }
  return { PIH, ctx, enviados, importados, pagina, servidor, enviar, ouvindo: () => doSocket.size + (ouvintes.estado?.size ?? 0) }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('para-o-jogo.js: retrato da conta', () => {
  it('traz equipe e Coleção ★ (nunca o Depot), casas em uso, ovos, bolas do Market e o que já está gravado', async () => {
    const { PIH } = carregar()
    const r = await PIH.paraOJogo.ler({ nota: true, itens: [7, 8], especies: [25, 26] })
    expect(r.situacao).toBe('ok')
    expect(fotoDe(JSON.parse(JSON.stringify(r)))).toEqual({
      vip: true, gold: 500, refs: ['ball:1', 'item:200'], bolas: [1, 2], casas: 1, chocadeiras: 4, ovos: { p2: 2, p3: 0, p4: 1 },
      pokemons: [
        { id: 10, nivel: 5, local: 'equipe', shiny: true, nota: 2, qualidade: 0.5, potencia: 3, iv: 15, comXp: true, noPosto: false },
        { id: 11, nivel: 7, local: 'colecao', shiny: false, nota: 2.1, qualidade: 0, potencia: 0, iv: 0, comXp: false, noPosto: true },
        { id: 12, nivel: 9, local: 'colecao', shiny: false, nota: null, qualidade: 0, potencia: 0, iv: 0, comXp: false, noPosto: false }
      ],
      auto: { semParar: false, bolasMarcadas: [2], reposicao: { on: false }, filaXp: { on: true }, filaCasa: undefined, chocaAuto: undefined, radar: { on: false, buscas: [] } },
      desconhecidos: { itens: [8], especies: [26] }
    })
  })
  it('só carrega a nota quando a config usa; VIP vencido e Coleção ★ em objeto', async () => {
    const { PIH, importados } = carregar({ eu: conta({ loja: { vipAte: 999 }, automation: { pokemonTravado: { 12: true, 11: false }, autoBall: true } }) })
    const r = await PIH.paraOJogo.ler({ nota: false, itens: [], especies: [] })
    expect(importados).toEqual(['shared/reposicao.mjs'])
    expect([r.vip, r.pokemons.map((p: Msg) => p.id), r.pokemons[0].nota, r.auto.semParar]).toEqual([false, [10, 12], null, true])
  })
  it('sem os módulos do jogo (ele mudou): responde mesmo assim, com refs nulo e sem nota', async () => {
    const { PIH } = carregar({ modulos: {} })
    const r = await PIH.paraOJogo.ler({ nota: true, itens: [], especies: [] })
    expect([r.situacao, r.refs, r.pokemons[0].nota]).toEqual(['ok', null, null])
  })
  it('sem estado, com o socket fechado ou no desafio de humano: diz por quê', async () => {
    expect((await carregar({ eu: null }).PIH.paraOJogo.ler({})).situacao).toBe('sem_conexao')
    const t = carregar()
    t.pagina.aberto = false
    expect((await t.PIH.paraOJogo.ler({})).situacao).toBe('sem_conexao')
    t.pagina.aberto = true
    t.pagina.desafio = true
    expect((await t.PIH.paraOJogo.ler({})).situacao).toBe('humano')
  })
  it('sem o hook não quebra; carregado duas vezes, fica o primeiro', () => {
    expect(() => carregar({ semPih: true })).not.toThrow()
    const { PIH, ctx } = carregar()
    const antes = PIH.paraOJogo
    vm.runInContext(CODIGO, ctx as vm.Context)
    expect(PIH.paraOJogo).toBe(antes)
  })
})

const COMPRAS = { id: 'compras', msg: { t: 'compras.auto', on: true, itens: { 'ball:1': { on: true, min: 1, max: 2 } }, piso: 0, teto: 5 } }
const FILA = (id: 'expShare' | 'casa') => ({ id, msg: { t: id === 'casa' ? 'casafila.salvar' : 'xpfila.salvar', on: true, alvo: 100, fila: [10], alvos: {}, nunca: [] } })
const OVO = { id: 'chocadeira', msg: { t: 'chocadeira.auto', on: true, ovo: 'p2', comprar: false, piso: 0, max: 1 } }
const BOLA = { id: 'pokebola', msg: { t: 'auto.set', autoBallAteCapturar: false, autoBallSemParar: true, ballIds: [1, 2] } }
const RADAR = (itemId = 7) => ({ id: 'radar', msg: { t: 'radar.salvar', radar: { on: true, som: true, buscas: [{ id: 1, on: true, tipo: 'item', itemId, precoGold: 5, comprar: 1 }] } } })

/** O servidor do jogo: evento próprio nas quatro primeiras, estado novo nas outras duas. */
function jogo(m: Msg, s: Servidor) {
  const { t, n, ...cfg } = m
  const auto = conta().automation
  if (t === 'compras.auto') s.evento({ k: 'comprasAuto', cfg })
  if (t === 'chocadeira.auto') s.evento({ k: 'chocaAuto', cfg })
  if (t === 'xpfila.salvar') s.evento({ k: 'filaXp', tipo: 'salvo', n })
  if (t === 'casafila.salvar') s.evento({ k: 'filaCasa', tipo: 'salvo', n })
  if (t === 'auto.set') s.estado({ automation: { ...auto, ...cfg } })
  if (t === 'radar.salvar') s.estado({ automation: { ...auto, radar: cfg.radar } })
}

describe('para-o-jogo.js: envio', () => {
  it('manda um por vez, com 2 s entre eles, e confirma cada um', async () => {
    const t = carregar({ responder: jogo })
    const quando: number[] = []
    const original = t.PIH.enviar
    t.PIH.enviar = (m: Msg) => { quando.push(Date.now()); return original(m) }
    const r = await t.enviar([COMPRAS, FILA('expShare'), FILA('casa'), OVO, BOLA, RADAR()])
    expect(r).toEqual(['compras', 'expShare', 'casa', 'chocadeira', 'pokebola', 'radar'].map((id) => ({ id, ok: true })))
    expect(t.enviados.map((m) => m.t)).toEqual(['compras.auto', 'xpfila.salvar', 'casafila.salvar', 'chocadeira.auto', 'auto.set', 'radar.salvar'])
    expect(quando.slice(1).every((x, i) => x - quando[i] >= 2000)).toBe(true)
    // auto.set leva os outros campos da automação junto, como a tela do jogo faz.
    expect(t.enviados[4]).toEqual({ t: 'auto.set', autoPotion: true, autoBallAteCapturar: false, autoBallSemParar: true, ballIds: [1, 2] })
    // O número do pedido só vai nas filas, e longe do contador da tela do jogo (que começa em 1).
    expect(t.enviados.map((m) => 'n' in m)).toEqual([false, true, true, false, false, false])
    expect(t.enviados[1].n).toBeGreaterThan(100_000)
    expect(t.enviados[2].n).not.toBe(t.enviados[1].n)
    expect(t.ouvindo()).toBe(0)
  })
  it('o que o jogo gravou aparece no próximo retrato, mesmo que o estado não venha de novo', async () => {
    const t = carregar({ responder: jogo })
    await t.enviar([COMPRAS])
    const { t: _t, ...cfg } = COMPRAS.msg
    expect((await t.PIH.paraOJogo.ler({})).auto.reposicao).toEqual(cfg)
  })
  it('recusa do jogo: VIP separado do resto; erro de outra coisa não conta', async () => {
    const com = (responder: Opcoes['responder'], c: Msg) => carregar({ responder }).enviar([c])
    expect(await com((_, s) => s.evento({ k: 'comprasAuto', recusa: 'rep.soVip' }), COMPRAS)).toEqual([{ id: 'compras', ok: false, motivo: 'sem_vip', detalhe: 'rep.soVip' }])
    expect(await com((_, s) => s.evento({ k: 'filaXp', tipo: 'recusa', msg: 'xpf.erroPedido' }), FILA('expShare'))).toEqual([{ id: 'expShare', ok: false, motivo: 'recusado', detalhe: 'xpf.erroPedido' }])
    expect(await com((_, s) => s.mandar({ t: 'erro', chave: 'radar.recusado' }), RADAR())).toEqual([{ id: 'radar', ok: false, motivo: 'recusado', detalhe: 'radar.recusado' }])
    const outro = await com((m, s) => { s.mandar({ t: 'erro', chave: 'hunt.trancada' }); jogo(m, s) }, COMPRAS)
    expect(outro).toEqual([{ id: 'compras', ok: true }])
  })
  it('sem resposta: repete uma vez aos 4 s e desiste aos 8 s, sem deixar ouvinte', async () => {
    const t = carregar()
    expect(await t.enviar([COMPRAS])).toEqual([{ id: 'compras', ok: false, motivo: 'sem_resposta' }])
    expect(t.enviados.length).toBe(2)
    expect(t.ouvindo()).toBe(0)
  })
  it('aviso de compra feita, fila salva pela tela do jogo e estado velho não são confirmação', async () => {
    const quase = (m: Msg, s: Servidor) => {
      s.evento({ k: 'comprasAuto', comprou: [], custo: 5 })
      s.evento({ k: 'filaXp', tipo: 'salvo', n: 1 })
      s.estado({ gold: 1 })
      s.mandar({ t: 'batalha', ev: null })
    }
    for (const c of [COMPRAS, FILA('expShare'), RADAR(), BOLA]) {
      expect(await carregar({ responder: quase }).enviar([c])).toEqual([{ id: c.id, ok: false, motivo: 'sem_resposta' }])
    }
  })
  it('o validador do jogo recusou o formato ou sumiu: nada sai', async () => {
    const t = carregar({ responder: jogo })
    const r = await t.enviar([{ id: 'compras', msg: { t: 'compras.auto', on: true } }, RADAR(8), OVO])
    expect(r).toEqual([{ id: 'compras', ok: false, motivo: 'invalido' }, { id: 'radar', ok: false, motivo: 'invalido' }, { id: 'chocadeira', ok: true }])
    expect(t.enviados.map((m) => m.t)).toEqual(['chocadeira.auto'])
    const sem = carregar({ modulos: {}, responder: jogo })
    expect(await sem.enviar([COMPRAS, BOLA])).toEqual([{ id: 'compras', ok: false, motivo: 'jogo_mudou' }, { id: 'pokebola', ok: false, motivo: 'jogo_mudou' }])
    expect(sem.enviados).toEqual([])
  })
  it('desafio de humano ou queda no meio: para e não manda o resto', async () => {
    const t = carregar({ responder: (m, s) => { jogo(m, s); t.pagina.desafio = true } })
    expect(await t.enviar([COMPRAS, OVO, BOLA])).toEqual([{ id: 'compras', ok: true }, { id: 'chocadeira', ok: false, motivo: 'humano' }, { id: 'pokebola', ok: false, motivo: 'humano' }])
    expect(t.enviados.length).toBe(1)
    const q = carregar({ responder: () => { q.pagina.aberto = false } })
    expect(await q.enviar([COMPRAS, OVO])).toEqual([{ id: 'compras', ok: false, motivo: 'sem_conexao' }, { id: 'chocadeira', ok: false, motivo: 'sem_conexao' }])
  })
})
