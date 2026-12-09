import { describe, it, expect } from 'vitest'
import { destinoDoPopup } from '../../src/main/views/popups'

const JOGO = 'pokeidle.net'

describe('destinoDoPopup', () => {
  it('mesmo domínio e subdomínios abrem em janela', () => {
    expect(destinoDoPopup('https://pokeidle.net/login', JOGO)).toBe('janela')
    expect(destinoDoPopup('https://api.pokeidle.net/x', JOGO)).toBe('janela')
  })
  it('about:blank abre em janela', () => expect(destinoDoPopup('about:blank', JOGO)).toBe('janela'))
  it('Google e Discord abrem em janela', () => {
    expect(destinoDoPopup('https://accounts.google.com/o/oauth2/v2/auth?client_id=1', JOGO)).toBe('janela')
    expect(destinoDoPopup('https://discord.com/oauth2/authorize?client_id=1', JOGO)).toBe('janela')
    expect(destinoDoPopup('https://discord.com/api/oauth2/authorize', JOGO)).toBe('janela')
    expect(destinoDoPopup('https://canary.discord.com/oauth2/authorize', JOGO)).toBe('janela')
    expect(destinoDoPopup('https://discordapp.com/oauth2/authorize', JOGO)).toBe('janela')
  })
  it('outros sites vão para o navegador externo', () => {
    expect(destinoDoPopup('https://www.youtube.com/watch?v=1', JOGO)).toBe('externo')
  })
  it('esquemas perigosos são negados', () => {
    expect(destinoDoPopup('javascript:alert(1)', JOGO)).toBe('negar')
    expect(destinoDoPopup('file:///C:/x', JOGO)).toBe('negar')
    expect(destinoDoPopup('lixo', JOGO)).toBe('negar')
  })
  it('hosts parecidos são externos', () => {
    expect(destinoDoPopup('https://accounts.google.com.evil.io/x', JOGO)).toBe('externo')
    expect(destinoDoPopup('https://evil-discord.com/x', JOGO)).toBe('externo')
    expect(destinoDoPopup('https://pokeidle.net.evil.io/x', JOGO)).toBe('externo')
  })
})
