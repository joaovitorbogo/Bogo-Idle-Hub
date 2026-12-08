import { describe, it, expect } from 'vitest'
import { selecionarCanais } from '../../src/shared/selecionar'

const c = (slug: string, o: Partial<{ aoVivo: boolean; streakPendente: boolean; ativo: boolean }> = {}) =>
  ({ slug, aoVivo: true, streakPendente: false, ativo: true, ...o })

describe('selecionarCanais', () => {
  it('pega os 2 primeiros ao vivo na ordem', () => {
    expect(selecionarCanais([c('a'), c('b', { aoVivo: false }), c('c'), c('d')], 2)).toEqual(['a', 'c'])
  })
  it('streak pendente passa na frente', () => {
    expect(selecionarCanais([c('a'), c('b'), c('c', { streakPendente: true })], 2)).toEqual(['c', 'a'])
  })
  it('ignora inativos e respeita max', () => {
    expect(selecionarCanais([c('a', { ativo: false }), c('b'), c('c')], 1)).toEqual(['b'])
  })
  it('vazio quando ninguém ao vivo', () => {
    expect(selecionarCanais([c('a', { aoVivo: false })], 2)).toEqual([])
  })
})
