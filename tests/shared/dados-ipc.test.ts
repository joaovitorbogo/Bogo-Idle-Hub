import { describe, expect, it } from 'vitest'
import { dadosParaIpc } from '../../src/shared/dados-ipc'

// O `$state` do Svelte 5 é um Proxy: o structured clone do IPC do Electron recusa ("could not be cloned").
// Foi isso que fazia o Treinador de XP (e a rotação da equipe) não salvar: o erro sumia no `void`.
const comoState = <T extends object>(v: T): T => new Proxy(v, {})

describe('dadosParaIpc', () => {
  it('um Proxy (como o $state) não passa pelo structured clone, mas a cópia passa', () => {
    const cfg = comoState({ nivelAlvo: 100, equipe: true, equipeVagas: 2 })
    expect(() => structuredClone({ hub_treinador: cfg })).toThrow()
    const copia = dadosParaIpc({ hub_treinador: cfg })
    expect(() => structuredClone(copia)).not.toThrow()
    expect(copia).toEqual({ hub_treinador: { nivelAlvo: 100, equipe: true, equipeVagas: 2 } })
  })

  it('copia em profundidade, inclusive Proxy dentro de lista e de objeto', () => {
    const v = { a: comoState({ b: comoState([1, comoState({ c: 'x' })]) }) }
    const copia = dadosParaIpc(v)
    expect(() => structuredClone(copia)).not.toThrow()
    expect(copia).toEqual({ a: { b: [1, { c: 'x' }] } })
  })

  it('valores simples e null passam iguais', () => {
    expect(dadosParaIpc({ intervalMs: 800, x: null, s: 'a', l: false })).toEqual({ intervalMs: 800, x: null, s: 'a', l: false })
  })
})
