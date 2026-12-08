// tests/farm/kick-account.test.ts
import { describe, it, expect } from 'vitest'
import { ContaKick } from '../../src/farm/kick/kick-account'
import { ErroCloudflare } from '../../src/farm/kick/kick-api'
import { RelogioFalso } from '../../src/shared/relogio'

const conta = { id: 'k1', plataforma: 'kick' as const, usuario: 'eu', canais: [{ slug: 'a', ativo: true }, { slug: 'b', ativo: true }, { slug: 'c', ativo: true }], regras: [], podeTrocar: true }

describe('ContaKick', () => {
  it('assiste os 2 primeiros ao vivo', async () => {
    const r = new RelogioFalso(); const abertos: string[] = []
    const api = { livestreamId: async (s: string) => (s === 'a' ? null : 1), canal: async () => ({ id: 1, userId: 2 }), wsToken: async () => 'T', saldo: async () => 100, recompensas: async () => [] }
    const k = new ContaKick({ conta, api: api as any, relogio: r, emitir: () => {}, abrirSocket: (slug: string) => { abertos.push(slug); return { conectar() {}, parar() {} } as any } })
    k.iniciar(); await r.avancar(30000)
    expect(abertos).toEqual(['b', 'c']); k.parar()
  })
  it('Cloudflare 2x → precisa_atencao', async () => {
    const r = new RelogioFalso(); const msgs: any[] = []
    const api = { livestreamId: async () => { throw new ErroCloudflare() }, canal: async () => null, wsToken: async () => null, saldo: async () => null, recompensas: async () => [] }
    const k = new ContaKick({ conta, api: api as any, relogio: r, emitir: (m) => msgs.push(m), abrirSocket: () => ({ conectar() {}, parar() {} }) as any })
    k.iniciar(); await r.avancar(400000)
    expect(msgs).toContainEqual(expect.objectContaining({ t: 'estado', estado: 'precisa_atencao' })); k.parar()
  })
})

