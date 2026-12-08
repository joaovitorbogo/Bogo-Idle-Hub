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
  it('grade sem hoverId usa a primeira como hover', () => {
    const r = politica('grade', ['a', 'b'], {})
    expect(r.map((v) => [v.perfilId, v.fps, v.mudo])).toEqual([['a', 30, false], ['b', 5, true]])
  })
  it('lista vazia devolve []', () => {
    expect(politica('grade', [], {})).toEqual([])
    expect(politica('foco', [], {})).toEqual([])
    expect(politica('painel', [], {})).toEqual([])
  })
})
