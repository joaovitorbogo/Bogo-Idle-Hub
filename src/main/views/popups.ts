/** Hosts exatos de login do Google (o fluxo OAuth passa por accounts.youtube.com). */
export const HOSTS_LOGIN_EXATOS = ['accounts.google.com', 'accounts.youtube.com']
/** Domínios de login cujos subdomínios também valem (discord.com, canary.discord.com, discordapp.com...). */
export const DOMINIOS_LOGIN = ['discord.com', 'discordapp.com']

export type DestinoPopup = 'janela' | 'externo' | 'negar'

/**
 * Decide para onde vai um window.open da view do jogo:
 * 'janela' = janela filha na sessão da conta (mesmo domínio ou login social);
 * 'externo' = navegador padrão; 'negar' = esquema que não é http(s).
 */
export function destinoDoPopup(url: string, hostDoJogo: string): DestinoPopup {
  if (url === 'about:blank') return 'janela'
  let u: URL
  try { u = new URL(url) } catch { return 'negar' }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'negar'
  const h = u.hostname.toLowerCase()
  const dentro = (base: string) => h === base || h.endsWith('.' + base)
  if (hostDoJogo && dentro(hostDoJogo)) return 'janela'
  if (HOSTS_LOGIN_EXATOS.includes(h) || DOMINIOS_LOGIN.some(dentro)) return 'janela'
  return 'externo'
}
