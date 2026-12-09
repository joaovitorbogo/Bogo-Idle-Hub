// Sem a janela "Segurança do Windows — Choose a passkey (google.com)".
// Páginas do Google (o popup de login e os iframes de sessão do Google dentro do jogo) pedem passkey pela
// WebAuthn; no Electron isso cai direto no diálogo do Windows, que abre por cima de tudo, de novo a cada
// recarga do jogo. Só uma origem do Google pode pedir passkey "for google.com", então basta a Permissions-Policy
// nas respostas de accounts.google.com: o Chromium recusa o pedido na hora (NotAllowedError), sem diálogo, e o
// Google segue pelo login com senha. Só accounts.google.com passa pelo main (não custa nada para o jogo).
// Atenção: é o ÚNICO onHeadersReceived das sessões; outro uso futuro precisa passar a ir pelo WebRequestHub.
import type { Session } from 'electron'

export const POLITICA_SEM_PASSKEY = 'publickey-credentials-get=(), publickey-credentials-create=()'
const URLS_GOOGLE = ['*://accounts.google.com/*']

/** Acrescenta a política por último (num dicionário de Permissions-Policy, a última ocorrência da chave vale). */
export function comPoliticaSemPasskey(headers: Record<string, string[]> | undefined): Record<string, string[]> {
  const h = { ...(headers ?? {}) }
  const chave = Object.keys(h).find((k) => k.toLowerCase() === 'permissions-policy') ?? 'Permissions-Policy'
  h[chave] = [...(h[chave] ?? []), POLITICA_SEM_PASSKEY]
  return h
}

const instaladas = new WeakSet<Session>()
export function bloquearPasskeys(ses: Session): void {
  if (instaladas.has(ses)) return
  instaladas.add(ses)
  ses.webRequest.onHeadersReceived({ urls: URLS_GOOGLE }, (d, callback) => {
    callback({ responseHeaders: comPoliticaSemPasskey(d.responseHeaders) })
  })
}
