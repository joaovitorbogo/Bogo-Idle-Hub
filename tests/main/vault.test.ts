import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Vault, type Cifra } from '../../src/main/store/vault'

const cifraFalsa: Cifra = {
  cifrar: (t) => Buffer.from([...Buffer.from(t)].map((b) => b ^ 0x5a)),
  decifrar: (b) => Buffer.from([...b].map((x) => x ^ 0x5a)).toString()
}

describe('Vault', () => {
  let arq: string
  beforeEach(() => { arq = join(mkdtempSync(join(tmpdir(), 'vault-')), 'vault.bin') })

  it('persiste e relê', () => {
    const v = new Vault(arq, cifraFalsa); v.carregar()
    v.set('twitch:1', { token: 'abc', deviceId: 'd', userId: 'u' })
    const v2 = new Vault(arq, cifraFalsa); v2.carregar()
    expect(v2.get('twitch:1')).toEqual({ token: 'abc', deviceId: 'd', userId: 'u' })
  })
  it('não grava texto puro', () => {
    const v = new Vault(arq, cifraFalsa); v.carregar(); v.set('k', { segredo: 'senha123' })
    expect(readFileSync(arq).toString()).not.toContain('senha123')
  })
  it('apagar e listar por prefixo', () => {
    const v = new Vault(arq, cifraFalsa); v.carregar()
    v.set('twitch:1', 1); v.set('twitch:2', 2); v.set('game:1', 3); v.apagar('twitch:1')
    expect(v.chaves('twitch:')).toEqual(['twitch:2'])
  })
  it('arquivo inexistente = cofre vazio', () => {
    const v = new Vault(arq, cifraFalsa); v.carregar(); expect(v.chaves()).toEqual([])
  })
})
