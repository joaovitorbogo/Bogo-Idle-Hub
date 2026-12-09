// tests/main/kick-bridge.test.ts
import { describe, it, expect, vi } from 'vitest'
vi.mock('electron', () => ({ BrowserWindow: class {}, session: {} }))
import { EventEmitter } from 'node:events'
import { KickBridge, uaChrome, embrulharHeaders, restaurarHeaders } from '../../src/main/kick/kick-bridge'

const contaKick = { id: 'k1', plataforma: 'kick' as const, usuario: 'Nova conta Kick', partition: 'persist:kick-1', canais: [], regras: [] }

function sessaoFalsa(opts: { cookie?: string; resposta?: (url: string, init: any) => any } = {}) {
  const cookies = new EventEmitter() as any
  cookies.lista = opts.cookie === undefined ? [] : [{ name: 'session_token', value: opts.cookie, domain: 'kick.com' }]
  cookies.get = vi.fn(async (f: any) => cookies.lista.filter((c: any) => !f.name || c.name === f.name))
  cookies.set = vi.fn(async () => {})
  const s = {
    pedidos: [] as any[], ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Bogo-Idle-Hub/0.1.0 Chrome/156.0.8078.129 Electron/45.6.1 Safari/537.36',
    uaDefinido: undefined as undefined | [string, string],
    antesHeaders: null as null | ((d: any, cb: (r: any) => void) => void),
    cookies,
    getUserAgent: () => s.ua,
    setUserAgent: (ua: string, l: string) => { s.uaDefinido = [ua, l] },
    clearStorageData: vi.fn(async () => {}),
    webRequest: { onBeforeSendHeaders: (fn: any) => { s.antesHeaders = fn }, onCompleted() {}, onBeforeRequest() {} },
    fetch: vi.fn(async (url: string, init: any) => {
      s.pedidos.push({ url, init })
      const r = opts.resposta?.(url, init) ?? { status: 200, corpo: '{"ok":1}' }
      if (r instanceof Error) throw r
      return { ok: r.status >= 200 && r.status < 300, status: r.status, text: async () => r.corpo }
    })
  }
  return s
}

function storeFalso(contas: any[] = [contaKick]) {
  return { dados: { contas }, salvarConta: vi.fn((c: any) => { const i = contas.findIndex((x) => x.id === c.id); contas[i] = c }) }
}

describe('uaChrome', () => {
  it('tira Electron e o nome da app do User-Agent', () => {
    expect(uaChrome('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Bogo-Idle-Hub/0.1.0 Chrome/156.0.8078.129 Electron/45.6.1 Safari/537.36'))
      .toBe('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.129 Safari/537.36')
  })
})

describe('headers proibidos no fetch do Chromium', () => {
  it('Origin, Referer e Sec-Fetch-* vão disfarçados e voltam no onBeforeSendHeaders', () => {
    const e = embrulharHeaders({ Accept: 'a', Origin: 'https://kick.com', Referer: 'https://kick.com/x/', 'Sec-Fetch-Site': 'same-site' })
    expect(e).toEqual({ Accept: 'a', 'X-Bogo-Ponte-Origin': 'https://kick.com', 'X-Bogo-Ponte-Referer': 'https://kick.com/x/', 'X-Bogo-Ponte-Sec-Fetch-Site': 'same-site' })
    const r = restaurarHeaders({ accept: 'a', 'x-bogo-ponte-origin': 'https://kick.com', 'x-bogo-ponte-sec-fetch-site': 'same-site', 'Sec-Fetch-Site': 'none', 'User-Agent': 'u' })
    expect(r).toEqual({ accept: 'a', Origin: 'https://kick.com', 'Sec-Fetch-Site': 'same-site', 'User-Agent': 'u' })
    expect(restaurarHeaders({ a: '1' })).toBeUndefined()
  })
  it('só restaura nomes embrulhados (PROIBIDO); ignora outros X-Bogo-Ponte-*', () => {
    expect(restaurarHeaders({ 'x-bogo-ponte-authorization': 'x', 'x-bogo-ponte-cookie': 'y' })).toBeUndefined()
    expect(restaurarHeaders({ 'x-bogo-ponte-origin': 'o', 'x-bogo-ponte-cookie': 'y' })).toEqual({ Origin: 'o', 'x-bogo-ponte-cookie': 'y' })
  })
  it('ignora pedidos com webContentsId (página/iframe)', () => {
    expect(restaurarHeaders({ 'x-bogo-ponte-origin': 'o' }, 7)).toBeUndefined()
    expect(restaurarHeaders({ 'x-bogo-ponte-origin': 'o' }, undefined)).toEqual({ Origin: 'o' })
  })
})

