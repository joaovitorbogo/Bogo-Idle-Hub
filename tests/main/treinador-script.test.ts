import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

const CODIGO = readFileSync(join(__dirname, '../../modulos/pokeidle-hub/treinador/treinador.js'), 'utf8')

type Ouvinte = (c: Record<string, { newValue?: unknown }>) => void
interface Opcoes {
  storage?: Record<string, unknown>
  /** Relógio controlado pelo teste (Date.now do script). */
  relogio?: { t: number }
  /** O que PIH.enviar devolve (false = socket fechado). */
  enviarOk?: boolean
  jogo?: unknown
  semPih?: boolean
}

/** Carrega o treinador.js num contexto isolado com __pokeidleHunt, chrome.storage e idleHub falsos. */
function carregar(opts: Opcoes = {}) {
  const storage: Record<string, unknown> = { ...(opts.storage ?? {}) }
  const ouvintes: Ouvinte[] = []
  const sets: Record<string, unknown>[] = []
  const enviados: Record<string, unknown>[] = []
  const relatos: { tipo: string; texto: string }[] = []
  const timeouts: { fn: () => void; ms: number }[] = []
  const handlers: Record<string, (m: unknown) => void> = {}
  const relogio = opts.relogio ?? { t: 1_000_000 }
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
    chrome, console,
    setTimeout: (fn: () => void, ms: number) => { timeouts.push({ fn, ms }); return timeouts.length },
    clearTimeout: () => {},
    Date: { now: () => relogio.t },
    idleHub: { report: (r: { tipo: string; texto: string }) => { relatos.push(r) } },
    JSON, Math, Number, String, Object, Array, Map, Set, Promise
  }
  ctx.globalThis = ctx
  if (!opts.semPih) {
    ctx.__pokeidleHunt = {
      on: (ev: string, cb: (m: unknown) => void) => { handlers[ev] = cb },
      enviar: (m: Record<string, unknown>) => { enviados.push(m); return opts.enviarOk ?? true },
      carregarJogo: () => Promise.resolve(opts.jogo ?? null)
    }
  }
  vm.createContext(ctx)
  vm.runInContext(CODIGO, ctx)
  const tr = (ctx.__pokeidleHunt as any)?.treinador
  /** Muda o storage como o Hub faria (dispara o onChanged). */
  const mudar = (o: Record<string, unknown>) => {
    Object.assign(storage, o)
    const ch = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { newValue: v }]))
    for (const cb of ouvintes) cb(ch)
  }
  return { tr, interno: tr?._interno, storage, sets, enviados, relatos, timeouts, handlers, relogio, mudar }
}
const tick = () => new Promise((r) => setImmediate(r))

describe('treinador.js: carga', () => {
  it('sem o __pokeidleHunt não faz nada (e não quebra)', () => {
    expect(() => carregar({ semPih: true })).not.toThrow()
  })

  it('normaliza a config como o src/shared/treinador.ts', () => {
    const { interno } = carregar()
    expect(interno.normalizar(undefined)).toEqual({ nivelAlvo: 100, ordem: 'nivel', direcao: 'asc', notaMin: 0, shiny: 'todos', local: 'ambos' })
    expect(interno.normalizar({ nivelAlvo: 999, ordem: 'nota', direcao: 'desc', notaMin: 7.25, shiny: 'sem', local: 'equipe' }))
      .toEqual({ nivelAlvo: 200, ordem: 'nota', direcao: 'desc', notaMin: 7.3, shiny: 'sem', local: 'equipe' })
    expect(interno.normalizar({ nivelAlvo: 0, ordem: 'x', notaMin: -1, shiny: 'x', local: 'depot' }))
      .toEqual({ nivelAlvo: 100, ordem: 'nivel', direcao: 'asc', notaMin: 0, shiny: 'todos', local: 'ambos' })
  })

  it('lê a config e o liga/desliga do storage e acompanha ao vivo', async () => {
    const { interno, mudar } = carregar({ storage: { hub_treinador: { nivelAlvo: 50 }, hub_treinador_ativo: true } })
    expect(interno.pronto()).toBe(false)
    await tick()
    expect(interno.pronto()).toBe(true)
    expect(interno.cfg().nivelAlvo).toBe(50)
    expect(interno.ativo()).toBe(true)
    mudar({ hub_treinador: { nivelAlvo: 70, ordem: 'iv' }, hub_treinador_ativo: false })
    expect(interno.cfg()).toMatchObject({ nivelAlvo: 70, ordem: 'iv' })
    expect(interno.ativo()).toBe(false)
  })
})
