import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

const CODIGO = readFileSync(join(__dirname, '../../modulos/pokeidle-hub/precos-drops/precos-drops.js'), 'utf8')

type Ouvinte = (ev: { data: unknown }) => void
class SocketFalso {
  ouvintes: Ouvinte[] = []
  addEventListener(tipo: string, fn: Ouvinte) { if (tipo === 'message') this.ouvintes.push(fn) }
  receber(m: unknown) { for (const fn of this.ouvintes) fn({ data: typeof m === 'string' ? m : JSON.stringify(m) }) }
}

/** Carrega o precos-drops.js num contexto isolado com __pokeidleHunt, localStorage e timers falsos. */
function carregar(opts: { drops?: unknown; importFalha?: boolean; enviarOk?: boolean } = {}) {
  const ls = new Map<string, string>()
  const enviados: Record<string, unknown>[] = []
  const timeouts: { fn: () => void; ms: number }[] = []
  const relogio = { t: 1_000_000 }
  const socket = new SocketFalso()
  const PIH: Record<string, unknown> = {
    socket,
    enviar: (m: Record<string, unknown>) => { enviados.push(m); return opts.enviarOk ?? true },
    _importar: () => (opts.importFalha ? Promise.reject(new Error('sem rede')) : Promise.resolve({ DROPS_SESSAO: opts.drops ?? [
      { campo: 'bossTokens', id: 70000 }, { campo: 'fragChave', id: 70011 }, { campo: 'ossoSacrificio', id: 70018 }
    ] }))
  }
  const ctx: Record<string, unknown> = {
    console, JSON, Math, Number, String, Object, Array, Map, Set, Promise,
    setTimeout: (fn: () => void, ms: number) => { timeouts.push({ fn, ms }); return timeouts.length },
    Date: { now: () => relogio.t },
    localStorage: {
      getItem: (k: string) => ls.get(k) ?? null,
      setItem: (k: string, v: string) => { ls.set(k, String(v)) }
    },
    location: { origin: 'https://pokeidle.io' },
    __pokeidleHunt: PIH
  }
  ctx.globalThis = ctx
  vm.createContext(ctx)
  vm.runInContext(CODIGO, ctx)
  const gravado = () => JSON.parse(ls.get('hub-precos-drops') ?? 'null')
  /** Roda os timers pendentes (os novos que eles agendarem ficam para a próxima chamada). */
  const rodarTimers = () => { for (const t of timeouts.splice(0)) t.fn() }
  return { ctx, PIH, ls, enviados, timeouts, relogio, socket, gravado, rodarTimers }
}
const tick = () => new Promise((r) => setImmediate(r))

describe('precos-drops.js', () => {
  it('grava o menor preço em gemas de cada drop da sessão a partir do resumo do Mercado', async () => {
    const c = carregar()
    await tick()
    c.socket.receber({ t: 'market', aba: 'itens', resumo: { 70000: { minGold: 900000, minOrb: 45 }, 70011: { minGold: 0, minOrb: 12 }, 5: { minOrb: 1 } } })
    expect(c.gravado()).toEqual({ ts: 1_000_000, usdPorGema: null, gemas: { bossTokens: 45, fragChave: 12 } })
  })
  it('item sem anúncio em gemas mantém o último preço conhecido', async () => {
    const c = carregar()
    await tick()
    c.socket.receber({ t: 'market', aba: 'itens', resumo: { 70000: { minOrb: 45 }, 70018: { minOrb: 8 } } })
    c.relogio.t += 1000
    c.socket.receber({ t: 'market', aba: 'itens', resumo: { 70000: { minOrb: 0, minGold: 5 }, 70018: { minOrb: 9 } } })
    expect(c.gravado()).toEqual({ ts: 1_001_000, usdPorGema: null, gemas: { bossTokens: 45, ossoSacrificio: 9 } })
  })
  it('a cotação de saque das gemas vem do painel de orbs e não apaga os preços', async () => {
    const c = carregar()
    await tick()
    c.socket.receber({ t: 'market', aba: 'itens', resumo: { 70000: { minOrb: 45 } } })
    c.socket.receber({ t: 'orbs', saldo: 10, precos: { saque: 0.0009, compra: 0.001, minimo: 1000 } })
    expect(c.gravado()).toEqual({ ts: 1_000_000, usdPorGema: 0.0009, gemas: { bossTokens: 45 } })
    c.socket.receber({ t: 'orbs', precos: { saque: 'x' } })
    expect(c.gravado().usdPorGema).toBe(0.0009)
  })
  it('ignora outras mensagens e outras abas do Mercado', async () => {
    const c = carregar()
    await tick()
    c.socket.receber({ t: 'market', aba: 'item', linhas: [] })
    c.socket.receber({ t: 'estado', estado: {} })
    c.socket.receber('{quebrado')
    expect(c.gravado()).toBeNull()
  })
  it('sem o sessao-hunt.mjs do jogo usa a lista padrão dos drops', async () => {
    const c = carregar({ importFalha: true })
    await tick(); await tick()
    c.socket.receber({ t: 'market', aba: 'itens', resumo: { 70000: { minOrb: 3 }, 70011: { minOrb: 2 } } })
    expect(c.gravado().gemas).toEqual({ bossTokens: 3, fragChave: 2 })
  })
  it('consulta o Mercado e a cotação 30 s depois de carregar e depois a cada 10 min', async () => {
    const c = carregar()
    await tick()
    const consulta = c.timeouts.find((t) => t.ms === 30_000)
    expect(consulta).toBeTruthy()
    c.rodarTimers()
    expect(c.enviados).toEqual([{ t: 'market.itens' }, { t: 'orbs.painel' }])
    expect(c.timeouts.some((t) => t.ms === 600_000)).toBe(true)
  })
  it('reconexão: passa a ouvir o socket novo', async () => {
    const c = carregar()
    await tick()
    const novo = new SocketFalso()
    c.PIH.socket = novo
    c.rodarTimers()
    novo.receber({ t: 'market', aba: 'itens', resumo: { 70000: { minOrb: 7 } } })
    expect(c.gravado().gemas.bossTokens).toBe(7)
  })
  it('carregado duas vezes não duplica o ouvinte', async () => {
    const c = carregar()
    await tick()
    vm.runInContext(CODIGO, c.ctx)
    await tick()
    c.rodarTimers()
    expect(c.socket.ouvintes).toHaveLength(1)
  })
})
