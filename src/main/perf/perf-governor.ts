import { EventEmitter } from 'node:events'
import { app, type WebContents, type WebContentsView } from 'electron'
import type { ModoVisual } from '../../shared/types'
import type { AmostraPerf, Uso } from '../../shared/ipc'
import { politica } from './politica'
import { layoutGrade, type Ret } from '../views/layout'
import type { GameViewManager } from '../views/game-view-manager'

const AMOSTRA_MS = 10_000
const GAP_GRADE = 4

export interface OpcoesArea { hoverId?: string; focoId?: string; celulas?: Record<string, Ret> }

interface Pedido { modo: ModoVisual; area: Ret; opts: OpcoesArea }

/**
 * Aplica a política de fps/mudo/visibilidade aos jogos e mede CPU/RAM por perfil.
 * Emite 'perf' (AmostraPerf) a cada 10 s depois de iniciar().
 */
export class PerfGovernor extends EventEmitter {
  private ultimo: Pedido = { modo: 'painel', area: { x: 0, y: 0, width: 0, height: 0 }, opts: {} }
  /** fps já enviado a cada webContents (por id), para não reenviar a cada movimento do mouse. */
  private readonly fpsEnviado = new Map<number, number>()
  private readonly fpsAlvo = new Map<string, number>()
  private timer?: ReturnType<typeof setInterval>

  /** `teto`: o "Máximo de FPS do jogo" das Configurações (lido a cada aplicar; mudou a config, o index reaplica). */
  constructor(private readonly gvm: GameViewManager, private readonly teto: () => number = () => 60) {
    super()
    // Recarregar a página zera o limitador (volta a 60 fps): reenvia o fps alvo a cada dom-ready.
    gvm.on('criada', (perfilId: string, view: WebContentsView) => {
      const wc = view.webContents
      wc.on('dom-ready', () => {
        const fps = this.fpsAlvo.get(perfilId)
        if (fps !== undefined) { this.fpsEnviado.delete(wc.id); this.enviarFps(wc, fps) }
      })
      wc.once('destroyed', () => this.fpsEnviado.delete(wc.id))
    })
    gvm.on('destruida', (perfilId: string) => this.fpsAlvo.delete(perfilId))
  }

  aplicar(modo: ModoVisual, area: Ret, opts: OpcoesArea = {}): void {
    this.ultimo = { modo, area, opts }
    const ids = this.gvm.ids()
    const alvos = politica(modo, ids, { focoId: opts.focoId, hoverId: opts.hoverId, teto: this.teto() })
    const rets: Record<string, Ret> = {}
    if (modo === 'grade') {
      const grade = layoutGrade(area, ids.length, GAP_GRADE)
      ids.forEach((id, i) => { rets[id] = opts.celulas?.[id] ?? grade[i] })
    } else if (modo === 'foco') {
      for (const a of alvos) if (a.visivel) rets[a.perfilId] = area
    }
    this.gvm.aplicar(alvos, rets)
    for (const a of alvos) {
      const wc = this.gvm.view(a.perfilId)?.webContents
      if (!wc || wc.isDestroyed()) continue
      this.fpsAlvo.set(a.perfilId, a.fps)
      this.enviarFps(wc, a.fps)
      if (wc.isAudioMuted() !== a.mudo) wc.setAudioMuted(a.mudo)
    }
  }

  /** Reaplica o último pedido do painel (depois de views criadas/destruídas). */
  reaplicar(): void {
    this.aplicar(this.ultimo.modo, this.ultimo.area, this.ultimo.opts)
  }

  iniciar(): void {
    this.timer ??= setInterval(() => {
      try { this.emit('perf', this.amostrar()) } catch (e) { console.error('Falha ao medir CPU/RAM:', e) }
    }, AMOSTRA_MS)
  }

  parar(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
  }

  /** Soma memória (KB→MB) e CPU de todos os processos e por perfil (pid da view). Memória = privada (Windows),
   *  como no Gerenciador de Tarefas: o working set conta as DLLs compartilhadas uma vez POR processo e, com 8-9
   *  processos, mostrava ~1,7 GB para ~0,95 GB de memória realmente do Hub. */
  amostrar(): AmostraPerf {
    const porPid = new Map<number, Uso>()
    const total: Uso = { ramMB: 0, cpu: 0 }
    for (const p of app.getAppMetrics()) {
      const uso = { ramMB: (p.memory.privateBytes ?? p.memory.workingSetSize) / 1024, cpu: p.cpu.percentCPUUsage }
      porPid.set(p.pid, uso)
      total.ramMB += uso.ramMB
      total.cpu += uso.cpu
    }
    const porPerfil: Record<string, Uso> = {}
    for (const id of this.gvm.ids()) {
      const wc = this.gvm.view(id)?.webContents
      if (!wc || wc.isDestroyed()) continue
      const uso = porPid.get(wc.getOSProcessId())
      porPerfil[id] = uso ? arred(uso) : { ramMB: 0, cpu: 0 }
    }
    return { total: arred(total), porPerfil }
  }

  private enviarFps(wc: WebContents, fps: number): void {
    if (this.fpsEnviado.get(wc.id) === fps) return
    this.fpsEnviado.set(wc.id, fps)
    wc.send('perf:fps', fps)
  }
}

function arred(u: Uso): Uso {
  return { ramMB: Math.round(u.ramMB), cpu: Math.round(u.cpu * 10) / 10 }
}
