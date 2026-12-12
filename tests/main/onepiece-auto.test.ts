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
function carregar(opts: { cfg?: Record<string, unknown>; agora?: () => number; token?: string; api?: Record<string, unknown>; pagina?: string; sessao?: Record<string, string> } = {}) {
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
  // Elementos achados por seletor (o "Entrar" da página inicial, o "Zarpar" do /entrar).
  const seletores: Record<string, { hidden?: boolean; cliques: number; click: () => void }> = {}
  const document = {
    body,
    readyState: 'complete',
    scripts: [] as { src: string }[],
    addEventListener: () => {},
    getElementById: (id: string) => els[id] ?? null,
    querySelector: (sel: string) => (sel === '#modal:not(.hidden)' ? (els.modal && !els.modal.classList.contains('hidden') ? els.modal : null) : seletores[sel] ?? null)
  }
  const sessao: Record<string, string> = { ...opts.sessao }
  const sessionStorage = {
    getItem: (k: string) => (k in sessao ? sessao[k] : null),
    setItem: (k: string, v: string) => { sessao[k] = String(v) },
    removeItem: (k: string) => { delete sessao[k] }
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
    WebSocket: WsFalso, document, chrome, localStorage, sessionStorage, location: { pathname: opts.pagina ?? '/jogar' },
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
  const botao = (sel: string, o: { hidden?: boolean } = {}) => {
    const b = { hidden: o.hidden, cliques: 0, click() { this.cliques++ } }
    seletores[sel] = b
    return b
  }
  return { op, interno: op._interno, ws, enviados, sets, storage, ouvintes, timeouts, body, el, reports, ctx, mensagens, ouvintesMsg, pedidos, botao, sessao }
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
  it('party e World Boss ficam marcados', () => {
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
  it('party: o líder e o nível do pirata de cada membro (do grupo e dos pulsos grupo-estado)', () => {
    const { ws, interno } = carregar()
    ws.receber({ t: 'ola', grupo: { id: 'g', lider: 'Eu', membros: [
      { id: 'eu', nome: 'Eu', est: { k: 'luffy', lvl: 30 } }, { id: 'ana', nome: 'Ana', est: { k: 'zoro', lvl: 25 } }, { id: 'bia', nome: 'Bia' }] } })
    expect(interno.st.lider).toBe('eu')
    expect(interno.st.membros).toEqual({ eu: 30, ana: 25, bia: 0 })
    ws.receber({ t: 'grupo-estado', id: 'bia', est: { k: 'nami', lvl: 18, modo: 'hunt', ilha: 'orange' } })
    expect(interno.st.membros.bia).toBe(18)
    ws.receber({ t: 'grupo-estado', id: 'estranho', est: { lvl: 5 } })
    expect(interno.st.membros).not.toHaveProperty('estranho')
    // Grupo atualizado sem o est de um membro: guarda o nível que já sabia.
    ws.receber({ t: 'grupo', grupo: { id: 'g', lider: 'ana', membros: [{ id: 'eu' }, { id: 'ana' }, { id: 'bia' }] } })
    expect(interno.st.lider).toBe('ana')
    expect(interno.st.membros).toEqual({ eu: 30, ana: 25, bia: 18 })
    ws.receber({ t: 'grupo', grupo: null })
    expect(interno.st.lider).toBeNull()
    expect(interno.st.membros).toEqual({})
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
  it('base "ativo": o nível do pirata selecionado no jogo; sem saber qual é, o menor da tripulação', () => {
    expect(interno.nivelRef(st({ piratas, trip: ['a', 'b'], ativo: 'c' }), 'ativo')).toBe(40)
    expect(interno.nivelRef(st({ piratas, trip: ['a', 'b'], ativo: 'a' }), 'ativo')).toBe(22)
    expect(interno.nivelRef(st({ piratas, trip: ['a', 'b'], ativo: null }), 'ativo')).toBe(19)
    expect(interno.nivelRef(st({ piratas, trip: ['a', 'b'], ativo: 'sumiu' }), 'ativo')).toBe(19)
  })
  it('a regra do jogo: a última ilha liberada com mínimo <= nível (+ margem)', () => {
    // 19: Foosha(1), Shells(8), Orange(14) servem; Syrup pede 20.
    expect(ILHAS[interno.ilhaSugerida(st({ piratas, trip: ['a', 'b'] }), ILHAS, { base: 'menor', margem: 0 })].id).toBe('orange')
    expect(ILHAS[interno.ilhaSugerida(st({ piratas, trip: ['a', 'b'] }), ILHAS, { base: 'menor', margem: 2 })].id).toBe('syrup')
  })
  it('party com você de líder: o menor nível entre o seu pirata selecionado e os dos membros (não o seu de nível máximo)', () => {
    // Seu pirata de nível máximo é o c (40), mas o selecionado é o a (22); Ana (30) e Bia (sem notícias) na party.
    const grupo = { grupo: true, eu: 'eu', lider: 'eu', membros: { eu: 40, ana: 30, bia: 0 }, piratas, trip: ['a', 'b'], ativo: 'a' }
    expect(interno.nivelGrupo(st(grupo))).toBe(22)
    expect(interno.nivelGrupo(st({ ...grupo, membros: { eu: 40, ana: 16 } }))).toBe(16)
    // Na party todos precisam lutar na ilha: margem positiva não sobe; negativa desce.
    expect(ILHAS[interno.ilhaSugerida(st(grupo), ILHAS, { base: 'maior', margem: 2 })].id).toBe('syrup')
    expect(ILHAS[interno.ilhaSugerida(st(grupo), ILHAS, { base: 'menor', margem: -3 })].id).toBe('orange')
    // Membro (outro líder) ou sem saber quem você é: quem escolhe a ilha é o líder.
    expect(interno.nivelGrupo(st({ ...grupo, lider: 'ana' }))).toBe(0)
    expect(interno.ilhaSugerida(st({ ...grupo, lider: 'ana' }), ILHAS, { base: 'menor', margem: 0 })).toBe(-1)
    expect(interno.ilhaSugerida(st({ ...grupo, eu: null }), ILHAS, { base: 'menor', margem: 0 })).toBe(-1)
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
  it('party com você de líder: leva a party para a ilha do nível dela, subindo ou descendo', () => {
    const lider = { grupo: true, eu: 'eu', lider: 'eu', membros: { ana: 30 }, piratas: { a: { lvl: 22 }, c: { lvl: 40 } }, trip: ['a', 'c'], ativo: 'a' }
    expect(interno.decidirZarpar(st(lider), ILHAS, cfg, ctx({}))).toEqual({ ilha: 'syrup', nome: 'Syrup Village' })
    expect(interno.decidirZarpar(st({ ...lider, ilha: 'shells' }), ILHAS, cfg, ctx({ local: 'caca' }))).toEqual({ ilha: 'syrup', nome: 'Syrup Village' })
    expect(interno.decidirZarpar(st({ ...lider, ilha: 'syrup' }), ILHAS, cfg, ctx({ local: 'caca' }))).toBeNull()
    // Baratie pede 26: o seu pirata selecionado (22) não luta lá, então a party desce.
    expect(interno.decidirZarpar(st({ ...lider, ilha: 'baratie' }), ILHAS, cfg, ctx({ local: 'caca' }))).toEqual({ ilha: 'syrup', nome: 'Syrup Village' })
    // Trocou para o pirata 40 e a Ana chegou ao 45: sobe com todo mundo.
    const forte = { ...lider, ativo: 'c', membros: { ana: 45 }, ilha: 'syrup' }
    expect(interno.decidirZarpar(st(forte), ILHAS, cfg, ctx({ local: 'caca' }))).toEqual({ ilha: 'logue', nome: 'Loguetown' })
  })
  it('party em que você não é o líder: não mexe (o jogo segue a ilha do líder)', () => {
    const membro = { grupo: true, eu: 'eu', lider: 'ana', membros: { ana: 30 }, ativo: 'a' }
    expect(interno.decidirZarpar(st(membro), ILHAS, cfg, ctx({}))).toBeNull()
    expect(interno.decidirZarpar(st({ ...membro, ilha: 'shells' }), ILHAS, cfg, ctx({ local: 'caca' }))).toBeNull()
  })
  it('não mexe: desligado, party sem saber quem é o líder, World Boss, janela do jogo aberta, ilha desconhecida ou tentativa recente', () => {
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
  it('party com você de líder: descobre quem você é (/api/eu) e zarpa com a party para a ilha do nível dela', async () => {
    let agora = 0
    const { ws, enviados, interno, storage, pedidos } = carregar({ cfg: { zarpar: true }, agora: () => agora, token: 'tok', api: { '/api/eu': { usuario: 'Eu', nick: 'Capitão' } } })
    await tick()
    ws.receber({ ...ESTADO, conta: { ...ESTADO.conta, ativo: 'a' } })
    ws.receber({ t: 'ola', grupo: { id: 'g', lider: 'eu', membros: [{ id: 'eu', est: { lvl: 22 } }, { id: 'ana', est: { lvl: 30 } }] } })
    interno.ciclo()
    expect(pedidos.map((p) => p.url)).toEqual(['https://api.oneidlepiece.com/api/eu'])
    await tick()
    expect(interno.st.eu).toBe('eu')
    agora = 60_000
    interno.ciclo()
    expect(enviados).toEqual([{ t: 'cmd', id: expect.any(String), op: 'caca-entrar', ilha: 'syrup' }])
    await tick()
    expect(storage.hub_op_estado).toMatchObject({ grupo: 'lider', nivel: 22, sugerida: 'Syrup Village' })
  })
  it('party em que você é membro: não zarpa e o editor mostra que quem escolhe é o líder', async () => {
    let agora = 0
    const { ws, enviados, interno, storage } = carregar({ cfg: { zarpar: true }, agora: () => agora, token: 'tok', api: { '/api/eu': { usuario: 'eu' } } })
    await tick()
    ws.receber(ESTADO)
    ws.receber({ t: 'grupo', grupo: { id: 'g', lider: 'ana', membros: [{ id: 'eu' }, { id: 'ana', est: { lvl: 30 } }] } })
    interno.ciclo()
    await tick()
    agora = 60_000
    interno.ciclo()
    expect(enviados).toEqual([])
    await tick()
    expect(storage.hub_op_estado).toMatchObject({ grupo: 'membro' })
    expect((storage.hub_op_estado as { sugerida?: string }).sugerida).toBeUndefined()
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

describe('onepiece/auto.js: pirata selecionado (base "ativo")', () => {
  it('lê o ativo do estado, do delta, da caçada (caca-ret) e da troca feita pelo próprio jogo', async () => {
    const { ws, interno } = carregar({ cfg: { zarpar: true, base: 'ativo' } })
    await tick()
    ws.receber({ ...ESTADO, conta: { ...ESTADO.conta, ativo: 'b' } })
    expect(interno.st.ativo).toBe('b')
    ws.receber({ t: 'estado-delta', conta: { ativo: 'c' } })
    expect(interno.st.ativo).toBe('c')
    ws.receber({ t: 'caca-ret', ativo: 'a' })
    expect(interno.st.ativo).toBe('a')
    // O jogo manda {t:'cmd', op:'ativo', pirata} quando o jogador troca de pirata.
    ws.send(JSON.stringify({ t: 'cmd', id: 'x1', op: 'ativo', pirata: 'b' }))
    expect(interno.st.ativo).toBe('b')
  })
  it('na party o ativo da caçada é lido mesmo com outra base (cada membro luta com o pirata selecionado)', async () => {
    const { ws, interno } = carregar({ cfg: { zarpar: true, base: 'menor' } })
    await tick()
    ws.receber({ t: 'caca-ret', ativo: 'a' })
    expect(interno.st.ativo).toBeNull()
    ws.receber({ t: 'grupo', grupo: { id: 'g', lider: 'eu', membros: [] } })
    ws.receber({ t: 'caca-ret', ativo: 'a' })
    expect(interno.st.ativo).toBe('a')
  })
})

describe('onepiece/auto.js: capturar sombras', () => {
  const SOMBRA = (id: number, o: { sh?: number; tier?: string; falta?: number } = {}) => [id, 'buggy', 100, 200, o.sh ?? 0, o.tier ?? 'comum', 5, o.falta ?? 30]
  it('caca-ret: sombras novas entram (c), as que somem saem (cr, selo), cheio troca a lista e sair da ilha limpa', async () => {
    const { ws, interno } = carregar({ cfg: { selar: true } })
    await tick()
    ws.receber({ t: 'caca-ret', c: [SOMBRA(7), SOMBRA(8)] })
    expect(Object.keys(interno.st.sombras).sort()).toEqual(['7', '8'])
    ws.receber({ t: 'caca-ret', cr: [7] })
    expect(Object.keys(interno.st.sombras)).toEqual(['8'])
    ws.receber({ t: 'caca-ret', ev: [{ e: 'selo', corpo: 8, ok: true }] })
    expect(Object.keys(interno.st.sombras)).toEqual([])
    ws.receber({ t: 'caca-ret', c: [SOMBRA(1)] })
    ws.receber({ t: 'caca-ret', cheio: 1, c: [SOMBRA(2)] })
    expect(Object.keys(interno.st.sombras)).toEqual(['2'])
    ws.receber({ t: 'caca-ret', ilha: null })
    expect(Object.keys(interno.st.sombras)).toEqual([])
  })
  it('escolha: croma primeiro, depois a que some antes; nada sem frasco, desligado, no World Boss ou já lançada', () => {
    const { interno } = carregar()
    const sombras = {
      '1': { id: 1, k: 'a', tier: 'comum', sh: false, ate: 20_000 },
      '2': { id: 2, k: 'b', tier: 'comum', sh: false, ate: 10_000 },
      '3': { id: 3, k: 'c', tier: 'comum', sh: true, ate: 30_000 }
    }
    const st = (o: Record<string, unknown> = {}) => ({ ...interno.estadoVazio(), pronto: true, itens: { 'Frasco de Sombra': 5 }, sombras, ...o })
    const cfg = { selar: true, frasco: 'Frasco de Sombra' }
    expect(interno.proximaSombra(st(), cfg, 0, 0)).toMatchObject({ corpo: 3, frasco: 'Frasco de Sombra' })
    expect(interno.proximaSombra(st({ sombras: { '1': sombras['1'], '2': sombras['2'] } }), cfg, 0, 0)).toMatchObject({ corpo: 2 })
    expect(interno.proximaSombra(st({ sombras: { '2': sombras['2'] } }), cfg, 15_000, 0)).toBeNull() // já sumiu
    expect(interno.proximaSombra(st({ sombras: { '1': { ...sombras['1'], lancada: true } } }), cfg, 0, 0)).toBeNull()
    expect(interno.proximaSombra(st({ itens: {} }), cfg, 0, 0)).toBeNull()
    expect(interno.proximaSombra(st(), { ...cfg, selar: false }, 0, 0)).toBeNull()
    expect(interno.proximaSombra(st({ wb: true }), cfg, 0, 0)).toBeNull()
    expect(interno.proximaSombra(st(), cfg, 0, 5_000)).toBeNull() // frasco recusado há pouco
  })
  it('lança o frasco com o mesmo comando do clique na sombra (caca-frasco) e não lança duas vezes na mesma', async () => {
    const { ws, interno, enviados } = carregar({ cfg: { selar: true, frasco: 'Frasco de Sombra' } })
    await tick()
    ws.receber(ESTADO)
    ws.receber({ t: 'caca-ret', c: [SOMBRA(7)] })
    interno.passoSelo()
    expect(enviados).toEqual([{ t: 'cmd', id: expect.any(String), op: 'caca-frasco', corpo: 7, frasco: 'Frasco de Sombra' }])
    interno.passoSelo() // esperando a resposta
    ws.receber({ t: 'cmd-ok', id: enviados[0].id })
    await tick()
    expect(interno.st.itens['Frasco de Sombra']).toBe(99)
    interno.passoSelo()
    expect(enviados).toHaveLength(1)
  })
  it('recusa: "sem sombra" só tira a sombra; outro motivo segura o frasco um tempo', async () => {
    let agora = 0
    const { ws, interno, enviados } = carregar({ cfg: { selar: true }, agora: () => agora })
    await tick()
    ws.receber(ESTADO)
    ws.receber({ t: 'caca-ret', c: [SOMBRA(7), SOMBRA(8)] })
    interno.passoSelo()
    ws.receber({ t: 'cmd-recusa', id: enviados[0].id, motivo: 'sem sombra aqui' })
    await tick()
    interno.passoSelo()
    expect(enviados).toHaveLength(2)
    ws.receber({ t: 'cmd-recusa', id: enviados[1].id, motivo: 'nível insuficiente' })
    await tick()
    expect(interno.ultimaMsg()).toContain('nível insuficiente')
    ws.receber({ t: 'caca-ret', c: [SOMBRA(9)] })
    agora = 5_000
    interno.passoSelo()
    expect(enviados).toHaveLength(2)
  })
})

describe('onepiece/auto.js: entrar no jogo depois de recarregar', () => {
  it('na página inicial clica em "Entrar" e marca que foi o Hub', async () => {
    const { interno, botao, sessao } = carregar({ pagina: '/' })
    await tick()
    const entrar = botao('a.topo-entrar')
    expect(interno.passoEntrar()).toBe(true)
    expect(entrar.cliques).toBe(1)
    expect(sessao.hub_op_entrar).toBeDefined()
  })
  it('no /entrar vindo do Hub: espera a tela "continuar" e clica em "Zarpar" uma vez só', async () => {
    const { interno, botao, sessao } = carregar({ pagina: '/entrar', sessao: { hub_op_entrar: '0' } })
    await tick()
    expect(interno.passoEntrar()).toBe(false) // a tela ainda está carregando
    const z = botao('#corpo button[data-acao="zarpar"]', { hidden: true })
    expect(interno.passoEntrar()).toBe(false) // contagem do beta: botão escondido
    z.hidden = false
    expect(interno.passoEntrar()).toBe(true)
    expect(z.cliques).toBe(1)
    expect(sessao.hub_op_entrar).toBeUndefined()
  })
  it('no /entrar sem ter vindo do Hub (trocar de conta, por exemplo): não clica', async () => {
    const { interno, botao } = carregar({ pagina: '/entrar' })
    await tick()
    const z = botao('#corpo button[data-acao="zarpar"]')
    expect(interno.passoEntrar()).toBe(true)
    expect(z.cliques).toBe(0)
  })
  it('desligado na config ou já no jogo: não faz nada', async () => {
    const off = carregar({ pagina: '/', cfg: { entrar: false } })
    await tick()
    const e1 = off.botao('a.topo-entrar')
    expect(off.interno.passoEntrar()).toBe(true)
    expect(e1.cliques).toBe(0)
    const jogo = carregar({ pagina: '/jogar' })
    await tick()
    expect(jogo.interno.passoEntrar()).toBe(true)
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

describe('onepiece/auto.js: aviso de sombra rara ou croma', () => {
  const SOMBRA = (id: number, o: { k?: string; sh?: number; tier?: string } = {}) => [id, o.k ?? 'buggy', 100, 200, o.sh ?? 0, o.tier ?? 'comum', 5, 30]
  const alertas = (r: { tipo: string; texto: string }[]) => r.filter((x) => x.tipo === 'alerta').map((x) => x.texto)
  it('deveAvisarSombra: croma sempre (menos desligado); raridade daquela para cima', () => {
    const { interno } = carregar()
    const av = interno.deveAvisarSombra
    expect(av({ sh: true, tier: 'comum' }, 'croma')).toBe(true)
    expect(av({ sh: false, tier: 'mitico' }, 'croma')).toBe(false)
    expect(av({ sh: false, tier: 'lendario' }, 'lendario')).toBe(true)
    expect(av({ sh: false, tier: 'mitico' }, 'lendario')).toBe(true)
    expect(av({ sh: false, tier: 'epico' }, 'lendario')).toBe(false)
    expect(av({ sh: false, tier: 'raro' }, 'raro')).toBe(true)
    expect(av({ sh: true, tier: 'mitico' }, 'desligado')).toBe(false)
  })
  it('avisa uma vez quando aparece (mesmo com a captura desligada) e de novo com o resultado do frasco', async () => {
    const { ws, reports } = carregar() // padrão: "lendario"
    await tick()
    ws.receber(ESTADO)
    ws.receber({ t: 'caca-ret', ilha: 'orange' })
    ws.receber({ t: 'caca-ret', c: [SOMBRA(7, { tier: 'lendario' }), SOMBRA(8)] })
    expect(alertas(reports)).toEqual(['One Piece: sombra Lendária de Buggy apareceu em Orange Town'])
    ws.receber({ t: 'caca-ret', cheio: 1, c: [SOMBRA(7, { tier: 'lendario' })] }) // a lista inteira de novo: não repete
    expect(alertas(reports)).toHaveLength(1)
    ws.receber({ t: 'caca-ret', ev: [{ e: 'selo', corpo: 7, ok: true, k: 'buggy', t: 'lendario' }] })
    expect(alertas(reports).at(-1)).toBe('One Piece: selou a sombra Lendária de Buggy')
    ws.receber({ t: 'caca-ret', c: [SOMBRA(9, { k: 'luffy', sh: 1 })] })
    ws.receber({ t: 'caca-ret', ev: [{ e: 'selo', corpo: 9, ok: false }] })
    expect(alertas(reports).slice(-2)).toEqual([
      'One Piece: sombra croma Comum de Luffy apareceu em Orange Town',
      'One Piece: a sombra croma Comum de Luffy escapou do frasco'
    ])
    ws.receber({ t: 'caca-ret', ev: [{ e: 'selo', corpo: 8, ok: true }] }) // comum: nada
    expect(alertas(reports)).toHaveLength(4)
  })
  it('desligado: nada', async () => {
    const { ws, reports } = carregar({ cfg: { avisoSombra: 'desligado' } })
    await tick()
    ws.receber(ESTADO)
    ws.receber({ t: 'caca-ret', c: [SOMBRA(7, { tier: 'mitico', sh: 1 })] })
    expect(alertas(reports)).toEqual([])
  })
  it('o nome da espécie vem do script do jogo (SP), senão da chave com a primeira letra maiúscula', () => {
    const { interno } = carregar()
    expect(interno.extrairNomes('SP={luffy:{n:"Monkey D. Luffy",t:"luta",papel:"x"},buggy:{n:"Buggy",t:"tiro"}}')).toEqual({ luffy: 'Monkey D. Luffy', buggy: 'Buggy' })
  })
})

describe('onepiece/auto.js: avisos de falta de frasco e de berries', () => {
  const SOMBRA = (id: number) => [id, 'buggy', 100, 200, 0, 'comum', 5, 30]
  const alertas = (r: { tipo: string; texto: string }[]) => r.filter((x) => x.tipo === 'alerta').map((x) => x.texto)
  const SEM_FRASCO = { ...ESTADO, itens: { Onigiri: 3 } }
  it('captura ligada sem frasco: avisa uma vez (se a compra automática não repõe o frasco)', async () => {
    const { ws, interno, reports } = carregar({ cfg: { selar: true } })
    await tick()
    ws.receber(SEM_FRASCO)
    ws.receber({ t: 'caca-ret', c: [SOMBRA(7)] })
    interno.passoSelo()
    interno.passoSelo()
    expect(alertas(reports)).toEqual(['One Piece: acabou o Frasco de Sombra: a captura de sombras parou (compre no Mercador ou ligue a reposição dele)'])
  })
  it('com a reposição do frasco ligada, quem avisa é a falta de berries (se faltar)', async () => {
    const { ws, interno, reports } = carregar({ cfg: { selar: true, comprar: true, regras: { 'Frasco de Sombra': { min: 10, alvo: 50 } } } })
    await tick()
    ws.receber(SEM_FRASCO)
    ws.receber({ t: 'caca-ret', c: [SOMBRA(7)] })
    interno.passoSelo()
    expect(alertas(reports)).toEqual([])
  })
  it('berries: avisa uma vez por item que não dá para repor; volta a avisar depois de resolver e faltar de novo', async () => {
    const { ws, interno, reports } = carregar({ cfg: { comprar: true, reserva: 1000, regras: { Onigiri: { min: 10, alvo: 50 } } } })
    await tick()
    ws.receber({ ...ESTADO, conta: { berries: 1010, ilhaMax: 'orange' } })
    interno.ciclo()
    interno.ciclo()
    expect(alertas(reports)).toEqual(['One Piece: sem berries para repor Onigiri (custa ฿30; livres acima da reserva: ฿10)'])
    ws.receber({ t: 'estado-delta', itens: { Onigiri: 20 } })
    interno.ciclo()
    ws.receber({ t: 'estado-delta', itens: { Onigiri: 2 } })
    interno.ciclo()
    expect(alertas(reports)).toHaveLength(2)
  })
  it('itensSemBerries: só os itens abaixo do mínimo que não cabem nas berries livres', () => {
    const { interno } = carregar()
    const st = { ...interno.estadoVazio(), pronto: true, berries: 100, itens: { Onigiri: 0, Carne: 0 } }
    const cfg = { comprar: true, reserva: 50, regras: { Onigiri: { min: 1, alvo: 1 }, Carne: { min: 1, alvo: 1 } } }
    expect(interno.itensSemBerries(st, cfg, interno.LOJA_PADRAO)).toEqual([{ item: 'Carne', preco: 60, livre: 50 }])
    expect(interno.itensSemBerries(st, { ...cfg, comprar: false }, interno.LOJA_PADRAO)).toEqual([])
  })
})

describe('onepiece/auto.js: pulso para o Hub', () => {
  it('grava hub_pulso: ativo só na página do jogo com alguma automação; semJogoDesde quando sem servidor', async () => {
    let agora = 1000
    const { ws, interno, storage } = carregar({ cfg: { comprar: true }, agora: () => agora })
    await tick()
    interno.pulso()
    expect(storage.hub_pulso).toEqual({ em: 1000, ativo: true, semJogoDesde: 1000 }) // ainda sem o estado do jogo
    ws.receber(ESTADO)
    agora = 2000
    interno.pulso()
    expect(storage.hub_pulso).toEqual({ em: 2000, ativo: true, semJogoDesde: 0 })
    ;(ws as unknown as { readyState: number }).readyState = 3
    agora = 3000
    interno.pulso()
    agora = 4000
    interno.pulso()
    expect(storage.hub_pulso).toEqual({ em: 4000, ativo: true, semJogoDesde: 3000 })
  })
  it('fora do /jogar ou sem automação ligada: ativo false', async () => {
    const fora = carregar({ cfg: { comprar: true }, pagina: '/entrar' })
    await tick()
    fora.interno.pulso()
    expect(fora.storage.hub_pulso).toMatchObject({ ativo: false })
    const nada = carregar()
    await tick()
    nada.interno.pulso()
    expect(nada.storage.hub_pulso).toMatchObject({ ativo: false })
  })
})
