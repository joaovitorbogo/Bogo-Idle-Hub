// tests/farm/kick-ponte.test.ts
import { describe, it, expect } from 'vitest'
import { PontesKick } from '../../src/farm/kick/kick-ponte'
import { RelogioFalso } from '../../src/shared/relogio'

describe('PontesKick', () => {
  it('posta kick:requisicao com reqId incremental e resolve com a kick:resposta', async () => {
    const enviados: any[] = []
    const p = new PontesKick((m) => enviados.push(m), new RelogioFalso())
    const { ponte } = p.criar('k1')
    const a = ponte({ method: 'GET', url: 'https://kick.com/a', headers: { A: '1' } })
    const b = ponte({ method: 'POST', url: 'https://kick.com/b', headers: {}, body: '{}' })
    expect(enviados).toEqual([
      { t: 'kick:requisicao', reqId: 1, contaId: 'k1', method: 'GET', url: 'https://kick.com/a', headers: { A: '1' } },
      { t: 'kick:requisicao', reqId: 2, contaId: 'k1', method: 'POST', url: 'https://kick.com/b', headers: {}, body: '{}' }
    ])
    p.resposta({ t: 'kick:resposta', reqId: 2, ok: true, status: 200, corpo: 'B' })
    p.resposta({ t: 'kick:resposta', reqId: 1, ok: false, status: 403, corpo: '', erro: 'x' })
    expect(await b).toEqual({ ok: true, status: 200, corpo: 'B' })
    expect(await a).toEqual({ ok: false, status: 403, corpo: '', erro: 'x' })
  })
  it('timeout de 30 s', async () => {
    const r = new RelogioFalso()
    const p = new PontesKick(() => {}, r)
    const pr = p.criar('k1').ponte({ method: 'GET', url: 'u', headers: {} })
    await r.avancar(30_000)
    expect(await pr).toEqual({ ok: false, status: 0, corpo: '', erro: 'timeout' })
    p.resposta({ t: 'kick:resposta', reqId: 1, ok: true, status: 200, corpo: 'tarde' }) // ignorada
  })
  it('cancelar() resolve só as pendentes daquela ponte e cancela os timers', async () => {
    const r = new RelogioFalso()
    const p = new PontesKick(() => {}, r)
    const x = p.criar('k1'); const y = p.criar('k1')
    const px = x.ponte({ method: 'GET', url: 'u', headers: {} })
    const py = y.ponte({ method: 'GET', url: 'u', headers: {} })
    x.cancelar()
    expect(await px).toEqual({ ok: false, status: 0, corpo: '', erro: 'cancelada' })
    p.resposta({ t: 'kick:resposta', reqId: 2, ok: true, status: 200, corpo: 'ok' })
    expect(await py).toMatchObject({ status: 200 })
    expect(await x.ponte({ method: 'GET', url: 'u', headers: {} })).toMatchObject({ erro: 'cancelada' })
  })
})

describe('PontesKick — página oculta da Twitch', () => {
  it('tipo twitch:pagina manda twitch:pagina com o canal e aceita twitch:pagina:resposta', async () => {
    const enviados: any[] = []
    const p = new PontesKick((m) => enviados.push(m), new RelogioFalso())
    const { ponte } = p.criar('c1', 'twitch:pagina')
    const r = ponte({ method: 'POST', url: 'https://gql.twitch.tv/gql', headers: { A: '1' }, body: '{}', canal: 'pokeidle' })
    expect(enviados[0]).toEqual({ t: 'twitch:pagina', reqId: 1, contaId: 'c1', canal: 'pokeidle', method: 'POST', url: 'https://gql.twitch.tv/gql', headers: { A: '1' }, body: '{}' })
    p.resposta({ t: 'twitch:pagina:resposta', reqId: 1, ok: true, status: 200, corpo: 'x' })
    expect(await r).toEqual({ ok: true, status: 200, corpo: 'x' })
  })
})
