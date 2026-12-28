import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CHAVE_AUTO_HUNT, CHAVE_AUTO_LIMITE, mesclarAutoHunt } from '../../shared/auto-hunt'
import { CHAVE_PULSO } from '../../shared/pulso'
import { CHAVE_RI_ESTADO } from '../../shared/rubinidle'

export type Mudancas = Record<string, { oldValue?: unknown; newValue?: unknown }>
type Dados = Record<string, unknown>

/** O id vira nome de arquivo: nada de separador nem "..". */
const ID_OK = /^[A-Za-z0-9_-]{1,100}$/

const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
/** Chaves que nunca vão para o disco (valem só enquanto o Hub está aberto): mudam a cada poucos segundos ou minutos. */
const SO_MEMORIA: ReadonlySet<string> = new Set([CHAVE_PULSO, CHAVE_RI_ESTADO, CHAVE_AUTO_LIMITE])

/**
 * O chrome.storage.local dos módulos PokeIdle, um por perfil, em `<dir>/<perfilId>.json`.
 * Escrita síncrona e atômica (tmp + rename): um set termina antes do próximo começar, então nenhuma
 * atualização se perde entre dois pedidos da página.
 * Evento 'mudou' (perfilId, changes) — só com as chaves cujo valor mudou, no formato do chrome.storage.onChanged.
 */
export class StoreModulos extends EventEmitter {
  private readonly cache = new Map<string, Dados>()

  constructor(private readonly dir: string) { super() }

  /** null = tudo; string/array = só essas chaves (as que existem); objeto = essas, com os valores do objeto como padrão. */
  get(perfilId: string, chaves: null | string | string[] | Record<string, unknown>): Record<string, unknown> {
    const d = this.dados(perfilId)
    let out: Dados
    if (chaves === null || chaves === undefined) out = { ...d }
    else if (typeof chaves === 'string') out = chaves in d ? { [chaves]: d[chaves] } : {}
    else if (Array.isArray(chaves)) out = Object.fromEntries(chaves.filter((k) => k in d).map((k) => [k, d[k]]))
    else out = Object.fromEntries(Object.entries(chaves).map(([k, padrao]) => [k, k in d ? d[k] : padrao]))
    return structuredClone(out)
  }

  set(perfilId: string, itens: Record<string, unknown>): void {
    const d = this.dados(perfilId)
    const mudancas: Mudancas = {}
    // A config do Auto Hunt é fundida por campo (e por item em `regras`): Hub e jogo gravam só o que mudaram.
    if (itens && CHAVE_AUTO_HUNT in itens) itens = { ...itens, [CHAVE_AUTO_HUNT]: mesclarAutoHunt(d[CHAVE_AUTO_HUNT], itens[CHAVE_AUTO_HUNT]) }
    for (const [k, v] of Object.entries(itens ?? {})) {
      if (v === undefined || (k in d && igual(d[k], v))) continue
      mudancas[k] = k in d ? { oldValue: d[k], newValue: structuredClone(v) } : { newValue: structuredClone(v) }
      d[k] = structuredClone(v)
    }
    this.concluir(perfilId, d, mudancas)
  }

  remove(perfilId: string, chaves: string | string[]): void {
    const d = this.dados(perfilId)
    const mudancas: Mudancas = {}
    for (const k of typeof chaves === 'string' ? [chaves] : chaves ?? []) {
      if (!(k in d)) continue
      mudancas[k] = { oldValue: d[k] }
      delete d[k]
    }
    this.concluir(perfilId, d, mudancas)
  }

  /** Perfil removido: some com o arquivo (sem evento). */
  apagarPerfil(perfilId: string): void {
    this.cache.delete(perfilId)
    if (ID_OK.test(perfilId)) rmSync(this.arquivo(perfilId), { force: true })
  }

  private concluir(perfilId: string, d: Dados, mudancas: Mudancas): void {
    const chaves = Object.keys(mudancas)
    if (chaves.length === 0) return
    // Só chaves de memória (o pulso de cada minuto, o estado do Rubinidle, o limite da Outland): não vale reescrever o arquivo da conta por elas.
    if (chaves.some((k) => !SO_MEMORIA.has(k))) {
      mkdirSync(this.dir, { recursive: true })
      const arq = this.arquivo(perfilId)
      const gravar = Object.fromEntries(Object.entries(d).filter(([k]) => !SO_MEMORIA.has(k)))
      writeFileSync(arq + '.tmp', JSON.stringify(gravar))
      renameSync(arq + '.tmp', arq)
    }
    this.emit('mudou', perfilId, structuredClone(mudancas))
  }

  private arquivo(perfilId: string): string {
    if (!ID_OK.test(perfilId)) throw new Error(`Id de perfil inválido: ${perfilId}`)
    return join(this.dir, `${perfilId}.json`)
  }

  private dados(perfilId: string): Dados {
    const em = this.cache.get(perfilId)
    if (em) return em
    const arq = this.arquivo(perfilId)
    let d: Dados = {}
    if (existsSync(arq)) {
      try {
        const bruto = JSON.parse(readFileSync(arq, 'utf8')) as unknown
        if (bruto && typeof bruto === 'object' && !Array.isArray(bruto)) d = bruto as Dados
      } catch {
        // Arquivo corrompido: guarda de lado e começa vazio (os módulos usam os próprios padrões).
        try { renameSync(arq, arq + '.corrompido') } catch { /* ignora */ }
      }
    }
    this.cache.set(perfilId, d)
    return d
  }
}
