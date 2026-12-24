// Estatísticas da sessão de hunt de cada conta (ver shared/sessao-jogo.ts). O preload da view manda o que achou
// no localStorage a cada 20 s; aqui ficam as amostras da última hora (1 por minuto) para o ritmo recente.
// Só na memória: a sessão em si continua guardada pelo jogo.
import { EventEmitter } from 'node:events'
import { escolherSessao, nivelDoTexto, reiniciou, ritmos, type Amostra, type FormatoSessao, type ResumoSessao } from '../shared/sessao-jogo'
import type { DadosPlataformas } from '../shared/buffs'
import { CHAVE_PRECOS_DROPS, sanearPrecos, valorDosDrops, type PrecosDrops } from '../shared/valor-drops'

const PASSO = 60_000
const GUARDAR = 70 * 60_000

/**
 * `nivel`: o último nível lido; `nivelBase`: o do começo da sessão (o menor visto desde então); `precos`: os últimos
 * preços dos drops que a página gravou (shared/valor-drops.ts).
 */
interface Conta { nick: string; amostras: Amostra[]; formato: FormatoSessao; nivel?: number; nivelBase?: number; precos?: PrecosDrops }

/** Eventos: 'mudou' (sessão de hunt) e 'plataformas' (buffs e parceiros da Twitch/Kick). */
export class EstatisticasJogo extends EventEmitter {
  private readonly contas = new Map<string, Conta>()
  private readonly plat = new Map<string, DadosPlataformas>()

  constructor(private readonly agora: () => number = Date.now) { super() }

  /**
   * Entradas cruas do localStorage da conta (chave/valor), o prefixo do jogo, o nick e o texto do nível lidos da
   * página.
   */
  registrar(perfilId: string, prefixo: string, entradas: { chave: string; valor: string | null }[], nick?: string, nivelTexto?: string): void {
    const achou = escolherSessao(entradas, prefixo, nick)
    if (!achou) return
    const ts = this.agora()
    const c: Conta = this.contas.get(perfilId) ?? { nick: achou.nick, amostras: [], formato: achou.formato }
    const nivel = nivelDoTexto(nivelTexto) ?? achou.nivel
    const anterior = c.amostras.at(-1)
    if (c.nick !== achou.nick || (anterior && reiniciou(anterior.s, achou.sessao))) {
      // Outro personagem ou sessão zerada no jogo: os níveis da sessão contam de novo a partir de agora.
      c.nivel = nivel
      c.nivelBase = nivel
    } else if (nivel !== undefined) {
      c.nivel = nivel
      if (c.nivelBase === undefined || nivel < c.nivelBase) c.nivelBase = nivel
    }
    c.nick = achou.nick
    c.formato = achou.formato
    const precos = sanearPrecos(entradas.find((e) => e.chave === CHAVE_PRECOS_DROPS)?.valor)
    if (precos) c.precos = precos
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

  /** A sessão foi zerada pelo Hub: some do resumo até a próxima leitura, e os níveis contam de novo a partir dela. */
  zerar(perfilId: string): void {
    const c = this.contas.get(perfilId)
    if (!c) return
    c.amostras = []
    c.nivelBase = c.nivel
    this.emit('mudou')
  }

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
      if (c.nivel !== undefined) { r[id].nivel = c.nivel; r[id].niveisSessao = c.nivel - (c.nivelBase ?? c.nivel) }
      const valor = c.precos ? valorDosDrops(r[id].ritmos, c.precos) : null
      if (valor) r[id].valor = valor
    }
    return r
  }
}
