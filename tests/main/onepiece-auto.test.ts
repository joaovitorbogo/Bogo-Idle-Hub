import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'
import { LOJA_OP_PADRAO } from '../../src/shared/onepiece'

const CODIGO = readFileSync(join(__dirname, '../../modulos/onepiece/auto.js'), 'utf8')

type Ouvinte = (c: Record<string, { newValue?: unknown }>) => void

/** Classe com classList mínima (o script só usa contains/add/remove). */
function lista(inicial: string[] = []) {
  const s = new Set(inicial)
  return { contains: (c: string) => s.has(c), add: (c: string) => { s.add(c) }, remove: (c: string) => { s.delete(c) } }
}

/** Carrega o auto.js num contexto isolado: WebSocket, document, chrome.storage e relógio falsos. */
function carregar(opts: { cfg?: Record<string, unknown>; agora?: () => number; token?: string; api?: Record<string, unknown> } = {}) {
  const storage: Record<string, unknown> = opts.cfg ? { hub_op_auto: opts.cfg } : {}
  const mensagens: Record<string, unknown>[] = []
  const ouvintesMsg: ((m: unknown, s: unknown, r: (x: unknown) => void) => unknown)[] = []
  const pedidos: { url: string; auth?: string }[] = []
  const sets: Record<string, unknown>[] = []
  const ouvintes: Ouvinte[] = []
  const timeouts: { fn: () => void; ms: number }[] = []
  const enviados: Record<string, unknown>[] = []
  const reports: { tipo: string; texto: string }[] = []
  class WsFalso {
    static OPEN = 1
    readyState = 1
    url: string
    ouv: Record<string, ((e: { data: string }) => void)[]> = {}
    constructor(url: string) { this.url = url }
    addEventListener(t: string, f: (e: { data: string }) => void) { (this.ouv[t] ??= []).push(f) }
    send(d: string) { enviados.push(JSON.parse(d)) }
    receber(m: unknown) { for (const f of this.ouv.message ?? []) f({ data: JSON.stringify(m) }) }
  }
  const body = { classList: lista() }
  const els: Record<string, { classList: ReturnType<typeof lista>; cliques: number; click: () => void }> = {}
  const el = (id: string, classes: string[] = []) => {
    const e = { classList: lista(classes), cliques: 0, click() { this.cliques++ } }
    els[id] = e
    return e
  }
  const document = {
    body,
    readyState: 'complete',
    scripts: [] as { src: string }[],
    addEventListener: () => {},
    getElementById: (id: string) => els[id] ?? null,
    querySelector: (sel: string) => (sel === '#modal:not(.hidden)' ? (els.modal && !els.modal.classList.contains('hidden') ? els.modal : null) : null)
  }
  const chrome = {
    storage: {
      local: {
        get: (k: string) => Promise.resolve(k in storage ? { [k]: structuredClone(storage[k]) } : {}),
        set: (o: Record<string, unknown>) => { sets.push(structuredClone(o)); Object.assign(storage, o); return Promise.resolve() }
      },
      onChanged: { addListener: (cb: Ouvinte) => { ouvintes.push(cb) } }
    },
    runtime: {
      sendMessage: (m: Record<string, unknown>) => { mensagens.push(structuredClone(m)); return Promise.resolve() },
      onMessage: { addListener: (cb: (m: unknown, s: unknown, r: (x: unknown) => void) => unknown) => { ouvintesMsg.push(cb) } }
    }
  }
  // A API do jogo (api.oneidlepiece.com): responde pela rota; sem `api` no teste, não há rede.
  const fetch = (url: string, init?: { headers?: Record<string, string> }) => {
    pedidos.push({ url, auth: init?.headers?.Authorization })
    const rota = String(url).replace('https://api.oneidlepiece.com', '')
    if (!opts.api || !(rota in opts.api)) return Promise.reject(new Error('sem rede no teste'))
    const corpo = opts.api[rota]
    return Promise.resolve({ ok: corpo !== null, json: () => Promise.resolve(corpo) })
  }
  const localStorage = { getItem: (k: string) => (k === 'gli-sessao' ? opts.token ?? null : null) }
  const ctx: Record<string, unknown> = {
    WebSocket: WsFalso, document, chrome, localStorage,
    idleHub: { report: (r: { tipo: string; texto: string }) => reports.push(r) },
    setTimeout: (fn: () => void, ms: number) => { timeouts.push({ fn, ms }); return timeouts.length }, clearTimeout: () => {},
    fetch,
    console, JSON, Math, Number, String, Object, Array, Map, Set, Promise, RegExp, Date: { now: opts.agora ?? (() => 0) }
  }
  ctx.globalThis = ctx
  ctx.window = ctx
  vm.createContext(ctx)
  vm.runInContext(CODIGO, ctx)
  const op = (ctx as { __bogoOP: any }).__bogoOP
  const ws = new (ctx.WebSocket as typeof WsFalso)('wss://api.oneidlepiece.com/ws?x=1')
  return { op, interno: op._interno, ws, enviados, sets, storage, ouvintes, timeouts, body, el, reports, ctx, mensagens, ouvintesMsg, pedidos }
}
const tick = () => new Promise((r) => setImmediate(r))

