// tests/shared/layout.test.ts
import { describe, it, expect } from 'vitest'
import { layoutGrade, layoutColunas, separarCabecalho } from '../../src/shared/layout'

describe('layoutGrade', () => {
  const area = { x: 0, y: 0, width: 1000, height: 600 }
  it('1 conta ocupa tudo', () => { expect(layoutGrade(area, 1, 0)).toEqual([area]) })
  it('5 contas = 3 colunas x 2 linhas', () => {
    const r = layoutGrade(area, 5, 0)
    expect(r).toHaveLength(5)
    expect(r[0]).toEqual({ x: 0, y: 0, width: 333, height: 300 })
    expect(r[3]).toEqual({ x: 0, y: 300, width: 333, height: 300 })
  })
  it('gap entre células', () => {
    const r = layoutGrade(area, 2, 10)
    expect(r[1].x).toBe(r[0].width + 10)
  })
  it('n = 0 devolve []', () => { expect(layoutGrade(area, 0)).toEqual([]) })
})

describe('layoutColunas', () => {
  const area = { x: 10, y: 20, width: 1000, height: 600 }
  it('uma linha com colunas iguais e gap', () => {
    const r = layoutColunas(area, 4, 8)
    expect(r).toHaveLength(4)
    expect(r[0]).toEqual({ x: 10, y: 20, width: 244, height: 600 })
    expect(r[1].x).toBe(10 + 244 + 8)
    expect(r[3].y).toBe(20)
  })
  it('n = 0 devolve []', () => { expect(layoutColunas(area, 0)).toEqual([]) })
})

describe('separarCabecalho', () => {
  it('tira a faixa do cabeçalho do topo da célula', () => {
    expect(separarCabecalho({ x: 5, y: 10, width: 300, height: 200 }, 30)).toEqual({
      cabecalho: { x: 5, y: 10, width: 300, height: 30 },
      view: { x: 5, y: 40, width: 300, height: 170 }
    })
  })
  it('célula menor que o cabeçalho: view com altura 0', () => {
    expect(separarCabecalho({ x: 0, y: 0, width: 100, height: 20 }, 30).view.height).toBe(0)
  })
})
