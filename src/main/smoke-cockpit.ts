import { existsSync, readdirSync } from 'node:fs'
import type { BrowserWindow, WebContents } from 'electron'
import { JOGO_POKEIDLE } from '../shared/modulos'
import type { Profile } from '../shared/types'
import type { Cockpit } from './modulos/cockpit'
import type { ModulosHost } from './modulos/modulos-host'
import type { StoreModulos } from './modulos/store-modulos'
import type { ProfileStore } from './store/profile-store'
import type { GameViewManager } from './views/game-view-manager'

// --smoke-cockpit: dois perfis PokeIdle (página data: do smoke-modulos) com o Rotom Sniper ligado. O
// runtime.sendMessage({ action: 'OPEN_COCKPIT' }) da página abre o cockpit da conta (janela com show:false);
// confere o elemento fixo do cockpit.html, o chrome.storage.local, o roteamento de chrome.tabs só para a
// conta do cockpit, reuso da janela, download do Exportar e o fechamento ao remover a conta.

interface DepsSmokeCockpit {
  store: ProfileStore; gvm: GameViewManager; modulos: ModulosHost; storeModulos: StoreModulos; cockpit: Cockpit
  /** Onde o "Exportar" deve salvar (pasta temporária do smoke). */
  dirDownloads: string
}

async function esperar<T>(f: () => T | undefined | false | Promise<T | undefined | false>, ms: number, falha: () => string): Promise<T> {
  const fim = Date.now() + ms
  for (;;) {
    const v = await f()
    if (v !== undefined && v !== false) return v
    if (Date.now() > fim) throw new Error(falha())
    await new Promise((ok) => setTimeout(ok, 100))
  }
}

const js = <T>(wc: WebContents, codigo: string): Promise<T> =>
  (wc.executeJavaScript(codigo) as Promise<T>).catch((e: Error) => { throw new Error(`${e.message} [em: ${codigo.slice(0, 70)}]`) })

function criarPerfil(a: DepsSmokeCockpit, apelido: string): Profile {
  const base = a.store.novoPerfil(JOGO_POKEIDLE, apelido)
  const perfil: Profile = { ...base, modulos: {
    autoCaptura: false, ondeCacar: false, comparador: false, rotomSniper: true, potencial: false, rate: false, passe: false, pvpQuests: false, voto: false, antiThrottle: false
  } }
  a.store.salvarPerfil(perfil)
  return perfil
}

