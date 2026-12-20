import { describe, it, expect } from 'vitest'
import { CHOCADEIRA_PADRAO, OVOS_CHOCADEIRA, estadoChocadeiraDe, normalizarChocadeiraCfg } from '../../src/shared/chocadeira'

describe('normalizarChocadeiraCfg', () => {
  it('sem nada salvo: todos os ovos e fecha o aviso', () => {
    expect(normalizarChocadeiraCfg(undefined)).toEqual({ ovos: { shiny: true, p4: true, p3: true, p2: true }, fecharAviso: true })
    expect(normalizarChocadeiraCfg(undefined)).toEqual(CHOCADEIRA_PADRAO)
  })
  it('só false desliga um ovo; lixo vira o padrão', () => {
    expect(normalizarChocadeiraCfg({ ovos: { p2: false, p3: 'nao', shiny: 0, extra: false }, fecharAviso: false }))
      .toEqual({ ovos: { shiny: true, p4: true, p3: true, p2: false }, fecharAviso: false })
    expect(normalizarChocadeiraCfg({ ovos: [false], fecharAviso: 'x' })).toEqual(CHOCADEIRA_PADRAO)
  })
  it('a ordem de prioridade é do mais valioso para o mais barato', () => {
    expect(OVOS_CHOCADEIRA).toEqual(['shiny', 'p4', 'p3', 'p2'])
  })
})

describe('estadoChocadeiraDe', () => {
  it('aceita o publicado pela página', () => {
    const e = { em: 5, total: 3, ocupados: 2, proximoFim: 99, bolsa: { p2: 1, p3: 0, p4: 2, shiny: 0 }, proximo: '' }
    expect(estadoChocadeiraDe(e)).toEqual(e)
  })
  it('lixo vira null; campos estranhos são limpos', () => {
    expect(estadoChocadeiraDe(null)).toBeNull()
    expect(estadoChocadeiraDe({ total: 'x' })).toBeNull()
    expect(estadoChocadeiraDe({ em: 1, total: 2, ocupados: 9, proximoFim: -1, bolsa: { p2: -3, p3: 'a' }, proximo: 7 }))
      .toEqual({ em: 1, total: 2, ocupados: 2, proximoFim: 0, bolsa: { p2: 0, p3: 0, p4: 0, shiny: 0 }, proximo: '' })
  })
})
