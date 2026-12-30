import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

const CODIGO = readFileSync(join(__dirname, '../../modulos/pokeidle-hub/pvp-quests/pvp-quests.js'), 'utf8')

type Ouvinte = (c: Record<string, { newValue?: unknown }>) => void
interface Grupo { k: string; prontas: number[]; r: number }

/** O shared/pvp-quests.mjs do jogo em miniatura: mesmos nomes e formatos, com as quests prontas já marcadas no grupo. */
function regraFalsa() {
  const chamadas: { t: number; outfits: unknown }[] = []
  const novas = () => ({ u: 0, d: { k: 'hoje', prontas: [], r: 0 }, s: { k: 'semana', prontas: [], r: 0 }, m: { k: 'mes', prontas: [], r: 0 } })
  return {
    chamadas,
    questsNovas: novas,
    resgataveis: (st: Record<'d' | 's' | 'm', Grupo>, t: number, outfits: unknown) => {
      chamadas.push({ t, outfits })
      return ([['dia', 'd'], ['semana', 's'], ['temporada', 'm']] as const)
        .flatMap(([periodo, l]) => st[l].prontas.filter((i) => !((st[l].r >>> i) & 1)).map((i) => ({ periodo, i })))
    }
  }
}

interface Opcoes { ativo?: boolean; enviarOk?: boolean; semPih?: boolean; importar?: () => Promise<unknown> }

async function carregar(o: Opcoes = {}) {
  const storage: Record<string, unknown> = { hub_pvp_auto: o.ativo ?? true }
  const ouvintes: Ouvinte[] = []
  const enviados: Record<string, unknown>[] = []
  const relatos: { tipo: string; texto: string }[] = []
  const handlers: Record<string, (m: unknown) => void> = {}
  const relogio = { t: 1_000_000 }
  const tela = { aberta: false, classes: ['rc-quests'], cliques: 0, desafio: false }
  const regra = regraFalsa()
  let importacoes = 0
  const socket = { aoMensagem: null as null | ((e: { data: unknown }) => void), addEventListener: (_: string, f: never) => { socket.aoMensagem = f } }
  const ctx: Record<string, unknown> = {
    console: { ...console, warn: () => {} }, setTimeout: () => 0, clearTimeout: () => {},
    location: { origin: 'https://pokeidle.io' },
    Date: { now: () => relogio.t },
    idleHub: { report: (r: { tipo: string; texto: string }) => { relatos.push(r) } },
    document: {
      getElementById: (id: string) => (id === 'desafio-humano' && tela.desafio ? {} : null),
      querySelector: (s: string) => (s === '#recompensa'
        ? { classList: { contains: (c: string) => (c === 'hidden' ? !tela.aberta : tela.classes.includes(c)) } }
        : s === '#rc-ok' ? { click: () => { tela.cliques++; tela.aberta = false } } : null)
    },
    chrome: { storage: {
      local: {
        get: (ks: string[]) => Promise.resolve(Object.fromEntries(ks.filter((k) => k in storage).map((k) => [k, storage[k]]))),
        set: (v: Record<string, unknown>) => { Object.assign(storage, structuredClone(v)); return Promise.resolve() }
      },
      onChanged: { addListener: (f: Ouvinte) => { ouvintes.push(f) } }
    } }
  }
  ctx.globalThis = ctx
  if (!o.semPih) {
    ctx.__pokeidleHunt = {
      socket,
      on: (ev: string, f: (m: unknown) => void) => { handlers[ev] = f },
      enviar: (m: Record<string, unknown>) => { enviados.push(m); return o.enviarOk ?? true },
      _importar: () => { importacoes++; return o.importar ? o.importar() : Promise.resolve(regra) }
    }
  }
  vm.createContext(ctx)
  vm.runInContext(CODIGO, ctx)
  const respirar = () => new Promise((r) => setImmediate(r))
  await respirar()
  const mod = (ctx.__pokeidleHunt as { pvpQuests?: { ciclo(): void; fecharAvisos(): void } } | undefined)?.pvpQuests
  return {
    storage, enviados, relatos, relogio, tela, regra, mod, respirar,
    importacoes: () => importacoes,
    estado: async (eu: unknown) => { handlers.estado(eu); await respirar() },
    chega: (m: unknown) => socket.aoMensagem?.({ data: JSON.stringify(m) }),
    mudar: async (v: boolean) => { for (const f of ouvintes) f({ hub_pvp_auto: { newValue: v } }); await respirar() }
  }
}

