import { app, BrowserWindow } from 'electron'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const aqui = dirname(fileURLToPath(import.meta.url))

app.setName('Bogo-Idle-Hub')

let janela: BrowserWindow | null = null

function criarJanela(): void {
  janela = new BrowserWindow({
    width: 1280,
    height: 800,
    backgroundColor: '#14161b',
    webPreferences: {
      preload: join(aqui, '../preload/hub.cjs'),
      contextIsolation: true,
      sandbox: true
    }
  })
  // Em dev o electron-vite expõe a URL do servidor; em produção carrega o arquivo gerado.
  if (process.env.ELECTRON_RENDERER_URL) {
    void janela.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void janela.loadFile(join(aqui, '../renderer/index.html'))
  }
  janela.on('closed', () => { janela = null })
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // Segunda instância: foca a janela já aberta.
  app.on('second-instance', () => {
    if (janela) {
      if (janela.isMinimized()) janela.restore()
      janela.focus()
    }
  })
  void app.whenReady().then(criarJanela)
  app.on('window-all-closed', () => app.quit())
}
