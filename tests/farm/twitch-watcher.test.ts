import { describe, it, expect } from 'vitest'
import { TwitchWatcher, type CanalTwitch } from '../../src/farm/twitch/watcher'
import { RelogioFalso } from '../../src/shared/relogio'

function canal(login: string, o: Partial<CanalTwitch> = {}): CanalTwitch {
  return { login, channelId: login + '-id', ativo: true, aoVivo: true, onlineDesde: 0, broadcastId: 'b', spadeUrl: 'https://spade/' + login, ultimaAtualizacao: Date.now() + 1e12, streakPendente: false, minutosAssistidos: 0, offlineDesde: 0, ...o }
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

describe('TwitchWatcher', () => {
  it('assiste no máximo 2 e manda o minute-watched com 204', async () => {
    const r = new RelogioFalso(); const cs = [canal('a'), canal('b'), canal('c')]
    const { w, posts } = montar(cs, r)
    const p = w.ciclo(); await r.avancar(20000)
    expect(await p).toEqual(['a', 'b']); expect(posts).toEqual(['a', 'b'])
    expect(cs[0].minutosAssistidos).toBe(1)
  })
  it('ignora quem entrou ao vivo há menos de 30 s', async () => {
    const r = new RelogioFalso(); const cs = [canal('a', { onlineDesde: r.agora() - 10000 }), canal('b')]
    const { w } = montar(cs, r); const p = w.ciclo(); await r.avancar(20000)
    expect(await p).toEqual(['b'])
  })
  it('streak pendente passa na frente', async () => {
    const r = new RelogioFalso(); const cs = [canal('a'), canal('b'), canal('c', { streakPendente: true })]
    const { w } = montar(cs, r); const p = w.ciclo(); await r.avancar(20000)
    expect(await p).toEqual(['c', 'a'])
  })
})
