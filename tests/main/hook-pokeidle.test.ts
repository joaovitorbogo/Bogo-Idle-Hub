import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

const script = (nome: string) => readFileSync(join(__dirname, '../../modulos/pokeidle-hub/auto-capture/src', nome), 'utf8')
const tick = () => new Promise((r) => setImmediate(r))

/** Uma página do jogo de mentira: os scripts dos módulos de verdade e um WebSocket em que dá para responder como o servidor. */
function pagina(scripts: string[], cfg?: Record<string, unknown>) {
  let agora = 1_000_000_000
  const timeouts: (() => void)[] = []
  const reports: string[] = []
  class WsFalso {
    static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3
    readyState = 1
    enviados: any[] = []
    private ouvintes: ((ev: { data: unknown }) => void)[] = []
    constructor(readonly url: string) {}
    addEventListener(_t: string, fn: (ev: { data: unknown }) => void) { this.ouvintes.push(fn) }
    send(s: string) { this.enviados.push(JSON.parse(s)) }
    receber(m: unknown) { for (const fn of this.ouvintes) fn({ data: typeof m === 'object' && !(m instanceof ArrayBuffer) ? JSON.stringify(m) : m }) }
  }
  const ctx: Record<string, any> = {
    WebSocket: WsFalso, location: { origin: 'https://pokeidle.io', href: 'https://pokeidle.io/', host: 'pokeidle.io' },
    localStorage: { getItem: () => (cfg ? JSON.stringify(cfg) : null), setItem: () => {} },
    setInterval: () => 0, setTimeout: (fn: () => void) => { timeouts.push(fn); return timeouts.length }, clearTimeout: () => {},
    console: { log() {}, warn() {}, error() {} }, idleHub: { report: (r: { texto: string }) => { reports.push(r.texto) } },
    Intl, Date: { now: () => agora }, JSON, Math, Number, String, Object, Array, Map, Set, Promise, URL
  }
  ctx.globalThis = ctx
  vm.createContext(ctx)
  for (const s of scripts) vm.runInContext(script(s), ctx)
  const ws: WsFalso = new ctx.WebSocket('wss://pokeidle.io/ws')
  return {
    PIH: ctx.__pokeidleHunt, ws, reports, avancar: (ms: number) => { agora += ms },
    async rodarAgendados() { for (const fn of timeouts.splice(0)) fn(); for (let i = 0; i < 6; i++) await tick() }
  }
}

describe('hook.js: o que chega pelo socket do jogo', () => {
  function ouvir(...tipos: string[]) {
    const p = pagina(['hook.js'])
    const vistos: [string, any][] = []
    for (const t of tipos) p.PIH.on(t, (m: unknown) => vistos.push([t, m]))
    return { ...p, vistos }
  }
  const tetos = [{ itemId: 70011, hoje: 10, teto: 5000 }]

  it('repassa o limite de drops do dia, onde quer que o `t` esteja na mensagem', () => {
    const { ws, vistos } = ouvir('tetosDoDia')
    ws.receber({ t: 'tetosDoDia', faltaMs: 5, tetos })
    ws.receber({ faltaMs: 5, tetos, t: 'tetosDoDia' })
    expect(vistos.map(([, m]) => m.tetos)).toEqual([tetos, tetos])
  })

  it('segue repassando welcome e campo, e deixa o resto passar sem ler', () => {
    const { ws, vistos } = ouvir('welcome', 'campo', 'campo.init', 'tetosDoDia', 'economia', 'chat')
    ws.receber({ t: 'welcome', hunts: [] })
    ws.receber({ t: 'campo', mobs: [] })
    ws.receber({ t: 'campo.init', mobs: [] })
    ws.receber({ t: 'economia', em: 1 })
    ws.receber({ t: 'chat', texto: 'olha isso: {"t":"tetosDoDia","tetos":[]}' }) // texto de jogador não vira mensagem do servidor
    ws.receber('{"t":"tetosDoDia", quebrada')
    ws.receber(new ArrayBuffer(4))
    expect(vistos.map(([t]) => t)).toEqual(['welcome', 'campo', 'campo.init'])
  })
})

