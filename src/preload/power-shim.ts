import { contextBridge } from 'electron'
// Rede de segurança para chrome.power: o Electron 45 já expõe a API (conferido no --smoke-ext), mas se uma
// versão não expuser, o service worker da extensão não quebra com TypeError. Quem segura o PC acordado é o
// main (powerSaveBlocker) quando uma extensão com "power" está ligada.
// Roda antes do preload do electron-chrome-extensions, que congela o objeto chrome.
// A função é serializada para o mundo do service worker: não pode usar nada de fora dela.
contextBridge.executeInMainWorld({
  func: () => {
    if (location.protocol !== 'chrome-extension:') return
    const chrome = (globalThis as any).chrome
    if (chrome && !chrome.power) chrome.power = { requestKeepAwake() {}, releaseKeepAwake() {} }
  }
})
