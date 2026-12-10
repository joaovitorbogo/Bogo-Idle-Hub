import { describe, it, expect } from 'vitest'
import { acaoDeNavegacao, planoDoLogin, tickValido } from '../../src/main/watchdog/login'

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

describe('login social fora do domínio do jogo não é sessão expirada', () => {
  const jogo = { jaCarregouJogo: true, noLogin: false, completa: true, base: 'pokeidle.io' }
  it('Google/Discord (endereços com signin/login) depois do jogo carregado: ignorar', () => {
    expect(acaoDeNavegacao('https://accounts.google.com/v3/signin/identifier?client_id=x', jogo)).toBe('ignorar')
    expect(acaoDeNavegacao('https://discord.com/login?redirect_to=%2Foauth2%2Fauthorize', jogo)).toBe('ignorar')
  })
  it('voltar ao jogo depois do provedor continua sendo o jogo', () => {
    expect(acaoDeNavegacao('https://pokeidle.io/app', jogo)).toBe('jogo')
  })
  it('login no próprio domínio (ou subdomínio) do jogo continua sendo sessão expirada', () => {
    expect(acaoDeNavegacao('https://pokeidle.io/login', jogo)).toBe('tratar_login')
    expect(acaoDeNavegacao('https://auth.pokeidle.io/signin', jogo)).toBe('tratar_login')
  })
  it('domínio parecido não passa por domínio do jogo', () => {
    expect(acaoDeNavegacao('https://pokeidle.io.evil.com/login', jogo)).toBe('ignorar')
  })
  it('tick: fora do domínio do jogo não conta (o login no provedor não é página travada)', () => {
    expect(tickValido('https://accounts.google.com/v3/signin/identifier', 'pokeidle.io')).toBe(false)
    expect(tickValido('https://pokeidle.io/app', 'pokeidle.io')).toBe(true)
  })
})

describe('planoDoLogin (sessão parece ter expirado)', () => {
  it('sem senha no cofre não avisa na hora: espera a página sair do login (ex.: /entrar do One Piece, que segue sozinho para /jogar)', () => {
    expect(planoDoLogin({ autoRelogin: false, temSeletores: false, temCredencial: false })).toEqual({ preencher: false, avisarEmMs: 30_000 })
  })
  it('com auto-relogin, seletores e senha: preenche e só avisa se ainda estiver no login depois da espera', () => {
    expect(planoDoLogin({ autoRelogin: true, temSeletores: true, temCredencial: true })).toEqual({ preencher: true, avisarEmMs: 30_000 })
  })
  it('falta qualquer peça do relogin: não preenche, mas também espera antes de avisar', () => {
    for (const p of [
      { autoRelogin: false, temSeletores: true, temCredencial: true },
      { autoRelogin: true, temSeletores: false, temCredencial: true },
      { autoRelogin: true, temSeletores: true, temCredencial: false }
    ]) expect(planoDoLogin(p)).toEqual({ preencher: false, avisarEmMs: 30_000 })
  })
})