const ESTADO = {
  t: 'estado', v: 1,
  conta: { berries: 5000, ilhaMax: 'orange' },
  itens: { Onigiri: 3, 'Frasco de Sombra': 100, 'Moeda de Bronze': 9 },
  piratas: { a: { id: 'a', k: 'luffy', lvl: 22 }, b: { id: 'b', k: 'zoro', lvl: 19 }, c: { id: 'c', k: 'nami', lvl: 40 } },
  tripulacao: ['a', 'b']
}

describe('onepiece/auto.js: espelho do estado pelo WebSocket', () => {
  it('lê berries, itens, níveis, tripulação e a ilha máxima do estado inteiro', () => {
    const { ws, interno } = carregar()
    ws.receber(ESTADO)
    const st = interno.st
    expect(st.pronto).toBe(true)
    expect(st.berries).toBe(5000)
    expect(st.itens).toEqual({ Onigiri: 3, 'Frasco de Sombra': 100, 'Moeda de Bronze': 9 })
    expect(st.trip).toEqual(['a', 'b'])
    expect(st.ilhaMax).toBe('orange')
  })
  it('delta muda só o que veio (item zerado sai, pirata null some) e caca-ret diz a ilha', () => {
    const { ws, interno } = carregar()
    ws.receber(ESTADO)
    ws.receber({ t: 'estado-delta', v: 2, conta: { berries: 4000 }, itens: { Onigiri: 0, Carne: 7 }, piratas: { b: null, a: { id: 'a', lvl: 23 } } })
    expect(interno.st.berries).toBe(4000)
    expect(interno.st.itens).toEqual({ 'Frasco de Sombra': 100, 'Moeda de Bronze': 9, Carne: 7 })
    expect(Object.keys(interno.st.piratas)).toEqual(['a', 'c'])
    expect(interno.st.piratas.a.lvl).toBe(23)
    ws.receber({ t: 'caca-ret', ilha: 'shells', est: { itens: { Carne: 6 } } })
    expect(interno.st.ilha).toBe('shells')
    expect(interno.st.itens.Carne).toBe(6)
    ws.receber({ t: 'caca-ret', ilha: null })
    expect(interno.st.ilha).toBeNull()
  })
  it('party e World Boss ficam marcados (o auto-zarpar não mexe neles)', () => {
    const { ws, interno } = carregar()
    ws.receber({ t: 'ola', grupo: { id: 'g', lider: 'x', membros: [] } })
    expect(interno.st.grupo).toBe(true)
    ws.receber({ t: 'grupo', grupo: null })
    expect(interno.st.grupo).toBe(false)
    ws.receber({ t: 'wb-inicio' })
    expect(interno.st.wb).toBe(true)
    ws.receber({ t: 'wb-fim' })
    expect(interno.st.wb).toBe(false)
  })
  it('estado com a chave "t" no fim da mensagem também é lido', () => {
    const { ws, interno } = carregar()
    const { t, ...resto } = ESTADO
    ws.receber({ ...resto, pad: 'x'.repeat(400), t })
    expect(interno.st.pronto).toBe(true)
  })
  it('ignora WebSocket que não é o do jogo', () => {
    const { ctx, interno } = carregar()
    const outro = new (ctx.WebSocket as any)('wss://outro.site/ws')
    outro.receber(ESTADO)
    expect(interno.st.pronto).toBe(false)
  })
})