/** A conta com as quests prontas por grupo e as já resgatadas (máscara `r`). */
const conta = (p: { dia?: number[]; semana?: number[]; r?: number; extra?: object } = {}) => ({
  servidorAgora: 5_000_000,
  loja: { ownedOutfits: [77] },
  pvpQuests: { tipo: 'fire', d: { k: 'hoje', prontas: p.dia ?? [], r: p.r ?? 0 }, s: { k: 'semana', prontas: p.semana ?? [], r: 0 }, m: { k: 'mes', prontas: [], r: 0 } },
  ...p.extra
})
const TUDO = { t: 'pvp.quest.resgatarTudo' }

describe('pvp-quests.js: quando resgata', () => {
  it('sem o __pokeidleHunt não faz nada (e não quebra)', async () => {
    await expect(carregar({ semPih: true })).resolves.toBeTruthy()
  })
  it('quest pronta: manda o comando do "Resgatar tudo" uma vez só', async () => {
    const r = await carregar()
    await r.estado(conta({ dia: [0, 2], semana: [1] }))
    await r.estado(conta({ dia: [0, 2], semana: [1] }))
    expect(r.enviados).toEqual([TUDO])
  })
  it('usa a hora do servidor e as skins da conta', async () => {
    const r = await carregar()
    await r.estado(conta({ dia: [0] }))
    expect(r.regra.chamadas[0]).toEqual({ t: 5_000_000, outfits: [77] })
  })
  it('nada pronto, já resgatada, de outro dia ou conta sem quests: não manda', async () => {
    const r = await carregar()
    await r.estado(conta())
    await r.estado(conta({ dia: [0], r: 1 }))
    const velha = conta({ dia: [0] }); velha.pvpQuests.d.k = 'ontem'
    await r.estado(velha)
    await r.estado({ servidorAgora: 1 })
    r.relogio.t += 60_000; r.mod!.ciclo()
    expect(r.enviados).toEqual([])
  })
  it('grupo que falta no estado conta como vazio', async () => {
    const r = await carregar()
    const c = conta({ dia: [0] }) as { pvpQuests: Record<string, unknown> }
    delete c.pvpQuests.s
    await r.estado(c)
    expect(r.enviados).toEqual([TUDO])
  })
  it('desligado não manda nem importa a regra; ligar vale na hora e desligar também', async () => {
    const r = await carregar({ ativo: false })
    await r.estado(conta({ dia: [0] }))
    expect([r.enviados.length, r.importacoes()]).toEqual([0, 0])
    await r.mudar(true)
    expect(r.enviados).toEqual([TUDO])
    await r.mudar(false)
    r.relogio.t += 3_600_000
    await r.estado(conta({ dia: [1] }))
    expect(r.enviados.length).toBe(1)
  })
  it('com a verificação de humano na tela, espera a pessoa responder', async () => {
    const r = await carregar()
    r.tela.desafio = true
    await r.estado(conta({ dia: [0] }))
    expect(r.enviados).toEqual([])
    r.tela.desafio = false
    r.relogio.t += 10_000; r.mod!.ciclo()
    expect(r.enviados).toEqual([TUDO])
  })
})

