import { contextBridge, ipcRenderer } from 'electron'
import { CANAL_COCKPIT } from '../shared/ipc'
import { ID_EXTENSAO_MODULOS } from '../shared/modulos'
import { criarChromeShim } from './chrome-shim'

// Preload do Cockpit (janela file:// do Hub): o mesmo shim chrome dos módulos (storage por conta, runtime)
// mais chrome.tabs e chrome.windows mínimos. O main só deixa os comandos chegarem à view da conta deste cockpit.
const base = criarChromeShim(
  { invoke: (canal, arg) => ipcRenderer.invoke(canal, arg), on: (canal, cb) => { ipcRenderer.on(canal, (_e, v) => cb(v)) } },
  { extensaoId: ID_EXTENSAO_MODULOS }
)

/** Callback opcional + Promise, como no MV3; com callback a falha só vai ao console. */
function comCallback<T>(p: Promise<T>, cb: unknown): Promise<T | void> {
  if (typeof cb !== 'function') return p
  return p.then((v) => { cb(v); return v }, (e) => { console.error('[Bogo-Idle-Hub] cockpit:', e) })
}

const chrome = {
  ...base,
  tabs: {
    // Só a view da conta deste cockpit (a extensão listava todas as abas do jogo).
    query: (_info?: unknown, cb?: unknown) => {
      if (typeof _info === 'function') { cb = _info }
      return comCallback(ipcRenderer.invoke(CANAL_COCKPIT.tabsQuery), cb)
    },
    sendMessage: (tabId: number, msg: unknown, cb?: unknown) =>
      comCallback(ipcRenderer.invoke(CANAL_COCKPIT.tabsEnviar, { tabId, msg }), cb)
  },
  // O cockpit já é a janela do Hub: nada a criar/focar por aqui.
  windows: {
    getCurrent: (cb?: unknown) => comCallback(Promise.resolve({ id: 1, focused: true, type: 'popup' }), cb),
    update: (_id?: unknown, _info?: unknown, cb?: unknown) => comCallback(Promise.resolve({ id: 1 }), cb)
  }
}

// O Chromium já põe um `window.chrome` vazio na página (exposeInMainWorld('chrome') não o substituiria):
// expõe com outro nome e a página passa a enxergá-lo como `chrome`, antes de qualquer script dela.
contextBridge.exposeInMainWorld('__bogoChrome', chrome)
contextBridge.executeInMainWorld({
  func: () => {
    const w = window as any
    try { Object.defineProperty(w, 'chrome', { value: w.__bogoChrome, configurable: true, writable: true }) } catch { w.chrome = w.__bogoChrome }
  }
})