describe('onepiece/auto.js: escolha da ilha', () => {
  const { interno } = carregar()
  const ILHAS = interno.ILHAS_PADRAO
  const st = (o: Record<string, unknown>) => ({ ...interno.estadoVazio(), pronto: true, ...o })
  const piratas = { a: { lvl: 22 }, b: { lvl: 19 }, c: { lvl: 40 } }
  it('nível de referência: menor ou maior da tripulação (sem tripulação, todos os piratas)', () => {
    expect(interno.nivelRef(st({ piratas, trip: ['a', 'b'] }), 'menor')).toBe(19)
    expect(interno.nivelRef(st({ piratas, trip: ['a', 'b'] }), 'maior')).toBe(22)
    expect(interno.nivelRef(st({ piratas, trip: [] }), 'menor')).toBe(19)
    expect(interno.nivelRef(st({}), 'menor')).toBe(0)
  })
  it('a regra do jogo: a última ilha liberada com mínimo <= nível (+ margem)', () => {
    // 19: Foosha(1), Shells(8), Orange(14) servem; Syrup pede 20.
    expect(ILHAS[interno.ilhaSugerida(st({ piratas, trip: ['a', 'b'] }), ILHAS, { base: 'menor', margem: 0 })].id).toBe('orange')
    expect(ILHAS[interno.ilhaSugerida(st({ piratas, trip: ['a', 'b'] }), ILHAS, { base: 'menor', margem: 2 })].id).toBe('syrup')
  })
  it('ilha liberada: a primeira, a de mínimo <= maior nível de todos os piratas, ou até a ilhaMax da conta', () => {
    expect(interno.liberada(0, ILHAS, st({}))).toBe(true)
    expect(interno.liberada(5, ILHAS, st({ piratas }))).toBe(true) // Arlong (32) <= 40 (pirata fora da tripulação)
    expect(interno.liberada(6, ILHAS, st({ piratas }))).toBe(true) // Loguetown (38) <= 40
    expect(interno.liberada(7, ILHAS, st({ piratas }))).toBe(false) // Whisky (44) > 40
    expect(interno.liberada(7, ILHAS, st({ piratas, ilhaMax: 'whisky' }))).toBe(true)
  })
  it('extrai as ilhas e a loja do script do jogo (ilha nova entra sozinha)', () => {
    const js = 'x=1,ZONAS=[{id:"foosha",n:"Vila Foosha",reg:"eb",min:1,max:10,onda:[2,3]},{id:"novo",n:"Ilha Nova",reg:"nm",min:80,max:90,pool:[]}];' +
      'CURA={Onigiri:{ic:"🍙",hp:60,preco:30,nv:1},"Carne Grande":{ic:"🍗",hp:400,preco:120,nv:1}},REVIVE={"Remédio do Chopper":{ic:"💊",pct:.1,preco:600,nv:1}},' +
      'FRASCOS={"Frasco Real":{ef:4,preco:750,cor:"#ffd34d",nv:1},"Frasco de Poneglyph":{ef:8,preco:0,cor:"#2fae7e",nv:1,diam:1}},EXTRAS={}'
    expect(interno.extrairIlhas(js)).toEqual([{ id: 'foosha', n: 'Vila Foosha', min: 1, max: 10 }, { id: 'novo', n: 'Ilha Nova', min: 80, max: 90 }])
    expect(interno.extrairLoja(js)).toEqual([
      { nome: 'Onigiri', preco: 30, grupo: 'Comida', ic: '🍙' }, { nome: 'Carne Grande', preco: 120, grupo: 'Comida', ic: '🍗' },
      { nome: 'Remédio do Chopper', preco: 600, grupo: 'Revives', ic: '💊' }, { nome: 'Frasco Real', preco: 750, grupo: 'Frascos' }])
    expect(interno.extrairIlhas('nada aqui')).toEqual([])
  })
})

