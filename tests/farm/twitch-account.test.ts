// tests/farm/twitch-account.test.ts
import { describe, it, expect, vi, afterEach } from 'vitest'
import { ContaTwitch, mapearRecompensa } from '../../src/farm/twitch/twitch-account'
import { ErroAuth } from '../../src/farm/twitch/gql'
import { RelogioFalso } from '../../src/shared/relogio'
import { TwitchWatcher } from '../../src/farm/twitch/watcher'

const conta = { id: 'c1', plataforma: 'twitch' as const, usuario: 'eu', canais: [{ slug: 'pokeidle', ativo: true }], regras: [], podeTrocar: true, twitch: { token: 'T', deviceId: 'D', userId: 'U' } }

function gqlFalso(extra: Record<string, any> = {}) {
  const chamadas: any[] = []
  return { chamadas, op: vi.fn(async (nome: string, v: any) => {
    chamadas.push([nome, v])
    if (nome in extra) return typeof extra[nome] === 'function' ? extra[nome](v) : extra[nome]
    if (nome === 'GetIDFromLogin') return { data: { user: { id: '777' } } }
    if (nome === 'ChannelPointsContext') return { data: { community: { channel: { self: { communityPoints: { balance: 1200, availableClaim: { id: 'CL' }, activeMultipliers: [] } }, communityPointsSettings: { customRewards: [{ id: 'R1', title: 'Pokébola', cost: 1000, isEnabled: true, isPaused: false, isInStock: true, isUserInputRequired: false }], goals: [] } } } } }
    return { data: {} }
  }) }
}
function pubsubFalso() { const topicos: string[] = []; let cb: any; return { topicos, inscrever: (t: string) => topicos.push(t), iniciar() {}, parar() {}, set aoMensagem(f: any) { cb = f }, disparar: (m: any) => cb(m) } }

describe('ContaTwitch', () => {
  it('inicia: saldo, claim, recompensas e tópicos', async () => {
    const gql = gqlFalso(); const ps = pubsubFalso(); const msgs: any[] = []
    const c = new ContaTwitch({ conta, http: {} as any, relogio: new RelogioFalso(), emitir: (m) => msgs.push(m), gql: gql as any, pubsub: ps as any })
    await c.iniciar()
    expect(c.saldo('pokeidle')).toBe(1200)
    expect(gql.chamadas).toContainEqual(['ClaimCommunityPoints', { input: { channelID: '777', claimID: 'CL' } }])
    expect(c.recompensas('pokeidle')[0]).toMatchObject({ id: 'R1', custo: 1000, pedeTexto: false })
    expect(ps.topicos).toEqual(expect.arrayContaining(['community-points-user-v1.U', 'video-playback-by-id.777', 'raid.777']))
    c.parar()
  })
  it('ErroAuth vira estado relogar', async () => {
    const gql = gqlFalso({ GetIDFromLogin: () => { throw new ErroAuth() } }); const msgs: any[] = []
    const c = new ContaTwitch({ conta, http: {} as any, relogio: new RelogioFalso(), emitir: (m) => msgs.push(m), gql: gql as any, pubsub: pubsubFalso() as any })
    await c.iniciar()
    expect(msgs).toContainEqual(expect.objectContaining({ t: 'estado', contaId: 'c1', estado: 'relogar' }))
  })
  it('mapearRecompensa com limites e cooldown', () => {
    const r = mapearRecompensa({ id: 'x', title: 't', cost: 5, isEnabled: true, isPaused: false, isInStock: true, cooldownExpiresAt: '2026-12-08T12:00:00Z', maxPerStreamSetting: { isEnabled: true, maxPerStream: 10 }, maxPerUserPerStreamSetting: { isEnabled: false, maxPerUserPerStream: 0 }, isUserInputRequired: true }, 0)
    expect(r).toMatchObject({ cooldownAte: Date.parse('2026-12-08T12:00:00Z'), maxPorStream: 10, maxPorUsuarioPorStream: undefined, pedeTexto: true })
  })
  it('mapearRecompensa guarda a descrição (prompt), que a troca precisa repetir', () => {
    expect(mapearRecompensa({ id: 'x', title: 't', cost: 5, prompt: 'Ganhe XP' }, 0).prompt).toBe('Ganhe XP')
    expect(mapearRecompensa({ id: 'x', title: 't', cost: 5 }, 0).prompt).toBeNull()
  })
})

