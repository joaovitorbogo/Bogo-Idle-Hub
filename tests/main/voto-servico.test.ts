import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = new Map<string, (...a: any[]) => any>()
vi.mock('electron', () => ({
  BrowserWindow: class {},
  ipcMain: { on: vi.fn(), handle: (c: string, f: (...a: any[]) => any) => { handlers.set(c, f) } }
}))

import { ServicoVoto, type JanelaVoto } from '../../src/main/modulos/voto'

const MIN = 60_000
class Falsa implements JanelaVoto {
  static seq = 100
  id = Falsa.seq++
  destruida = false
  visivel = false
  fechadas = 0
  aoFecharCb: () => void = () => {}
  urls: string[] = []
  constructor(public falhaAoCarregar = false) {}
  carregar(url: string) { this.urls.push(url); return this.falhaAoCarregar ? Promise.reject(new Error('ERR_ABORTED')) : Promise.resolve() }
  show() { this.visivel = true }
  focus() {}
  close() { if (this.destruida) return; this.destruida = true; this.fechadas++; this.aoFecharCb() }
  isDestroyed() { return this.destruida }
  aoFechar(cb: () => void) { this.aoFecharCb = cb }
}

function montar(opts: { falhaAoCarregar?: boolean; cookies?: { name: string; expirationDate?: number }[]; info?: unknown } = {}) {
  let t = 1_000_000
  const dados = new Map<string, Record<string, unknown>>([['p1', { hub_voto_auto: true }]])
  const modulos = Object.assign(new EventEmitter(), {
    get: (id: string, ch: Record<string, unknown>) => ({ ...ch, ...(dados.get(id) ?? {}) }),
    set: (id: string, it: Record<string, unknown>) => { dados.set(id, { ...(dados.get(id) ?? {}), ...it }) }
  })
  const store = Object.assign(new EventEmitter(), { dados: { perfis: [{ id: 'p1', apelido: 'A', partition: 'persist:x' }] as { id: string; apelido: string; partition: string }[] } })
  const acoes = new Map<string, (id: string, m: any) => any>()
  const janelas: Falsa[] = []
  const log = { registrar: vi.fn() }
  const srv = new ServicoVoto({
    store: store as any, modulos: modulos as any, registrarAcao: (a, f) => { acoes.set(a, f) }, log,
    raiz: '', preload: '', agora: () => t,
    criarJanela: () => { const j = new Falsa(opts.falhaAoCarregar); janelas.push(j); return j },
    cookiesIdlehub: async (partition) => (partition === 'persist:x' ? opts.cookies ?? [] : []),
    infoDoJogo: async () => opts.info
  })
  const votar = () => acoes.get('VOTO_DISPONIVEL')!('p1', { nick: 'ash' })
  const msg = (j: Falsa, m: unknown) => handlers.get('voto:mensagem')!({ sender: { id: j.id } }, m)
  return { srv, janelas, log, store, votar, msg, acoes, dados, avancar: (ms: number) => { t += ms } }
}

describe('ServicoVoto: ciclo de vida da janela', () => {
  beforeEach(() => { handlers.clear(); vi.useFakeTimers() })

  it('falha de loadURL libera a máquina: o perfil volta a votar depois do horário', async () => {
    const c = montar({ falhaAoCarregar: true })
    c.votar()
    await vi.advanceTimersByTimeAsync(0)
    expect(c.srv.janelaAberta('p1')).toBe(false)
    expect(c.srv.maquina.estado('p1').aberto).toBe(false)
    c.avancar(31 * MIN)
    c.votar()
    expect(c.janelas).toHaveLength(2)
  })

  it('usuário fechando a janela libera a máquina e limpa o timer', () => {
    const c = montar()
    c.votar()
    c.janelas[0].close()
    expect(c.srv.maquina.estado('p1').aberto).toBe(false)
    vi.advanceTimersByTime(4 * MIN)
    expect(c.srv.mostradas).toBe(0)
  })

  it('depois de uma falha nunca fica janela dupla: a antiga fecha e o timer antigo não mostra a nova', async () => {
    const c = montar()
    c.votar()
    await c.msg(c.janelas[0], { action: 'VOTO_AUTO_FIM', ok: false, texto: 'cloudflare' })
    expect(c.janelas[0].visivel).toBe(true)
    expect(c.srv.mostradas).toBe(1)
    c.avancar(31 * MIN)
    vi.advanceTimersByTime(31 * MIN)
    c.votar()
    expect(c.janelas).toHaveLength(2)
    expect(c.janelas[0].destruida).toBe(true)
    expect(c.janelas[0].fechadas).toBe(1)
    vi.advanceTimersByTime(2 * MIN) // antes dos 3 min da nova
    expect(c.janelas[1].visivel).toBe(false)
    expect(c.srv.mostradas).toBe(1)
  })

  it('o resultado limpa o timer: nada aparece depois do fim com sucesso', async () => {
    const c = montar()
    c.votar()
    await c.msg(c.janelas[0], { action: 'VOTO_AUTO_FIM', ok: true, texto: 'ok' })
    expect(c.janelas[0].destruida).toBe(true)
    vi.advanceTimersByTime(4 * MIN)
    expect(c.srv.mostradas).toBe(0)
  })

  it('sem fim em 3 min a janela aparece uma vez; remover o perfil fecha e esquece o estado', () => {
    const c = montar()
    c.votar()
    vi.advanceTimersByTime(3 * MIN)
    expect(c.janelas[0].visivel).toBe(true)
    expect(c.log.registrar).toHaveBeenCalledTimes(1)
    c.store.dados.perfis = []
    c.store.emit('mudou')
    expect(c.janelas[0].destruida).toBe(true)
    expect(c.srv.maquina.estado('p1')).toEqual({ proxima: 0, aberto: false })
  })
})

