import { describe, it, expect } from 'vitest'
import { acaoDeNavegacao, tickValido } from '../../src/main/watchdog/login'

const base = { jaCarregouJogo: false, noLogin: false, completa: true }

describe('acaoDeNavegacao', () => {
  it('login antes de o jogo carregar não é sessão expirada (login_inicial)', () => {
    expect(acaoDeNavegacao('https://x.com/login', base)).toBe('login_inicial')
  })
  it('perfil novo: login ignorado, depois rota SPA para o jogo dá jogo', () => {
    expect(acaoDeNavegacao('https://x.com/login', { ...base, completa: false })).toBe('login_inicial')
    expect(acaoDeNavegacao('https://x.com/play', { jaCarregouJogo: false, noLogin: true, completa: false })).toBe('jogo')
  })
  it('perfil novo: carga completa no login é login_inicial', () => {
    expect(acaoDeNavegacao('https://x.com/signin', { ...base, completa: true })).toBe('login_inicial')
  })
  it('login depois do jogo carregado é sessão expirada', () => {
    expect(acaoDeNavegacao('https://x.com/login', { ...base, jaCarregouJogo: true })).toBe('tratar_login')
  })
  it('carga completa fora do login é o jogo', () => {
    expect(acaoDeNavegacao('https://x.com/play', base)).toBe('jogo')
  })
  it('rota SPA fora do login só conta se estava no login', () => {
    expect(acaoDeNavegacao('https://x.com/play', { ...base, completa: false })).toBe('ignorar')
    expect(acaoDeNavegacao('https://x.com/play', { ...base, completa: false, noLogin: true })).toBe('jogo')
  })
})

describe('tickValido', () => {
  it('não alimenta o tick na tela de login', () => {
    expect(tickValido('https://x.com/signin')).toBe(false)
    expect(tickValido('https://x.com/play')).toBe(true)
  })
})