export async function smokeCockpit(a: DepsSmokeCockpit): Promise<string> {
  const p1 = criarPerfil(a, 'Smoke A')
  const p2 = criarPerfil(a, 'Smoke B')
  const viewDe = (p: Profile) => {
    const v = a.gvm.view(p.id)
    if (!v) throw new Error(`a view de ${p.apelido} não foi criada`)
    return v.webContents
  }
  const w1 = viewDe(p1)
  const w2 = viewDe(p2)
  for (const wc of [w1, w2]) {
    await esperar(async () => !wc.isLoading() && (await js<string>(wc, 'document.readyState')) === 'complete', 15_000, () => 'a página do jogo não carregou')
  }
  await esperar(() => a.modulos.viewsComModulos().length === 2, 5000, () => 'as duas views com módulos não apareceram')

  // 1. OPEN_COCKPIT vindo da página abre o cockpit daquela conta (e só dela).
  const r = await js<{ ok?: boolean }>(w1, `window.__bogoChrome.runtime.sendMessage({ action: 'OPEN_COCKPIT' })`)
  if (r?.ok !== true) throw new Error(`OPEN_COCKPIT respondeu ${JSON.stringify(r)}`)
  const jan: BrowserWindow | undefined = a.cockpit.janelaDe(p1.id)
  if (!jan) throw new Error('o cockpit da conta A não abriu')
  if (a.cockpit.janelaDe(p2.id)) throw new Error('o cockpit da conta B abriu junto')
  if (jan.isVisible()) throw new Error('a janela do cockpit apareceu na tela durante o smoke')
  if (jan.getTitle() !== 'Cockpit · Smoke A') throw new Error(`título do cockpit: ${jan.getTitle()}`)
  const cw = jan.webContents
  cw.on('console-message', (e) => { if (e.level === 'error') console.log('CONSOLE-COCKPIT', e.message.slice(0, 200)) })
  await esperar(async () => !cw.isLoading() && (await js<string>(cw, 'document.readyState')) === 'complete', 15_000, () => 'o cockpit.html não terminou de carregar')

  // 2. Elemento fixo do cockpit.html e a aba pedida.
  const marca = await js<string>(cw, `document.querySelector('.brand-title')?.textContent ?? ''`)
  if (!marca.includes('Auto-Sniper')) throw new Error(`cockpit.html sem o título esperado: "${marca}"`)
  if (a.cockpit.abrir(p1.id) !== jan) throw new Error('abrir de novo deveria reusar a janela')

  // 3. chrome.storage.local do cockpit responde e é o do perfil dele (dos dois lados).
  a.storeModulos.set(p1.id, { smoke_marca: 'A' })
  a.storeModulos.set(p2.id, { smoke_marca: 'B' })
  const got = await js<{ smoke_marca?: string }>(cw, `Promise.resolve(chrome.storage.local.get(['smoke_marca'])).then((v) => JSON.parse(JSON.stringify(v)), (e) => ({ erro: String(e) }))`)
  if (got?.smoke_marca !== 'A') throw new Error(`chrome.storage.local.get respondeu ${JSON.stringify(got)}`)
  await js(cw, `Promise.resolve(chrome.storage.local.set({ smoke_do_cockpit: 42 })).then(() => 1)`)
  if (a.storeModulos.get(p1.id, 'smoke_do_cockpit').smoke_do_cockpit !== 42) throw new Error('o set do cockpit não chegou ao storage da conta')
  if (a.storeModulos.get(p2.id, 'smoke_do_cockpit').smoke_do_cockpit !== undefined) throw new Error('o set do cockpit vazou para outra conta')
  await js(cw, `window.__mudou = null; chrome.storage.onChanged.addListener((c) => { window.__mudou = c })`)
  a.storeModulos.set(p1.id, { smoke_marca: 'A2' })
  await esperar(() => js<boolean>(cw, `window.__mudou?.smoke_marca?.newValue === 'A2'`), 5000, () => 'o onChanged não chegou ao cockpit')

  // 4. Roteamento: tabs.query só devolve a view da conta do cockpit; sendMessage só chega nela.
  const tabs = await js<{ id: number; url: string }[]>(cw, `new Promise((ok) => chrome.tabs.query({}, ok))`)
  if (tabs.length !== 1 || tabs[0].id !== w1.id || tabs[0].url !== 'https://pokeidle.io/app') throw new Error(`tabs.query: ${JSON.stringify(tabs)}`)
  const ok1 = await js<unknown>(cw, `new Promise((ok) => chrome.tabs.sendMessage(${w1.id}, { action: 'FETCH_MY_LISTINGS' }, ok))`)
  if (JSON.stringify(ok1) !== JSON.stringify({ ok: true })) throw new Error(`sendMessage para a própria view respondeu ${JSON.stringify(ok1)}`)
  const outra = await js<unknown>(cw, `new Promise((ok) => chrome.tabs.sendMessage(${w2.id}, { action: 'FETCH_MY_LISTINGS' }, ok))`)
  if (outra !== undefined && outra !== null) throw new Error(`o comando chegou à view de outra conta: ${JSON.stringify(outra)}`)

  // 5. Exportar (Blob + <a download>) salva em Downloads sem diálogo.
  const antes = new Set(readdirSync(a.dirDownloads))
  await js(cw, `(() => { const u = URL.createObjectURL(new Blob(['{}'], { type: 'application/json' })); const l = document.createElement('a'); l.href = u; l.download = 'cockpit-smoke.json'; document.body.appendChild(l); l.click(); l.remove() })()`)
  await esperar(() => readdirSync(a.dirDownloads).some((f) => !antes.has(f) && f.startsWith('cockpit-smoke') && existsSync(`${a.dirDownloads}/${f}`)), 5000, () => 'o download do Exportar não foi salvo')

  // 6. Remover a conta fecha o cockpit dela.
  a.store.removerPerfil(p1.id)
  await esperar(() => jan.isDestroyed() || undefined, 5000, () => 'o cockpit não fechou ao remover a conta')
  a.store.removerPerfil(p2.id)

  return 'OPEN_COCKPIT da página, cockpit.html sem janela visível, storage por conta nos dois sentidos, tabs.query/sendMessage só na própria conta, janela reusada, download em Downloads e fecha ao remover a conta'
}
