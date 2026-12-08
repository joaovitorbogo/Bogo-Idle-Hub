import { EventEmitter } from 'node:events'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import type { EventoHub, TipoEvento } from '../../shared/types'
import { type Relogio, diaLocal, relogioReal } from '../../shared/relogio'

const MAX_EM_MEMORIA = 5000
const LIMITE_PADRAO = 200
const PADRAO_ARQUIVO = /^(\d{4})-(\d{2})-(\d{2})\.jsonl$/

export interface ResumoDia {
  data: string
  quedas: number
  recargas: number
  pontos: number
  bonus: number
  trocasOk: number
  trocasFalhas: number
  porPerfil: Record<string, { quedas: number }>
  porConta: Record<string, { pontos: number; trocasOk: number }>
}

const dataLocal = diaLocal

export class EventLog extends EventEmitter {
  private dia: string
  private eventos: EventoHub[] = []

  constructor(private readonly dir: string, private readonly relogio: Relogio = relogioReal) {
    super()
    mkdirSync(dir, { recursive: true })
    this.dia = dataLocal(relogio.agora())
    this.eventos = this.lerDia(this.dia).slice(-MAX_EM_MEMORIA)
  }

  registrar(e: Omit<EventoHub, 'ts'> & { ts?: number }): EventoHub {
    this.atualizarDia()
    const evento: EventoHub = { ...e, ts: e.ts ?? this.relogio.agora() }
    // Disco cheio, EPERM ou antivírus travando o arquivo não pode derrubar quem registra: o evento segue em memória.
    try { appendFileSync(join(this.dir, `${this.dia}.jsonl`), JSON.stringify(evento) + '\n') } catch (e) {
      console.warn('EventLog: não gravou o evento:', (e as Error).message)
    }
    this.eventos.push(evento)
    if (this.eventos.length > MAX_EM_MEMORIA) this.eventos.splice(0, this.eventos.length - MAX_EM_MEMORIA)
    this.emit('evento', evento)
    return evento
  }

  recentes(filtro: { perfilId?: string; contaId?: string; tipos?: TipoEvento[]; limite?: number } = {}): EventoHub[] {
    this.atualizarDia()
    const { perfilId, contaId, tipos, limite = LIMITE_PADRAO } = filtro
    return this.eventos
      .filter((e) =>
        (perfilId === undefined || e.perfilId === perfilId) &&
        (contaId === undefined || e.contaId === contaId) &&
        (tipos === undefined || tipos.includes(e.tipo)))
      .slice(-limite)
      .reverse()
  }

  /** Trocas ok de hoje por regra numa conta (diagnósticos não têm regraId e ficam de fora). */
  trocasHoje(contaId: string): { dia: string; porRegra: Record<string, number> } {
    this.atualizarDia()
    const porRegra: Record<string, number> = {}
    for (const e of this.eventos) {
      if (e.tipo === 'troca_ok' && e.contaId === contaId && e.regraId) porRegra[e.regraId] = (porRegra[e.regraId] ?? 0) + 1
    }
    return { dia: this.dia, porRegra }
  }

  resumoDoDia(): ResumoDia {
    this.atualizarDia()
    const r: ResumoDia = {
      data: this.dia, quedas: 0, recargas: 0, pontos: 0, bonus: 0, trocasOk: 0, trocasFalhas: 0,
      porPerfil: {}, porConta: {}
    }
    const conta = (id: string) => (r.porConta[id] ??= { pontos: 0, trocasOk: 0 })
    for (const e of this.lerDia(this.dia)) {
      const valor = e.valor ?? 0
      switch (e.tipo) {
        case 'caiu':
          r.quedas++
          if (e.perfilId) (r.porPerfil[e.perfilId] ??= { quedas: 0 }).quedas++
          break
        case 'recarregou':
          r.recargas++
          break
        case 'pontos':
          r.pontos += valor
          if (e.contaId) conta(e.contaId).pontos += valor
          break
        case 'bonus':
          r.bonus++
          r.pontos += valor
          if (e.contaId) conta(e.contaId).pontos += valor
          break
        case 'troca_ok':
          r.trocasOk++
          if (e.contaId) conta(e.contaId).trocasOk++
          break
        case 'troca_falhou':
          r.trocasFalhas++
          break
      }
    }
    return r
  }

  /** Apaga arquivos AAAA-MM-DD.jsonl com data anterior a N dias atrás (chamado no boot). */
  limparAntigos(dias: number): void {
    const hoje = new Date(this.relogio.agora())
    const corte = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - dias).getTime()
    for (const nome of readdirSync(this.dir)) {
      const m = PADRAO_ARQUIVO.exec(nome)
      if (!m) continue
      const data = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime()
      if (data < corte) unlinkSync(join(this.dir, nome))
    }
  }

  /** Se a data local mudou, começa o arquivo e a memória do novo dia. */
  private atualizarDia(): void {
    const hoje = dataLocal(this.relogio.agora())
    if (hoje !== this.dia) {
      this.dia = hoje
      this.eventos = []
    }
  }

  /** Lê o JSONL de um dia, ignorando linhas corrompidas. */
  private lerDia(dia: string): EventoHub[] {
    const arq = join(this.dir, `${dia}.jsonl`)
    if (!existsSync(arq)) return []
    const out: EventoHub[] = []
    for (const linha of readFileSync(arq, 'utf8').split('\n')) {
      if (!linha.trim()) continue
      try { out.push(JSON.parse(linha) as EventoHub) } catch { /* linha corrompida: pula */ }
    }
    return out
  }
}