describe('KickBridge.executar', () => {
  it('faz o fetch na sessão da partition com o Bearer do cookie session_token (decodificado)', async () => {
    const s = sessaoFalsa({ cookie: '123%7Cabc' })
    const fab = vi.fn(() => s as any)
    const b = new KickBridge(storeFalso() as any, { sessao: fab })
    const r = await b.executar('k1', { method: 'GET', url: 'https://kick.com/api/v2/channels/x', headers: { Accept: 'a', Origin: 'https://kick.com' } })
    expect(r).toEqual({ ok: true, status: 200, corpo: '{"ok":1}' })
    expect(fab).toHaveBeenCalledWith('persist:kick-1')
    const { init } = s.pedidos[0]
    expect(init).toMatchObject({ method: 'GET', credentials: 'include' })
    expect(init.headers).toMatchObject({ Accept: 'a', Authorization: 'Bearer 123|abc', 'X-Bogo-Ponte-Origin': 'https://kick.com' })
    expect(init.body).toBeUndefined()
    expect(await b.token('k1')).toBe('123|abc')
  })
  it('prepara a sessão uma vez: User-Agent de Chrome, cookies do miner e o gancho dos headers', async () => {
    const s = sessaoFalsa({ cookie: 't' })
    const b = new KickBridge(storeFalso() as any, { sessao: () => s as any })
    await b.executar('k1', { method: 'GET', url: 'https://kick.com/a', headers: {} })
    await b.executar('k1', { method: 'GET', url: 'https://kick.com/b', headers: {} })
    expect(s.uaDefinido?.[0]).not.toMatch(/Electron|Bogo/)
    expect(s.cookies.set).toHaveBeenCalledWith(expect.objectContaining({ name: 'showMatureContent', value: 'true' }))
    expect(s.cookies.set).toHaveBeenCalledWith(expect.objectContaining({ name: 'USER_LOCALE', value: 'en' }))
    expect(s.cookies.set).toHaveBeenCalledTimes(2)
    const cb = vi.fn()
    s.antesHeaders!({ url: 'https://kick.com/a', requestHeaders: { 'x-bogo-ponte-referer': 'https://kick.com/x/' } }, cb)
    expect(cb).toHaveBeenCalledWith({ requestHeaders: { Referer: 'https://kick.com/x/' } })
  })
  it('sem cookie = 401 sem rede; conta inexistente ou URL fora da Kick = recusada', async () => {
    const s = sessaoFalsa()
    const b = new KickBridge(storeFalso() as any, { sessao: () => s as any })
    expect(await b.executar('k1', { method: 'GET', url: 'https://kick.com/a', headers: {} })).toMatchObject({ ok: false, status: 401 })
    expect(await b.executar('zz', { method: 'GET', url: 'https://kick.com/a', headers: {} })).toMatchObject({ ok: false, status: 0 })
    const s2 = sessaoFalsa({ cookie: 't' })
    const b2 = new KickBridge(storeFalso() as any, { sessao: () => s2 as any })
    expect(await b2.executar('k1', { method: 'GET', url: 'https://evil.com/?kick.com', headers: {} })).toMatchObject({ ok: false, status: 0 })
    expect(await b2.executar('k1', { method: 'GET', url: 'https://kick.com.evil.com/', headers: {} })).toMatchObject({ ok: false, status: 0 })
    expect(s.fetch).not.toHaveBeenCalled(); expect(s2.fetch).not.toHaveBeenCalled()
  })
  it('erro de rede vira status 0 sem vazar o token; corpo e método POST passam', async () => {
    const s = sessaoFalsa({ cookie: 'SEGREDO', resposta: (url) => url.endsWith('/erro') ? new Error('falhou com Bearer SEGREDO') : undefined })
    const b = new KickBridge(storeFalso() as any, { sessao: () => s as any })
    const r = await b.executar('k1', { method: 'GET', url: 'https://kick.com/erro', headers: {} })
    expect(r).toMatchObject({ ok: false, status: 0 })
    expect(JSON.stringify(r)).not.toContain('SEGREDO')
    await b.executar('k1', { method: 'POST', url: 'https://websockets.kick.com/x', headers: {}, body: '{"a":1}' })
    expect(s.pedidos[1].init).toMatchObject({ method: 'POST', body: '{"a":1}' })
  })
})

