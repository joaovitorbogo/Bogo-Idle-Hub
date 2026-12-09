// tests/shared/extensoes-conta.test.ts
import { describe, it, expect } from 'vitest'
import { comExtensao, comModulo, estadoTodas } from '../../src/shared/extensoes-conta'

const p = (id: string, extensoes: string[], modulos?: Record<string, boolean>) => ({ id, extensoes, modulos }) as any

describe('extensões e módulos por conta', () => {
  it('comExtensao liga/desliga sem repetir e sem mexer nas outras', () => {
    expect(comExtensao(p('a', ['x']), 'y', true).extensoes).toEqual(['x', 'y'])
    expect(comExtensao(p('a', ['y', 'x']), 'y', true).extensoes).toEqual(['y', 'x'])
    expect(comExtensao(p('a', ['x', 'y']), 'x', false).extensoes).toEqual(['y'])
  })
  it('comModulo grava o valor explícito do módulo, mantendo os outros', () => {
    expect(comModulo(p('a', [], { rate: false }), 'voto', true).modulos).toEqual({ rate: false, voto: true })
  })
  it('estadoTodas: todas, nenhuma ou algumas', () => {
    const lig = (x: any) => x.extensoes.includes('e')
    expect(estadoTodas([p('a', ['e']), p('b', ['e'])], lig)).toBe('todas')
    expect(estadoTodas([p('a', []), p('b', [])], lig)).toBe('nenhuma')
    expect(estadoTodas([p('a', ['e']), p('b', [])], lig)).toBe('algumas')
    expect(estadoTodas([], lig)).toBe('nenhuma')
  })
})
