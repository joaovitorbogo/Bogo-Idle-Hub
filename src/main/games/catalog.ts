import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Game } from '../../shared/types'

function textoNaoVazio(v: unknown): v is string {
  return typeof v === 'string' && v.trim() !== ''
}

function urlHttps(v: unknown): v is string {
  if (typeof v !== 'string') return false
  try { return new URL(v).protocol === 'https:' } catch { return false }
}

/** `sessao.reset`: abrir, painel e botao (texto), eco opcional (texto). */
const resetValido = (v: unknown): boolean => {
  const r = v as Record<string, unknown>
  return !!v && typeof v === 'object' && ['abrir', 'painel', 'botao'].every((k) => textoNaoVazio(r[k])) && (r.eco === undefined || textoNaoVazio(r.eco))
}

function opcionaisValidos(b: Partial<Game>): string | null {
  const h = b.heartbeat as unknown
  if (h !== undefined) {
    const o = h as { urlPattern?: unknown; maxSilencioMin?: unknown }
    if (!h || typeof h !== 'object' || typeof o.urlPattern !== 'string' ||
        typeof o.maxSilencioMin !== 'number' || !(o.maxSilencioMin > 0)) {
      return '"heartbeat" precisa de urlPattern (texto) e maxSilencioMin (número > 0)'
    }
  }
  const l = b.login as unknown
  if (l !== undefined) {
    const o = l as Record<string, unknown>
    if (!l || typeof l !== 'object' || ['email', 'senha', 'botao'].some((k) => typeof o[k] !== 'string')) {
      return '"login" precisa de email, senha e botao (texto)'
    }
  }
  const s = b.sessao as unknown
  if (s !== undefined) {
    const o = s as Record<string, unknown>
    if (!s || typeof s !== 'object' || !textoNaoVazio(o.prefixo) || (o.prefixo as string).length > 64 ||
        (o.seletorNick !== undefined && !textoNaoVazio(o.seletorNick)) || (o.seletorNivel !== undefined && !textoNaoVazio(o.seletorNivel)) ||
        (o.plataformas !== undefined && typeof o.plataformas !== 'boolean') ||
        (o.reset !== undefined && !resetValido(o.reset))) {
      return '"sessao" precisa de prefixo (texto até 64) e, opcionais, seletorNick e seletorNivel (texto), plataformas (true/false) e reset ({abrir, painel, botao, eco?})'
    }
  }
  return null
}

/** Lê games/*.json. Arquivo inválido (JSON quebrado, sem id/nome ou url não https) é
 *  ignorado com console.warn — um jogo ruim nunca impede os outros de carregar. */
export function carregarCatalogo(dir: string): Game[] {
  if (!existsSync(dir)) {
    console.warn(`Catálogo de jogos não encontrado em ${dir}`)
    return []
  }
  const jogos: Game[] = []
  const vistos = new Set<string>()
  for (const nome of readdirSync(dir).filter((n) => n.toLowerCase().endsWith('.json')).sort()) {
    const arq = join(dir, nome)
    let bruto: Partial<Game>
    try {
      bruto = JSON.parse(readFileSync(arq, 'utf8')) as Partial<Game>
    } catch (e) {
      console.warn(`Jogo ignorado (${nome}): JSON inválido — ${(e as Error).message}`)
      continue
    }
    if (!bruto || typeof bruto !== 'object' || !textoNaoVazio(bruto.id) || !textoNaoVazio(bruto.nome)) {
      console.warn(`Jogo ignorado (${nome}): faltam "id" ou "nome"`)
      continue
    }
    if (!urlHttps(bruto.url)) {
      console.warn(`Jogo ignorado (${nome}): "url" precisa ser https`)
      continue
    }
    const invalido = opcionaisValidos(bruto)
    if (invalido) {
      console.warn(`Jogo ignorado (${nome}): ${invalido}`)
      continue
    }
    if (vistos.has(bruto.id)) {
      console.warn(`Jogo ignorado (${nome}): id "${bruto.id}" repetido`)
      continue
    }
    vistos.add(bruto.id)
    jogos.push({ ...(bruto as Game), icone: typeof bruto.icone === 'string' ? bruto.icone : '' })
  }
  return jogos
}