describe('KickBridge.abrirLogin', () => {
  class JanelaFalsa extends EventEmitter {
    url = ''; fechada = false; focada = false
    loadURL(u: string) { this.url = u; return Promise.resolve() }
    isDestroyed() { return this.fechada }
    focus() { this.focada = true }
    close() { this.fechada = true; this.emit('closed') }
  }
  it('abre kick.com/login na partition; ao surgir o session_token lê o usuário, salva e fecha', async () => {
    const s = sessaoFalsa({ resposta: (url) => url === 'https://kick.com/api/v1/user' ? { status: 200, corpo: JSON.stringify({ id: 42, username: 'Bogo' }) } : undefined })
    const store = storeFalso()
    const janelas: any[] = []
    const b = new KickBridge(store as any, { sessao: () => s as any, janela: (p) => { const j = new JanelaFalsa(); janelas.push([p, j]); return j as any } })
    const fechou = vi.fn(); b.on('fechou', fechou)
    const w = b.abrirLogin('k1') as any
    expect(janelas[0][0]).toBe('persist:kick-1')
    expect(w.url).toBe('https://kick.com/login')
    expect(b.abrirLogin('k1')).toBe(w); expect(w.focada).toBe(true)
    s.cookies.lista.push({ name: 'session_token', value: 'abc', domain: 'kick.com' })
    s.cookies.emit('changed', {}, { name: 'session_token', value: 'abc', domain: '.kick.com' }, 'explicit', false)
    await vi.waitFor(() => expect(w.fechada).toBe(true))
    expect(store.salvarConta).toHaveBeenCalledWith(expect.objectContaining({ id: 'k1', usuario: 'Bogo', userId: '42' }))
    expect(fechou).toHaveBeenCalledWith('k1')
    expect(s.cookies.listenerCount('changed')).toBe(0)
  })
  it('troca a página do Google (navegação ou popup) pelo guia de login sem Google', () => {
    const s = sessaoFalsa()
    const j = new JanelaFalsa() as any
    let abrirPopup: (d: { url: string }) => { action: string } = () => ({ action: '?' })
    j.webContents = Object.assign(new EventEmitter(), {
      setWindowOpenHandler: (fn: any) => { abrirPopup = fn },
      loadURL: (u: string) => { j.url = u; return Promise.resolve() }
    })
    const b = new KickBridge(storeFalso() as any, { sessao: () => s as any, janela: () => j })
    b.abrirLogin('k1')
    const ev = { preventDefault: vi.fn() }
    j.webContents.emit('will-navigate', ev, 'https://accounts.google.com/o/oauth2/v2/auth?x=1')
    expect(ev.preventDefault).toHaveBeenCalled()
    expect(j.url.startsWith('data:text/html')).toBe(true)
    const ev2 = { preventDefault: vi.fn() }
    j.webContents.emit('will-navigate', ev2, 'https://kick.com/forgot-password')
    expect(ev2.preventDefault).not.toHaveBeenCalled()
    j.url = ''
    expect(abrirPopup({ url: 'https://accounts.google.com/signin' }).action).toBe('deny')
    expect(j.url.startsWith('data:text/html')).toBe(true)
    expect(abrirPopup({ url: 'https://kick.com/x' }).action).toBe('allow')
  })
  it('conta que não é Kick = erro', () => {
    const b = new KickBridge(storeFalso([{ ...contaKick, plataforma: 'twitch' }]) as any, { sessao: () => sessaoFalsa() as any })
    expect(() => b.abrirLogin('k1')).toThrow()
  })
  it('descartar fecha a janela e apaga os dados da partition', async () => {
    const s = sessaoFalsa()
    const j = new JanelaFalsa()
    const b = new KickBridge(storeFalso() as any, { sessao: () => s as any, janela: () => j as any })
    b.abrirLogin('k1')
    await b.descartar(contaKick)
    expect(j.fechada).toBe(true)
    expect(s.clearStorageData).toHaveBeenCalled()
  })
})

