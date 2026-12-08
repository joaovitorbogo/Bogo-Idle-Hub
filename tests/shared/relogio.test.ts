import { describe, it, expect } from 'vitest'
import { RelogioFalso, relogioReal } from '../../src/shared/relogio'

describe('RelogioFalso', () => {
  it('avancar dispara na ordem do tempo', async () => {
    const r = new RelogioFalso(); const ordem: number[] = []
    void r.esperar(300).then(() => ordem.push(300)); void r.esperar(100).then(() => ordem.push(100)); void r.esperar(200).then(() => ordem.push(200))
    await r.avancar(250); expect(ordem).toEqual([100, 200])
    await r.avancar(50); expect(ordem).toEqual([100, 200, 300])
  })
  it('abort rejeita com "abortado" e descarta a espera', async () => {
    const r = new RelogioFalso(); const ac = new AbortController(); let ok = false
    const p = r.esperar(100, ac.signal).then(() => { ok = true })
    ac.abort()
    await expect(p).rejects.toThrow('abortado')
    await r.avancar(1000); expect(ok).toBe(false)
  })
  it('sinal já abortado rejeita na hora', async () => {
    const r = new RelogioFalso(); const ac = new AbortController(); ac.abort()
    await expect(r.esperar(10, ac.signal)).rejects.toThrow('abortado')
  })
})

describe('relogioReal', () => {
  it('remove o listener de abort quando o timer dispara', async () => {
    const ac = new AbortController(); let removidos = 0
    const orig = ac.signal.removeEventListener.bind(ac.signal)
    ac.signal.removeEventListener = ((...a: any[]) => { removidos++; return (orig as any)(...a) }) as any
    await relogioReal.esperar(1, ac.signal)
    expect(removidos).toBe(1)
  })
})
