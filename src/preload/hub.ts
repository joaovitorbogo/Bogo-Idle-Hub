import { contextBridge, ipcRenderer } from 'electron'

// API do painel (window.hub). Lista branca por prefixo: só canais "hub:" passam.
const PREFIXO = 'hub:'
const valido = (canal: unknown): canal is string => typeof canal === 'string' && canal.startsWith(PREFIXO)

contextBridge.exposeInMainWorld('hub', {
  invoke(canal: string, arg?: unknown): Promise<unknown> {
    if (!valido(canal)) return Promise.reject(new Error(`Canal recusado: ${String(canal)}`))
    return ipcRenderer.invoke(canal, arg)
  },
  send(canal: string, arg?: unknown): void {
    if (!valido(canal)) throw new Error(`Canal recusado: ${String(canal)}`)
    ipcRenderer.send(canal, arg)
  },
  on(canal: string, cb: (v: unknown) => void): () => void {
    if (!valido(canal)) throw new Error(`Canal recusado: ${String(canal)}`)
    const ouvinte = (_e: unknown, v: unknown) => cb(v)
    ipcRenderer.on(canal, ouvinte)
    return () => { ipcRenderer.removeListener(canal, ouvinte) }
  }
})