describe('hook.js + auto.js: o ciclo do limite da Outland pelo socket do jogo', () => {
  const linhas = [{ slug: 'kanto-a', nome: 'Kanto A', regiao: 'kanto' }, { slug: 'outland-b', nome: 'Outland B', regiao: 'outland', kph: 900 }]
  const limite = (hoje: number, faltaMs: number) => ({ t: 'tetosDoDia', faltaMs, tetos: [{ itemId: 70017, hoje: 0, teto: 1000 }, { itemId: 70011, hoje, teto: 5000 }] })

  it('pergunta, sai da Outland quando o fragmento acaba e volta quando a contagem zera', async () => {
    const p = pagina(['hook.js', 'auto.js'], { trocarHunt: true, soOutland: true, outlandLimite: true })
    p.PIH.analisarAtivo = async (o: { regiao?: string }) => ({ linhas: linhas.filter((l) => o.regiao !== 'outland' || l.regiao === 'outland') })
    p.PIH.carregarJogo = async () => null
    p.ws.receber({ t: 'welcome', hunts: [] })
    p.PIH.emit('estado', { huntSlug: 'outland-b' })
    p.avancar(60_000)

    await p.PIH.auto.avaliar()
    expect(p.ws.enviados).toEqual([{ t: 'wiki.economia' }])
    p.ws.receber({ t: 'economia', em: 1 })
    p.ws.receber(limite(4990, 3_600_000))
    await p.rodarAgendados()
    expect(p.ws.enviados).toHaveLength(1) // já está na Outland e ainda há o que cair

    p.avancar(5 * 60_000)
    await p.PIH.auto.avaliar()
    p.ws.receber(limite(5000, 3_300_000))
    await p.rodarAgendados()
    expect(p.ws.enviados.slice(1)).toEqual([{ t: 'wiki.economia' }, { t: 'hunt.select', slug: 'kanto-a' }])

    p.PIH.emit('estado', { huntSlug: 'kanto-a' })
    p.avancar(3_300_000)
    await p.PIH.auto.avaliar()
    p.ws.receber(limite(0, 86_400_000))
    await p.rodarAgendados()
    expect(p.ws.enviados.slice(3)).toEqual([{ t: 'wiki.economia' }, { t: 'hunt.select', slug: 'outland-b' }])
    expect(p.reports).toEqual([
      'Auto Hunt: acabou o limite de hoje do Fragmento de Chave na Outland, indo para Kanto A',
      'Auto Hunt: o limite de drops da Outland renovou, voltando para lá'
    ])
  })
})

describe('hook.js + engine.js + auto.js: o degrau da Outland pelo socket do jogo', () => {
  const degrau = (n: number, nivel: number, mult: number) => ({ tier: 100 + n, numero: n, rotulo: `Outland ${n}`, nivel, mult })

  it('o game.js carrega a lista de degraus do cliente com o nome que o auto.js lê, sem exigir que ela exista', () => {
    const opcionais = /MODULOS_OPCIONAIS = (\{.*\});/.exec(script('game.js'))![1]
    expect(vm.runInNewContext(`(${opcionais})`)).toMatchObject({ degraus: 'shared/outland-tiers.mjs' })
    expect(script('auto.js')).toContain('mod?.degraus?.OUTLAND_TIERS')
  })

  it('a conta passa de nível caçando na Outland: pede o degrau novo uma vez e avisa quando o jogo confirma', async () => {
    const p = pagina(['hook.js', 'engine.js', 'auto.js'], { trocarHunt: true, soOutland: true })
    p.PIH.analisarAtivo = async () => ({ linhas: [{ slug: 'outland-b', nome: 'Outland B', regiao: 'outland', kph: 900 }] })
    p.PIH.carregarJogo = async () => null
    p.ws.receber({
      t: 'welcome', outlandTiers: [degrau(1, 150, 1), degrau(2, 500, 1.1), degrau(3, 750, 1.15)],
      hunts: [{ slug: 'outland-b', nome: 'Outland B', nivel: 150, area: 'outland', especies: [] }]
    })
    const ciclo = async (eu: Record<string, unknown>) => {
      p.PIH.emit('estado', { huntSlug: 'outland-b', ...eu })
      p.avancar(30_000)
      await p.PIH.auto.avaliar()
    }

    await ciclo({ level: 499 })
    expect(p.ws.enviados).toEqual([])
    await ciclo({ level: 500 })
    expect(p.ws.enviados).toEqual([{ t: 'outland.tier', tier: 102 }])
    await ciclo({ level: 501, outlandTier: 102 })
    await ciclo({ level: 502, outlandTier: 102 })
    expect(p.ws.enviados).toHaveLength(1)
    expect(p.reports).toEqual(['Auto Hunt: subiu para a Outland 2 (drops raros ×1,1)'])
  })
})
