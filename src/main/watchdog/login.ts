const RE_LOGIN = /login|signin|entrar/i

/** Só o caminho entra no teste de login, para um domínio com "login" no nome não disparar. */
export function ehUrlDeLogin(url: string): boolean {
  try {
    const u = new URL(url)
    return RE_LOGIN.test(u.pathname + u.search + u.hash)
  } catch { return false }
}

export type AcaoNavegacao = 'tratar_login' | 'login_inicial' | 'jogo' | 'ignorar'

/** Decide o que uma navegação principal significa. `completa` = carga inteira (did-finish-load);
 *  falso = mudança de rota de SPA (did-navigate-in-page). Login antes de o jogo ter carregado
 *  nunca é "sessão expirada" (login_inicial: só marca que está no login); voltar ao jogo só conta se veio de um login tratado (SPA). */
export function acaoDeNavegacao(
  url: string, s: { jaCarregouJogo: boolean; noLogin: boolean; completa: boolean; base?: string }
): AcaoNavegacao {
  // Fora do domínio do jogo (ex.: "Login com Google" leva a view a accounts.google.com/.../signin): é alguém
  // entrando pelo provedor, não sessão expirada. O retorno ao jogo é uma carga completa e cai em 'jogo'.
  if (s.base && !noDominio(url, s.base)) return 'ignorar'
  if (ehUrlDeLogin(url)) return s.jaCarregouJogo ? 'tratar_login' : 'login_inicial'
  return s.completa || s.noLogin ? 'jogo' : 'ignorar'
}

/** Quanto a página tem para sair sozinha do login antes do aviso "Login expirado". */
export const ESPERA_LOGIN_MS = 30_000

/** O que fazer quando a conta cai numa página de login depois de o jogo ter carregado. O aviso nunca sai na hora:
 *  há sites que passam por uma rota "de login" a caminho do jogo (o One Piece vai de / para /entrar, onde o auto.js
 *  clica em "continuar", e daí para /jogar); se a página sair do login nesse prazo, o aviso é cancelado. */
export function planoDoLogin(p: { autoRelogin: boolean; temSeletores: boolean; temCredencial: boolean }): { preencher: boolean; avisarEmMs: number } {
  return { preencher: p.autoRelogin && p.temSeletores && p.temCredencial, avisarEmMs: ESPERA_LOGIN_MS }
}

/** O tick (detecção de silêncio) só vale quando a view está fora da tela de login. */
export function tickValido(url: string, base?: string): boolean {
  return !ehUrlDeLogin(url) && (!base || noDominio(url, base))
}

/** O host é o domínio do jogo ou um subdomínio dele (pokeidle.io.evil.com não é). */
function noDominio(url: string, base: string): boolean {
  try {
    const h = new URL(url).hostname
    return h === base || h.endsWith('.' + base)
  } catch { return false }
}
