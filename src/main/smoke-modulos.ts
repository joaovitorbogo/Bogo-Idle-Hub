import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { WebContents } from 'electron'
import type { Game, Profile } from '../shared/types'
import { JOGO_POKEIDLE } from '../shared/modulos'
import type { ProfileStore } from './store/profile-store'
import type { GameViewManager } from './views/game-view-manager'
import type { ModulosHost } from './modulos/modulos-host'
import type { ServicoVoto } from './modulos/voto'
import type { StoreModulos } from './modulos/store-modulos'

// --smoke-modulos: perfil PokeIdle temporário numa página data: com CSP (só script com nonce). O <script>
// inline do <head> anota se o barramento __pokeidleHunt e o WebSocket do hook já existiam (start antes da
// página); depois confere idle, CSS, storage nos dois sentidos, runtime.sendMessage/enviarParaView,
// liga/desliga com e sem recarga, powerSaveBlocker e a limpeza ao remover o perfil.

const SONDA = `window.__smoke = {
  hunt: typeof globalThis.__pokeidleHunt, hook: !!(globalThis.__pokeidleHunt && globalThis.__pokeidleHunt.hookInstalado),
  ws: WebSocket.name, rotom: typeof window.getRotomItem, estado: document.readyState };`
const PAGINA = '<!doctype html><html><head><meta charset="utf-8">' +
  `<meta http-equiv="Content-Security-Policy" content="script-src 'nonce-bogo'">` +
  `<script nonce="bogo">${SONDA}</script><title>smoke-modulos</title></head><body><p>ok</p></body></html>`

/** O jogo PokeIdle do catálogo passa a abrir a página local (só no userData temporário do smoke). */
export function prepararSmokeModulos(catalogo: Game[]): void {
  const i = catalogo.findIndex((g) => g.id === JOGO_POKEIDLE)
  if (i < 0) throw new Error('o jogo pokeidle não está no catálogo')
  catalogo[i] = { ...catalogo[i], url: 'data:text/html;charset=utf-8,' + encodeURIComponent(PAGINA), heartbeat: undefined }
}

/** Página que imita o formulário de voto do idlehub.io (token já preenchido): o voto conclui sozinho. */
const PAGINA_VOTO = '<!doctype html><html><body><form class="form-voto"><input name="jogador" value="Ash Ketchum">' +
  '<input name="cf-turnstile-response" value="token"><button type="submit">Votar</button><p class="resultado-voto"></p></form>' +
  `<script>document.querySelector('form').addEventListener('submit',function(e){e.preventDefault();document.querySelector('.resultado-voto').textContent='Voto registrado!'})</script></body></html>`
/** No smoke a janela de voto abre esta página local, nunca o idlehub.io. */
export const urlVotoSmoke = (): string => 'data:text/html;charset=utf-8,' + encodeURIComponent(PAGINA_VOTO)

interface DepsSmokeModulos { store: ProfileStore; gvm: GameViewManager; modulos: ModulosHost; voto: ServicoVoto; storeModulos: StoreModulos; dirModulos: string }

async function esperar<T>(f: () => T | undefined | false | Promise<T | undefined | false>, ms: number, falha: () => string): Promise<T> {
  const fim = Date.now() + ms
  for (;;) {
    const v = await f()
    if (v !== undefined && v !== false) return v
    if (Date.now() > fim) throw new Error(falha())
    await new Promise((ok) => setTimeout(ok, 100))
  }
}

const js = <T>(wc: WebContents, codigo: string): Promise<T> => wc.executeJavaScript(codigo) as Promise<T>

