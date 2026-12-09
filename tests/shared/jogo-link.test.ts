import { describe, it, expect } from 'vitest'
import { jogoDeLink } from '../../src/shared/jogo-link'
import type { Game } from '../../src/shared/types'

const catalogo: Game[] = [{ id: 'pokeidle', nome: 'PokeIdle', url: 'https://pokeidle.io/app', icone: '' }]

describe('jogoDeLink ("Outros": jogo sem automação pelo link)', () => {
  it('cria um jogo com id e nome tirados do endereço', () => {
    expect(jogoDeLink('https://www.meujogo.com/play?x=1', catalogo)).toEqual({
      novo: true, jogo: { id: 'link-meujogo-com', nome: 'meujogo.com', url: 'https://www.meujogo.com/play?x=1', icone: '' }
    })
  })
  it('aceita sem "https://" e com espaços em volta', () => {
    const r = jogoDeLink('  idle.exemplo.io/jogo  ', catalogo)
    expect(r).toMatchObject({ novo: true, jogo: { id: 'link-idle-exemplo-io', url: 'https://idle.exemplo.io/jogo' } })
  })
  it('link de um jogo que já existe (sugerido ou colado antes) usa o mesmo', () => {
    expect(jogoDeLink('https://pokeidle.io/', catalogo)).toEqual({ novo: false, jogo: catalogo[0] })
    const extra: Game = { id: 'link-meujogo-com', nome: 'meujogo.com', url: 'https://meujogo.com/', icone: '' }
    expect(jogoDeLink('http://www.meujogo.com/outra', [...catalogo, extra])).toEqual({ novo: false, jogo: extra })
  })
  it('recusa o que não é endereço de site', () => {
    for (const t of ['', 'abc', 'javascript:alert(1)', 'file:///c:/x.html', 'ftp://a.com', 'https://', 'data:text/html,oi']) {
      expect(jogoDeLink(t, catalogo)).toBeNull()
    }
  })
})
