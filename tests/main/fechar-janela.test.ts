import { describe, it, expect } from 'vitest'
import { fecharVaiParaBandeja } from '../../src/main/fechar-janela'

describe('fecharVaiParaBandeja', () => {
  it('com bandeja e a opção ligada, fechar esconde', () => {
    expect(fecharVaiParaBandeja({ saindo: false, temBandeja: true, fecharParaBandeja: true })).toBe(true)
  })
  it('sem bandeja (--demo etc.) fechar sai de verdade, mesmo com fecharParaBandeja', () => {
    expect(fecharVaiParaBandeja({ saindo: false, temBandeja: false, fecharParaBandeja: true })).toBe(false)
  })
  it('opção desligada ou saindo: não esconde', () => {
    expect(fecharVaiParaBandeja({ saindo: false, temBandeja: true, fecharParaBandeja: false })).toBe(false)
    expect(fecharVaiParaBandeja({ saindo: true, temBandeja: true, fecharParaBandeja: true })).toBe(false)
  })
})
