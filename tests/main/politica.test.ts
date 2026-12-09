// tests/main/politica.test.ts
import { describe, it, expect } from 'vitest'
import { politica } from '../../src/main/perf/politica'

describe('politica', () => {
  it('painel: todas escondidas a 1 fps e mudas', () => {
    expect(politica('painel', ['a', 'b'], {})).toEqual([
      { perfilId: 'a', visivel: false, fps: 1, mudo: true },
      { perfilId: 'b', visivel: false, fps: 1, mudo: true }
    ])
  })
  it('foco: só a escolhida a 60 fps com som', () => {
    const r = politica('foco', ['a', 'b'], { focoId: 'b' })
    expect(r.find((v) => v.perfilId === 'b')).toEqual({ perfilId: 'b', visivel: true, fps: 60, mudo: false })
    expect(r.find((v) => v.perfilId === 'a')).toEqual({ perfilId: 'a', visivel: false, fps: 1, mudo: true })
  })
  it('foco sem focoId usa a primeira', () => {
    expect(politica('foco', ['a', 'b'], {})[0].visivel).toBe(true)
  })
  it('grade: hover 30 fps, demais 5 fps, todas visíveis', () => {
    const r = politica('grade', ['a', 'b', 'c'], { hoverId: 'c' })
    expect(r.map((v) => [v.perfilId, v.visivel, v.fps, v.mudo])).toEqual([['a', true, 5, true], ['b', true, 5, true], ['c', true, 30, false]])
  })
  it('colunas segue a regra da grade (todas visíveis, a destacada com som)', () => {
    expect(politica('colunas', ['a', 'b'], { hoverId: 'b' })).toEqual(politica('grade', ['a', 'b'], { hoverId: 'b' }))
  })
  it('grade sem hoverId usa a primeira como hover', () => {
    const r = politica('grade', ['a', 'b'], {})
    expect(r.map((v) => [v.perfilId, v.fps, v.mudo])).toEqual([['a', 30, false], ['b', 5, true]])
  })
  it('lista vazia devolve []', () => {
    expect(politica('grade', [], {})).toEqual([])
    expect(politica('foco', [], {})).toEqual([])
    expect(politica('painel', [], {})).toEqual([])
  })
  it('teto (Máximo de FPS das Configurações) limita todos os modos; abaixo dele nada muda', () => {
    expect(politica('foco', ['a'], { teto: 15 })[0].fps).toBe(15)
    expect(politica('grade', ['a', 'b'], { teto: 15 }).map((v) => v.fps)).toEqual([15, 5])
    expect(politica('grade', ['a', 'b'], { teto: 3 }).map((v) => v.fps)).toEqual([3, 3])
    expect(politica('painel', ['a'], { teto: 15 })[0].fps).toBe(1)
    expect(politica('foco', ['a'], { teto: 60 })[0].fps).toBe(60)
  })
  it('aba de jogo na grade (ids): só as da aba aparecem; as outras ficam ocultas a 1 fps e mudas', () => {
    const r = politica('grade', ['a', 'b', 'c'], { ids: ['b', 'c'] })
    expect(r.map((v) => [v.perfilId, v.visivel, v.fps, v.mudo])).toEqual([['a', false, 1, true], ['b', true, 30, false], ['c', true, 5, true]])
    expect(politica('grade', ['a', 'b'], { ids: ['b'], hoverId: 'a' }).find((v) => v.perfilId === 'b')?.fps).toBe(30)
  })
  it('congeladas (ocultas há 2 min, economia máxima): 0 fps; visível nunca congela', () => {
    const c = new Set(['b', 'a'])
    expect(politica('foco', ['a', 'b'], { focoId: 'a', congeladas: c }).map((v) => v.fps)).toEqual([60, 0])
    expect(politica('painel', ['a'], { congeladas: c, teto: 15 })[0].fps).toBe(0)
    expect(politica('grade', ['a', 'b'], { ids: ['a'], congeladas: c }).map((v) => v.fps)).toEqual([30, 0])
  })
})
