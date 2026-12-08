import { describe, it, expect } from 'vitest'
import { TwitchWatcher, type CanalTwitch } from '../../src/farm/twitch/watcher'
import { RelogioFalso } from '../../src/shared/relogio'

function canal(login: string, o: Partial<CanalTwitch> = {}): CanalTwitch {
  return { login, channelId: login + '-id', ativo: true, aoVivo: true, onlineDesde: 0, broadcastId: 'b', spadeUrl: 'https://spade/' + login, ultimaAtualizacao: 0, streakPendente: false, minutosAssistidos: 0, offlineDesde: 0, ...o }
}

function montar(canais: CanalTwitch[], r: RelogioFalso) {
  const posts: string[] = []
  const http = { request: async (q: any) => {
    if (q.url.startsWith('https://usher')) return { status: 200, headers: {}, text: '#EXTM3U\n#x\nhttps://lista/baixa.m3u8' }
    if (q.url === 'https://lista/baixa.m3u8') return { status: 200, headers: {}, text: '#EXTM3U\nhttps://seg/1.ts\n#fim' }
    if (q.method === 'HEAD') return { status: 200, headers: {}, text: '' }
    if (q.url.startsWith('https://spade/')) { posts.push(q.url.slice(14)); return { status: 204, headers: {}, text: '' } }
    throw new Error('inesperado ' + q.url)
  } }
  const gql = { op: async () => ({ data: { streamPlaybackAccessToken: { signature: 'S', value: '{"a":1}' } } }) }
  return { w: new TwitchWatcher({ gql: gql as any, http: http as any, relogio: r, userId: 'u', canais: () => canais }), posts }
}

async function rodar(w: TwitchWatcher, r: RelogioFalso) {
  let fim = false
  const p = w.ciclo().finally(() => { fim = true })
  for (let i = 0; i < 40 && !fim; i++) await r.avancar(1000)
  return p
}

