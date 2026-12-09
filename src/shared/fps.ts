// "Máximo de FPS do jogo" (Configurações): teto para o fps que a política de desempenho dá a cada view.
// 60 = sem limite do Hub (a tela anda no ritmo do monitor).

export const OPCOES_FPS = [5, 10, 15, 30, 60] as const
/** O jogo é idle: as animações dele (brilhos, selos pulando) a 15 fps quase não se notam e custam bem menos. */
export const FPS_PADRAO = 15

/** Só as opções da tela; qualquer outra coisa (config antiga, import estranho) vira o padrão. */
export function fpsMaximoValido(v: unknown): number {
  return typeof v === 'number' && (OPCOES_FPS as readonly number[]).includes(v) ? v : FPS_PADRAO
}
