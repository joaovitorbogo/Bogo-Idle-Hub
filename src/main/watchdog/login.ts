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
  url: string, s: { jaCarregouJogo: boolean; noLogin: boolean; completa: boolean }
): AcaoNavegacao {
  if (ehUrlDeLogin(url)) return s.jaCarregouJogo ? 'tratar_login' : 'login_inicial'
  return s.completa || s.noLogin ? 'jogo' : 'ignorar'
}

/** O tick (detecção de silêncio) só vale quando a view está fora da tela de login. */
export function tickValido(url: string): boolean {
  return !ehUrlDeLogin(url)
}
