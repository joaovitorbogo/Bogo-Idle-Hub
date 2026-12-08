// Pausa do farm (lógica pura, sem parentPort): guarda a última config e diz o que aplicar.
export class ControlePausa<T> {
  private ultima: T[] = []
  pausado = false

  /** Config nova: devolve a lista a aplicar agora, ou null se está pausado (fica guardada para a retomada). */
  config(contas: T[]): T[] | null {
    this.ultima = contas
    return this.pausado ? null : contas
  }

  /** Muda a pausa: devolve a lista a aplicar ([] ao pausar, a última config ao retomar) ou null se nada muda. */
  pausar(p: boolean): T[] | null {
    if (p === this.pausado) return null
    this.pausado = p
    return p ? [] : this.ultima
  }
}
