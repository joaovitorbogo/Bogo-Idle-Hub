import { contextBridge, ipcRenderer, webFrame } from 'electron'
import { CANAL_MODULOS, CANAL_PLATAFORMAS, CANAL_REPORT, CANAL_SESSAO, type ConfigSessaoView, type DadosSessaoView, type ReportExtensao, type RespostaScriptsModulos } from '../shared/ipc'
import { ID_EXTENSAO_MODULOS } from '../shared/modulos'
import { criarChromeShim } from './chrome-shim'
import { instalarLimitadorFps } from '../shared/limitador-fps'
import { instalarObservadorPlataformas } from '../shared/observador-plataformas'
import { compactarSessao } from '../shared/sessao-jogo'
import { CHAVE_PRECOS_DROPS } from '../shared/valor-drops'
// Limitador de fps no mundo da página (rAF e animações CSS infinitas): fps controlado pelo main.
contextBridge.executeInMainWorld({ func: instalarLimitadorFps })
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

// Sessão de hunt (relatório): o jogo guarda os contadores no localStorage da própria origem, que o preload também
// enxerga. setTimeout (e não rAF) para continuar lendo com a conta oculta. Página sem localStorage (data:) é ignorada.
const sessao = ipcRenderer.sendSync(CANAL_SESSAO.config, location.href) as ConfigSessaoView | null
// Buffs e parceiros da Twitch/Kick (PokeIdle): o observador fica no mundo da página e manda o recorte por aqui.
if (sessao?.plataformas) {
  contextBridge.exposeInMainWorld('__bogoPlataformas', (s: unknown) => {
    if (typeof s === 'string' && s.length <= 100_000) ipcRenderer.send(CANAL_PLATAFORMAS, s)
  })
  contextBridge.executeInMainWorld({ func: instalarObservadorPlataformas })
}
if (sessao) {
  const ler = () => {
    try {
      const entradas: DadosSessaoView['entradas'] = []
      for (let i = 0; i < localStorage.length && entradas.length < 19; i++) {
        const chave = localStorage.key(i)
        if (!chave?.startsWith(sessao.prefixo)) continue
        const valor = localStorage.getItem(chave)
        entradas.push({ chave, valor: valor === null ? null : compactarSessao(valor) })
      }
      // Preços dos drops que o precos-drops.js grava (PokeIdle): o main tira deles o valor da sessão em gemas e US$.
      const precos = entradas.length ? localStorage.getItem(CHAVE_PRECOS_DROPS) : null
      if (precos && precos.length <= 10_000) entradas.push({ chave: CHAVE_PRECOS_DROPS, valor: precos })
      if (entradas.length) {
        const texto = (sel?: string) => (sel ? document.querySelector(sel)?.textContent?.trim().slice(0, 64) || undefined : undefined)
        ipcRenderer.send(CANAL_SESSAO.dados, { nick: texto(sessao.seletorNick), nivel: texto(sessao.seletorNivel), entradas } satisfies DadosSessaoView)
      }
    } catch { /* sem localStorage nesta página */ }
    setTimeout(ler, 20_000)
  }
  setTimeout(ler, 5_000)
}