describe('ContaKick — paridade com o AccountWorker do miner', () => {
  type Sock = { slug: string; d: any; parado: boolean; conectar(): void; parar(): void }
  function montar(api: any, c: any = conta) {
    const r = new RelogioFalso(); const msgs: any[] = []; const socks: Sock[] = []
    const k = new ContaKick({ conta: c, api, relogio: r, emitir: (m) => msgs.push(m), abrirSocket: (slug: string, d: any) => {
      const s: Sock = { slug, d, parado: false, conectar() {}, parar() { s.parado = true } }; socks.push(s); return s as any
    } })
    const ativos = () => socks.filter((s) => !s.parado).map((s) => s.slug)
    const eventos = () => msgs.filter((m) => m.t === 'evento').map((m) => m.evento)
    const ultimoEstado = () => msgs.filter((m) => m.t === 'estado').at(-1)
    return { r, msgs, socks, k, ativos, eventos, ultimoEstado }
  }
  const apiBase = (vivo: Record<string, number | null>, extra: any = {}) => ({
    livestreamId: async (s: string) => vivo[s] ?? null,
    canal: async () => ({ id: 11, userId: 22 }), wsToken: async () => 'T', saldo: async () => 100, recompensas: async () => [], ...extra
  })

  it('socket recebe token, channelId e livestreamId; estado farmando com os canais', async () => {
    const t = montar(apiBase({ b: 77 }))
    t.k.iniciar(); await t.r.avancar(30_000)
    expect(t.socks[0].d).toMatchObject({ token: 'T', channelId: 11, livestreamId: 77 })
    expect(t.ultimoEstado()).toMatchObject({ contaId: 'k1', estado: 'farmando', canais: [
      { slug: 'a', aoVivo: false, assistindo: false }, { slug: 'b', aoVivo: true, assistindo: true, saldo: 100 }, { slug: 'c', aoVivo: false, assistindo: false }] })
    t.k.parar()
  })
  it('rebalanceia a cada ~120 s: para quem saiu do ar e entra o próximo', async () => {
    const vivo: Record<string, number | null> = { a: 1, b: 2, c: 3 }
    const t = montar(apiBase(vivo))
    t.k.iniciar(); await t.r.avancar(30_000)
    expect(t.ativos()).toEqual(['a', 'b'])
    vivo.a = null
    await t.r.avancar(150_000)
    expect(t.ativos()).toEqual(['b', 'c'])
    t.k.parar()
  })
  it('evento pontos com a diferença quando o saldo sobe (120–180 s)', async () => {
    let saldo = 100
    const t = montar(apiBase({ a: 1 }, { saldo: async () => saldo }))
    t.k.iniciar(); await t.r.avancar(30_000)
    saldo = 110
    await t.r.avancar(180_000)
    expect(t.eventos()).toContainEqual(expect.objectContaining({ tipo: 'pontos', valor: 10, contaId: 'k1', canal: 'a' }))
    expect(t.k.saldo('a')).toBe(110)
    t.k.parar()
  })
  it('aoDesistir do socket: canal volta a ser iniciado no próximo ciclo', async () => {
    const t = montar(apiBase({ a: 1 }))
    t.k.iniciar(); await t.r.avancar(30_000)
    t.socks[0].d.aoDesistir()
    expect(t.ultimoEstado().canais[0]).toMatchObject({ slug: 'a', assistindo: false })
    await t.r.avancar(150_000)
    expect(t.socks).toHaveLength(2); expect(t.ativos()).toEqual(['a'])
    t.k.parar()
  })
  it('ErroAuth → estado relogar + evento uma vez; volta sozinho quando o token funciona', async () => {
    const { ErroAuth } = await import('../../src/farm/kick/kick-api')
    let auth = false
    const t = montar(apiBase({ a: 1 }, { wsToken: async () => { if (!auth) throw new ErroAuth(); return 'T' } }))
    t.k.iniciar(); await t.r.avancar(30_000)
    expect(t.ultimoEstado()).toMatchObject({ estado: 'relogar' })
    await t.r.avancar(150_000)
    expect(t.eventos().filter((e) => e.tipo === 'relogar')).toHaveLength(1)
    auth = true
    await t.r.avancar(150_000)
    expect(t.ultimoEstado()).toMatchObject({ estado: 'farmando' }); expect(t.ativos()).toEqual(['a'])
    t.k.parar()
  })
  it('precisa_atencao emite evento uma vez e some com a próxima resposta boa', async () => {
    const { ErroCloudflare: Cf } = await import('../../src/farm/kick/kick-api')
    let bloqueado = true
    const t = montar(apiBase({}, { livestreamId: async () => { if (bloqueado) throw new Cf(); return null } }))
    t.k.iniciar(); await t.r.avancar(400_000)
    expect(t.eventos().filter((e) => e.tipo === 'precisa_atencao')).toHaveLength(1)
    bloqueado = false
    await t.r.avancar(150_000)
    expect(t.ultimoEstado()).toMatchObject({ estado: 'sem_live' })
    t.k.parar()
  })
  it('atualizarCanais: canal removido para na hora; canal novo é checado sem esperar o ciclo', async () => {
    const t = montar(apiBase({ a: 1, d: 4 }))
    t.k.iniciar(); await t.r.avancar(30_000)
    expect(t.ativos()).toEqual(['a'])
    t.k.atualizarCanais([{ slug: 'b', ativo: true }, { slug: 'd', ativo: true }])
    expect(t.ativos()).toEqual([])
    await t.r.avancar(0) // deixa o laço acordado registrar o próximo timer no relógio falso
    await t.r.avancar(30_000)
    expect(t.ativos()).toEqual(['d'])
    t.k.parar()
  })
  it('máximo de 2 canais e canal desativado não entra', async () => {
    const c = { ...conta, canais: [{ slug: 'a', ativo: false }, { slug: 'b', ativo: true }, { slug: 'c', ativo: true }, { slug: 'd', ativo: true }] }
    const t = montar(apiBase({ a: 1, b: 1, c: 1, d: 1 }), c)
    t.k.iniciar(); await t.r.avancar(60_000)
    expect(t.ativos()).toEqual(['b', 'c'])
    t.k.parar()
  })
  it('parar() para sockets e timers: nenhuma chamada depois', async () => {
    let chamadas = 0
    const t = montar(apiBase({ a: 1 }, { livestreamId: async () => { chamadas++; return 1 }, saldo: async () => { chamadas++; return 1 } }))
    t.k.iniciar(); await t.r.avancar(30_000)
    t.k.parar()
    const n = chamadas
    expect(t.ativos()).toEqual([])
    await t.r.avancar(1_000_000)
    expect(chamadas).toBe(n)
  })
  it('recompensas: lista fresca da API e cache por canal', async () => {
    const lista = [{ id: 'r', titulo: 'x', custo: 1, ativa: true, pausada: false, emEstoque: true, pedeTexto: false }]
    const t = montar(apiBase({}, { recompensas: async () => lista }))
    expect(await t.k.listarRecompensas('A')).toEqual(lista)
    expect(t.k.recompensas('a')).toEqual(lista)
    t.k.parar()
  })
})
