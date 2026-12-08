import { existsSync } from 'node:fs'
import { join, parse } from 'node:path'
import { app, BrowserWindow, ipcMain, type DownloadItem, type IpcMainInvokeEvent, type Session } from 'electron'
import { CANAL_COCKPIT } from '../../shared/ipc'
import type { ProfileStore } from '../store/profile-store'
import type { ModulosHost } from './modulos-host'

export type AbaCockpit = 'sniper' | 'market'

/**
 * Para qual view um comando do Cockpit pode ir: só a da conta do próprio cockpit.
 * (Na extensão o comando ia para TODAS as abas do jogo e uma compra podia sair duplicada.)
 */
export function rotearComando(perfilDoCockpit: string, tabIdPedido: number, views: { perfilId: string; tabId: number }[]): number | null {
  const v = views.find((x) => x.tabId === tabIdPedido)
  return v && v.perfilId === perfilDoCockpit ? v.tabId : null
}

export interface DepsCockpit {
  store: ProfileStore
  /** Pasta com a cópia da extensão (modulos/pokeidle-hub). */
  raiz: string
  /** Caminho do preload cockpit.cjs. */
  preload: string
  /** false nos smokes: nada aparece na tela. */
  mostrar?: boolean
  /** Pasta dos downloads (exportar a config); padrão: Downloads do usuário. */
  pastaDownloads?: () => string
}

/** O Rotom Sniper Cockpit da extensão, uma janela por conta, falando com a view dessa conta. */
export class Cockpit {
  private readonly janelas = new Map<string, BrowserWindow>()
  private readonly sessoesComDownload = new WeakSet<Session>()

  constructor(private readonly host: ModulosHost, private readonly d: DepsCockpit) {
    host.registrarAcao('OPEN_COCKPIT', (perfilId) => { this.abrir(perfilId); return { ok: true } })
    ipcMain.handle(CANAL_COCKPIT.tabsQuery, (e) => {
      const perfilId = this.perfilDe(e)
      return this.host.viewsComModulos().filter((v) => v.perfilId === perfilId).map((v) => ({ id: v.tabId, url: 'https://pokeidle.io/app' }))
    })
    ipcMain.handle(CANAL_COCKPIT.tabsEnviar, async (e, p: { tabId?: unknown; msg?: unknown }) => {
      const perfilId = this.perfilDe(e)
      if (typeof p?.tabId !== 'number') return undefined
      const vista = rotearComando(perfilId, p.tabId, this.host.viewsComModulos())
      return vista === null ? undefined : this.host.enviarParaView(perfilId, p.msg)
    })
    // Conta removida: o cockpit dela fecha junto.
    d.store.on('mudou', () => {
      for (const [id, j] of this.janelas) if (!d.store.dados.perfis.some((p) => p.id === id) && !j.isDestroyed()) j.close()
    })
  }

  /** Abre (ou foca) o cockpit da conta. */
  abrir(perfilId: string, aba: AbaCockpit = 'sniper'): BrowserWindow {
    const perfil = this.d.store.dados.perfis.find((p) => p.id === perfilId)
    if (!perfil) throw new Error('Perfil não encontrado')
    const aberta = this.janelas.get(perfilId)
    if (aberta && !aberta.isDestroyed()) {
      if (this.d.mostrar !== false) {
        if (aberta.isMinimized()) aberta.restore()
        aberta.show()
        aberta.focus()
      }
      aberta.webContents.executeJavaScript(`typeof switchMainView==='function'&&switchMainView(${JSON.stringify(aba)})`).catch(() => { /* página ainda carregando */ })
      return aberta
    }
    const win = new BrowserWindow({
      width: 1160, height: 760, show: this.d.mostrar !== false, title: `Cockpit · ${perfil.apelido}`, backgroundColor: '#14161b', autoHideMenuBar: true,
      webPreferences: { preload: this.d.preload, sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'cockpit' }
    })
    win.removeMenu()
    const wc = win.webContents
    this.host.registrarJanela(wc, perfilId)
    this.janelas.set(perfilId, win)
    win.on('closed', () => { if (this.janelas.get(perfilId) === win) this.janelas.delete(perfilId) })
    // O título é fixo (qual conta); links/janelas novas da página não abrem nada.
    wc.on('page-title-updated', (ev) => ev.preventDefault())
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('will-navigate', (ev) => ev.preventDefault())
    // Exportar a config: Blob + <a download> vira download na sessão; salva em Downloads sem diálogo.
    // Uma vez por sessão (a sessão 'cockpit' é compartilhada entre as janelas): senão os ouvintes acumulam.
    if (!this.sessoesComDownload.has(wc.session)) {
      this.sessoesComDownload.add(wc.session)
      wc.session.on('will-download', (_e, item) => this.salvarDownload(item))
    }
    void win.loadFile(join(this.d.raiz, 'cockpit.html'), { query: { tab: aba } })
    return win
  }

  janelaDe(perfilId: string): BrowserWindow | undefined {
    const j = this.janelas.get(perfilId)
    return j && !j.isDestroyed() ? j : undefined
  }

  fecharTodas(): void { for (const j of this.janelas.values()) if (!j.isDestroyed()) j.close() }

  private perfilDe(e: IpcMainInvokeEvent): string {
    for (const [id, j] of this.janelas) if (!j.isDestroyed() && j.webContents === e.sender) return id
    throw new Error('Remetente não é um Cockpit')
  }

  private salvarDownload(item: DownloadItem): void {
    const pasta = this.d.pastaDownloads?.() ?? app.getPath('downloads')
    const { name, ext } = parse(item.getFilename().replace(/[\\/:*?"<>|]/g, '_') || 'cockpit.json')
    let alvo = join(pasta, name + ext)
    for (let i = 1; existsSync(alvo); i++) alvo = join(pasta, `${name} (${i})${ext}`)
    item.setSavePath(alvo)
  }
}
