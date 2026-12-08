import { contextBridge, ipcRenderer, webFrame } from 'electron'
import { CANAL_MODULOS, CANAL_REPORT, type ReportExtensao, type RespostaScriptsModulos } from '../shared/ipc'
import { ID_EXTENSAO_MODULOS } from '../shared/modulos'
import { criarChromeShim } from './chrome-shim'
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

// Módulos PokeIdle: o main só devolve scripts para a view de um perfil PokeIdle (em https://pokeidle.io/*)
// sem a extensão PokeIdle Hub ligada. O shim `chrome` fica no mundo da página como __bogoChrome (o
// window.chrome do Chromium fica intacto) e cada script recebe o shim como parâmetro `chrome`.
// webFrame.executeJavaScript roda o texto no mundo da página sem passar pelo CSP do jogo (que barra
// eval e <script> inline) e, chamado aqui no corpo do preload, antes de qualquer script da página.
const modulos = ipcRenderer.sendSync(CANAL_MODULOS.scripts, location.href) as RespostaScriptsModulos | null
if (modulos && modulos.scripts.length > 0) {
  contextBridge.exposeInMainWorld('__bogoChrome', criarChromeShim({
    invoke: (canal, arg) => ipcRenderer.invoke(canal, arg),
    on: (canal, cb) => { ipcRenderer.on(canal, (_e, v) => cb(v)) }
  }, { extensaoId: ID_EXTENSAO_MODULOS }))
  const rodar = (codigo: string) => {
    webFrame.executeJavaScript(`(function(chrome){\n${codigo}\n})(window.__bogoChrome)`)
      .catch((e: unknown) => console.error('[Bogo-Idle-Hub] módulo PokeIdle falhou:', e))
  }
  for (const s of modulos.scripts) if (s.quando === 'start') rodar(s.codigo)
  const idle = modulos.scripts.filter((s) => s.quando === 'idle')
  if (idle.length > 0) document.addEventListener('DOMContentLoaded', () => { for (const s of idle) rodar(s.codigo) }, { once: true })
}
