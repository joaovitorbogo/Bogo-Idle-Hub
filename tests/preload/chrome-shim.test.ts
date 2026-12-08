import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { criarChromeShim } from '../../src/preload/chrome-shim'
import { CANAL_MODULOS } from '../../src/shared/ipc'
import { StoreModulos } from '../../src/main/modulos/store-modulos'

/** Transporte falso ligado a um StoreModulos de verdade (perfil 'p'), como o main faria. */
function montar() {
  const store = new StoreModulos(mkdtempSync(join(tmpdir(), 'shim-')))
  const ouvintes = new Map<string, ((v: any) => void)[]>()
  const chamadas: [string, unknown][] = []
  let respostaMensagem: unknown = { ok: true }
  const emitir = (canal: string, v: unknown) => { for (const cb of ouvintes.get(canal) ?? []) cb(v) }
  store.on('mudou', (_p: string, ch: unknown) => emitir(CANAL_MODULOS.storageMudou, ch))
  const t = {
    async invoke(canal: string, arg: any): Promise<any> {
      chamadas.push([canal, arg])
      if (canal === CANAL_MODULOS.storageGet) return store.get('p', arg)
      if (canal === CANAL_MODULOS.storageSet) return store.set('p', arg)
      if (canal === CANAL_MODULOS.storageRemove) return store.remove('p', arg)
      if (canal === CANAL_MODULOS.mensagem) return respostaMensagem
      return undefined
    },
    on(canal: string, cb: (v: any) => void) { ouvintes.set(canal, [...(ouvintes.get(canal) ?? []), cb]) }
  }
  const chrome = criarChromeShim(t, { extensaoId: 'bogo-teste' }) as any
  return { store, chrome, chamadas, emitir, responder: (r: unknown) => { respostaMensagem = r } }
}

const tique = () => new Promise((ok) => setTimeout(ok, 0))

describe('criarChromeShim', () => {
  let m: ReturnType<typeof montar>
  beforeEach(() => { m = montar() })

  it('storage.local.get com callback e com Promise, usando os padrões do objeto', async () => {
    m.store.set('p', { enabled: true })
    const viaCb = await new Promise((ok) => m.chrome.storage.local.get({ enabled: false, intervalMs: 800 }, ok))
    expect(viaCb).toEqual({ enabled: true, intervalMs: 800 })
    expect(await m.chrome.storage.local.get({ enabled: false, intervalMs: 800 })).toEqual({ enabled: true, intervalMs: 800 })
    expect(await m.chrome.storage.local.get(['enabled', 'nao'])).toEqual({ enabled: true })
    expect(await m.chrome.storage.local.get('enabled')).toEqual({ enabled: true })
    expect(await m.chrome.storage.local.get()).toEqual({ enabled: true })
  })

  it('storage.local.set e remove: callback opcional e Promise', async () => {
    await new Promise<void>((ok) => m.chrome.storage.local.set({ a: 1, b: 2 }, ok))
    await m.chrome.storage.local.set({ c: 3 })
    expect(m.store.get('p', null)).toEqual({ a: 1, b: 2, c: 3 })
    await new Promise<void>((ok) => m.chrome.storage.local.remove('a', ok))
    await m.chrome.storage.local.remove(['b'])
    expect(m.store.get('p', null)).toEqual({ c: 3 })
  })

  it("storage.onChanged entrega (changes, 'local') e removeListener para de entregar", async () => {
    const recebidos: unknown[][] = []
    const ouvinte = (...a: unknown[]) => recebidos.push(a)
    m.chrome.storage.onChanged.addListener(ouvinte)
    await m.chrome.storage.local.set({ enabled: true })
    expect(recebidos).toEqual([[{ enabled: { newValue: true } }, 'local']])
    m.chrome.storage.onChanged.removeListener(ouvinte)
    await m.chrome.storage.local.set({ enabled: false })
    expect(recebidos).toHaveLength(1)
  })

  it('runtime.onMessage: sendResponse assíncrono quando o ouvinte devolve true', async () => {
    m.chrome.runtime.onMessage.addListener((msg: any, sender: any, sendResponse: (r: unknown) => void) => {
      expect(sender).toEqual({ id: 'bogo-teste' })
      setTimeout(() => sendResponse({ eco: msg.action }), 5)
      return true
    })
    m.emitir(CANAL_MODULOS.paraView, { id: 7, msg: { action: 'FETCH_MY_LISTINGS' } })
    await tique()
    expect(m.chamadas.filter(([c]) => c === CANAL_MODULOS.resposta)).toEqual([])
    await new Promise((ok) => setTimeout(ok, 20))
    expect(m.chamadas.filter(([c]) => c === CANAL_MODULOS.resposta)).toEqual([[CANAL_MODULOS.resposta, { id: 7, resposta: { eco: 'FETCH_MY_LISTINGS' } }]])
  })

  it('runtime.onMessage: sem true e sem sendResponse responde undefined na hora; só a primeira resposta vale', async () => {
    const respostas = () => m.chamadas.filter(([c]) => c === CANAL_MODULOS.resposta).map(([, a]) => a)
    const ouvinte = () => undefined
    m.chrome.runtime.onMessage.addListener(ouvinte)
    m.emitir(CANAL_MODULOS.paraView, { id: 1, msg: { action: 'X' } })
    expect(respostas()).toEqual([{ id: 1, resposta: undefined }])

    m.chrome.runtime.onMessage.removeListener(ouvinte)
    m.chrome.runtime.onMessage.addListener((_m: unknown, _s: unknown, r: (v: unknown) => void) => { r('primeira'); r('segunda') })
    m.chrome.runtime.onMessage.addListener((_m: unknown, _s: unknown, r: (v: unknown) => void) => { r('terceira') })
    m.emitir(CANAL_MODULOS.paraView, { id: 2, msg: { action: 'Y' } })
    expect(respostas()).toEqual([{ id: 1, resposta: undefined }, { id: 2, resposta: 'primeira' }])
  })

  it('runtime.sendMessage manda ao main e devolve a resposta (callback e Promise)', async () => {
    m.responder({ ok: false, erro: 'não implementado' })
    const viaCb = await new Promise((ok) => m.chrome.runtime.sendMessage({ action: 'OPEN_COCKPIT' }, ok))
    expect(viaCb).toEqual({ ok: false, erro: 'não implementado' })
    expect(await m.chrome.runtime.sendMessage({ action: 'VOTO_DISPONIVEL', nick: 'Ash' })).toEqual({ ok: false, erro: 'não implementado' })
    expect(m.chamadas.filter(([c]) => c === CANAL_MODULOS.mensagem).map(([, a]) => a))
      .toEqual([{ action: 'OPEN_COCKPIT' }, { action: 'VOTO_DISPONIVEL', nick: 'Ash' }])
  })

  it('runtime.id, lastError e getURL', () => {
    expect(m.chrome.runtime.id).toBe('bogo-teste')
    expect(m.chrome.runtime.lastError).toBeUndefined()
    expect(m.chrome.runtime.getURL('items_db.js')).toBe('bogo-modulos://items_db.js')
  })
})
