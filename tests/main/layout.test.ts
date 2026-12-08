// tests/main/layout.test.ts
import { describe, it, expect } from 'vitest'
import { layoutGrade } from '../../src/main/views/layout'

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
