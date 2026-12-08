import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

const CODIGO = readFileSync(join(__dirname, '../../modulos/pokeidle-hub/auto-capture/src/auto.js'), 'utf8')

type Ouvinte = (c: Record<string, { newValue?: unknown }>) => void
/** Carrega o auto.js num contexto isolado com localStorage e um chrome.storage falsos. */
function carregar(opts: { local?: Record<string, string>; storage?: Record<string, unknown>; semChrome?: boolean } = {}) {
  const local = { ...(opts.local ?? {}) }
  const storage: Record<string, unknown> = { ...(opts.storage ?? {}) }
  const ouvintes: Ouvinte[] = []
  const chrome = {
    storage: {
      local: {
        get: (k: string) => Promise.resolve(k in storage ? { [k]: storage[k] } : {}),
        set: (o: Record<string, unknown>) => { Object.assign(storage, o); return Promise.resolve() }
      },
      onChanged: { addListener: (cb: Ouvinte) => { ouvintes.push(cb) } }
    }
  }
  const ctx: Record<string, unknown> = {
    localStorage: { getItem: (k: string) => local[k] ?? null, setItem: (k: string, v: string) => { local[k] = v } },
    setInterval: () => 0, setTimeout: () => 0, clearTimeout: () => {},
    console, Intl, Date, JSON, Math, Number, String, Object, Array, Map, Set, Promise
  }
  ctx.globalThis = ctx
  ctx.__pokeidleHunt = { on: () => {}, enviar: () => true }
  if (!opts.semChrome) ctx.chrome = chrome
  vm.createContext(ctx)
  vm.runInContext(CODIGO, ctx)
  const auto = (ctx.__pokeidleHunt as any).auto
  return { auto, local, storage, ouvintes, interno: auto._interno }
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
    const { auto, ouvintes, storage } = carregar({ storage: { hub_auto_hunt: { soOutland: false } } })
    await tick(); await tick()
    const novo = { trocarHunt: true, soOutland: true, reservaOuro: 42, regras: {} }
    for (const cb of ouvintes) cb({ hub_auto_hunt: { newValue: novo } })
    expect(auto.cfg.soOutland).toBe(true)
    expect(auto.cfg.reservaOuro).toBe(42)
    expect(storage.hub_auto_hunt).toEqual({ soOutland: false }) // não regravou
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