describe('onepiece/auto.js: cópias de reserva', () => {
  it('a loja de reserva do script é a mesma do editor (src/shared/onepiece.ts)', () => {
    expect(JSON.parse(JSON.stringify(carregar().interno.LOJA_PADRAO))).toEqual(LOJA_OP_PADRAO)
  })
})

describe('onepiece/auto.js: compras', () => {
  const { interno } = carregar()
  const LOJA = interno.LOJA_PADRAO
  const cfg = (o: Record<string, unknown>) => ({ comprar: true, reserva: 0, regras: {}, ...o })
  const st = (o: Record<string, unknown>) => ({ ...interno.estadoVazio(), pronto: true, ...o })
  it('abaixo do mínimo: compra até o alvo', () => {
    expect(interno.proximaCompra(st({ berries: 5000, itens: { Onigiri: 3 } }), cfg({ regras: { Onigiri: { min: 10, alvo: 50 } } }), LOJA, {}, 0))
      .toEqual({ item: 'Onigiri', qtd: 47 })
  })
  it('no mínimo ou acima: não compra; desligado ou sem berries conhecidas: nada', () => {
    const regras = { Onigiri: { min: 10, alvo: 50 } }
    expect(interno.proximaCompra(st({ berries: 5000, itens: { Onigiri: 10 } }), cfg({ regras }), LOJA, {}, 0)).toBeNull()
    expect(interno.proximaCompra(st({ berries: 5000 }), cfg({ regras, comprar: false }), LOJA, {}, 0)).toBeNull()
    expect(interno.proximaCompra(st({ berries: null }), cfg({ regras }), LOJA, {}, 0)).toBeNull()
  })
  it('respeita a reserva de berries e compra só o que cabe', () => {
    // 1000 - 400 de reserva = 600 → 20 Onigiri de 30.
    expect(interno.proximaCompra(st({ berries: 1000 }), cfg({ reserva: 400, regras: { Onigiri: { min: 10, alvo: 50 } } }), LOJA, {}, 0))
      .toEqual({ item: 'Onigiri', qtd: 20 })
    expect(interno.proximaCompra(st({ berries: 420 }), cfg({ reserva: 400, regras: { Onigiri: { min: 10, alvo: 50 } } }), LOJA, {}, 0)).toBeNull()
  })
  it('item recusado há pouco fica de lado; item fora da loja é ignorado', () => {
    const regras = { Onigiri: { min: 10, alvo: 50 }, Carne: { min: 5, alvo: 10 }, Inexistente: { min: 5, alvo: 9 } }
    expect(interno.proximaCompra(st({ berries: 5000 }), cfg({ regras }), LOJA, { Onigiri: 1000 }, 0)).toEqual({ item: 'Carne', qtd: 10 })
    expect(interno.proximaCompra(st({ berries: 5000 }), cfg({ regras }), LOJA, { Onigiri: 1000 }, 2000)).toEqual({ item: 'Onigiri', qtd: 50 })
  })
})

describe('onepiece/auto.js: quando zarpar', () => {
  const { interno } = carregar()
  const ILHAS = interno.ILHAS_PADRAO
  const base = { pronto: true, piratas: { a: { lvl: 22 } }, trip: ['a'] }
  const st = (o: Record<string, unknown> = {}) => ({ ...interno.estadoVazio(), ...base, ...o })
  const cfg = { zarpar: true, base: 'menor', margem: 0 }
  const ctx = (o: Record<string, unknown>) => ({ local: 'porto', portoDesde: 0, agora: 60_000, modal: false, ultimoZarpar: -1e9, ...o })
  it('no porto há tempo: vai para a ilha sugerida', () => {
    expect(interno.decidirZarpar(st(), ILHAS, cfg, ctx({}))).toEqual({ ilha: 'syrup', nome: 'Syrup Village' })
  })
  it('acabou de chegar ao porto (volta automática do jogo, o jogador mexendo): espera', () => {
    expect(interno.decidirZarpar(st(), ILHAS, cfg, ctx({ portoDesde: 30_000 }))).toBeNull()
  })
  it('caçando numa ilha abaixo da sugerida: sobe; na sugerida ou acima: fica', () => {
    expect(interno.decidirZarpar(st({ ilha: 'shells' }), ILHAS, cfg, ctx({ local: 'caca' }))).toEqual({ ilha: 'syrup', nome: 'Syrup Village' })
    expect(interno.decidirZarpar(st({ ilha: 'syrup' }), ILHAS, cfg, ctx({ local: 'caca' }))).toBeNull()
    expect(interno.decidirZarpar(st({ ilha: 'baratie' }), ILHAS, cfg, ctx({ local: 'caca' }))).toBeNull()
  })
  it('não mexe: desligado, party, World Boss, janela do jogo aberta, ilha desconhecida ou tentativa recente', () => {
    expect(interno.decidirZarpar(st(), ILHAS, { ...cfg, zarpar: false }, ctx({}))).toBeNull()
    expect(interno.decidirZarpar(st({ grupo: true }), ILHAS, cfg, ctx({}))).toBeNull()
    expect(interno.decidirZarpar(st({ wb: true }), ILHAS, cfg, ctx({}))).toBeNull()
    expect(interno.decidirZarpar(st(), ILHAS, cfg, ctx({ modal: true }))).toBeNull()
    expect(interno.decidirZarpar(st({ ilha: undefined }), ILHAS, cfg, ctx({ local: 'caca' }))).toBeNull()
    expect(interno.decidirZarpar(st(), ILHAS, cfg, ctx({ ultimoZarpar: 0 }))).toBeNull()
  })
})

