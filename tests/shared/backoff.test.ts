import { describe, it, expect } from 'vitest'
import { backoff, SEQ_WATCHDOG, SEQ_FARM, exponencial } from '../../src/shared/backoff'

describe('backoff', () => {
  it('segue a sequência e repete o último', () => {
    expect([0, 1, 2, 3, 4, 9].map((n) => backoff(SEQ_WATCHDOG, n))).toEqual([5000, 15000, 60000, 300000, 300000, 300000])
    expect([0, 1, 2, 3].map((n) => backoff(SEQ_FARM, n))).toEqual([1000, 5000, 30000, 300000])
  })
  it('exponencial com teto', () => {
    expect([1, 2, 3, 5, 6, 10].map((n) => exponencial(5000, n, 120000))).toEqual([5000, 10000, 20000, 80000, 120000, 120000])
  })
})
