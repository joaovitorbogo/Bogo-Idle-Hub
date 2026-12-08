import { describe, it, expect, vi } from 'vitest'
import { carregarCatalogo } from '../../src/main/games/catalog'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

describe('catálogo', () => {
  it('carrega os jogos do repositório', () => {
    const jogos = carregarCatalogo(resolve('games'))
    expect(jogos.map((j) => j.id).sort()).toEqual(['oneidlepiece', 'pokeidle'])
    expect(jogos.every((j) => j.url.startsWith('https://'))).toBe(true)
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

  it('pasta inexistente devolve lista vazia', () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(carregarCatalogo(join(tmpdir(), 'nao-existe-' + Date.now()))).toEqual([])
    aviso.mockRestore()
  })
})