// ---- comportamento do TCPMv2 (WebSocketsPool.on_message, run loop) ----
const semPausa = async () => {}
const msg = (topico: string, tipo: string, canalId: string, dados: any, bruta?: any) => ({ topico, alvo: canalId, tipo, dados, canalId, timestamp: String(Math.random()), bruta: bruta ?? { type: tipo, data: dados } })
const ganho = (canalId: string, total: number, reason: string, saldo: number) => msg('community-points-user-v1', 'points-earned', canalId, { balance: { balance: saldo, channel_id: canalId }, point_gain: { total_points: total, reason_code: reason } })

function montar(o: { conta?: any; gql?: Record<string, any>; relogio?: RelogioFalso; aoSaldo?: any } = {}) {
  const gql = gqlFalso(o.gql); const ps = pubsubFalso() as any; const msgs: any[] = []
  const relogio = o.relogio ?? new RelogioFalso()
  const c = new ContaTwitch({ conta: o.conta ?? conta, http: {} as any, relogio, emitir: (m) => msgs.push(m), gql: gql as any, pubsub: ps, aoSaldo: o.aoSaldo, pausa: semPausa })
  const eventos = () => msgs.filter((m) => m.t === 'evento').map((m) => m.evento)
  return { c, gql, ps, msgs, eventos, relogio }
}

