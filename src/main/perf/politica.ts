// src/main/perf/politica.ts
// Política pura de fps/mudo/visibilidade por modo visual (spec §7). Sem efeitos colaterais.
import type { ModoVisual } from '../../shared/types'

export interface AlvoView {
  perfilId: string
  visivel: boolean
  fps: number
  mudo: boolean
}

const FPS_FOCO = 60
const FPS_HOVER = 30
const FPS_FUNDO = 5
const FPS_OCULTA = 1

export function politica(
  modo: ModoVisual,
  perfis: string[],
  opts: { focoId?: string; hoverId?: string; teto?: number }
): AlvoView[] {
  if (perfis.length === 0) return []
  // Teto do usuário ("Máximo de FPS do jogo"): vale para todo modo; abaixo dele a política decide.
  const teto = opts.teto
  if (teto !== undefined) return politica(modo, perfis, { focoId: opts.focoId, hoverId: opts.hoverId }).map((v) => ({ ...v, fps: Math.min(v.fps, teto) }))

  if (modo === 'painel') {
    return perfis.map((perfilId) => ({ perfilId, visivel: false, fps: FPS_OCULTA, mudo: true }))
  }

  if (modo === 'foco') {
    const foco = opts.focoId && perfis.includes(opts.focoId) ? opts.focoId : perfis[0]
    return perfis.map((perfilId) =>
      perfilId === foco
        ? { perfilId, visivel: true, fps: FPS_FOCO, mudo: false }
        : { perfilId, visivel: false, fps: FPS_OCULTA, mudo: true }
    )
  }

  // grade: todas visíveis; a do mouse com som e 30 fps, as demais mudas a 5 fps
  const hover = opts.hoverId && perfis.includes(opts.hoverId) ? opts.hoverId : perfis[0]
  return perfis.map((perfilId) =>
    perfilId === hover
      ? { perfilId, visivel: true, fps: FPS_HOVER, mudo: false }
      : { perfilId, visivel: true, fps: FPS_FUNDO, mudo: true }
  )
}
