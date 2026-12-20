import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

const CODIGO = readFileSync(join(__dirname, '../../modulos/pokeidle-hub/chocadeira/chocadeira.js'), 'utf8')

type Ouvinte = (c: Record<string, { newValue?: unknown }>) => void

/** Modal de recompensa de mentira (#recompensa, #rc-nome, #rc-ok), como o do app.js do jogo. */
function modalFalso() {
  const m = { aberto: false, nome: '', cliques: 0 }
  const recompensa = { classList: { contains: (c: string) => c === 'hidden' && !m.aberto } }
  const nome = { get textContent() { return m.nome } }
  const ok = { click: () => { m.cliques++; m.aberto = false } }
  const document = {
    querySelector: (s: string) => (s === '#recompensa' ? recompensa : s === '#rc-nome' ? nome : s === '#rc-ok' ? ok : null)
  }
  return { m, document }
}

interface Opcoes { storage?: Record<string, unknown>; enviarOk?: boolean; semPih?: boolean }

/** Carrega o chocadeira.js num contexto isolado com __pokeidleHunt, chrome.storage, idleHub e document falsos. */
function carregar(opts: Opcoes = {}) {
  const storage: Record<string, unknown> = { ...(opts.storage ?? {}) }
  const ouvintes: Ouvinte[] = []
  const sets: Record<string, unknown>[] = []
  const enviados: Record<string, unknown>[] = []
  const relatos: { tipo: string; texto: string }[] = []
  const handlers: Record<string, (m: unknown) => void> = {}
  const relogio = { t: 1_000_000 }
  const modal = modalFalso()
  const chrome = {
    storage: {
      local: {
        get: (k: string | string[]) => {
          const chaves = Array.isArray(k) ? k : [k]
          return Promise.resolve(Object.fromEntries(chaves.filter((c) => c in storage).map((c) => [c, structuredClone(storage[c])])))
        },
        set: (o: Record<string, unknown>) => { sets.push(structuredClone(o)); Object.assign(storage, o); return Promise.resolve() }
      },
      onChanged: { addListener: (cb: Ouvinte) => { ouvintes.push(cb) } }
    }
  }
  const ctx: Record<string, unknown> = {
    chrome, console, document: modal.document,
    setTimeout: () => 0, clearTimeout: () => {},
    Date: { now: () => relogio.t },
    idleHub: { report: (r: { tipo: string; texto: string }) => { relatos.push(r) } },
    JSON, Math, Number, String, Object, Array, Map, Set, Promise
  }
  ctx.globalThis = ctx
  if (!opts.semPih) {
    ctx.__pokeidleHunt = {
      on: (ev: string, cb: (m: unknown) => void) => { handlers[ev] = cb },
      enviar: (m: Record<string, unknown>) => { enviados.push(m); return opts.enviarOk ?? true }
    }
  }
  vm.createContext(ctx)
  vm.runInContext(CODIGO, ctx)
  const ch = (ctx.__pokeidleHunt as any)?.chocadeira
  const mudar = (o: Record<string, unknown>) => {
    Object.assign(storage, o)
    const c = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { newValue: v }]))
    for (const cb of ouvintes) cb(c)
  }
  return { ch, interno: ch?._interno, storage, sets, enviados, relatos, handlers, relogio, modal, mudar, ctx }
}
const tick = () => new Promise((r) => setImmediate(r))

/** Conta com `total` chocadeiras, os ovos chocando ([slot, ovo, fim]) e a bolsa por id do jogo ({ p2: 1 }). */
const ITEM = { p2: 70091, p3: 70092, p4: 70093, shiny: 70094 } as const
function conta(total: number, ovos: [number, string, number][], bolsa: Partial<Record<keyof typeof ITEM, number>> = {}) {
  return {
    chocadeira: { total, ovos: ovos.map(([slot, ovo, fim]) => ({ slot, ovo, inicio: 1, fim })) },
    items: Object.fromEntries(Object.entries(bolsa).map(([k, q]) => [ITEM[k as keyof typeof ITEM], q]))
  }
}
const CFG = (c: { ovos?: Record<string, boolean>; fecharAviso?: boolean } = {}) =>
  ({ fecharAviso: true, ...c, ovos: { shiny: true, p4: true, p3: true, p2: true, ...c.ovos } })

