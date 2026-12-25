import { app, session, type BrowserWindow } from 'electron'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ElectronChromeExtensions } from 'electron-chrome-extensions'
import type { Game } from '../shared/types'
import type { ProfileStore } from './store/profile-store'
import type { EventLog } from './store/event-log'
import type { GameViewManager } from './views/game-view-manager'
import type { ExtensionHost } from './extensions/extension-host'

// --smoke-ext: instala a ../pokeidle-hub e uma extensão-sonda num perfil temporário, abre uma página local e
// confere carga na sessão, service worker, chrome.power, chrome.storage, content scripts (MAIN e
// isolado, document_start), window.idleHub.report, ações da BarraConta, powerSaveBlocker e popup.

const SONDA_MANIFESTO = {
  manifest_version: 3, name: 'Sonda Bogo', version: '1.0',
  permissions: ['storage', 'power'],
  background: { service_worker: 'sw.js' },
  content_scripts: [
    { matches: ['file:///*'], js: ['main.js'], run_at: 'document_start', world: 'MAIN' },
    { matches: ['file:///*'], js: ['iso.js'], run_at: 'document_idle' }
  ]
}
const SONDA_SW = `chrome.storage.local.set({ sonda: 42 })
  .then(() => chrome.storage.local.get('sonda'))
  .then((r) => console.log('SONDA power=' + typeof chrome.power + '/' + typeof (chrome.power && chrome.power.requestKeepAwake) + ' storage=' + r.sonda))
  .catch((e) => console.log('SONDA erro ' + e))`
const SONDA_MAIN = `window.__sondaMain = document.readyState
window.__sondaIdleHub = typeof window.idleHub
if (window.idleHub) window.idleHub.report({ tipo: 'info', texto: 'sonda' })`
const SONDA_ISO = `document.documentElement.dataset.sondaIso = chrome.runtime && chrome.runtime.id ? 'ok' : 'sem-runtime'`

/** Página local e extensão-sonda no userData temporário; devolve o jogo para o catálogo. */
export function prepararSmokeExt(dir: string): Game {
  const sonda = join(dir, 'sonda')
  mkdirSync(sonda, { recursive: true })
  writeFileSync(join(dir, 'pagina.html'), '<!doctype html><title>smoke-ext</title><p>ok</p>')
  writeFileSync(join(sonda, 'manifest.json'), JSON.stringify(SONDA_MANIFESTO))
  writeFileSync(join(sonda, 'sw.js'), SONDA_SW)
  writeFileSync(join(sonda, 'main.js'), SONDA_MAIN)
  writeFileSync(join(sonda, 'iso.js'), SONDA_ISO)
  return { id: 'smoke-ext', nome: 'Smoke Ext', url: pathToFileURL(join(dir, 'pagina.html')).href, icone: '' }
}

interface DepsSmokeExt { store: ProfileStore; gvm: GameViewManager; ext: ExtensionHost; log: EventLog }
interface Popup { whenReady(): Promise<void>; browserWindow?: BrowserWindow; destroy(): void }

async function esperar<T>(f: () => T | undefined | Promise<T | undefined>, ms: number, falha: () => string): Promise<T> {
  const fim = Date.now() + ms
  for (;;) {
    const v = await f()
    if (v !== undefined && v !== false) return v
    if (Date.now() > fim) throw new Error(falha())
    await new Promise((ok) => setTimeout(ok, 100))
  }
}