describe('ServicoVoto: link do jogo e teste manual', () => {
  beforeEach(() => { handlers.clear(); vi.useFakeTimers() })

  it('VOTO_DISPONIVEL com o link oficial do jogo abre esse link', () => {
    const c = montar()
    c.acoes.get('VOTO_DISPONIVEL')!('p1', { nick: 'Ash#12', url: 'https://idlehub.io/jogo/pokeidle-io?jogador=Ash%2312' })
    expect(c.janelas[0].urls).toEqual(['https://idlehub.io/jogo/pokeidle-io?jogador=Ash%2312&votar=1#votar'])
  })

  it('testar: pede nick e link ao jogo e abre a janela já à vista, mesmo desligado e fora do horário', async () => {
    const c = montar({ info: { nick: 'Ash#12', url: 'https://idlehub.io/jogo/pokeidle-io?jogador=Ash%2312' } })
    c.dados.set('p1', { hub_voto_auto: false, voto_proxima: 9e15 })
    expect(await c.srv.testar('p1')).toEqual({ nick: 'Ash#12' })
    expect(c.janelas).toHaveLength(1)
    expect(c.janelas[0].visivel).toBe(true)
    expect(c.janelas[0].urls[0]).toBe('https://idlehub.io/jogo/pokeidle-io?jogador=Ash%2312&votar=1#votar')
    // o resultado do teste é gravado como qualquer voto
    await c.msg(c.janelas[0], { action: 'VOTO_AUTO_FIM', ok: true, texto: 'Voto registrado' })
    expect(c.dados.get('p1')?.voto_ultimo).toMatchObject({ ok: true, texto: 'Voto registrado' })
  })

  it('testar troca uma janela de voto que já estava aberta (nunca duas)', async () => {
    const c = montar({ info: { nick: 'ash' } })
    c.votar()
    await c.srv.testar('p1')
    expect(c.janelas).toHaveLength(2)
    expect(c.janelas[0].destruida).toBe(true)
    expect(c.srv.janelaAberta('p1')).toBe(true)
  })

  it('testar sem resposta do jogo (conta fechada ou módulo desligado) dá erro claro e não abre nada', async () => {
    const c = montar({ info: undefined })
    await expect(c.srv.testar('p1')).rejects.toThrow(/nick/i)
    await expect(montar({ info: { nick: '' } }).srv.testar('p1')).rejects.toThrow(/nick/i)
    expect(c.janelas).toHaveLength(0)
    await expect(c.srv.testar('nao-existe')).rejects.toThrow(/Perfil/)
  })
})

describe('ServicoVoto: login no idlehub.io', () => {
  beforeEach(() => { handlers.clear() })
  it('logado: lê os cookies da partition da conta', async () => {
    expect(await montar({ cookies: [{ name: '__Host-idlehub', expirationDate: 9e9 }] }).srv.logado('p1')).toBe(true)
    expect(await montar({ cookies: [] }).srv.logado('p1')).toBe(false)
  })
  it('perfil que não existe não está logado', async () => {
    expect(await montar({ cookies: [{ name: '__Host-idlehub' }] }).srv.logado('nao-existe')).toBe(false)
  })
})
