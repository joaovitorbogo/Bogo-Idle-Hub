// tests/main/kick-sem-google.test.ts
import { describe, it, expect } from 'vitest'
import { ehLoginGoogle, paginaSemGoogle, tokenKickValido } from '../../src/main/kick/sem-google'

describe('ehLoginGoogle', () => {
  it('reconhece as páginas de login do Google', () => {
    expect(ehLoginGoogle('https://accounts.google.com/o/oauth2/v2/auth?client_id=x')).toBe(true)
    expect(ehLoginGoogle('https://accounts.google.com/signin/v2/identifier')).toBe(true)
    expect(ehLoginGoogle('https://accounts.youtube.com/accounts/SetSID')).toBe(true)
  })
  it('não confunde a Kick, outros hosts nem URLs inválidas', () => {
    expect(ehLoginGoogle('https://kick.com/login')).toBe(false)
    expect(ehLoginGoogle('https://kick.com/?next=https://accounts.google.com')).toBe(false)
    expect(ehLoginGoogle('https://accounts.google.com.evil.example/')).toBe(false)
    expect(ehLoginGoogle('https://www.google.com/search?q=kick')).toBe(false)
    expect(ehLoginGoogle('nada')).toBe(false)
  })
})

describe('paginaSemGoogle', () => {
  it('é uma página data: com o passo a passo e o link de volta à Kick', () => {
    const url = paginaSemGoogle()
    expect(url.startsWith('data:text/html;charset=utf-8,')).toBe(true)
    const html = decodeURIComponent(url.slice('data:text/html;charset=utf-8,'.length))
    expect(html).toContain('Forgot password?')
    expect(html).toContain('href="https://kick.com/login"')
    expect(html).toContain('session_token')
    expect(html).not.toContain('<script')
  })
})

describe('tokenKickValido', () => {
  it('aceita o formato do cookie (com ou sem codificação) e recusa lixo', () => {
    expect(tokenKickValido('123456789%7CAbCdEfGhIjKlMnOpQrStUvWxYz')).toBe('123456789%7CAbCdEfGhIjKlMnOpQrStUvWxYz')
    expect(tokenKickValido('  123456789|AbCdEfGhIjKlMnOpQrStUvWxYz \n')).toBe('123456789%7CAbCdEfGhIjKlMnOpQrStUvWxYz')
    expect(tokenKickValido('curto')).toBeUndefined()
    expect(tokenKickValido('tem espaço no meio 1234567890')).toBeUndefined()
    expect(tokenKickValido('a;b=c1234567890123456789')).toBeUndefined()
    expect(tokenKickValido('x'.repeat(3000))).toBeUndefined()
    expect(tokenKickValido(42 as unknown)).toBeUndefined()
  })
})
