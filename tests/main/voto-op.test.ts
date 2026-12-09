import { describe, expect, it } from 'vitest'
import { chaveVotoOp, infoVotoOpDe, liberadoOp, siteDaChave, urlVotoOp, URL_TOPIDLE_OP } from '../../src/main/modulos/voto-op'

const sit = (o: Record<string, unknown> = {}) => ({ ligado: true, proximo: 0, ...o })

describe('voto do One Piece Idle: o que o jogo manda (OP_VOTO / VOTO_INFO)', () => {
  it('aceita id, nick e as duas situações, só com os campos que interessam', () => {
    expect(infoVotoOpDe({ action: 'OP_VOTO', id: 'luffy', nick: 'Luffy', topidle: { ligado: true, proximo: 5, url: 'https://topidle.com/x', votos: 3 }, idlehub: { ligado: false } }))
      .toEqual({ id: 'luffy', nick: 'Luffy', topidle: { ligado: true, proximo: 5, url: 'https://topidle.com/x' }, idlehub: { ligado: false, proximo: 0 } })
  })
  it('sem id ou com id estranho não vale (o id vai no playerIdentifier do TopIdle)', () => {
    expect(infoVotoOpDe({ nick: 'a' })).toBeNull()
    expect(infoVotoOpDe({ id: '', nick: 'a' })).toBeNull()
    expect(infoVotoOpDe({ id: 'a'.repeat(81), nick: 'a' })).toBeNull()
    expect(infoVotoOpDe({ id: 'a\nb', nick: 'a' })).toBeNull()
    expect(infoVotoOpDe(null)).toBeNull()
  })
  it('nick ausente vira o id; situação que não é objeto some', () => {
    expect(infoVotoOpDe({ id: 'zoro', topidle: 'x', idlehub: null })).toEqual({ id: 'zoro', nick: 'zoro' })
  })
})

describe('voto do One Piece Idle: liberado', () => {
  it('ligado e sem horário, ou com o horário já passado', () => {
    expect(liberadoOp(sit(), 100)).toBe(true)
    expect(liberadoOp(sit({ proximo: 100 }), 100)).toBe(true)
    expect(liberadoOp(sit({ proximo: 101 }), 100)).toBe(false)
    expect(liberadoOp(sit({ ligado: false }), 100)).toBe(false)
    expect(liberadoOp(undefined, 100)).toBe(false)
  })
})

describe('voto do One Piece Idle: endereço da página de voto', () => {
  const info = (o: Record<string, unknown> = {}) => ({ id: 'luffy', nick: 'Monkey D', ...o })

  it('TopIdle sem link do servidor: o padrão do jogo com o id da conta no playerIdentifier', () => {
    expect(urlVotoOp('topidle', info({ topidle: sit() }))).toBe(`${URL_TOPIDLE_OP}&playerIdentifier=luffy`)
  })
  it('TopIdle com o link do servidor: mantém o link e acrescenta votar e playerIdentifier se faltarem', () => {
    expect(urlVotoOp('topidle', info({ topidle: sit({ url: 'https://topidle.com/jogo/one-idle-piece-5c4f74' }) })))
      .toBe('https://topidle.com/jogo/one-idle-piece-5c4f74?votar=1&playerIdentifier=luffy')
    expect(urlVotoOp('topidle', info({ topidle: sit({ url: 'https://topidle.com/jogo/x?votar=1&playerIdentifier=outro' }) })))
      .toBe('https://topidle.com/jogo/x?votar=1&playerIdentifier=outro')
  })
  it('TopIdle com link de outro site ou sem https: usa o padrão', () => {
    expect(urlVotoOp('topidle', info({ topidle: sit({ url: 'https://evil.com/jogo/x' }) }))).toBe(`${URL_TOPIDLE_OP}&playerIdentifier=luffy`)
    expect(urlVotoOp('topidle', info({ topidle: sit({ url: 'http://topidle.com/jogo/x' }) }))).toBe(`${URL_TOPIDLE_OP}&playerIdentifier=luffy`)
  })
  it('IdleHub só com o link do servidor (sem ele o próprio jogo não abre nada), com votar, jogador e #votar', () => {
    expect(urlVotoOp('idlehub', info({ idlehub: sit() }))).toBeNull()
    expect(urlVotoOp('idlehub', info({ idlehub: sit({ url: 'https://evil.com/x' }) }))).toBeNull()
    expect(urlVotoOp('idlehub', info({ idlehub: sit({ url: 'https://idlehub.io/jogo/one-idle-piece' }) })))
      .toBe('https://idlehub.io/jogo/one-idle-piece?votar=1&jogador=Monkey%20D#votar')
  })
})

describe('voto do One Piece Idle: chave por site', () => {
  it('a chave junta a conta e o site e volta para os dois', () => {
    const c = chaveVotoOp('p1', 'topidle')
    expect(c).not.toBe('p1')
    expect(siteDaChave(c)).toEqual({ perfilId: 'p1', site: 'topidle' })
    expect(siteDaChave(chaveVotoOp('p1', 'idlehub'))).toEqual({ perfilId: 'p1', site: 'idlehub' })
    // a chave do voto do PokeIdle é o próprio id da conta
    expect(siteDaChave('p1')).toEqual({ perfilId: 'p1', site: 'pokeidle' })
  })
})
