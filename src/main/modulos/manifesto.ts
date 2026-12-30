import { join } from 'node:path'
import type { ModuloPokeIdle } from '../../shared/modulos'

type Flags = Partial<Record<ModuloPokeIdle, boolean>>
export interface ScriptModulo { arquivo: string; quando: 'start' | 'idle' }

/**
 * Os content scripts do manifest.json da PokeIdle Hub v1.0.4, na ordem e no momento de lá
 * (document_start = 'start', document_idle = 'idle'), cada um com a condição de módulo que o injeta.
 * A ponte do Rotom (content_script.js) injetava items_db.js e injected.js por <script src>; aqui eles
 * vêm logo depois dela, nessa ordem.
 */
const SCRIPTS: { rel: string; quando: 'start' | 'idle'; se: (f: Flags) => boolean }[] = [
  // 1. auto-capture/src/*.js — MAIN, document_start
  { rel: 'auto-capture/src/hook.js', quando: 'start', se: (f) => nucleo(f) || !!f.chocadeira || !!f.pvpQuests },
  { rel: 'auto-capture/src/segundo-plano.js', quando: 'start', se: (f) => !!f.antiThrottle },
  { rel: 'auto-capture/src/captura-oculta.js', quando: 'start', se: (f) => !!f.autoCaptura },
  { rel: 'auto-capture/src/game.js', quando: 'start', se: nucleo },
  { rel: 'auto-capture/src/ritmo.js', quando: 'start', se: base },
  { rel: 'auto-capture/src/engine.js', quando: 'start', se: base },
  { rel: 'auto-capture/src/geo.js', quando: 'start', se: base },
  { rel: 'auto-capture/src/ui.js', quando: 'start', se: (f) => !!f.ondeCacar },
  { rel: 'auto-capture/src/auto.js', quando: 'start', se: (f) => !!f.ondeCacar },
  // Preços dos drops da sessão (do Hub): menor anúncio em gemas e cotação, para o valor dos drops no Resumo.
  { rel: 'precos-drops/precos-drops.js', quando: 'start', se: (f) => !!f.ondeCacar },
  // Comparador PvE (do Hub, não da extensão): motor e tela, depois do hook e do game.js de que dependem.
  { rel: 'comparador/motor.js', quando: 'start', se: (f) => !!f.comparador },
  { rel: 'comparador/comparador.js', quando: 'start', se: (f) => !!f.comparador },
  // Treinador de XP (do Hub): só precisa do hook (estado) e do game.js (espécies para a nota e os nomes).
  { rel: 'treinador/treinador.js', quando: 'start', se: (f) => !!f.treinador },
  // Chocadeira automática (do Hub): só precisa do hook (estado da conta, PIH.socket e PIH.enviar).
  { rel: 'chocadeira/chocadeira.js', quando: 'start', se: (f) => !!f.chocadeira },
  // Recompensas do PvP (do Hub): só precisa do hook (estado da conta, PIH.socket e PIH.enviar).
  { rel: 'pvp-quests/pvp-quests.js', quando: 'start', se: (f) => !!f.pvpQuests },
  // 3. content_script.js (ponte do Rotom Sniper) — document_start; depois catálogo e motor
  { rel: 'content_script.js', quando: 'start', se: (f) => !!f.rotomSniper },
  { rel: 'items_db.js', quando: 'start', se: (f) => !!f.rotomSniper },
  { rel: 'injected.js', quando: 'start', se: (f) => !!f.rotomSniper },
  // 2. auto-capture/content.js — document_idle
  { rel: 'auto-capture/content.js', quando: 'idle', se: (f) => !!f.autoCaptura },
  // 4. potencial — document_idle
  { rel: 'potencial/content.js', quando: 'idle', se: (f) => !!f.potencial },
  // 5. rate — MAIN, document_idle
  { rel: 'rate/rate.js', quando: 'idle', se: (f) => !!f.rate },
  { rel: 'rate/mercado.js', quando: 'idle', se: (f) => !!f.rate },
  // 6. voto/jogo.js e 8. voto/passe.js — document_idle (7. voto/idlehub.js é do idlehub.io: Task 22)
  { rel: 'voto/jogo.js', quando: 'idle', se: (f) => !!f.voto },
  { rel: 'voto/passe.js', quando: 'idle', se: (f) => !!f.passe }
]

/**
 * No manifest o ui.css vai com o content.js do Auto capturar (a caixa no jogo usa o estilo) e serve à tela do ui.js.
 * O Comparador PvE usa a moldura do painel dele (.pih-painel, .pih-btn…) e acrescenta o comparador.css.
 */
const CSS: { rel: string; se: (f: Flags) => boolean }[] = [
  { rel: 'auto-capture/src/ui.css', se: (f) => !!(f.ondeCacar || f.autoCaptura || f.comparador) },
  { rel: 'comparador/comparador.css', se: (f) => !!f.comparador },
  { rel: 'potencial/content.css', se: (f) => !!f.potencial },
  { rel: 'rate/rate.css', se: (f) => !!f.rate }
]

/** Hook do WebSocket, catálogo do jogo, ritmo, motor e geo: a base do Auto capturar e do "Onde caçar?". */
function base(f: Flags): boolean { return !!(f.autoCaptura || f.ondeCacar) }
/** Hook do WebSocket (o estado do jogador) e catálogo do jogo: a base, o Comparador PvE e o Treinador de XP. */
function nucleo(f: Flags): boolean { return base(f) || !!f.comparador || !!f.treinador }

/** Scripts a injetar, os 'start' antes dos 'idle'. */
export function scriptsDoPerfil(raiz: string, flags: Flags): ScriptModulo[] {
  const escolhidos = SCRIPTS.filter((s) => s.se(flags)).map((s) => ({ arquivo: join(raiz, s.rel), quando: s.quando }))
  return [...escolhidos.filter((s) => s.quando === 'start'), ...escolhidos.filter((s) => s.quando === 'idle')]
}

export function cssDoPerfil(raiz: string, flags: Flags): string[] {
  return CSS.filter((c) => c.se(flags)).map((c) => join(raiz, c.rel))
}
