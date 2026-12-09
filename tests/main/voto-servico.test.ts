import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = new Map<string, (...a: any[]) => any>()
const ons = new Map<string, (...a: any[]) => any>()
vi.mock('electron', () => ({
  BrowserWindow: class {},
  ipcMain: { on: (c: string, f: (...a: any[]) => any) => { ons.set(c, f) }, handle: (c: string, f: (...a: any[]) => any) => { handlers.set(c, f) } }
}))

import { join } from 'node:path'
import { ServicoVoto, type JanelaVoto } from '../../src/main/modulos/voto'
import { URL_TOPIDLE_OP } from '../../src/main/modulos/voto-op'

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

  it('falha deixa a janela à vista; o voto feito depois nela (à mão) fecha a janela e grava o sucesso', async () => {
    const c = montar()
    c.votar()
    await c.msg(c.janelas[0], { action: 'VOTO_AUTO_FIM', ok: false, texto: 'Desafio da Cloudflare não passou sozinho' })
    expect(c.janelas[0].visivel).toBe(true)
    expect(c.janelas[0].destruida).toBe(false)
    await c.msg(c.janelas[0], { action: 'VOTO_AUTO_FIM', ok: true, texto: 'Voto registrado ✓' })
    expect(c.janelas[0].destruida).toBe(true)
    expect(c.dados.get('p1')?.voto_ultimo).toMatchObject({ ok: true, texto: 'Voto registrado ✓' })
    expect(c.log.registrar).toHaveBeenCalledWith(expect.objectContaining({ texto: 'Voto enviado no IdleHub' }))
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

/** Conta do One Piece Idle (p2): o voto vai para o TopIdle e para o IdleHub, cada um com a sua janela. */
function montarOp(opts: { votar?: boolean; inicial?: Record<string, unknown>; info?: unknown; me?: unknown } = {}) {
  let t = 1_000_000
  const dados = new Map<string, Record<string, unknown>>([['p2', { hub_op_auto: { votar: opts.votar ?? true }, ...(opts.inicial ?? {}) }]])
  const modulos = Object.assign(new EventEmitter(), {
    get: (id: string, ch: Record<string, unknown>) => ({ ...ch, ...(dados.get(id) ?? {}) }),
    set: (id: string, it: Record<string, unknown>) => { dados.set(id, { ...(dados.get(id) ?? {}), ...it }) }
  })
  const store = Object.assign(new EventEmitter(), { dados: { perfis: [{ id: 'p2', apelido: 'OP', partition: 'persist:op', gameId: 'oneidlepiece' }] } })
  const acoes = new Map<string, (id: string, m: any) => any>()
  const janelas: Falsa[] = []
  const log = { registrar: vi.fn() }
  const votou = vi.fn()
  const srv = new ServicoVoto({
    store: store as any, modulos: modulos as any, registrarAcao: (a, f) => { acoes.set(a, f) }, log, votou,
    raiz: join(__dirname, '../../modulos/pokeidle-hub'), raizOnePiece: join(__dirname, '../../modulos/onepiece'),
    preload: '', agora: () => t,
    criarJanela: () => { const j = new Falsa(); janelas.push(j); return j },
    infoDoJogo: async () => opts.info,
    meTopidle: async (partition) => (partition === 'persist:op' ? opts.me : null)
  })
  const opVoto = (m: Record<string, unknown>) => acoes.get('OP_VOTO')!('p2', { action: 'OP_VOTO', id: 'luffy', nick: 'Luffy', ...m })
  const msg = (j: Falsa, m: unknown) => handlers.get('voto:mensagem')!({ sender: { id: j.id } }, m)
  const codigo = (j: Falsa) => {
    const e: { sender: { id: number }; returnValue?: unknown } = { sender: { id: j.id } }
    ons.get('voto:codigo')!(e)
    return e.returnValue
  }
  return { srv, janelas, log, votou, dados, modulos, opVoto, msg, codigo, agora: () => t, avancar: (ms: number) => { t += ms } }
}
const LIGADO = { ligado: true, proximo: 0 }
const URL_IH = 'https://idlehub.io/jogo/one-idle-piece?jogador=Luffy'
const URL_TI = `${URL_TOPIDLE_OP}&playerIdentifier=luffy`

describe('ServicoVoto: One Piece Idle (TopIdle e IdleHub)', () => {
  beforeEach(() => { handlers.clear(); ons.clear(); vi.useFakeTimers() })

  it('com "Votar sozinho" desligado não abre nada', () => {
    const c = montarOp({ votar: false })
    c.opVoto({ topidle: LIGADO, idlehub: { ...LIGADO, url: URL_IH } })
    expect(c.janelas).toHaveLength(0)
  })

  it('abre uma janela oculta por site liberado, cada uma no seu endereço, e grava o horário dos dois', () => {
    const c = montarOp()
    c.opVoto({ topidle: LIGADO, idlehub: { ...LIGADO, url: URL_IH } })
    expect(c.janelas.map((j) => j.urls[0])).toEqual([URL_TI, 'https://idlehub.io/jogo/one-idle-piece?jogador=Luffy&votar=1#votar'])
    expect(c.janelas.every((j) => !j.visivel)).toBe(true)
    const st = c.dados.get('p2')?.hub_op_voto as Record<string, { proxima: number }>
    expect(st.topidle.proxima).toBe(c.agora() + 30 * MIN)
    expect(st.idlehub.proxima).toBe(c.agora() + 30 * MIN)
    // o mesmo aviso de novo não abre outra janela
    c.opVoto({ topidle: LIGADO, idlehub: { ...LIGADO, url: URL_IH } })
    expect(c.janelas).toHaveLength(2)
  })

  it('site ainda no intervalo, desligado no servidor ou sem link (IdleHub) fica de fora', () => {
    const c = montarOp()
    c.opVoto({ topidle: { ligado: true, proximo: 1_000_000 + MIN }, idlehub: LIGADO })
    c.opVoto({ topidle: { ligado: false, proximo: 0 } })
    expect(c.janelas).toHaveLength(0)
  })

  it('o horário salvo vale depois de reiniciar o Hub', () => {
    const c = montarOp({ inicial: { hub_op_voto: { topidle: { proxima: 1_000_000 + 10 * MIN } } } })
    c.opVoto({ topidle: LIGADO })
    expect(c.janelas).toHaveLength(0)
    c.avancar(10 * MIN)
    c.opVoto({ topidle: LIGADO })
    expect(c.janelas).toHaveLength(1)
  })

  it('cada janela recebe o seu script e o endereço que abriu; o fim de uma não mexe na outra', async () => {
    const c = montarOp()
    c.opVoto({ topidle: LIGADO, idlehub: { ...LIGADO, url: URL_IH } })
    const [ti, ih] = c.janelas
    expect(String(c.codigo(ti))).toContain('bogo-modulos://onepiece/topidle.js')
    expect(String(c.codigo(ih))).toContain('bogo-modulos://voto/idlehub.js')
    expect(await c.msg(ti, { action: 'VOTO_AUTO_PERGUNTA' })).toEqual({ auto: true, url: URL_TI })
    await c.msg(ti, { action: 'VOTO_AUTO_FIM', ok: true, texto: 'Voto confirmado' })
    expect(ti.destruida).toBe(true)
    expect(ih.destruida).toBe(false)
    expect(c.votou).toHaveBeenCalledWith('p2', 'topidle')
    expect(c.log.registrar).toHaveBeenCalledWith(expect.objectContaining({ texto: expect.stringContaining('TopIdle'), perfilId: 'p2' }))
    const st = c.dados.get('p2')?.hub_op_voto as Record<string, { proxima: number; ultimo?: { ok: boolean } }>
    expect(st.topidle.ultimo).toMatchObject({ ok: true })
    expect(st.idlehub.ultimo).toBeUndefined()
  })

  it('falha com mostrar: false (já votou hoje) fecha sem trazer a janela à frente', async () => {
    const c = montarOp()
    c.opVoto({ topidle: LIGADO })
    await c.msg(c.janelas[0], { action: 'VOTO_AUTO_FIM', ok: false, texto: 'O TopIdle não abriu o voto', mostrar: false })
    expect(c.janelas[0].destruida).toBe(true)
    expect(c.srv.mostradas).toBe(0)
    expect((c.dados.get('p2')?.hub_op_voto as Record<string, { ultimo?: unknown }>).topidle.ultimo).toMatchObject({ ok: false })
  })

  it('ligar o "Votar sozinho" zera o horário dos dois sites', () => {
    const c = montarOp({ votar: false, inicial: { hub_op_voto: { topidle: { proxima: 9e15 }, idlehub: { proxima: 9e15 } } } })
    c.modulos.set('p2', { hub_op_auto: { votar: true } })
    c.modulos.emit('mudou', 'p2', { hub_op_auto: { newValue: { votar: true } } })
    c.opVoto({ topidle: LIGADO, idlehub: { ...LIGADO, url: URL_IH } })
    expect(c.janelas).toHaveLength(2)
  })

  it('testar: abre à vista os sites ligados no servidor, mesmo fora do horário e com o votar desligado', async () => {
    const c = montarOp({ votar: false, info: { id: 'luffy', nick: 'Luffy', topidle: { ligado: true, proximo: 9e15 }, idlehub: { ligado: false, proximo: 0 } } })
    expect(await c.srv.testar('p2')).toEqual({ nick: 'Luffy' })
    expect(c.janelas).toHaveLength(1)
    expect(c.janelas[0].visivel).toBe(true)
    expect(c.janelas[0].urls[0]).toBe(URL_TI)
  })

  it('testar sem resposta do jogo ou sem site ligado dá erro claro', async () => {
    await expect(montarOp({ info: undefined }).srv.testar('p2')).rejects.toThrow(/jogo/i)
    await expect(montarOp({ info: { id: 'luffy', topidle: { ligado: false } } }).srv.testar('p2')).rejects.toThrow(/ligado/i)
  })

  it('logado no TopIdle: pergunta o /api/me na partition da conta', async () => {
    expect(await montarOp({ me: { user: { nome: 'x' } } }).srv.logado('p2', 'topidle')).toBe(true)
    expect(await montarOp({ me: { user: null } }).srv.logado('p2', 'topidle')).toBe(false)
  })
})
