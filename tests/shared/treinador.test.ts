import { describe, it, expect } from 'vitest'
import { TREINADOR_PADRAO, estadoTreinadorDe, normalizarTreinador } from '../../src/shared/treinador'

describe('normalizarTreinador', () => {
  it('sem nada = o padrão', () => {
    expect(normalizarTreinador(undefined)).toEqual(TREINADOR_PADRAO)
    expect(TREINADOR_PADRAO).toEqual({
      nivelAlvo: 100, ordem: 'nivel', direcao: 'asc', notaMin: 0, shiny: 'todos', local: 'ambos',
      postosXp: true, equipe: false, equipeVagas: 2, equipeOrigem: 'ambos', equipeIntervaloMin: 15
    })
  })

  it('rotação da equipe: liga só com true; vagas 1..4; origem da lista; intervalo 5..240 min', () => {
    expect(normalizarTreinador({ postosXp: false, equipe: true })).toMatchObject({ postosXp: false, equipe: true })
    expect(normalizarTreinador({ postosXp: 0, equipe: 1 })).toMatchObject({ postosXp: true, equipe: false })
    expect(normalizarTreinador({ equipeVagas: 3.4 }).equipeVagas).toBe(3)
    expect(normalizarTreinador({ equipeVagas: 9 }).equipeVagas).toBe(4)
    expect(normalizarTreinador({ equipeVagas: 0 }).equipeVagas).toBe(2)
    expect(normalizarTreinador({ equipeVagas: 'x' }).equipeVagas).toBe(2)
    expect(normalizarTreinador({ equipeOrigem: 'colecao' }).equipeOrigem).toBe('colecao')
    expect(normalizarTreinador({ equipeOrigem: 'depot' }).equipeOrigem).toBe('depot')
    expect(normalizarTreinador({ equipeOrigem: 'equipe' }).equipeOrigem).toBe('ambos')
    expect(normalizarTreinador({ equipeIntervaloMin: 2 }).equipeIntervaloMin).toBe(5)
    expect(normalizarTreinador({ equipeIntervaloMin: 999 }).equipeIntervaloMin).toBe(240)
    expect(normalizarTreinador({ equipeIntervaloMin: 'x' }).equipeIntervaloMin).toBe(15)
    expect(normalizarTreinador({ equipeIntervaloMin: 30 }).equipeIntervaloMin).toBe(30)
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
    const e = {
      em: 1000, postos: 3, postosTotal: 4, xpShare: 1, xpShareTotal: 2, fila: 12, msg: 'Pikachu entrou', proximo: 'Exp. Share em Eevee', proximoEm: 5000,
      equipe: 2, equipeTotal: 2, proximaIdaEm: 9000
    }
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
    expect(e.equipe).toBe(0)
    expect(e.equipeTotal).toBe(0)
    expect(e.proximaIdaEm).toBe(0)
  })
})
