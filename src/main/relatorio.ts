// Relatório flutuante: janela pequena sempre por cima (ou faixa mini no canto) com o resumo de cada conta.
// Carrega o mesmo bundle do painel com #relatorio; o preload é o do painel, mas o main só aceita dela os
// canais de leitura (ver ipc-handlers) e as ações do próprio relatório.
import { BrowserWindow, screen, type WebContents } from 'electron'
import { join } from 'node:path'

const NORMAL = { width: 700, height: 540 }
const MINI = { width: 420, height: 46 }

export class JanelaRelatorio {
  private janela: BrowserWindow | null = null
  private mini = false

  /** `oculta`: nunca aparece na tela (--screenshot); só para capturar a página. */
  constructor(private readonly aqui: string, private readonly aoFechar: () => void = () => {}, private readonly oculta = false) {}

  webContents(): WebContents | undefined {
    return this.janela && !this.janela.isDestroyed() ? this.janela.webContents : undefined
  }

  aberto(): boolean { return !!this.webContents() }

  alternar(): void { if (this.aberto()) this.fechar(); else this.abrir() }

  abrir(): void {
    if (this.janela && !this.janela.isDestroyed()) { if (!this.oculta) this.janela.showInactive(); return }
    const area = screen.getPrimaryDisplay().workArea
    const t = this.mini ? MINI : NORMAL
    const w = new BrowserWindow({
      ...t, x: area.x + area.width - t.width - 16, y: area.y + area.height - t.height - 16,
      minWidth: 300, minHeight: MINI.height, frame: false, alwaysOnTop: true, skipTaskbar: true, resizable: true,
      maximizable: false, fullscreenable: false, show: false, backgroundColor: '#14161b', title: 'Bogo-Idle-Hub — Relatório',
      webPreferences: { preload: join(this.aqui, '../preload/hub.cjs'), contextIsolation: true, sandbox: true, backgroundThrottling: true }
    })
    w.setAlwaysOnTop(true, 'floating')
    if (!this.oculta) w.once('ready-to-show', () => w.showInactive())
    w.on('closed', () => { if (this.janela === w) this.janela = null; this.aoFechar() })
    if (process.env.ELECTRON_RENDERER_URL) void w.loadURL(`${process.env.ELECTRON_RENDERER_URL}#relatorio`)
    else void w.loadFile(join(this.aqui, '../renderer/index.html'), { hash: 'relatorio' })
    this.janela = w
  }

  fechar(): void {
    if (this.janela && !this.janela.isDestroyed()) this.janela.close()
    this.janela = null
  }

  /** Mini: só a faixa com os totais, mantendo o canto de baixo onde estava. */
  alternarMini(): boolean {
    this.mini = !this.mini
    const w = this.janela
    if (w && !w.isDestroyed()) {
      const b = w.getBounds()
      const alt = this.mini ? MINI.height : NORMAL.height
      w.setBounds({ x: b.x, y: b.y + b.height - alt, width: b.width, height: alt })
    }
    return this.mini
  }

  ehMini(): boolean { return this.mini }
}