async function ligado(o: { cfg?: Parameters<typeof CFG>[0]; enviarOk?: boolean } = {}) {
  const r = carregar({ storage: { hub_chocadeira: CFG(o.cfg), hub_chocadeira_ativo: true }, enviarOk: o.enviarOk })
  await tick()
  return r
}

describe('chocadeira.js: carga', () => {
  it('sem o __pokeidleHunt não faz nada (e não quebra)', () => {
    expect(() => carregar({ semPih: true })).not.toThrow()
  })
  it('normaliza a config como o src/shared/chocadeira.ts', () => {
    const { interno } = carregar()
    expect(interno.normalizar(undefined)).toEqual(CFG())
    expect(interno.normalizar({ ovos: { p2: false, p3: 'nao' }, fecharAviso: false }))
      .toEqual({ ovos: { shiny: true, p4: true, p3: true, p2: false }, fecharAviso: false })
  })
  it('lê a config e o liga/desliga do storage e acompanha ao vivo', async () => {
    const { interno, mudar } = carregar({ storage: { hub_chocadeira: CFG({ fecharAviso: false }), hub_chocadeira_ativo: true } })
    expect(interno.pronto()).toBe(false)
    await tick()
    expect(interno.pronto()).toBe(true)
    expect(interno.ativo()).toBe(true)
    expect(interno.cfg().fecharAviso).toBe(false)
    mudar({ hub_chocadeira_ativo: false, hub_chocadeira: CFG({ ovos: { p2: false } }) })
    expect(interno.ativo()).toBe(false)
    expect(interno.cfg().ovos.p2).toBe(false)
  })
})

describe('chocadeira.js: planejar', () => {
  const { interno } = carregar()
  it('primeira chocadeira livre com o ovo mais valioso permitido', () => {
    expect(interno.planejar(conta(3, [[0, 'p2', 5e6]], { p2: 4, p4: 1 }), CFG())).toEqual({ slot: 1, ovo: 'p4' })
    expect(interno.planejar(conta(3, [], { p2: 1, p3: 1, shiny: 1 }), CFG())).toEqual({ slot: 0, ovo: 'shiny' })
  })
  it('pula ovo desligado na config ou que acabou na bolsa', () => {
    expect(interno.planejar(conta(2, [], { p4: 2, p3: 0, p2: 1 }), CFG({ ovos: { p4: false } }))).toEqual({ slot: 0, ovo: 'p2' })
  })
  it('sem vaga livre, sem ovo ou sem chocadeira no estado: nada', () => {
    expect(interno.planejar(conta(1, [[0, 'p3', 9e9]], { p2: 3 }), CFG())).toBeNull()
    expect(interno.planejar(conta(2, [], {}), CFG())).toBeNull()
    expect(interno.planejar({ items: { 70091: 2 } }, CFG())).toEqual({ slot: 0, ovo: 'p2' }) // chocadeira grátis
    expect(interno.planejar(null, CFG())).toBeNull()
    expect(interno.planejar({ chocadeira: {} }, CFG())).toBeNull() // sem bolsa no estado
  })
  it('ovo pronto ainda ocupa a vaga até o servidor chocar; slot fora do total não conta', () => {
    expect(interno.planejar(conta(2, [[0, 'p2', 1], [1, 'p2', 1]], { p2: 1 }), CFG())).toBeNull()
    expect(interno.planejar(conta(1, [[3, 'p2', 9e9]], { p2: 1 }), CFG())).toEqual({ slot: 0, ovo: 'p2' })
  })
})

