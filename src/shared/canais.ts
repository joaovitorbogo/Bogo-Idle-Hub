// Lista de canais de uma conta de stream (ordem = prioridade: o farm assiste até 2 ao vivo, de cima para baixo).
import type { CanalFarm, Plataforma } from './types'

const SLUG: Record<Plataforma, RegExp> = {
  twitch: /^[a-z0-9_]{3,25}$/,
  kick: /^[a-z0-9_-]{2,40}$/
}
const HOST: Record<Plataforma, string> = { twitch: 'twitch.tv', kick: 'kick.com' }

/** O que a pessoa cola (nome, @nome ou endereço do canal) vira o slug; inválido → null. */
export function slugDeCanal(texto: string, plataforma: Plataforma): string | null {
  let s = texto.trim().toLowerCase().replace(/^@/, '')
  const i = s.indexOf(HOST[plataforma] + '/')
  if (i >= 0) s = s.slice(i + HOST[plataforma].length + 1).split(/[/?#]/)[0]
  else if (s.includes('/')) return null // endereço de outro site
  return SLUG[plataforma].test(s) ? s : null
}

/**
 * Vários canais colados de uma vez: um por linha (também aceita vírgula, ponto e vírgula ou espaço, para
 * listas copiadas de outro lugar; nome de canal nunca tem espaço). Válidos na ordem e sem repetir; o resto
 * volta à parte para a tela dizer o que não entrou.
 */
export function slugsDeTexto(texto: string, plataforma: Plataforma): { validos: string[]; invalidos: string[] } {
  const validos: string[] = []
  const invalidos: string[] = []
  for (const parte of texto.split(/[\s,;]+/)) {
    if (!parte) continue
    const slug = slugDeCanal(parte, plataforma)
    if (!slug) invalidos.push(parte)
    else if (!validos.includes(slug)) validos.push(slug)
  }
  return { validos, invalidos }
}

/** No fim da lista, ligado; já na lista → a mesma lista. */
export function adicionarCanal(lista: CanalFarm[], slug: string): CanalFarm[] {
  return lista.some((c) => c.slug === slug) ? lista : [...lista, { slug, ativo: true }]
}

/** Vários de uma vez, na ordem; nenhum novo → a mesma lista. */
export function adicionarCanais(lista: CanalFarm[], slugs: string[]): CanalFarm[] {
  return slugs.reduce(adicionarCanal, lista)
}

/** Troca o canal `i` com o vizinho (`delta` -1 sobe, +1 desce); fora da lista → a mesma lista. */
export function moverCanal(lista: CanalFarm[], i: number, delta: -1 | 1): CanalFarm[] {
  const j = i + delta
  if (i < 0 || i >= lista.length || j < 0 || j >= lista.length) return lista
  const nova = [...lista]
  ;[nova[i], nova[j]] = [nova[j], nova[i]]
  return nova
}

/**
 * Contas criadas no editor que saem ao fechá-lo: a não salva (ou que o perfil salvo não usa) vira órfã.
 * A que já conectou (login da Twitch/Kick feito) fica sempre: apagá-la jogaria fora um login válido.
 */
export function contasParaRemover(criadas: string[], s: { salvo: boolean; usadas: (string | undefined)[]; conectadas: Set<string> }): string[] {
  return criadas.filter((id) => !s.conectadas.has(id) && (!s.salvo || !s.usadas.includes(id)))
}
