import { contextBridge, ipcRenderer } from 'electron'
import { CANAL_REPORT, type ReportExtensao } from '../shared/ipc'
// Limitador de rAF no mundo da página: fps controlado pelo main.
// A função é serializada para o mundo da página: não pode usar nada de fora dela.
contextBridge.executeInMainWorld({
  func: () => {
    const original = window.requestAnimationFrame.bind(window)
    const cancelOriginal = window.cancelAnimationFrame.bind(window)
    let fps = 60, ultimo = 0, seq = 0
    const pendentes = new Map<number, number>()
    ;(window as any).__bogoSetFps = (n: number) => { fps = n }
    window.requestAnimationFrame = (cb: FrameRequestCallback) => {
      const id = ++seq
      const tick = (t: number) => {
        // Todos os callbacks de um mesmo quadro recebem o mesmo t: liberar o quadro inteiro
        // (t === ultimo) evita que um laço de rAF deixe os outros sem nenhum quadro.
        // A folga de 2 ms evita perder o quadro por ruído de arredondamento (30 fps virando 20).
        if (fps >= 60 || t === ultimo || t - ultimo >= 1000 / fps - 2) { ultimo = t; pendentes.delete(id); cb(t) }
        else pendentes.set(id, original(tick))
      }
      pendentes.set(id, original(tick))
      return id
    }
    window.cancelAnimationFrame = (id: number) => { const r = pendentes.get(id); if (r) cancelOriginal(r); pendentes.delete(id) }
  }
})
ipcRenderer.on('perf:fps', (_e, fps: number) => {
  contextBridge.executeInMainWorld({ func: (n: number) => (window as any).__bogoSetFps?.(n), args: [fps] })
})
// window.idleHub para extensões e content scripts (inclusive world MAIN): report vira evento 'ext' no Histórico.
// Só campos simples atravessam (nada de objetos da página); o main valida de novo.
contextBridge.exposeInMainWorld('idleHub', {
  versao: 1,
  report: (r: ReportExtensao) => {
    const valor = typeof r?.valor === 'number' && Number.isFinite(r.valor) ? r.valor : undefined
    ipcRenderer.send(CANAL_REPORT, { tipo: String(r?.tipo ?? ''), texto: String(r?.texto ?? '').slice(0, 500), valor })
  }
})