describe('chocadeira.js: ciclo', () => {
  it('desligado não envia nada', async () => {
    const r = carregar({ storage: { hub_chocadeira: CFG(), hub_chocadeira_ativo: false } })
    await tick()
    r.handlers.estado(conta(2, [], { p2: 2 }))
    expect(r.enviados).toEqual([])
  })

  it('ligado: põe o ovo na vaga livre com o comando do botão do jogo', async () => {
    const r = await ligado()
    r.handlers.estado(conta(2, [], { p3: 1 }))
    expect(r.enviados).toEqual([{ t: 'chocadeira.colocar', slot: 0, ovo: 'p3' }])
  })

  it('espera o jogo confirmar antes do próximo e respeita 3 s entre comandos', async () => {
    const r = await ligado()
    r.handlers.estado(conta(2, [], { p2: 2 }))
    r.relogio.t += 1500
    r.handlers.estado(conta(2, [], { p2: 2 })) // ainda sem confirmar
    expect(r.enviados).toHaveLength(1)
    r.relogio.t += 500
    r.handlers.estado(conta(2, [[0, 'p2', 9e9]], { p2: 1 })) // confirmou, mas faz 2 s
    expect(r.enviados).toHaveLength(1)
    r.relogio.t += 1100
    r.handlers.estado(conta(2, [[0, 'p2', 9e9]], { p2: 1 }))
    expect(r.enviados).toEqual([{ t: 'chocadeira.colocar', slot: 0, ovo: 'p2' }, { t: 'chocadeira.colocar', slot: 1, ovo: 'p2' }])
  })

  it('sem confirmação em 15 s: espera e tenta de novo, cada vez mais devagar', async () => {
    const r = await ligado()
    const e = conta(1, [], { p2: 1 })
    r.handlers.estado(e)
    r.relogio.t += 16_000
    r.interno.ciclo() // o prazo venceu: entra a espera de 5 s
    expect(r.enviados).toHaveLength(1)
    r.relogio.t += 5_100
    r.interno.ciclo()
    expect(r.enviados).toHaveLength(2)
    r.relogio.t += 16_000
    r.interno.ciclo()
    r.relogio.t += 5_100
    r.interno.ciclo()
    expect(r.enviados).toHaveLength(2) // agora a espera é de 10 s
    r.relogio.t += 5_000
    r.interno.ciclo()
    expect(r.enviados).toHaveLength(3)
  })

  it('erro do jogo da chocadeira: desiste do pendente e espera', async () => {
    const r = await ligado()
    r.handlers.estado(conta(1, [], { p2: 1 }))
    r.interno.aoMensagem(JSON.stringify({ t: 'erro', chave: 'chocadeira.slotOcupado' }))
    r.relogio.t += 3_100
    r.interno.ciclo()
    expect(r.enviados).toHaveLength(1)
    r.relogio.t += 2_000
    r.interno.ciclo()
    expect(r.enviados).toHaveLength(2)
  })

  it('socket fechado: não conta como enviado', async () => {
    const r = await ligado({ enviarOk: false })
    r.handlers.estado(conta(1, [], { p2: 1 }))
    expect(r.interno.pendente()).toBeNull()
    expect(r.interno.envios()).toHaveLength(0)
  })

  it('no máximo 30 comandos por hora', async () => {
    const r = await ligado()
    for (let i = 0; i < 40; i++) {
      r.relogio.t += 3_100
      r.handlers.estado(conta(6, [], { p2: 99 }))
      r.interno.aoMensagem(JSON.stringify({ t: 'estado' })) // nada a ver
      r.handlers.estado(conta(6, [[0, 'p2', 9e9], [1, 'p2', 9e9], [2, 'p2', 9e9], [3, 'p2', 9e9], [4, 'p2', 9e9]], { p2: 99 }))
      r.handlers.estado(conta(6, [], { p2: 99 }))
    }
    expect(r.enviados.length).toBe(30)
  })

  it('publica o estado para o editor', async () => {
    const r = await ligado()
    r.handlers.estado(conta(3, [[0, 'p2', 7e9], [2, 'p4', 5e9]], { p2: 2, shiny: 1 }))
    expect(r.storage.hub_chocadeira_estado).toMatchObject({
      em: r.relogio.t, total: 3, ocupados: 2, proximoFim: 5e9, bolsa: { p2: 2, p3: 0, p4: 0, shiny: 1 }
    })
  })
})

