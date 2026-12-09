import { describe, it, expect } from 'vitest'
import { TREINADOR_PADRAO, estadoTreinadorDe, normalizarTreinador } from '../../src/shared/treinador'

describe('normalizarTreinador', () => {
  it('sem nada = o padrão', () => {
    expect(normalizarTreinador(undefined)).toEqual(TREINADOR_PADRAO)
    expect(TREINADOR_PADRAO).toEqual({ nivelAlvo: 100, ordem: 'nivel', direcao: 'asc', notaMin: 0, shiny: 'todos', local: 'ambos' })
  })

  it('nível alvo: inteiro de 1 a 200; inválido volta a 100', () => {
    expect(normalizarTreinador({ nivelAlvo: 57.6 }).nivelAlvo).toBe(58)
    expect(normalizarTreinador({ nivelAlvo: 999 }).nivelAlvo).toBe(200)
    expect(normalizarTreinador({ nivelAlvo: 0 }).nivelAlvo).toBe(100)
    expect(normalizarTreinador({ nivelAlvo: 'abc' }).nivelAlvo).toBe(100)
    expect(normalizarTreinador({ nivelAlvo: '80' }).nivelAlvo).toBe(80)
  })

  it('ordem, direção, shiny e local só aceitam os valores da lista', () => {
    const c = normalizarTreinador({ ordem: 'nota', direcao: 'desc', shiny: 'so', local: 'colecao' })
    expect(c).toMatchObject({ ordem: 'nota', direcao: 'desc', shiny: 'so', local: 'colecao' })
    const d = normalizarTreinador({ ordem: 'x', direcao: 'y', shiny: 'z', local: 'depot' })
    expect(d).toMatchObject({ ordem: 'nivel', direcao: 'asc', shiny: 'todos', local: 'ambos' })
    for (const o of ['nivel', 'nota', 'qualidade', 'potencia', 'iv', 'recentes']) expect(normalizarTreinador({ ordem: o }).ordem).toBe(o)
  })

  it('nota mínima: 0 a 10 com uma casa; negativa ou inválida = 0', () => {
    expect(normalizarTreinador({ notaMin: 7.25 }).notaMin).toBe(7.3)
    expect(normalizarTreinador({ notaMin: 15 }).notaMin).toBe(10)
    expect(normalizarTreinador({ notaMin: -2 }).notaMin).toBe(0)
    expect(normalizarTreinador({ notaMin: 'x' }).notaMin).toBe(0)
  })
})

describe('estadoTreinadorDe', () => {
  it('lê o estado publicado pela página', () => {
    const e = { em: 1000, postos: 3, postosTotal: 4, xpShare: 1, xpShareTotal: 2, fila: 12, msg: 'Pikachu entrou', proximo: 'Exp. Share em Eevee', proximoEm: 5000 }
    expect(estadoTreinadorDe(e)).toEqual(e)
  })

  it('sem objeto ou sem `em` = null', () => {
    expect(estadoTreinadorDe(null)).toBeNull()
    expect(estadoTreinadorDe('x')).toBeNull()
    expect(estadoTreinadorDe({ postos: 1 })).toBeNull()
  })

  it('números inválidos viram 0 e textos são cortados em 200 caracteres', () => {
    const e = estadoTreinadorDe({ em: 1, postos: -3, fila: 'x', msg: 'a'.repeat(300), proximo: 42 })!
    expect(e.postos).toBe(0)
    expect(e.fila).toBe(0)
    expect(e.msg).toHaveLength(200)
    expect(e.proximo).toBe('')
    expect(e.proximoEm).toBe(0)
  })
})
