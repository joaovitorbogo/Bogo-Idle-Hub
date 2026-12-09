import { describe, it, expect } from 'vitest'
import { partesDaMemoria } from '../../src/main/perf/partes'

describe('partesDaMemoria (RAM por parte no monitor)', () => {
  it('separa jogos, painel, GPU, processo principal e serviços', () => {
    const r = partesDaMemoria([
      { pid: 1, type: 'Browser', ramMB: 50 },
      { pid: 2, type: 'GPU', ramMB: 20 },
      { pid: 3, type: 'Tab', ramMB: 120 },
      { pid: 4, type: 'Tab', ramMB: 110 },
      { pid: 5, type: 'Tab', ramMB: 30 },
      { pid: 6, type: 'Utility', ramMB: 25 },
      { pid: 7, type: 'Utility', ramMB: 10 },
      { pid: 8, type: 'Tab', ramMB: 15 }
    ], { jogos: new Set([3, 4]), painel: 5 })
    expect(r).toEqual({ jogos: 230, painel: 30, gpu: 20, principal: 50, servicos: 35, outros: 15 })
  })
  it('arredonda e não inventa parte: sem GPU (aceleração desligada sem processo) fica 0', () => {
    expect(partesDaMemoria([{ pid: 1, type: 'Browser', ramMB: 10.6 }], { jogos: new Set() }))
      .toEqual({ jogos: 0, painel: 0, gpu: 0, principal: 11, servicos: 0, outros: 0 })
  })
})
