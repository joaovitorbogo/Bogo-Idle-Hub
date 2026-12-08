import type { EventoHub, RegrasNotificacao } from '../../shared/types'

const HORA = 60 * 60000
const DEDUPE = 10 * 60000

/** Decide se um evento vira notificação e com que texto. */
export class FiltroNotificacao {
  private vistos = new Map<string, number>()
  private quedas = new Map<string, number[]>()
  private avisoQueda = new Map<string, number>()

  constructor(private regras: RegrasNotificacao, private agora: () => number) {}

  atualizar(regras: RegrasNotificacao): void { this.regras = regras }

  deveNotificar(e: EventoHub): string | null {
    const t = this.agora()
    if (e.tipo === 'caiu') {
      const aviso = this.avisoQuedas(e, t)
      if (aviso) return aviso
    }
    if (!this.regras.tipos[e.tipo]) return null
    const chave = `${e.tipo}|${e.perfilId ?? ''}|${e.contaId ?? ''}|${e.texto}`
    const ultimo = this.vistos.get(chave)
    if (ultimo !== undefined && t - ultimo < DEDUPE) return null
    this.vistos.set(chave, t)
    return e.texto
  }

  private avisoQuedas(e: EventoHub, t: number): string | null {
    const id = e.perfilId ?? ''
    const lista = (this.quedas.get(id) ?? []).filter((x) => t - x < HORA)
    lista.push(t)
    this.quedas.set(id, lista)
    const ultimoAviso = this.avisoQueda.get(id)
    if (lista.length >= this.regras.quedasPorHora && (ultimoAviso === undefined || t - ultimoAviso >= HORA)) {
      this.avisoQueda.set(id, t)
      return `Caiu ${lista.length} vezes na última hora`
    }
    return null
  }
}