describe('onepiece/auto.js: ciclo com o jogo', () => {
  it('compra pelo WebSocket com o mesmo comando do botão Comprar e anota no Histórico', async () => {
    const { ws, enviados, interno, reports } = carregar({ cfg: { comprar: true, regras: { Onigiri: { min: 10, alvo: 50 } } } })
    await tick()
    ws.receber(ESTADO)
    interno.ciclo()
    expect(enviados).toEqual([{ t: 'cmd', id: expect.stringMatching(/^c[0-9a-z]+-h\d+$/), op: 'comprar', item: 'Onigiri', qtd: 47 }])
    ws.receber({ t: 'cmd-ok', id: enviados[0].id })
    await tick()
    expect(reports.at(-1)?.texto).toContain('47× Onigiri')
  })
  it('compra recusada: o motivo vai para o estado e o item espera antes de tentar de novo', async () => {
    let agora = 0
    const { ws, enviados, interno } = carregar({ cfg: { comprar: true, regras: { Onigiri: { min: 10, alvo: 50 } } }, agora: () => agora })
    await tick()
    ws.receber(ESTADO)
    interno.ciclo()
    ws.receber({ t: 'cmd-recusa', id: enviados[0].id, motivo: 'berries insuficientes' })
    await tick()
    expect(interno.ultimaMsg()).toContain('berries insuficientes')
    agora = 10_000
    interno.ciclo()
    expect(enviados).toHaveLength(1)
  })
  it('liga o Modo Economia do jogo quando o botão aparece; se o jogador desligar, respeita até sair da caçada', async () => {
    const { el, body, interno } = carregar({ cfg: { economia: true } })
    await tick()
    const bt = el('eco-ligar', ['hidden'])
    interno.ciclo()
    expect(bt.cliques).toBe(0) // só durante a caçada o jogo mostra o botão
    bt.classList.remove('hidden'); body.classList.add('na-caca')
    interno.ciclo()
    expect(bt.cliques).toBe(1)
    body.classList.add('modo-eco')
    interno.ciclo()
    expect(bt.cliques).toBe(1)
    interno.desligouEco() // clique do jogador em "sair do Modo Economia"
    body.classList.remove('modo-eco')
    interno.ciclo()
    expect(bt.cliques).toBe(1)
    body.classList.remove('na-caca'); interno.ciclo() // voltou ao porto
    body.classList.add('na-caca'); interno.ciclo()
    expect(bt.cliques).toBe(2)
  })
  it('config muda ao vivo pelo storage', async () => {
    const { ouvintes, interno } = carregar()
    await tick()
    expect(interno.cfg().zarpar).toBe(false)
    for (const f of ouvintes) f({ hub_op_auto: { newValue: { zarpar: true, margem: 2 } } })
    expect(interno.cfg()).toMatchObject({ zarpar: true, margem: 2 })
  })
  it('publica a loja e o estado para o editor do Hub', async () => {
    const { ws, interno, storage } = carregar({ cfg: { comprar: true } })
    await tick()
    ws.receber(ESTADO)
    interno.ciclo()
    await tick()
    expect((storage.hub_op_loja as unknown[]).length).toBeGreaterThan(5)
    expect(storage.hub_op_estado).toMatchObject({ berries: 5000, nivel: 19, itens: { Onigiri: 3, 'Frasco de Sombra': 100 }, sugerida: 'Orange Town' })
  })
})

