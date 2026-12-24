import { describe, it, expect, vi } from 'vitest'
import { carregarCatalogo } from '../../src/main/games/catalog'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

describe('catálogo', () => {
  it('carrega os jogos do repositório', () => {
    const jogos = carregarCatalogo(resolve('games'))
    expect(jogos.map((j) => j.id).sort()).toEqual(['oneidlepiece', 'pokeidle', 'rubinidle'])
    expect(jogos.every((j) => j.url.startsWith('https://'))).toBe(true)
  })

  it('Rubinidle abre direto na página do jogo (a /jogos/ do site só a embute num iframe, onde os scripts do Hub não rodam)', () => {
    const ri = carregarCatalogo(resolve('games')).find((j) => j.id === 'rubinidle')
    expect(ri?.url).toBe('https://rubini.live/jogo/jogo.html?tela=cheia')
  })

  it('ignora JSON inválido, sem id/nome ou com url não https, avisando no console', () => {
    const dir = mkdtempSync(join(tmpdir(), 'catalogo-'))
    writeFileSync(join(dir, 'ok.json'), JSON.stringify({ id: 'ok', nome: 'Ok', url: 'https://ok.io/', icone: '' }))
    writeFileSync(join(dir, 'quebrado.json'), '{ nao é json')
    writeFileSync(join(dir, 'http.json'), JSON.stringify({ id: 'h', nome: 'H', url: 'http://h.io/' }))
    writeFileSync(join(dir, 'semnome.json'), JSON.stringify({ id: 's', url: 'https://s.io/' }))
    writeFileSync(join(dir, 'leiame.txt'), 'não é jogo')
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const jogos = carregarCatalogo(dir)
    expect(jogos.map((j) => j.id)).toEqual(['ok'])
    expect(aviso).toHaveBeenCalledTimes(3)
    aviso.mockRestore()
  })

  it('ignora heartbeat ou login com formato inválido', () => {
    const dir = mkdtempSync(join(tmpdir(), 'catalogo-'))
    const b = { nome: 'N', url: 'https://n.io/' }
    writeFileSync(join(dir, 'a.json'), JSON.stringify({ ...b, id: 'a', heartbeat: { urlPattern: 'x', maxSilencioMin: 0 } }))
    writeFileSync(join(dir, 'b.json'), JSON.stringify({ ...b, id: 'b', login: { email: 'e' } }))
    writeFileSync(join(dir, 'c.json'), JSON.stringify({ ...b, id: 'c', heartbeat: { urlPattern: '*://n.io/*', maxSilencioMin: 5 } }))
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(carregarCatalogo(dir).map((j) => j.id)).toEqual(['c'])
    expect(aviso).toHaveBeenCalledTimes(2)
    aviso.mockRestore()
  })

  it('valida a sessão de hunt (prefixo do localStorage e seletor do nick)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'catalogo-'))
    const b = { nome: 'N', url: 'https://n.io/' }
    writeFileSync(join(dir, 'a.json'), JSON.stringify({ ...b, id: 'a', sessao: { prefixo: '' } }))
    writeFileSync(join(dir, 'b.json'), JSON.stringify({ ...b, id: 'b', sessao: { prefixo: 'x:', seletorNick: 3 } }))
    writeFileSync(join(dir, 'c.json'), JSON.stringify({ ...b, id: 'c', sessao: { prefixo: 'sessao-hunt:', seletorNick: '#tr-nick' } }))
    writeFileSync(join(dir, 'd.json'), JSON.stringify({ ...b, id: 'd', sessao: { prefixo: 'x:', seletorNivel: '' } }))
    writeFileSync(join(dir, 'e.json'), JSON.stringify({ ...b, id: 'e', sessao: { prefixo: 'x:', seletorNivel: '#tr-level' } }))
    writeFileSync(join(dir, 'f.json'), JSON.stringify({ ...b, id: 'f', sessao: { prefixo: 'x:', reset: { abrir: '#a', painel: '#p' } } }))
    writeFileSync(join(dir, 'g.json'), JSON.stringify({ ...b, id: 'g', sessao: { prefixo: 'x:', reset: { abrir: '#a', painel: '#p', botao: '#b', eco: '.e' } } }))
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const jogos = carregarCatalogo(dir)
    expect(jogos.map((j) => j.id)).toEqual(['c', 'e', 'g'])
    expect(jogos[2].sessao?.reset?.botao).toBe('#b')
    expect(jogos[0].sessao).toEqual({ prefixo: 'sessao-hunt:', seletorNick: '#tr-nick' })
    expect(jogos[1].sessao).toEqual({ prefixo: 'x:', seletorNivel: '#tr-level' })
    expect(aviso).toHaveBeenCalledTimes(4)
    aviso.mockRestore()
    const reais = carregarCatalogo(resolve('games'))
    expect(reais.find((j) => j.id === 'pokeidle')?.sessao).toMatchObject({ prefixo: 'sessao-hunt:', seletorNivel: '#tr-level' })
    expect(reais.find((j) => j.id === 'pokeidle')?.sessao?.reset?.botao).toBe('#sessao-reset')
    expect(reais.find((j) => j.id === 'oneidlepiece')?.sessao?.seletorNivel).toBeTruthy()
  })

  it('pasta inexistente devolve lista vazia', () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(carregarCatalogo(join(tmpdir(), 'nao-existe-' + Date.now()))).toEqual([])
    aviso.mockRestore()
  })
})
