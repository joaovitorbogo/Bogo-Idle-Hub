// Recarga automática periódica das contas (Configurações). A conta que está na tela não é recarregada:
// fica para quando sair dela.

/** Minutos; 0 = desligada. */
export const OPCOES_RECARGA_MIN = [0, 15, 30, 60, 120, 360, 720, 1440] as const

export function recargaValida(v: unknown): number {
  return typeof v === 'number' && (OPCOES_RECARGA_MIN as readonly number[]).includes(v) ? v : 0
}

export function deveRecarregar(s: { agora: number; ultima: number; minutos: number; visivel: boolean }): boolean {
  return s.minutos > 0 && !s.visivel && s.agora - s.ultima >= s.minutos * 60_000
}