const API = {
  '/api/eu': { usuario: 'Luffy', nick: 'Chapéu de Palha' },
  '/api/topidle': { ligado: true, proximo: 0, url: 'https://topidle.com/jogo/one-idle-piece-5c4f74?votar=1', votos: 3, ranking: { posicao: 2 } },
  '/api/idlehub': { ligado: true, proximo: 500, url: 'https://idlehub.io/jogo/one-idle-piece' }
}

describe('onepiece/auto.js: Vote e Ganhe (TopIdle e IdleHub)', () => {
  it('com "Votar sozinho" ligado, lê a situação na API do jogo (com o token dele) e avisa o Hub', async () => {
    const { interno, mensagens, pedidos } = carregar({ cfg: { votar: true }, token: 'tok', api: API })
    await tick()
    await interno.checarVoto()
    expect(mensagens).toEqual([{ action: 'OP_VOTO', id: 'luffy', nick: 'Chapéu de Palha',
      topidle: { ligado: true, proximo: 0, url: 'https://topidle.com/jogo/one-idle-piece-5c4f74?votar=1' },
      idlehub: { ligado: true, proximo: 500, url: 'https://idlehub.io/jogo/one-idle-piece' } }])
    expect(pedidos.every((p) => p.auth === 'Bearer tok')).toBe(true)
    // a conta (id e nick) é lida uma vez só
    await interno.checarVoto()
    expect(pedidos.filter((p) => p.url.endsWith('/api/eu'))).toHaveLength(1)
  })
  it('desligado ou sem sessão no jogo: não pede nada à API', async () => {
    const off = carregar({ cfg: { votar: false }, token: 'tok', api: API })
    await tick()
    await off.interno.checarVoto()
    expect(off.pedidos).toHaveLength(0)
    const semToken = carregar({ cfg: { votar: true }, api: API })
    await tick()
    await semToken.interno.checarVoto()
    expect(semToken.mensagens).toHaveLength(0)
  })
  it('site que a API não responde fica de fora (o Hub só vota no que veio)', async () => {
    const { interno, mensagens } = carregar({ cfg: { votar: true }, token: 'tok', api: { '/api/eu': API['/api/eu'], '/api/topidle': API['/api/topidle'], '/api/idlehub': null } })
    await tick()
    await interno.checarVoto()
    expect(mensagens[0]).not.toHaveProperty('idlehub')
  })
  it('responde ao "Testar voto agora" (VOTO_INFO) mesmo com o votar desligado', async () => {
    const { ouvintesMsg } = carregar({ token: 'tok', api: API })
    let resposta: unknown
    const assincrono = ouvintesMsg.map((f) => f({ action: 'VOTO_INFO' }, {}, (r) => { resposta = r })).some((x) => x === true)
    expect(assincrono).toBe(true)
    await tick(); await tick(); await tick()
    expect(resposta).toMatchObject({ id: 'luffy', nick: 'Chapéu de Palha', topidle: { ligado: true } })
  })
  it('próxima consulta: até 10 min, ou logo depois de um site liberar (nunca antes de 1 min)', () => {
    const { interno } = carregar()
    const MIN = 60_000
    expect(interno.esperaVoto(null, 0)).toBe(10 * MIN)
    expect(interno.esperaVoto({ topidle: { ligado: true, proximo: 3 * MIN } }, 0)).toBe(3 * MIN + 15_000)
    expect(interno.esperaVoto({ topidle: { ligado: true, proximo: 10 } }, 0)).toBe(MIN)
    expect(interno.esperaVoto({ topidle: { ligado: false, proximo: 3 * MIN }, idlehub: { ligado: true, proximo: 60 * MIN } }, 0)).toBe(10 * MIN)
  })
})