/** Devolve o resumo do que foi verificado; lança com o primeiro item que falhou. */
export async function smokeModulos(a: DepsSmokeModulos): Promise<string> {
  const falhas: string[] = []
  const base = a.store.novoPerfil(JOGO_POKEIDLE, 'Smoke Módulos')
  const perfil: Profile = { ...base, modulos: {
    autoCaptura: true, ondeCacar: true, rotomSniper: false, potencial: true, rate: true, passe: false, voto: false, antiThrottle: true
  } }
  a.store.salvarPerfil(perfil) // 'mudou' → sincronizar cria a view; os módulos gravam enabled=true (autoCaptura ligou)
  const view = a.gvm.view(perfil.id)
  if (!view) throw new Error('a view do perfil não foi criada')
  const wc = view.webContents
  wc.on('console-message', (e) => { if (e.message.includes('módulo PokeIdle falhou')) falhas.push(e.message) })
  const pronta = () => esperar(async () => !wc.isLoading() && (await js<string>(wc, 'document.readyState')) === 'complete', 15_000,
    () => `a página não terminou de carregar (${wc.getURL().slice(0, 40) || 'sem URL'})`)
  await pronta()

  // 1. Scripts 'start' antes do primeiro <script> da página, apesar do CSP.
  const s1 = await js<Record<string, unknown>>(wc, 'window.__smoke')
  if (s1?.hunt !== 'object' || s1.hook !== true || s1.ws !== 'WebSocketObservado' || s1.estado !== 'loading') {
    throw new Error(`scripts start não rodaram antes da página: ${JSON.stringify(s1)}`)
  }
  if (a.storeModulos.get(perfil.id, 'enabled').enabled !== true) throw new Error('ligar o Auto capturar não gravou enabled=true')

  // 2. Scripts 'idle' (depois do <meta> CSP: executeJavaScript não passa pelo CSP), storage e CSS.
  await esperar(() => js<boolean>(wc, 'window.__rateInjetadoNativamente === true && window.__rateMercadoInjetadoNativamente === true'), 5000,
    () => '/rate não rodou no idle')
  await esperar(() => js<boolean>(wc, `document.documentElement.dataset.pihCaptura === '1' && !!document.querySelector('label.pih-capt')`), 5000,
    () => 'auto-capture/content.js não leu enabled=true do storage')
  const posicao = await esperar(() => js<string>(wc, `getComputedStyle(document.querySelector('label.pih-capt')).position`).then((p) => p === 'fixed' && p), 5000,
    () => 'o ui.css não foi inserido (a caixa solta não ficou fixed)')

  // 3. Storage main → página (onChanged) e página → main (set).
  a.storeModulos.set(perfil.id, { enabled: false })
  await esperar(() => js<boolean>(wc, `document.documentElement.dataset.pihCaptura === '0'`), 5000, () => 'onChanged não chegou à página')
  await js(wc, `document.querySelector('label.pih-capt input').click()`)
  await esperar(() => a.storeModulos.get(perfil.id, 'enabled').enabled === true, 5000, () => 'o set da página não chegou ao storage')

  // 4. runtime.sendMessage da página e powerSaveBlocker.
  const resp = await js<unknown>(wc, `window.__bogoChrome.runtime.sendMessage({ action: 'OPEN_COCKPIT' })`)
  if (JSON.stringify(resp) !== JSON.stringify({ ok: false, erro: 'não implementado' })) throw new Error(`OPEN_COCKPIT respondeu ${JSON.stringify(resp)}`)
  if (!a.modulos.acordado()) throw new Error('o powerSaveBlocker não foi ligado')

  // 5. Ligar o Rotom Sniper e desligar o /rate recarrega a conta: catálogo e motor antes da página, /rate fora.
  await js(wc, 'window.__marca = 1')
  a.store.salvarPerfil({ ...perfil, modulos: { ...perfil.modulos, rotomSniper: true, rate: false } })
  await esperar(() => js<boolean>(wc, 'window.__marca === undefined').catch(() => false), 10_000, () => 'a conta não recarregou')
  await pronta()
  const s2 = await js<Record<string, unknown>>(wc, 'window.__smoke')
  if (s2?.rotom !== 'function' || s2.hook !== true) throw new Error(`Rotom Sniper não rodou antes da página: ${JSON.stringify(s2)}`)
  await esperar(() => js<boolean>(wc, `!!document.querySelector('label.pih-capt')`), 5000, () => 'idle não rodou depois da recarga')
  if (await js<boolean>(wc, 'window.__rateInjetadoNativamente === true')) throw new Error('/rate continuou injetado depois de desligado')
  if (a.storeModulos.get(perfil.id, 'rotom_sniper_enabled').rotom_sniper_enabled !== true) throw new Error('ligar o Rotom Sniper não gravou rotom_sniper_enabled=true')
  const r2 = await a.modulos.enviarParaView(perfil.id, { action: 'FETCH_MY_LISTINGS' })
  if (JSON.stringify(r2) !== JSON.stringify({ ok: true })) throw new Error(`enviarParaView respondeu ${JSON.stringify(r2)}`)

  // 6. Desligar módulo com chave ao vivo (Auto capturar) grava false e NÃO recarrega.
  await js(wc, 'window.__marca = 2')
  const atual = a.store.dados.perfis.find((p) => p.id === perfil.id)!
  a.store.salvarPerfil({ ...atual, modulos: { ...atual.modulos, autoCaptura: false } })
  await esperar(() => js<boolean>(wc, `document.documentElement.dataset.pihCaptura === '0'`), 5000, () => 'desligar o Auto capturar não chegou ao vivo')
  await new Promise((ok) => setTimeout(ok, 1000))
  if ((await js<number>(wc, 'window.__marca')) !== 2) throw new Error('desligar um módulo com chave ao vivo recarregou a conta')

  if (falhas.length > 0) throw new Error(`script com erro: ${falhas[0]}`)

  // 6b. Voto no IdleHub: desligado não abre nada; ligado abre a janela OCULTA, o idlehub.js (sem alteração) vota,
  // a janela fecha sozinha e nada aparece. Ligar zera o horário; o resultado vai para o storage do perfil.
  const votar = () => js<{ ok: boolean }>(wc, `window.__bogoChrome.runtime.sendMessage({ action: 'VOTO_DISPONIVEL', nick: 'Ash Ketchum' })`)
  await votar()
  if (a.voto.janelaAberta(perfil.id)) throw new Error('o voto abriu a janela com o módulo desligado')
  a.storeModulos.set(perfil.id, { hub_voto_auto: true })
  if (a.storeModulos.get(perfil.id, 'voto_proxima').voto_proxima !== 0) throw new Error('ligar o voto não zerou voto_proxima')
  if (JSON.stringify(await votar()) !== JSON.stringify({ ok: true })) throw new Error('VOTO_DISPONIVEL não respondeu ok')
  if (!a.voto.janelaAberta(perfil.id)) throw new Error('o voto não abriu a janela oculta')
  await esperar(() => !a.voto.janelaAberta(perfil.id), 20_000, () => 'o voto não concluiu nem fechou a janela')
  const sv = a.storeModulos.get(perfil.id, ['voto_proxima', 'voto_ultimo'])
  const ult = sv.voto_ultimo as { ok?: boolean; texto?: string } | undefined
  if (ult?.ok !== true || ult.texto !== 'Voto registrado!' || Number(sv.voto_proxima) < Date.now() + 59 * 60_000) {
    throw new Error(`voto gravou ${JSON.stringify(sv)}`)
  }
  await votar()
  if (a.voto.janelaAberta(perfil.id)) throw new Error('o voto reabriu antes de 1 h')
  if (a.voto.mostradas !== 0) throw new Error('a janela de voto apareceu no smoke')

  // 7. Remover o perfil: view fechada, storage apagado, PC liberado.
  a.store.removerPerfil(perfil.id)
  if (a.gvm.view(perfil.id)) throw new Error('a view do perfil removido continua aberta')
  if (existsSync(join(a.dirModulos, `${perfil.id}.json`))) throw new Error('o storage dos módulos do perfil removido ficou')
  if (a.modulos.acordado()) throw new Error('o powerSaveBlocker continuou ligado sem páginas com módulos')

  return `start antes da página (hook ${String(s1.ws)}, Rotom ${String(s2.rotom)}), idle sob CSP, CSS (${posicao}), storage nos dois sentidos, ` +
    'sendMessage/enviarParaView, voto oculto concluído, recarga ao ligar, ao vivo ao desligar, powerSaveBlocker e limpeza'
}
