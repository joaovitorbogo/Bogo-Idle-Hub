// Estatísticas da sessão de hunt de cada conta (ver shared/sessao-jogo.ts). O preload da view manda o que achou
// no localStorage a cada 20 s; aqui ficam as amostras da última hora (1 por minuto) para o ritmo recente.
// Só na memória: a sessão em si continua guardada pelo jogo.
import { EventEmitter } from 'node:events'
import { escolherSessao, ritmos, type Amostra, type FormatoSessao, type ResumoSessao } from '../shared/sessao-jogo'
import type { DadosPlataformas } from '../shared/buffs'

const PASSO = 60_000
const GUARDAR = 70 * 60_000

interface Conta { nick: string; amostras: Amostra[]; formato: FormatoSessao }

/** Eventos: 'mudou' (sessão de hunt) e 'plataformas' (buffs e parceiros da Twitch/Kick). */
export class EstatisticasJogo extends EventEmitter {
  private readonly contas = new Map<string, Conta>()
  private readonly plat = new Map<string, DadosPlataformas>()

  constructor(private readonly agora: () => number = Date.now) { super() }

  /** Entradas cruas do localStorage da conta (chave/valor), o prefixo do jogo e o nick lido da página. */
  registrar(perfilId: string, prefixo: string, entradas: { chave: string; valor: string | null }[], nick?: string): void {
    const achou = escolherSessao(entradas, prefixo, nick)
    if (!achou) return
    const ts = this.agora()
    const c = this.contas.get(perfilId) ?? { nick: achou.nick, amostras: [], formato: achou.formato }
    c.nick = achou.nick
    c.formato = achou.formato
    const ultima = c.amostras.at(-1)
    // A última amostra a menos de 1 min da penúltima é "provisória": a nova toma o lugar dela. Assim a lista fica
    // com uma amostra por minuto e a última é sempre a mais fresca.
    const penultima = c.amostras.at(-2)
    if (ultima && penultima && ultima.ts - penultima.ts < PASSO) c.amostras[c.amostras.length - 1] = { ts, s: achou.sessao }
    else c.amostras.push({ ts, s: achou.sessao })
    while (c.amostras.length && c.amostras[0].ts < ts - GUARDAR) c.amostras.shift()
    this.contas.set(perfilId, c)
    this.emit('mudou')
  }

  amostras(perfilId: string): readonly Amostra[] { return this.contas.get(perfilId)?.amostras ?? [] }

  /** Buffs e parceiros (já saneados) que a view da conta leu do jogo. */
  registrarPlataformas(perfilId: string, dados: DadosPlataformas): void {
    this.plat.set(perfilId, dados)
    this.emit('plataformas')
  }

  plataformas(): Record<string, DadosPlataformas> { return Object.fromEntries(this.plat) }

  remover(perfilId: string): void {
    if (this.contas.delete(perfilId)) this.emit('mudou')
    if (this.plat.delete(perfilId)) this.emit('plataformas')
  }

  /** Esquece as contas fora da lista (perfil removido ou desligado). */
  manter(ids: readonly string[]): void {
    const ok = new Set(ids)
    let mudou = false
    for (const id of [...this.contas.keys()]) if (!ok.has(id)) { this.contas.delete(id); mudou = true }
    if (mudou) this.emit('mudou')
    let mudouPlat = false
    for (const id of [...this.plat.keys()]) if (!ok.has(id)) { this.plat.delete(id); mudouPlat = true }
    if (mudouPlat) this.emit('plataformas')
  }

  resumo(): Record<string, ResumoSessao> {
    const agora = this.agora()
    const r: Record<string, ResumoSessao> = {}
    for (const [id, c] of this.contas) {
      const ultima = c.amostras.at(-1)
      if (!ultima) continue
      r[id] = { nick: c.nick, ms: ultima.s.ms, atualizadoEm: ultima.ts, ritmos: ritmos(c.amostras, agora), formato: c.formato }
    }
    return r
  }
}