describe('KickBridge.entrarComToken', () => {
  const TOKEN = '123456789|AbCdEfGhIjKlMnOpQrStUvWxYz'
  function sessaoComCookies(resposta: (url: string, init: any) => any) {
    const s = sessaoFalsa({ resposta }) as any
    s.cookies.set = vi.fn(async (c: any) => { s.cookies.lista = s.cookies.lista.filter((x: any) => x.name !== c.name); s.cookies.lista.push({ ...c, domain: 'kick.com' }) })
    s.cookies.remove = vi.fn(async (_url: string, nome: string) => { s.cookies.lista = s.cookies.lista.filter((x: any) => x.name !== nome) })
    return s
  }
  it('grava o cookie codificado, lê o usuário e salva a conta', async () => {
    const s = sessaoComCookies((url, init) => url === 'https://kick.com/api/v1/user'
      ? (init.headers.Authorization === `Bearer ${TOKEN}` ? { status: 200, corpo: JSON.stringify({ id: 7, username: 'Joao' }) } : { status: 401, corpo: '' })
      : undefined)
    const store = storeFalso()
    const b = new KickBridge(store as any, { sessao: () => s })
    expect(await b.entrarComToken('k1', `  ${TOKEN}\n`)).toBe('Joao')
    expect(s.cookies.set).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://kick.com', name: 'session_token', value: '123456789%7CAbCdEfGhIjKlMnOpQrStUvWxYz', secure: true }))
    expect(store.salvarConta).toHaveBeenCalledWith(expect.objectContaining({ id: 'k1', usuario: 'Joao', userId: '7' }))
  })
  it('token recusado pela Kick: apaga o cookie e dá erro (sem ecoar o token)', async () => {
    const s = sessaoComCookies(() => ({ status: 401, corpo: '' }))
    const b = new KickBridge(storeFalso() as any, { sessao: () => s })
    const erro = await b.entrarComToken('k1', TOKEN).catch((e: Error) => e.message)
    expect(erro).toMatch(/Kick não aceitou/)
    expect(erro).not.toContain('AbCdEf')
    expect(s.cookies.remove).toHaveBeenCalledWith('https://kick.com', 'session_token')
    expect(s.cookies.lista.find((c: any) => c.name === 'session_token')).toBeUndefined()
  })
  it('formato inválido nem toca nos cookies', async () => {
    const s = sessaoComCookies(() => undefined)
    const b = new KickBridge(storeFalso() as any, { sessao: () => s })
    await expect(b.entrarComToken('k1', 'curto')).rejects.toThrow(/inválido/)
    expect(s.cookies.set).not.toHaveBeenCalled()
  })
})

describe('KickBridge partition inválida', () => {
  const ruim = { ...contaKick, partition: 'persist:twitch-1' }
  it('executar recusa', async () => {
    const s = sessaoFalsa({ cookie: 't' })
    const b = new KickBridge(storeFalso([ruim]) as any, { sessao: () => s as any })
    expect(await b.executar('k1', { method: 'GET', url: 'https://kick.com/a', headers: {} })).toEqual({ ok: false, status: 0, corpo: '', erro: 'partition inválida' })
    expect(s.fetch).not.toHaveBeenCalled()
  })
  it('descartar nunca limpa partition que não é da Kick', async () => {
    const s = sessaoFalsa()
    const b = new KickBridge(storeFalso([ruim]) as any, { sessao: () => s as any })
    await b.descartar(ruim)
    expect(s.clearStorageData).not.toHaveBeenCalled()
  })
})
