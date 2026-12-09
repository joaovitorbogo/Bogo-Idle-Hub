import { describe, it, expect } from 'vitest'
import { POLITICA_SEM_PASSKEY, comPoliticaSemPasskey } from '../../src/main/sem-passkey'

describe('comPoliticaSemPasskey (sem a janela "Choose a passkey" do Windows)', () => {
  it('acrescenta a política que desliga passkeys, mantendo os outros cabeçalhos', () => {
    const r = comPoliticaSemPasskey({ 'content-type': ['text/html'] })
    expect(r['content-type']).toEqual(['text/html'])
    expect(r['Permissions-Policy']).toEqual([POLITICA_SEM_PASSKEY])
    expect(POLITICA_SEM_PASSKEY).toBe('publickey-credentials-get=(), publickey-credentials-create=()')
  })
  it('com política do site (qualquer caixa): a nossa vai por último, que é a que vale', () => {
    const r = comPoliticaSemPasskey({ 'permissions-policy': ['publickey-credentials-get=(self), camera=()'] })
    expect(r['permissions-policy']).toEqual(['publickey-credentials-get=(self), camera=()', POLITICA_SEM_PASSKEY])
    expect(Object.keys(r).filter((k) => k.toLowerCase() === 'permissions-policy')).toHaveLength(1)
  })
  it('sem cabeçalhos → só a política', () => {
    expect(comPoliticaSemPasskey(undefined)).toEqual({ 'Permissions-Policy': [POLITICA_SEM_PASSKEY] })
  })
})
