// RAM do Hub por parte, para o monitor do topo: o que é jogo, o que é o próprio Hub.
import type { PartesMemoria } from '../../shared/ipc'

export interface ProcessoMedido { pid: number; type: string; ramMB: number }

/**
 * jogos: renderers das views de jogo; painel: o renderer da tela do Hub; gpu: processo de GPU;
 * principal: o processo do Electron (main); servicos: utilitários (rede, áudio, o farm da Twitch/Kick);
 * outros: o resto (janelas de login, cockpit, páginas de extensão).
 */
export function partesDaMemoria(lista: ProcessoMedido[], pids: { jogos: Set<number>; painel?: number }): PartesMemoria {
  const p: PartesMemoria = { jogos: 0, painel: 0, gpu: 0, principal: 0, servicos: 0, outros: 0 }
  for (const x of lista) {
    const k: keyof PartesMemoria = pids.jogos.has(x.pid) ? 'jogos'
      : x.pid === pids.painel ? 'painel'
        : x.type === 'GPU' ? 'gpu'
          : x.type === 'Browser' ? 'principal'
            : x.type === 'Utility' ? 'servicos'
              : 'outros'
    p[k] += x.ramMB
  }
  for (const k of Object.keys(p) as (keyof PartesMemoria)[]) p[k] = Math.round(p[k])
  return p
}