describe('TwitchWatcher', () => {
  it('assiste no máximo 2 e manda o minute-watched com 204', async () => {
    const r = new RelogioFalso(); const cs = [canal('a'), canal('b'), canal('c')]
    const { w, posts } = montar(cs, r)
    const p = rodar(w, r)
    expect(await p).toEqual(['a', 'b']); expect(posts).toEqual(['a', 'b'])
    expect(cs[0].minutosAssistidos).toBe(0) // primeiro envio soma 0 (update_minute_watched)
  })
  it('ignora quem entrou ao vivo há menos de 30 s', async () => {
    const r = new RelogioFalso(); const cs = [canal('a', { onlineDesde: r.agora() - 10000 }), canal('b')]
    const { w } = montar(cs, r); const p = rodar(w, r)
    expect(await p).toEqual(['b'])
  })
  it('streak pendente passa na frente', async () => {
    const r = new RelogioFalso(); const cs = [canal('a'), canal('b'), canal('c', { streakPendente: true })]
    const { w } = montar(cs, r); const p = rodar(w, r)
    expect(await p).toEqual(['c', 'a'])
  })

  // ---- fix review: paridade com o TCPMv2 ----
  function ambiente(r: RelogioFalso, canais: CanalTwitch[], o: { gql?: (op: string) => any; hls?: number; post?: number; spade?: () => Promise<any> } = {}) {
    const posts: string[] = []
    const http = { request: async (q: any) => {
      if (q.url.startsWith('https://www.twitch.tv/')) { if (o.spade) return o.spade(); return { status: 200, headers: {}, text: '<script src="https://assets.twitch.tv/config/settings.abc.js"></script>' } }
      if (q.url.startsWith('https://assets.twitch.tv/')) return { status: 200, headers: {}, text: '{"spade_url":"https://spade/novo"}' }
      if (q.url.startsWith('https://usher')) return { status: o.hls ?? 200, headers: {}, text: '#EXTM3U\n#x\nhttps://lista/baixa.m3u8' }
      if (q.url === 'https://lista/baixa.m3u8') return { status: 200, headers: {}, text: '#EXTM3U\nhttps://seg/1.ts\n#fim' }
      if (q.method === 'HEAD') return { status: 200, headers: {}, text: '' }
      if (q.url.startsWith('https://spade/')) { posts.push(q.url); return { status: o.post ?? 204, headers: {}, text: '' } }
      throw new Error('inesperado ' + q.url)
    } }
    const tok = { data: { streamPlaybackAccessToken: { signature: 'S', value: '{"a":1}' } } }
    const gql = { op: async (op: string) => o.gql ? o.gql(op) : tok }
    const w = new TwitchWatcher({ gql: gql as any, http: http as any, relogio: r, userId: 'u', canais: () => canais })
    return { w, posts }
  }
  const tokOk = { data: { streamPlaybackAccessToken: { signature: 'S', value: 'v' } } }
  const vivo = { data: { user: { stream: { id: 99 } } } }
  const offline = { data: { user: { stream: null } } }
  const spadePagina = { status: 200, headers: {}, text: '<script src="https://assets.twitch.tv/config/settings.abc.js"></script>' }

  it('transição online->offline marca offlineDesde só uma vez', async () => {
    const r = new RelogioFalso(); const c = canal('a', { ultimaAtualizacao: r.agora() - 130_000 })
    const { w } = ambiente(r, [c], { gql: () => offline })
    await w.atualizarStream(c)
    expect(c.aoVivo).toBe(false); expect(c.offlineDesde).toBe(r.agora())
    const t0 = c.offlineDesde; await r.avancar(70_000)
    await w.atualizarStream(c); expect(c.offlineDesde).toBe(t0)
  })
  it('offline->online: spade primeiro, depois liga e zera contadores', async () => {
    const r = new RelogioFalso(); const c = canal('a', { aoVivo: false, spadeUrl: undefined, broadcastId: undefined, minutosAssistidos: 5, ultimoMinutoTs: 1 })
    const { w } = ambiente(r, [c], { gql: () => vivo })
    await w.atualizarStream(c)
    expect(c).toMatchObject({ aoVivo: true, spadeUrl: 'https://spade/novo', broadcastId: '99', streakPendente: true, minutosAssistidos: 0, onlineDesde: r.agora(), ultimoMinutoTs: 0 })
  })
  it('falha ao buscar spade não deixa o canal meio online', async () => {
    const r = new RelogioFalso(); const c = canal('a', { aoVivo: false, spadeUrl: undefined, broadcastId: undefined })
    let falha = true
    const { w } = ambiente(r, [c], { gql: () => vivo, spade: async () => { if (falha) throw new Error('rede'); return spadePagina } })
    await expect(w.atualizarStream(c)).rejects.toThrow()
    expect(c.aoVivo).toBe(false)
    falha = false; await w.atualizarStream(c)
    expect(c.aoVivo).toBe(true); expect(c.spadeUrl).toBe('https://spade/novo')
  })
  it('canal ao vivo sem spadeUrl busca de novo', async () => {
    const r = new RelogioFalso(); const c = canal('a', { spadeUrl: undefined, ultimaAtualizacao: r.agora() - 130_000 })
    const { w } = ambiente(r, [c], { gql: () => vivo })
    await w.atualizarStream(c); expect(c.spadeUrl).toBe('https://spade/novo')
  })
  it('resposta GQL vazia/sem data não muda nada', async () => {
    const r = new RelogioFalso(); const c = canal('a', { ultimaAtualizacao: r.agora() - 130_000 })
    const antes = { ...c }
    const { w } = ambiente(r, [c], { gql: () => ({}) })
    await expect(w.atualizarStream(c)).rejects.toThrow()
    expect(c).toEqual(antes)
  })
  it('porta dos 120 s: não consulta antes, consulta depois', async () => {
    const r = new RelogioFalso(); const c = canal('a', { ultimaAtualizacao: r.agora() - 100_000 })
    let n = 0; const { w } = ambiente(r, [c], { gql: () => { n++; return vivo } })
    await w.atualizarStream(c); expect(n).toBe(0)
    await r.avancar(20_000); await w.atualizarStream(c); expect(n).toBe(1)
  })
  it('cooldown de 60 s depois de ficar offline', async () => {
    const r = new RelogioFalso(); const c = canal('a', { aoVivo: false, offlineDesde: r.agora() })
    let n = 0; const { w } = ambiente(r, [c], { gql: () => { n++; return vivo } })
    await r.avancar(59_000); await w.atualizarStream(c); expect(n).toBe(0); expect(c.aoVivo).toBe(false)
    await r.avancar(1_000); await w.atualizarStream(c); expect(n).toBe(1); expect(c.aoVivo).toBe(true)
  })
  it('refresh forçado após 10 min; se falhar, estado intacto', async () => {
    const r = new RelogioFalso(); const c = canal('a', { ultimaAtualizacao: r.agora() - 11 * 60_000 })
    const ant = c.ultimaAtualizacao
    let ok = false
    const { w } = ambiente(r, [c], { gql: (op) => op === 'PlaybackAccessToken' ? tokOk : (ok ? vivo : {}) })
    await rodar(w, r)
    expect(c.ultimaAtualizacao).toBe(ant); expect(c.aoVivo).toBe(true)
    ok = true; const t = r.agora(); await rodar(w, r)
    expect(c.ultimaAtualizacao).toBeGreaterThanOrEqual(t)
  })
  it('minutos somam o tempo real entre envios (round 5)', async () => {
    const r = new RelogioFalso(); const c = canal('a'); const { w } = ambiente(r, [c])
    expect(await w.enviarMinuto(c)).toBe(true); expect(c.minutosAssistidos).toBe(0)
    await r.avancar(20_000); await w.enviarMinuto(c); expect(c.minutosAssistidos).toBe(0.33333)
  })
  it('HLS não-200 e POST não-204 não contam', async () => {
    const r = new RelogioFalso(); const c = canal('a'); c.ultimoMinutoTs = r.agora()
    await r.avancar(60_000)
    expect(await ambiente(r, [c], { hls: 403 }).w.enviarMinuto(c)).toBe(false)
    expect(await ambiente(r, [c], { post: 500 }).w.enviarMinuto(c)).toBe(false)
    expect(c.minutosAssistidos).toBe(0)
  })
  it('streak: precisa de >30 min offline (inteiros) e <7 min assistidos', async () => {
    const r = new RelogioFalso(); const t = r.agora()
    const mk = (o: Partial<CanalTwitch>) => canal('s', { streakPendente: true, ...o })
    const resultado = async (c: CanalTwitch) => {
      const cs = [canal('x'), canal('y'), c]; const { w } = ambiente(r, cs)
      return rodar(w, r)
    }
    expect(await resultado(mk({ offlineDesde: t - 30.9 * 60_000 }))).not.toContain('s')
    expect(await resultado(mk({ offlineDesde: r.agora() - 31 * 60_000 }))).toContain('s')
    expect(await resultado(mk({ minutosAssistidos: 7 }))).not.toContain('s')
    expect(await resultado(mk({ minutosAssistidos: 6.9 }))).toContain('s')
  })
  it('marcarStreakRecebido desliga o streakPendente', () => {
    const c = canal('a', { streakPendente: true }); const { w } = ambiente(new RelogioFalso(), [c])
    w.marcarStreakRecebido('a'); expect(c.streakPendente).toBe(false)
  })
  it('ritmo: 20 s/n por canal; passo que falha não dorme', async () => {
    const r = new RelogioFalso(); const cs = [canal('a', { spadeUrl: undefined }), canal('b')]
    const { w, posts } = ambiente(r, cs)
    const p = w.ciclo(); await r.avancar(0)
    expect(posts).toEqual(['https://spade/b']) // a falhou sem dormir; b já enviou
    let fim = false; void p.then(() => { fim = true })
    await r.avancar(9_999); expect(fim).toBe(false)
    await r.avancar(1); await p
  })
  it('parar() encerra o laço', async () => {
    const r = new RelogioFalso(); const c = canal('a'); const { w, posts } = ambiente(r, [c])
    w.iniciar(); await r.avancar(0); const n = posts.length
    w.parar(); await r.avancar(60_000)
    expect(posts.length).toBe(n)
  })
  it('iniciar(): ciclo que falha rápido não vira laço quente (mínimo de 1 s entre ciclos)', async () => {
    const r = new RelogioFalso(); const c = canal('a')
    let n = 0
    const http = { request: async () => { await new Promise((ok) => setImmediate(ok)); return { status: 403, headers: {}, text: '' } } }
    const gql = { op: async () => { n++; return { data: { streamPlaybackAccessToken: { signature: 'S', value: 'v' } } } } }
    const w = new TwitchWatcher({ gql: gql as any, http: http as any, relogio: r, userId: 'u', canais: () => [c] })
    const girar = async () => { for (let i = 0; i < 50; i++) await new Promise((ok) => setImmediate(ok)) }
    w.iniciar()
    await girar() // sem o relógio andar, só pode ter rodado 1 ciclo
    expect(n).toBe(1)
    await r.avancar(1000); await girar()
    expect(n).toBe(2)
    w.parar()
  })
  it('iniciar(): aoCiclo recebe os assistidos de cada ciclo', async () => {
    const r = new RelogioFalso(); const c = canal('a'); const vistos: string[][] = []
    const http = { request: async (q: any) => {
      if (q.url.startsWith('https://usher')) return { status: 200, headers: {}, text: '#EXTM3U\n#x\nhttps://lista/baixa.m3u8' }
      if (q.url === 'https://lista/baixa.m3u8') return { status: 200, headers: {}, text: '#EXTM3U\nhttps://seg/1.ts\n#fim' }
      if (q.method === 'HEAD') return { status: 200, headers: {}, text: '' }
      return { status: 204, headers: {}, text: '' }
    } }
    const gql = { op: async () => ({ data: { streamPlaybackAccessToken: { signature: 'S', value: 'v' } } }) }
    const w = new TwitchWatcher({ gql: gql as any, http: http as any, relogio: r, userId: 'u', canais: () => [c], aoCiclo: (a) => vistos.push(a) })
    w.iniciar(); for (let i = 0; i < 45; i++) await r.avancar(1000)
    w.parar()
    expect(vistos.length).toBeGreaterThanOrEqual(2); expect(vistos[0]).toEqual(['a'])
  })
  it('marcarOffline só vale na transição online→offline', () => {
    const r = new RelogioFalso(); const { w } = montar([], r)
    const on = canal('a'); w.marcarOffline(on)
    expect(on.aoVivo).toBe(false); expect(on.offlineDesde).toBe(r.agora())
    const off = canal('b', { aoVivo: false, offlineDesde: 5 }); w.marcarOffline(off)
    expect(off.offlineDesde).toBe(5)
  })
})
