// Economia máxima: a conta que fica fora da tela por 2 min passa a 0 fps (animações e rAF parados no
// limitador). Ela já não é desenhada quando oculta (a view sai da janela); isto corta o resto do trabalho
// de quadro que ainda sobrava na página. O jogo em si (WebSocket, timers, módulos) continua rodando.

export const ECONOMIA_MAXIMA_MS = 120_000

export class RelogioOcultas {
  private readonly desde = new Map<string, number>()

  /** Visível zera; oculta começa a contar (se ainda não contava); quem saiu da lista é esquecido. */
  atualizar(alvos: { perfilId: string; visivel: boolean }[], agora: number): void {
    const vistos = new Set<string>()
    for (const a of alvos) {
      vistos.add(a.perfilId)
      if (a.visivel) this.desde.delete(a.perfilId)
      else if (!this.desde.has(a.perfilId)) this.desde.set(a.perfilId, agora)
    }
    for (const id of [...this.desde.keys()]) if (!vistos.has(id)) this.desde.delete(id)
  }

  congeladas(agora: number, limiteMs = ECONOMIA_MAXIMA_MS): Set<string> {
    const r = new Set<string>()
    for (const [id, t] of this.desde) if (agora - t >= limiteMs) r.add(id)
    return r
  }
}