describe('ContaTwitch (paridade TCPMv2)', () => {
  afterEach(() => { vi.restoreAllMocks() })
  // O watcher real tenta buscar o spade com http {} e falha; aqui o canal começa offline e o laço não roda.
  const semWatcher = () => { vi.spyOn(TwitchWatcher.prototype, 'iniciar').mockImplementation(() => {}); vi.spyOn(TwitchWatcher.prototype, 'atualizarStream').mockResolvedValue() }

  it('conta sem credenciais da Twitch fica parada e não chama nada', async () => {
    const { c, gql, msgs } = montar({ conta: { ...conta, twitch: undefined } })
    await c.iniciar()
    expect(gql.chamadas).toEqual([])
    expect(msgs).toContainEqual(expect.objectContaining({ t: 'estado', contaId: 'c1', estado: 'parado' }))
  })
  it('ordem do TCPMv2: IDs de todos, depois contexto + online, depois tópicos', async () => {
    semWatcher()
    const ordem: string[] = []
    vi.spyOn(TwitchWatcher.prototype, 'atualizarStream').mockImplementation(async (c) => { ordem.push('online:' + c.login) })
    const { c, gql, ps } = montar({ conta: { ...conta, canais: [{ slug: 'a', ativo: true }, { slug: 'b', ativo: true }] }, gql: { GetIDFromLogin: (v: any) => ({ data: { user: { id: v.login + '-id' } } }) } })
    const insc = ps.inscrever; ps.inscrever = (t: string) => { ordem.push('topico'); insc(t) }
    gql.op.mockImplementation(async (nome: string, v: any) => { ordem.push(nome + ':' + (v.login ?? v.channelLogin ?? '')); return nome === 'GetIDFromLogin' ? { data: { user: { id: v.login + '-id' } } } : { data: {} } })
    await c.iniciar()
    expect(ordem).toEqual(['GetIDFromLogin:a', 'GetIDFromLogin:b', 'ChannelPointsContext:a', 'online:a', 'ChannelPointsContext:b', 'online:b', 'topico', 'topico', 'topico', 'topico', 'topico'])
    expect(ps.topicos).toEqual(['community-points-user-v1.U', 'video-playback-by-id.a-id', 'raid.a-id', 'video-playback-by-id.b-id', 'raid.b-id'])
    c.parar()
  })
  it('canal inexistente é pulado e os outros seguem', async () => {
    semWatcher()
    const { c, ps } = montar({ conta: { ...conta, canais: [{ slug: 'some', ativo: true }, { slug: 'pokeidle', ativo: true }] }, gql: { GetIDFromLogin: (v: any) => v.login === 'some' ? { data: { user: null } } : { data: { user: { id: '777' } } } } })
    await c.iniciar()
    expect(c.channelId('some')).toBeUndefined(); expect(c.channelId('pokeidle')).toBe('777')
    expect(ps.topicos).not.toContain('raid.undefined')
    c.parar()
  })
  it('points-earned: saldo, evento pontos e aoSaldo', async () => {
    semWatcher()
    const saldos: any[] = []
    const { c, ps, eventos } = montar({ aoSaldo: (canal: string, s: number) => saldos.push([canal, s]) })
    await c.iniciar()
    ps.disparar(ganho('777', 10, 'WATCH', 1210))
    expect(c.saldo('pokeidle')).toBe(1210)
    expect(saldos).toContainEqual(['pokeidle', 1210])
    expect(eventos()).toContainEqual(expect.objectContaining({ tipo: 'pontos', texto: '+10 · WATCH', valor: 10, canal: 'pokeidle', contaId: 'c1' }))
    c.parar()
  })
  it('CLAIM vira um único evento bonus', async () => {
    semWatcher()
    const { c, ps, eventos } = montar(); await c.iniciar()
    ps.disparar(ganho('777', 50, 'CLAIM', 1250))
    const ev = eventos().filter((e) => e.tipo === 'pontos' || e.tipo === 'bonus')
    expect(ev).toEqual([expect.objectContaining({ tipo: 'bonus', valor: 50, canal: 'pokeidle' })])
    c.parar()
  })
  it('WATCH_STREAK desliga o streak pendente no watcher', async () => {
    semWatcher()
    const spy = vi.spyOn(TwitchWatcher.prototype, 'marcarStreakRecebido')
    const { c, ps } = montar(); await c.iniciar()
    ps.disparar(ganho('777', 450, 'WATCH_STREAK', 1650))
    expect(spy).toHaveBeenCalledWith('pokeidle')
    c.parar()
  })
  it('points-spent atualiza saldo sem evento; claim-available resgata', async () => {
    semWatcher()
    const { c, ps, gql, eventos } = montar(); await c.iniciar()
    ps.disparar(msg('community-points-user-v1', 'points-spent', '777', { balance: { balance: 200, channel_id: '777' } }))
    expect(c.saldo('pokeidle')).toBe(200)
    expect(eventos().filter((e) => e.tipo === 'pontos')).toEqual([])
    ps.disparar(msg('community-points-user-v1', 'claim-available', '777', { claim: { id: 'NOVO', channel_id: '777' } }))
    await new Promise((r) => setImmediate(r))
    expect(gql.chamadas).toContainEqual(['ClaimCommunityPoints', { input: { channelID: '777', claimID: 'NOVO' } }])
    c.parar()
  })
  it('mensagem de canal que não é da conta é ignorada', async () => {
    semWatcher()
    const { c, ps, eventos } = montar(); await c.iniciar()
    ps.disparar(ganho('999', 10, 'WATCH', 5))
    expect(eventos().filter((e) => e.tipo === 'pontos')).toEqual([])
    c.parar()
  })
  it('raid_update_v2: JoinRaid uma vez por raid (igual ao Raid.__eq__)', async () => {
    semWatcher()
    const { c, ps, gql, eventos } = montar(); await c.iniciar()
    const raid = (id: string) => msg('raid', 'raid_update_v2', '777', null, { type: 'raid_update_v2', raid: { id, target_login: 'alvo' } })
    ps.disparar(raid('R1')); ps.disparar(raid('R1')); await new Promise((r) => setImmediate(r))
    ps.disparar(raid('R2')); await new Promise((r) => setImmediate(r))
    expect(gql.chamadas.filter(([n]) => n === 'JoinRaid')).toEqual([['JoinRaid', { input: { raidID: 'R1' } }], ['JoinRaid', { input: { raidID: 'R2' } }]])
    expect(eventos().filter((e) => e.tipo === 'raid')).toHaveLength(2)
    c.parar()
  })
  it('stream-up segura o viewcount por 120 s; stream-down deixa offline', async () => {
    semWatcher()
    const r = new RelogioFalso()
    const upd = vi.spyOn(TwitchWatcher.prototype, 'atualizarStream').mockImplementation(async (cn) => { cn.aoVivo = true })
    const { c, ps } = montar({ relogio: r }); await c.iniciar()
    upd.mockClear()
    ps.disparar(msg('video-playback-by-id', 'stream-up', '777', null))
    ps.disparar(msg('video-playback-by-id', 'viewcount', '777', null))
    expect(upd).not.toHaveBeenCalled()
    await r.avancar(121_000)
    ps.disparar(msg('video-playback-by-id', 'viewcount', '777', null))
    expect(upd).toHaveBeenCalledTimes(1)
    ps.disparar(msg('video-playback-by-id', 'stream-down', '777', null))
    expect(c.estadoCanais()).toEqual([expect.objectContaining({ slug: 'pokeidle', aoVivo: false })])
    c.parar()
  })
  it('viewcount sem stream-up (nunca) já checa o canal', async () => {
    semWatcher()
    const upd = vi.spyOn(TwitchWatcher.prototype, 'atualizarStream').mockResolvedValue()
    const { c, ps } = montar(); await c.iniciar(); upd.mockClear()
    ps.disparar(msg('video-playback-by-id', 'viewcount', '777', null))
    expect(upd).toHaveBeenCalledTimes(1)
    c.parar()
  })
  it('a cada 30 min recarrega o ChannelPointsContext dos canais ao vivo', async () => {
    semWatcher()
    vi.spyOn(TwitchWatcher.prototype, 'atualizarStream').mockImplementation(async (cn) => { cn.aoVivo = true })
    const r = new RelogioFalso()
    const { c, gql } = montar({ relogio: r, conta: { ...conta, canais: [{ slug: 'pokeidle', ativo: true }] } }); await c.iniciar()
    const n = () => gql.chamadas.filter(([x]) => x === 'ChannelPointsContext').length
    expect(n()).toBe(1)
    for (let i = 0; i < 25; i++) await r.avancar(60_000)
    expect(n()).toBe(1)
    for (let i = 0; i < 10; i++) await r.avancar(60_000)
    expect(n()).toBe(2)
    c.parar()
  })
  it('estado a cada ciclo do watcher: farmando com o canal assistido', async () => {
    vi.spyOn(TwitchWatcher.prototype, 'atualizarStream').mockImplementation(async (cn) => { cn.aoVivo = true })
    vi.spyOn(TwitchWatcher.prototype, 'ciclo').mockResolvedValue(['pokeidle'])
    const r = new RelogioFalso()
    const { c, msgs } = montar({ relogio: r }); await c.iniciar()
    await r.avancar(1000)
    const est = msgs.filter((m) => m.t === 'estado').at(-1)
    expect(est).toEqual({ t: 'estado', contaId: 'c1', estado: 'farmando', canais: [{ slug: 'pokeidle', aoVivo: true, assistindo: true, saldo: 1200 }] })
    c.parar()
  })
  it('sem nenhum canal ao vivo o estado é sem_live', async () => {
    semWatcher()
    const { c, msgs } = montar(); await c.iniciar()
    expect(msgs.filter((m) => m.t === 'estado').at(-1)).toMatchObject({ estado: 'sem_live' })
    c.parar()
  })
  it('ERR_BADAUTH do PubSub vira relogar e para tudo', async () => {
    semWatcher()
    const parar = vi.spyOn(TwitchWatcher.prototype, 'parar')
    const { c, ps, msgs, eventos } = montar(); await c.iniciar()
    ps.aoErro('ERR_BADAUTH', true)
    expect(msgs).toContainEqual(expect.objectContaining({ t: 'estado', estado: 'relogar' }))
    expect(eventos()).toContainEqual(expect.objectContaining({ tipo: 'relogar', contaId: 'c1' }))
    expect(parar).toHaveBeenCalled()
    ps.disparar(ganho('777', 10, 'WATCH', 5))
    expect(c.saldo('pokeidle')).toBe(1200) // parado: ignora mensagens
  })
  it('ErroAuth vindo do watcher também vira relogar', async () => {
    vi.spyOn(TwitchWatcher.prototype, 'iniciar').mockImplementation(() => {})
    vi.spyOn(TwitchWatcher.prototype, 'atualizarStream').mockRejectedValue(new ErroAuth())
    const { c, msgs } = montar(); await c.iniciar()
    expect(msgs).toContainEqual(expect.objectContaining({ t: 'estado', estado: 'relogar' }))
  })
  it('erro comum (rede) não derruba a conta', async () => {
    semWatcher()
    const { c, msgs } = montar({ gql: { ChannelPointsContext: () => { throw new Error('rede') } } }); await c.iniciar()
    expect(msgs.filter((m) => m.t === 'estado').at(-1)).toMatchObject({ estado: 'sem_live' })
    expect(c.channelId('pokeidle')).toBe('777')
    c.parar()
  })
  it('atualizarCanais: canal novo é resolvido e inscrito; desativado sai do watcher', async () => {
    semWatcher()
    const { c, ps, gql } = montar({ gql: { GetIDFromLogin: (v: any) => ({ data: { user: { id: v.login + '-id' } } }) } }); await c.iniciar()
    c.atualizarCanais([{ slug: 'pokeidle', ativo: false }, { slug: 'Novo', ativo: true }])
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r))
    expect(c.channelId('novo')).toBe('novo-id')
    expect(ps.topicos).toEqual(expect.arrayContaining(['video-playback-by-id.novo-id', 'raid.novo-id']))
    expect(gql.chamadas).toContainEqual(['ChannelPointsContext', { channelLogin: 'novo' }])
    expect(c.estadoCanais().map((s) => s.slug)).toEqual(['novo'])
    c.parar()
  })
  it('ErroAuth que chega depois de parar() não emite relogar (conta já substituída)', async () => {
    semWatcher()
    const { c, ps, msgs } = montar(); await c.iniciar()
    c.parar()
    ps.aoErro('ERR_BADAUTH', true)
    expect(msgs.filter((m) => m.t === 'estado' && m.estado === 'relogar')).toEqual([])
  })
  it('canal religado confere a live de novo', async () => {
    semWatcher()
    const upd = vi.spyOn(TwitchWatcher.prototype, 'atualizarStream').mockResolvedValue()
    const { c } = montar(); await c.iniciar()
    c.atualizarCanais([{ slug: 'pokeidle', ativo: false }]); upd.mockClear()
    c.atualizarCanais([{ slug: 'pokeidle', ativo: true }])
    expect(upd).toHaveBeenCalledTimes(1)
    c.parar()
  })
  it('listarRecompensas recarrega o contexto do canal', async () => {
    semWatcher()
    const { c, gql } = montar({ gql: { GetIDFromLogin: (v: any) => ({ data: { user: v.login === 'desconhecido' ? null : { id: '777' } } }) } }); await c.iniciar()
    const antes = gql.chamadas.length
    const rs = await c.listarRecompensas('pokeidle')
    expect(rs[0]).toMatchObject({ id: 'R1' })
    expect(gql.chamadas.length).toBeGreaterThan(antes)
    expect(await c.listarRecompensas('desconhecido')).toEqual([])
    c.parar()
  })

  it('troca de config durante a partida não resolve os canais em dobro', async () => {
    semWatcher()
    let liberar!: () => void
    const trava = new Promise<void>((r) => { liberar = r })
    const gql = gqlFalso(); const ps = pubsubFalso() as any; const msgs: any[] = []
    let primeira = true
    const pausa = async () => { if (primeira) { primeira = false; await trava } }
    const c = new ContaTwitch({ conta, http: {} as any, relogio: new RelogioFalso(), emitir: (m) => msgs.push(m), gql: gql as any, pubsub: ps, pausa })
    const ini = c.iniciar()
    c.atualizarCanais([{ slug: 'pokeidle', ativo: true }])
    liberar(); await ini
    await new Promise((r) => setTimeout(r, 0))
    expect(gql.chamadas.filter((x: any) => x[0] === 'GetIDFromLogin')).toHaveLength(1)
    expect(gql.chamadas.filter((x: any) => x[0] === 'ChannelPointsContext')).toHaveLength(1)
    expect(ps.topicos.filter((t: string) => t === 'video-playback-by-id.777')).toHaveLength(1)
    c.parar()
  })
  it('viewcounts seguidos não sobrepõem a checagem do mesmo canal', async () => {
    let liberar!: () => void
    const trava = new Promise<void>((r) => { liberar = r })
    let n = 0
    vi.spyOn(TwitchWatcher.prototype, 'iniciar').mockImplementation(() => {})
    const spy = vi.spyOn(TwitchWatcher.prototype, 'atualizarStream').mockImplementation(async () => { n++; if (n === 2) await trava })
    const { c, ps } = montar()
    await c.iniciar()
    ps.disparar(msg('video-playback-by-id', 'viewcount', '777', null))
    ps.disparar(msg('video-playback-by-id', 'viewcount', '777', null))
    expect(spy).toHaveBeenCalledTimes(2) // 1 da partida + 1 do viewcount
    liberar(); await new Promise((r) => setTimeout(r, 0))
    ps.disparar(msg('video-playback-by-id', 'viewcount', '777', null))
    expect(spy).toHaveBeenCalledTimes(3)
    c.parar()
  })
  it('canal inexistente: evento uma vez só e sem nova consulta no reenvio da config', async () => {
    semWatcher()
    const cfg = [{ slug: 'some', ativo: true }]
    const { c, gql, eventos } = montar({ conta: { ...conta, canais: cfg }, gql: { GetIDFromLogin: { data: { user: null } } } })
    await c.iniciar()
    c.atualizarCanais([...cfg]); await new Promise((r) => setTimeout(r, 0))
    c.atualizarCanais([...cfg]); await new Promise((r) => setTimeout(r, 0))
    expect(gql.chamadas.filter((x: any) => x[0] === 'GetIDFromLogin')).toHaveLength(1)
    expect(eventos().filter((e: any) => /não existe/.test(e.texto))).toHaveLength(1)
    c.parar()
  })
  it('falha transitória do GetIDFromLogin só tenta de novo após 5 min', async () => {
    semWatcher()
    const relogio = new RelogioFalso()
    const cfg = [{ slug: 'x', ativo: true }]
    const { c, gql } = montar({ relogio, conta: { ...conta, canais: cfg }, gql: { GetIDFromLogin: () => { throw new Error('rede') } } })
    await c.iniciar()
    c.atualizarCanais([...cfg]); await new Promise((r) => setTimeout(r, 0))
    expect(gql.chamadas.filter((x: any) => x[0] === 'GetIDFromLogin')).toHaveLength(1)
    await relogio.avancar(5 * 60_000 + 1)
    c.atualizarCanais([...cfg]); await new Promise((r) => setTimeout(r, 0))
    expect(gql.chamadas.filter((x: any) => x[0] === 'GetIDFromLogin')).toHaveLength(2)
    c.parar()
  })
  it('atualizarCanais atualiza o usuário usado no texto de relogar', async () => {
    semWatcher()
    const { c, msgs } = montar()
    await c.iniciar()
    c.atualizarCanais([{ slug: 'pokeidle', ativo: true }], 'novo')
    ;(c as any).relogar()
    expect(JSON.stringify(msgs)).toContain('login de novo')
  })
})
