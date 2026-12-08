import { describe, it, expect } from 'vitest'
import { ControlePausa } from '../../src/farm/pausa'

describe('ControlePausa', () => {
  it('sem pausa, a config passa direto', () => {
    const c = new ControlePausa<string>()
    expect(c.config(['a', 'b'])).toEqual(['a', 'b'])
  })
  it('pausar derruba tudo (lista vazia) sem perder a config', () => {
    const c = new ControlePausa<string>()
    c.config(['a'])
    expect(c.pausar(true)).toEqual([])
    expect(c.pausado).toBe(true)
  })
  it('config durante a pausa é guardada e aplicada na retomada', () => {
    const c = new ControlePausa<string>()
    c.config(['a']); c.pausar(true)
    expect(c.config(['a', 'b'])).toBeNull()
    expect(c.pausar(false)).toEqual(['a', 'b'])
    expect(c.pausado).toBe(false)
  })
  it('repetir o mesmo estado não faz nada', () => {
    const c = new ControlePausa<string>()
    c.config(['a'])
    expect(c.pausar(false)).toBeNull()
    c.pausar(true)
    expect(c.pausar(true)).toBeNull()
  })
  it('retomar antes de qualquer config devolve lista vazia', () => {
    const c = new ControlePausa<string>()
    c.pausar(true)
    expect(c.pausar(false)).toEqual([])
  })
})
