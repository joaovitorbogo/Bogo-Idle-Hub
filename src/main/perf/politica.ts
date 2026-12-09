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
/** Economia máxima: oculta há 2 min fica parada (animações e rAF congelados) até reaparecer. */
const FPS_CONGELADA = 0

export interface OpcoesPolitica {
  focoId?: string
  hoverId?: string
  /** "Máximo de FPS do jogo" das Configurações. */
  teto?: number
  /** Aba de jogo da Grade: só estes perfis aparecem (ausente = todos). */
  ids?: string[]
  /** Ocultas há tempo bastante para a economia máxima (ver PerfGovernor). */
  congeladas?: Set<string>
}

export function politica(
  modo: ModoVisual,
  perfis: string[],
  opts: OpcoesPolitica
): AlvoView[] {
  if (perfis.length === 0) return []
  const { teto, congeladas, ...resto } = opts
  // Teto do usuário ("Máximo de FPS do jogo") e congelamento valem para todo modo, por cima da regra do modo.
  if (teto !== undefined || congeladas) {
    return politica(modo, perfis, resto).map((v) => ({
      ...v,
      fps: !v.visivel && congeladas?.has(v.perfilId) ? FPS_CONGELADA : Math.min(v.fps, teto ?? Infinity)
    }))
  }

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

  // grade: as da aba visíveis; a do mouse com som e 30 fps, as demais mudas a 5 fps; fora da aba, ocultas
  const naAba = opts.ids ? perfis.filter((id) => opts.ids!.includes(id)) : perfis
  const hover = opts.hoverId && naAba.includes(opts.hoverId) ? opts.hoverId : naAba[0]
  return perfis.map((perfilId) =>
    !naAba.includes(perfilId)
      ? { perfilId, visivel: false, fps: FPS_OCULTA, mudo: true }
      : perfilId === hover
      ? { perfilId, visivel: true, fps: FPS_HOVER, mudo: false }
      : { perfilId, visivel: true, fps: FPS_FUNDO, mudo: true }
  )
}