/** Devolve o resumo do que foi verificado; lança com o primeiro item que falhou. */
export async function smokeExt(a: DepsSmokeExt, dir: string): Promise<string> {
  const pastaPoke = resolve(app.getAppPath(), '../pokeidle-hub')
  if (!existsSync(join(pastaPoke, 'manifest.json'))) throw new Error(`não achei a pokeidle-hub em ${pastaPoke}`)
  const poke = await a.ext.instalar(pastaPoke)
  const sonda = await a.ext.instalar(join(dir, 'sonda'))

  const perfil = { ...a.store.novoPerfil('smoke-ext', 'Smoke Ext'), extensoes: [poke.id, sonda.id] }
  const ses = session.fromPartition(perfil.partition)
  const logsSw: string[] = []
  ses.serviceWorkers.on('console-message', (_e, m) => logsSw.push(m.message))
  a.store.salvarPerfil(perfil) // 'mudou' → sincronizar → aplicar (extensões) → loadURL
  const view = a.gvm.view(perfil.id)
  if (!view) throw new Error('a view do perfil não foi criada')
  const wc = view.webContents
  await esperar(() => !wc.isLoading() && wc.getURL().startsWith('file:'), 15_000, () => `a página não carregou (${wc.getURL() || 'sem URL'})`)

  // 1. Extensões carregadas na sessão da partition.
  const carregadas = ses.extensions.getAllExtensions()
  const idPoke = carregadas.find((e) => e.name === 'PokeIdle Hub' && e.version === poke.versao)?.id
  if (!idPoke) throw new Error(`a pokeidle-hub não está carregada na sessão (carregadas: ${carregadas.map((e) => e.name).join(', ') || 'nenhuma'})`)
  if (!carregadas.some((e) => e.name === 'Sonda Bogo')) throw new Error('a sonda não está carregada na sessão')

  // 2. Service worker da pokeidle-hub rodando.
  const escopo = `chrome-extension://${idPoke}/`
  await esperar(() => Object.values(ses.serviceWorkers.getAllRunning()).some((w) => w.scope.startsWith(escopo)), 15_000,
    () => `o service worker da pokeidle-hub não subiu (rodando: ${Object.values(ses.serviceWorkers.getAllRunning()).map((w) => w.scope).join(', ') || 'nenhum'})`)

  // 3. chrome.power (nativo do Electron 45 ou o shim) e chrome.storage no service worker da sonda.
  const linha = await esperar(() => logsSw.find((m) => m.startsWith('SONDA ')), 15_000, () => 'a sonda não reportou do service worker')
  if (linha !== 'SONDA power=object/function storage=42') throw new Error(`service worker da sonda: ${linha}`)
  const erroPower = logsSw.find((m) => m.includes('anti-inatividade'))
  if (erroPower) throw new Error(`a pokeidle-hub falhou no chrome.power: ${erroPower}`)

  // 4. Content scripts: world MAIN em document_start (com window.idleHub) e mundo isolado com chrome.runtime.
  const cs = await esperar(async () => {
    const r = await wc.executeJavaScript('({ main: window.__sondaMain, idleHub: window.__sondaIdleHub, iso: document.documentElement.dataset.sondaIso })') as { main?: string; idleHub?: string; iso?: string }
    return r.iso ? r : undefined
  }, 10_000, () => 'o content script isolado da sonda não rodou')
  if (cs.main !== 'loading' || cs.idleHub !== 'object' || cs.iso !== 'ok') throw new Error(`content scripts da sonda: ${JSON.stringify(cs)}`)

  // 5. window.idleHub.report → evento 'ext' do perfil certo.
  await esperar(() => a.log.recentes({ perfilId: perfil.id, tipos: ['ext'] }).find((e) => e.texto === 'sonda'), 5000,
    () => 'o report da sonda não virou evento "ext"')

  // 6. Ações da BarraConta e powerSaveBlocker (pokeidle-hub e sonda pedem "power").
  const acao = a.ext.acoes(perfil.id).find((x) => x.extId === poke.id)
  if (!acao || acao.titulo !== 'PokeIdle Hub' || !acao.icone?.startsWith('data:image/png;base64,')) throw new Error(`ação da pokeidle-hub: ${JSON.stringify(acao)}`)
  if (!a.ext.acordado()) throw new Error('o powerSaveBlocker não foi ligado')

  // 7. Popup da pokeidle-hub com APIs de extensão.
  const lib = ElectronChromeExtensions.fromSession(ses)
  if (!lib) throw new Error('electron-chrome-extensions não foi criado para a sessão')
  const popup = await new Promise<Popup>((ok, falhou) => {
    const t = setTimeout(() => falhou(new Error('o popup não abriu')), 10_000)
    lib.once('browser-action-popup-created', (p: Popup) => { clearTimeout(t); ok(p) })
    try { a.ext.abrirPopup(perfil.id, poke.id, { x: 600, y: 0, width: 28, height: 28 }) } catch (e) { clearTimeout(t); falhou(e) }
  })
  await popup.whenReady()
  const pw = popup.browserWindow?.webContents
  const urlPopup = pw?.getURL() ?? ''
  const apiPopup = pw ? await pw.executeJavaScript('typeof chrome.runtime.sendMessage + "/" + typeof chrome.tabs.query') : ''
  popup.destroy()
  if (urlPopup !== `${escopo}popup.html` || apiPopup !== 'function/function') throw new Error(`popup: ${urlPopup} (${apiPopup})`)

  // 8. Remover o perfil solta a aba e destrói a view sem exceção (um erro aqui cai no uncaughtException → EXT FALHOU).
  a.store.removerPerfil(perfil.id)
  if (a.gvm.view(perfil.id)) throw new Error('a view do perfil removido continua aberta')
  await new Promise((ok) => setTimeout(ok, 500))

  return `pokeidle-hub ${idPoke}: carregada, service worker, ação e popup; perfil removido sem erro; sonda: chrome.power, chrome.storage, content scripts MAIN/isolado, idleHub.report`
}