describe('pvp-quests.js: confirmação e recusa', () => {
  it('sem confirmação espera cada vez mais e respeita o limite por hora', async () => {
    const r = await carregar()
    await r.estado(conta({ dia: [0] }))
    for (let s = 0; s < 3500; s += 5) { r.relogio.t += 5_000; r.mod!.ciclo() }
    expect(r.enviados.length).toBeGreaterThan(3)
    expect(r.enviados.length).toBeLessThanOrEqual(20)
  })
  it('erro do jogo (pq.*) adia a nova tentativa; erro de outra coisa não mexe', async () => {
    const r = await carregar()
    await r.estado(conta({ dia: [0] }))
    r.chega({ t: 'erro', chave: 'market.semSaldo' })
    r.chega({ t: 'erro', chave: 'pq.indisponivel' })
    r.relogio.t += 4_000; r.mod!.ciclo()
    expect(r.enviados.length).toBe(1)
    r.relogio.t += 2_000; r.mod!.ciclo()
    expect(r.enviados.length).toBe(2)
  })
  it('confirmou: grava o último, registra os prêmios somados e a próxima quest sai normalmente', async () => {
    const r = await carregar()
    await r.estado(conta({ dia: [0, 4] }))
    r.chega({ t: 'pvp', questResgate: {
      quests: [{ periodo: 'dia', i: 0 }, { periodo: 'dia', i: 4 }],
      premios: [{ tipo: 'coins', qtd: 5_000_000 }, { tipo: 'coins', qtd: 5_000_000 }, { tipo: 'item', id: 70000, qtd: 1 }, { tipo: 'vip', dias: 1 },
        { tipo: 'bola', id: 5, qtd: 75 }, { tipo: 'item', id: 70091, qtd: 1, ovo: 'p2' }, { tipo: 'item', id: 99, qtd: 2 }]
    } })
    const texto = '2 quests resgatadas: 10.000.000 de ouro, 1× Boss Token, VIP de 1 dia, 75× Beast Ball, 1× Mystery Egg P2, 2× item 99'
    expect(r.relatos).toEqual([{ tipo: 'info', texto: `PvP: ${texto}.` }])
    expect(r.storage.hub_pvp_ultimo).toEqual({ quando: r.relogio.t, ok: true, texto })
    r.relogio.t += 5_000
    await r.estado(conta({ dia: [0, 4, 1], r: 0b10001 }))
    expect(r.enviados.length).toBe(2)
  })
  it('skin de temporada vira conquista', async () => {
    const r = await carregar()
    await r.estado(conta({ dia: [0] }))
    r.chega({ t: 'pvp', questResgate: { quests: [{ periodo: 'temporada', i: 1 }], premios: [{ tipo: 'outfit', looktype: 9, titulo: 'kantoVeteran' }] } })
    expect(r.relatos).toEqual([{ tipo: 'conquista', texto: 'PvP: 1 quest resgatada: título e skin Kanto Veteran.' }])
  })
  it('regra do jogo indisponível: avisa no estado e tenta importar de novo depois de um minuto', async () => {
    const r = await carregar({ importar: () => Promise.reject(new Error('404')) })
    await r.estado(conta({ dia: [0] }))
    await r.estado(conta({ dia: [0] }))
    expect(r.importacoes()).toBe(1)
    expect(r.storage.hub_pvp_ultimo).toMatchObject({ ok: false })
    r.relogio.t += 61_000; r.mod!.ciclo(); await r.respirar()
    expect(r.importacoes()).toBe(2)
    expect(r.enviados).toEqual([])
  })
})

describe('pvp-quests.js: aviso de prêmio', () => {
  const resgate = { t: 'pvp', questResgate: { quests: [{ periodo: 'dia', i: 0 }], premios: [{ tipo: 'item', id: 70093, qtd: 1, ovo: 'p4' }] } }
  it('fecha o aviso das quests depois do resgate dele, e só esse', async () => {
    const r = await carregar()
    r.tela.aberta = true
    await r.estado(conta({ dia: [0] }))
    r.mod!.fecharAvisos()
    expect(r.tela.cliques).toBe(0) // aberto antes do resgate automático: é da pessoa
    r.chega(resgate)
    r.tela.classes = []
    r.mod!.fecharAvisos()
    expect(r.tela.cliques).toBe(0) // aviso de outra coisa na frente
    r.tela.classes = ['rc-quests']
    r.mod!.fecharAvisos()
    expect(r.tela.cliques).toBe(1)
  })
  it('resgate feito à mão: não registra nem fecha', async () => {
    const r = await carregar()
    await r.estado(conta())
    r.chega(resgate)
    r.tela.aberta = true
    r.mod!.fecharAvisos()
    expect([r.tela.cliques, r.relatos.length]).toEqual([0, 0])
  })
})
