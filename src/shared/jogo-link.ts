// "Outros" no editor de conta: jogo que não está na lista de sugeridos (sem automação), criado pelo link colado.
import type { Game } from './types'

/** Valor do <select> de jogo para "Outros (colar o link)". Nunca vira gameId de perfil. */
export const JOGO_OUTRO = '__outro__'

const host = (u: URL): string => u.hostname.toLowerCase().replace(/^www\./, '')

function endereco(texto: string): URL | null {
  const t = texto.trim()
  if (!t) return null
  // Sem esquema ("meujogo.com/play"): vale como https. Com esquema, só http(s).
  const comEsquema = /^[a-z][a-z0-9+.-]*:/i.test(t) && !/^[^/:]+\.[^/:]+:\d/.test(t) ? t : `https://${t}`
  try {
    const u = new URL(comEsquema)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    if (!u.hostname.includes('.')) return null
    return u
  } catch { return null }
}

/**
 * O jogo do link: o que já existe com o mesmo site (sugerido ou colado antes; contas do mesmo jogo ficam juntas na
 * mesma aba) ou um novo, com id e nome tirados do site. null = não é endereço de site.
 */
export function jogoDeLink(texto: string, existentes: Game[]): { jogo: Game; novo: boolean } | null {
  const u = endereco(texto)
  if (!u) return null
  const h = host(u)
  const ja = existentes.find((g) => { try { return host(new URL(g.url)) === h } catch { return false } })
  if (ja) return { jogo: ja, novo: false }
  return { novo: true, jogo: { id: `link-${h.replace(/[^a-z0-9]+/g, '-')}`, nome: h, url: u.href, icone: '' } }
}

/** Jogo colado guardado em profiles.json ainda é válido? (arquivo editado à mão não vira view quebrada) */
export function jogoExtraValido(g: unknown): g is Game {
  const o = g as Partial<Game> | null
  return !!o && typeof o.id === 'string' && o.id.startsWith('link-') && typeof o.nome === 'string' &&
    typeof o.url === 'string' && endereco(o.url)?.href === o.url
}
