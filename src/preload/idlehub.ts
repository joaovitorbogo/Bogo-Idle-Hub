import { contextBridge, ipcRenderer, webFrame } from 'electron'
import { CANAL_MODULOS, CANAL_VOTO } from '../shared/ipc'
import { ID_EXTENSAO_MODULOS } from '../shared/modulos'
import { criarChromeShim } from './chrome-shim'

// Janela de voto do idlehub.io (aberta só pelo Hub, na partition da conta). O main entrega o código de
// voto/idlehub.js, sem alteração; ele roda no mundo da página com o mesmo shim `chrome` dos módulos, mas
// só o runtime.sendMessage funciona (vai para o canal de voto; storage e onMessage não existem aqui).
const codigo = ipcRenderer.sendSync(CANAL_VOTO.codigo) as string | null
if (codigo) {
  contextBridge.exposeInMainWorld('__bogoChrome', criarChromeShim({
    invoke: (canal, arg) => canal === CANAL_MODULOS.mensagem
      ? ipcRenderer.invoke(CANAL_VOTO.mensagem, arg)
      : Promise.reject(new Error('indisponível na janela de voto')),
    on: () => {}
  }, { extensaoId: ID_EXTENSAO_MODULOS }))
  // document_idle como no manifest: depois do DOM pronto (o script espera sozinho o formulário aparecer).
  document.addEventListener('DOMContentLoaded', () => {
    webFrame.executeJavaScript(`(function(chrome){\n${codigo}\n})(window.__bogoChrome)`)
      .catch((e: unknown) => console.error('[Bogo-Idle-Hub] voto no IdleHub falhou:', e))
  }, { once: true })
}
