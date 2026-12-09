// tests/shared/objetivos.test.ts (datas no fuso local: os resets são na hora do computador)
import { describe, it, expect } from 'vitest'
import { feita, marcarAuto, objetivosPadrao, objetivosValidos, proximoReset, ultimoReset } from '../../src/shared/objetivos'

const em = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime() // dezembro de 2026; dia 7 = segunda

describe('ultimoReset / proximoReset', () => {
  it('diário: hoje na hora do reset, ou ontem se ainda não chegou', () => {
    expect(ultimoReset(em(8, 10), 'dia', 6, 1)).toBe(em(8, 6))
    expect(ultimoReset(em(8, 5), 'dia', 6, 1)).toBe(em(7, 6))
    expect(proximoReset(em(8, 10), 'dia', 6, 1)).toBe(em(9, 6))
  })
  it('semanal: o último dia da semana escolhido, na hora do reset', () => {
    // 8/12/2026 é terça; segunda (1) foi dia 7
    expect(new Date(em(8, 10)).getDay()).toBe(2)
    expect(ultimoReset(em(8, 10), 'semana', 0, 1)).toBe(em(7, 0))
    expect(ultimoReset(em(7, 0), 'semana', 0, 1)).toBe(em(7, 0))
    expect(ultimoReset(em(6, 23), 'semana', 0, 1)).toBe(new Date(2026, 10, 30, 0).getTime()) // a segunda anterior (30/11)
    expect(proximoReset(em(8, 10), 'semana', 0, 1)).toBe(em(14, 0))
  })
})

describe('feita', () => {
  it('feita se marcada depois do último reset', () => {
    expect(feita({ id: 'a', texto: 'x', feitoEm: em(8, 7) }, em(8, 6))).toBe(true)
    expect(feita({ id: 'a', texto: 'x', feitoEm: em(8, 5) }, em(8, 6))).toBe(false)
    expect(feita({ id: 'a', texto: 'x' }, em(8, 6))).toBe(false)
  })
})

describe('objetivosPadrao, marcarAuto e objetivosValidos', () => {
  it('PokeIdle começa com o voto automático; outros jogos vazios', () => {
    expect(objetivosPadrao('pokeidle').diarias).toEqual([{ id: 'voto', texto: 'Votar no idlehub.io', auto: 'voto' }])
    expect(objetivosPadrao('outro')).toEqual({ diarias: [], semanais: [], resetHora: 0, resetDia: 1 })
  })
  it('marcarAuto marca só as tarefas daquele tipo', () => {
    const o = { ...objetivosPadrao('pokeidle'), diarias: [...objetivosPadrao('pokeidle').diarias, { id: 'b', texto: 'b' }] }
    const r = marcarAuto(o, 'voto', 123)
    expect(r.diarias.map((t) => t.feitoEm)).toEqual([123, undefined])
  })
  it('objetivosValidos saneia tudo o que vem do painel', () => {
    const r = objetivosValidos({
      pokeidle: { diarias: [{ id: 'a', texto: '  Raid  ', feitoEm: 5 }, { id: '', texto: 'x' }, { id: 'b', texto: '' }, 'lixo'],
        semanais: 'x', resetHora: 30, resetDia: 9 },
      ['x'.repeat(100)]: { diarias: [] },
      ruim: 3
    })
    expect(r).toEqual({ pokeidle: { diarias: [{ id: 'a', texto: 'Raid', feitoEm: 5 }], semanais: [], resetHora: 0, resetDia: 1 } })
    expect(objetivosValidos(null)).toEqual({})
  })
})