describe('chocadeira.js: ovo chocou', () => {
  const chocou = (nome: string, ovo = 'p2', shiny = false) =>
    JSON.stringify({ t: 'batalha', ev: [{ k: 'ataque' }, { k: 'ovoChocou', ovo, pokemon: { nome, shiny, level: 1 } }] })

  it('fecha o aviso do ovo (clica no OK) e conta no Histórico', async () => {
    const r = await ligado()
    r.modal.m.aberto = true
    r.modal.m.nome = 'Pichu'
    r.interno.aoMensagem(chocou('Pichu'))
    r.interno.fecharAvisos()
    expect(r.modal.m.cliques).toBe(1)
    expect(r.relatos).toEqual([{ tipo: 'info', texto: 'Chocadeira: chocou Pichu (Mystery Egg P2).' }])
  })

  it('shiny: o nome vem com o prefixo do jogo e vira conquista', async () => {
    const r = await ligado()
    r.modal.m.aberto = true
    r.modal.m.nome = '★ Eevee'
    r.interno.aoMensagem(chocou('Eevee', 'shiny', true))
    r.interno.fecharAvisos()
    expect(r.modal.m.cliques).toBe(1)
    expect(r.relatos[0]).toEqual({ tipo: 'conquista', texto: 'Chocadeira: chocou Eevee shiny (Shiny Egg)!' })
  })

  it('outro aviso na frente: espera ele sair e fecha o do ovo depois', async () => {
    const r = await ligado()
    r.modal.m.aberto = true
    r.modal.m.nome = 'Casa Rara'
    r.interno.aoMensagem(chocou('Pichu'))
    r.interno.fecharAvisos()
    expect(r.modal.m.cliques).toBe(0)
    r.modal.m.nome = 'Pichu' // o jogador fechou o outro: o do ovo era o próximo da fila
    r.interno.fecharAvisos()
    expect(r.modal.m.cliques).toBe(1)
    expect(r.interno.avisos()).toHaveLength(0)
  })

  it('desiste do aviso depois de 10 min', async () => {
    const r = await ligado()
    r.interno.aoMensagem(chocou('Pichu'))
    r.relogio.t += 10 * 60_000 + 1
    r.modal.m.aberto = true
    r.modal.m.nome = 'Pichu'
    r.interno.fecharAvisos()
    expect(r.modal.m.cliques).toBe(0)
  })

  it('com "fechar o aviso" desligado ou o módulo desligado, deixa o aviso aberto', async () => {
    const r = await ligado({ cfg: { fecharAviso: false } })
    r.modal.m.aberto = true
    r.modal.m.nome = 'Pichu'
    r.interno.aoMensagem(chocou('Pichu'))
    r.interno.fecharAvisos()
    expect(r.modal.m.cliques).toBe(0)
    expect(r.relatos).toHaveLength(1) // o Histórico registra mesmo assim
    const d = carregar({ storage: { hub_chocadeira: CFG(), hub_chocadeira_ativo: false } })
    await tick()
    d.modal.m.aberto = true
    d.modal.m.nome = 'Pichu'
    d.interno.aoMensagem(chocou('Pichu'))
    d.interno.fecharAvisos()
    expect(d.modal.m.cliques).toBe(0)
    expect(d.relatos).toHaveLength(0)
  })

  it('escuta o socket do jogo (e o novo depois de uma reconexão)', async () => {
    const r = await ligado()
    const socket = () => {
      const s = { ouvintes: [] as ((ev: { data: unknown }) => void)[], addEventListener: (_t: string, fn: (ev: { data: unknown }) => void) => { s.ouvintes.push(fn) } }
      return s
    }
    const a = socket()
    ;(r.ctx.__pokeidleHunt as any).socket = a
    r.interno.vigiarSocket()
    r.interno.vigiarSocket()
    expect(a.ouvintes).toHaveLength(1)
    const b = socket()
    ;(r.ctx.__pokeidleHunt as any).socket = b
    r.interno.vigiarSocket()
    expect(b.ouvintes).toHaveLength(1)
    b.ouvintes[0]({ data: chocou('Togepi') })
    expect(r.interno.avisos()).toMatchObject([{ nome: 'Togepi' }])
  })
})
