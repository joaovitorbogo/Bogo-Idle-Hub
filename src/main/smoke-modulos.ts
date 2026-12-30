import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { WebContents } from 'electron'
import type { Game, Profile } from '../shared/types'
import { JOGO_POKEIDLE } from '../shared/modulos'
import { GRUPOS_PARA_O_JOGO } from '../shared/para-o-jogo'
import { CHAVE_OP_AUTO, CHAVE_OP_LOJA, CHAVE_OP_VOTO, JOGO_ONEPIECE, statusVotoOpDe } from '../shared/onepiece'
import { CHAVE_RI_AUTO, CHAVE_RI_ESTADO, JOGO_RUBINIDLE, estadoRiDe } from '../shared/rubinidle'
import type { ProfileStore } from './store/profile-store'
import type { GameViewManager } from './views/game-view-manager'
import type { ModulosHost } from './modulos/modulos-host'
import type { ServicoVoto } from './modulos/voto'
import type { criarParaOJogo } from './modulos/para-o-jogo'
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

/**
 * One Piece Idle: a sonda anota se o auto.js já trocou o WebSocket antes da página; o corpo imita a caçada
 * (body.na-caca) com o botão do Modo Economia, que marca os cliques.
 */
const SONDA_OP = `window.__smoke = { op: typeof globalThis.__bogoOP, ws: WebSocket.name, estado: document.readyState };`
const PAGINA_OP = '<!doctype html><html><head><meta charset="utf-8">' +
  `<meta http-equiv="Content-Security-Policy" content="script-src 'nonce-bogo'">` +
  `<script nonce="bogo">${SONDA_OP}</script><title>smoke-onepiece</title></head><body class="na-caca">` +
  '<button id="eco-ligar">eco</button><div id="modal" class="hidden"></div>' +
  `<script nonce="bogo">window.__eco = 0; document.getElementById('eco-ligar').addEventListener('click', function () { window.__eco++; document.body.classList.add('modo-eco') })</script>` +
  '</body></html>'

/**
 * Rubinidle: a página imita o jogo (RI.jogo) e o servidor dele (SITE.jogoNoServidor), com um baú perdido no chão e três
 * itens na bolsa. Anota os comandos que o auto.js manda.
 */
const JOGO_RI = `(function () {
  var cmds = window.__cmds = [];
  var item = function (id, raridade) { return { id: id, raridade: raridade, tier: 0, status: [], transferencias: [] } };
  var v = { conta: { moedas: 500, po: 3, monstros: 10, lucky_stones: 0 }, level_da_conta: 8, em_campo: ['Knight'], herois: { Knight: { level: 8, equip: [], nos: {} } },
    bolsa: [item(1, 'comum'), item(2, 'raro'), item(3, 'epico')], eventos: { ligado: true, ativo: { id: 1, tipo: 'bau_perdido' }, vistos: 1, proximo_em_s: 200 },
    espaco: { casas: 40, livres: 37 }, fase: { atual: 5, maxima: 5, por_regiao: 10, auto: true }, parede: { forca: 120 }, vestir: { todos: 'ja' }, golpe: {} };
  window.RI = { jogo: { v: v, e: { elenco: ['Knight'], contadores: { tempo_de_jogo_s: 60 } }, N: {}, ui: {}, cmd: function (c) {
    cmds.push(c);
    if (c.tipo === 'clicar_evento') v.eventos.ativo = null;
    if (c.ids) v.bolsa = v.bolsa.filter(function (i) { return c.ids.indexOf(i.id) < 0 });
    return { ok: true, eventos: [] };
  } } };
  window.SITE = { jogoNoServidor: { modo: function () { return 'servidor' }, live: function () { return null }, _fila: function () { return [] } } };
})()`
const PAGINA_RI = '<!doctype html><html><head><meta charset="utf-8">' +
  `<meta http-equiv="Content-Security-Policy" content="script-src 'nonce-bogo'">` +
  `<script nonce="bogo">window.__smoke = { ri: typeof globalThis.__bogoRI, estado: document.readyState }; ${JOGO_RI}</script>` +
  '<title>smoke-rubinidle</title></head><body></body></html>'

/** Os jogos com módulos do catálogo passam a abrir páginas locais (só no userData temporário do smoke). */
export function prepararSmokeModulos(catalogo: Game[]): void {
  for (const [id, pagina] of [[JOGO_POKEIDLE, PAGINA], [JOGO_ONEPIECE, PAGINA_OP], [JOGO_RUBINIDLE, PAGINA_RI]] as const) {
    const i = catalogo.findIndex((g) => g.id === id)
    if (i < 0) throw new Error(`o jogo ${id} não está no catálogo`)
    catalogo[i] = { ...catalogo[i], url: 'data:text/html;charset=utf-8,' + encodeURIComponent(pagina), heartbeat: undefined }
  }
}

/** Página que imita o formulário de voto do idlehub.io (token já preenchido): o voto conclui sozinho. */
const PAGINA_VOTO = '<!doctype html><html><body><form class="form-voto"><input name="jogador" value="Ash Ketchum">' +
  '<input name="cf-turnstile-response" value="token"><button type="submit">Votar</button><p class="resultado-voto"></p></form>' +
  `<script>document.querySelector('form').addEventListener('submit',function(e){e.preventDefault();document.querySelector('.resultado-voto').textContent='Voto registrado!'})</script></body></html>`
/**
 * Página que imita o TopIdle depois de abrir pelo link de voto: /api/me com usuário e, em seguida, o diálogo
 * "Voto confirmado" com o comprovante (o topidle.js lê o resultado e fecha a janela).
 */
const PAGINA_TOPIDLE = '<!doctype html><html><body><dialog id="action-success-dialog"><h2 id="action-success-title"></h2>' +
  '<strong id="vote-receipt-code"></strong></dialog><div id="toast"></div><script>' +
  `window.fetch=function(){return Promise.resolve({ok:true,json:function(){return Promise.resolve({user:{nome:'smoke'}})}})};` +
  `setTimeout(function(){document.getElementById('action-success-title').textContent='Voto confirmado';` +
  `document.getElementById('vote-receipt-code').textContent='TI-SMOKE';document.getElementById('action-success-dialog').setAttribute('open','')},1500)` +
  '</script></body></html>'
/** No smoke a janela de voto abre estas páginas locais, nunca o idlehub.io nem o TopIdle. */
export const urlVotoSmoke = (url: string): string =>
  'data:text/html;charset=utf-8,' + encodeURIComponent(/^https:\/\/topidle\.com\//.test(url) ? PAGINA_TOPIDLE : PAGINA_VOTO)

interface DepsSmokeModulos { store: ProfileStore; gvm: GameViewManager; modulos: ModulosHost; voto: ServicoVoto; storeModulos: StoreModulos; paraOJogo: ReturnType<typeof criarParaOJogo>; dirModulos: string }

/** Para o passo do Comparador PvE: o Blastoise do catálogo do jogo e as duas fichas de exemplo do comparador.html. */
const BLASTOISE_SMOKE = {"pokeId":9,"name":"Blastoise","looktype":55,"type1":"WATER","baseHp":79,"baseAtk":83,"baseDef":100,"baseSpAtk":85,"baseSpDef":105,"baseSpeed":78,"attacks":[{"name":"Whirlpool","power":30,"type":"WATER","category":"SPECIAL","cooldownMs":13500,"learnLevel":1},{"name":"Water Gun","power":40,"type":"WATER","category":"SPECIAL","cooldownMs":15900,"learnLevel":1},{"name":"Chilling Water","power":55,"type":"WATER","category":"SPECIAL","cooldownMs":19400,"learnLevel":1},{"name":"Flip Turn","power":60,"type":"WATER","category":"PHYSICAL","cooldownMs":20600,"learnLevel":1},{"name":"Dive","power":75,"type":"WATER","category":"PHYSICAL","cooldownMs":24100,"learnLevel":1},{"name":"Waterfall","power":80,"type":"WATER","category":"PHYSICAL","cooldownMs":25300,"learnLevel":1},{"name":"Aqua Tail","power":90,"type":"WATER","category":"PHYSICAL","cooldownMs":27600,"learnLevel":1},{"name":"Origin Pulse","power":120,"type":"WATER","category":"SPECIAL","cooldownMs":31200,"learnLevel":1},{"name":"Wave Crash","power":120,"type":"WATER","category":"PHYSICAL","cooldownMs":31200,"learnLevel":1},{"name":"Tidal Surge","power":150,"type":"WATER","category":"SPECIAL","cooldownMs":33000,"learnLevel":1},{"name":"Water Spout","power":150,"type":"WATER","category":"SPECIAL","cooldownMs":33000,"learnLevel":1},{"name":"Cyclonic Tide","power":600,"type":"WATER","category":"PHYSICAL","cooldownMs":60000,"learnLevel":1},{"name":"Hydro Cannon","power":600,"type":"WATER","category":"SPECIAL","cooldownMs":60000,"learnLevel":1}]}
const FICHA_A_SMOKE = "# Blastoise — ficha do PokeIdle\n- Espécie: Blastoise (#9) — WATER\n- Shiny: não\n- Nível: 1,265\n- Potência: P2 (+5% em todos os stats)\n- Qualidade: 1.517\n\n| Stat | Base da espécie | IV (1–32) | Stat atual |\n|---|---|---|---|\n| HP | 79 | 30 | 2,743 |\n| ATK | 83 | 23 | 2,391 |\n| DEF | 100 | 29 | 2,929 |\n| SP.ATK | 85 | 23 | 2,429 |\n| SP.DEF | 105 | 28 | 2,985 |\n| SPD | 78 | 31 | 2,763 |"
const FICHA_B_SMOKE = "# Blastoise — ficha do PokeIdle\n- Espécie: Blastoise (#9) — WATER\n- Shiny: não\n- Nível: 1,100\n- Potência: P3 (+10% em todos os stats)\n- Qualidade: 1.420\n\n| Stat | Base da espécie | IV (1–32) | Stat atual |\n|---|---|---|---|\n| HP | 79 | 28 | 2,330 |\n| ATK | 83 | 28 | 2,340 |\n| DEF | 100 | 25 | 2,520 |\n| SP.ATK | 85 | 25 | 2,360 |\n| SP.DEF | 105 | 27 | 2,710 |\n| SPD | 78 | 27 | 2,330 |"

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

/** Devolve o resumo do que foi verificado; lança com o primeiro item que falhou. */
export async function smokeModulos(a: DepsSmokeModulos): Promise<string> {
  const falhas: string[] = []
  const base = a.store.novoPerfil(JOGO_POKEIDLE, 'Smoke Módulos')
  const perfil: Profile = { ...base, modulos: {
    autoCaptura: true, ondeCacar: true, comparador: true, treinador: true, chocadeira: true, rotomSniper: false, potencial: true, rate: true, passe: false, pvpQuests: true, voto: false, antiThrottle: true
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

  // 1b. Treinador de XP: injetado no start (depois do hook e do game.js) e ligado ao vivo pela chave do módulo.
  if (!(await js<boolean>(wc, `typeof window.__pokeidleHunt?.treinador?.ciclo === 'function'`))) throw new Error('o treinador.js não foi injetado')
  if (a.storeModulos.get(perfil.id, 'hub_treinador_ativo').hub_treinador_ativo !== true) throw new Error('ligar o Treinador de XP não gravou hub_treinador_ativo=true')
  // 1c. Chocadeira automática: injetada no start (depois do hook) e ligada ao vivo pela chave do módulo.
  if (!(await js<boolean>(wc, `typeof window.__pokeidleHunt?.chocadeira?.ciclo === 'function'`))) throw new Error('o chocadeira.js não foi injetado')
  if (a.storeModulos.get(perfil.id, 'hub_chocadeira_ativo').hub_chocadeira_ativo !== true) throw new Error('ligar a Chocadeira automática não gravou hub_chocadeira_ativo=true')
  // 1d. Recompensas do PvP: idem.
  if (!(await js<boolean>(wc, `typeof window.__pokeidleHunt?.pvpQuests?.ciclo === 'function'`))) throw new Error('o pvp-quests.js não foi injetado')
  if (a.storeModulos.get(perfil.id, 'hub_pvp_auto').hub_pvp_auto !== true) throw new Error('ligar as Recompensas do PvP não gravou hub_pvp_auto=true')

  // 2. Scripts 'idle' (depois do <meta> CSP: executeJavaScript não passa pelo CSP), storage e CSS.
  await esperar(() => js<boolean>(wc, 'window.__rateInjetadoNativamente === true && window.__rateMercadoInjetadoNativamente === true'), 5000,
    () => '/rate não rodou no idle')
  await esperar(() => js<boolean>(wc, `document.documentElement.dataset.pihCaptura === '1' && !!document.querySelector('label.pih-capt')`), 5000,
    () => 'auto-capture/content.js não leu enabled=true do storage')
  const posicao = await esperar(() => js<string>(wc, `getComputedStyle(document.querySelector('label.pih-capt')).position`).then((p) => p === 'fixed' && p), 5000,
    () => 'o ui.css não foi inserido (a caixa solta não ficou fixed)')

  // 2b. Comparador PvE: com um "Em campo" de mentira na página, o botão fica ANTES do Auto Hunt (que fica antes do card,
  // com o Auto capturar no meio), a ordem não oscila entre os reposicionamentos (ui.js, content.js e o comparador),
  // e o painel abre e fecha com Esc. A janela do smoke é oculta e não desenha quadros: o ui.js (que posiciona por
  // requestAnimationFrame) não põe o Auto Hunt; um botão igual ao dele entra no lugar onde ele o poria.
  // A página é data: (sem o jogo): o catálogo falha e o painel só mostra o aviso.
  await js(wc, `(() => { const p = document.createElement('div'); p.id = 'p-ativo';
    p.innerHTML = '<div id="ativo-card"><span class="ativo-nome">Pikachu</span></div>'; document.body.append(p) })()`)
  const ordem = `[...document.getElementById('p-ativo').children].map((e) => e.classList.contains('pih-cmp-barra') ? 'comparador'
    : e.classList.contains('pih-barra') ? 'autoHunt' : e.id === 'ativo-card' ? 'card' : e.matches('label.pih-capt') ? 'autoCapturar' : e.tagName).join(',')`
  let vista = ''
  const COM_AUTO_HUNT = 'comparador,autoHunt,autoCapturar,card'
  const ver = (...alvos: string[]) => () => js<string>(wc, ordem).then((o) => { vista = o; return alvos.includes(o) && o })
  const antes = await esperar(ver('comparador,card', COM_AUTO_HUNT), 5000, () => `o botão do Comparador PvE não ficou acima do card (${vista})`)
  if (antes !== COM_AUTO_HUNT) {
    await js(wc, `document.getElementById('ativo-card').before(Object.assign(document.createElement('button'), { className: 'pih-btn pih-barra', textContent: 'Auto Hunt' }))`)
  }
  const ordem1 = await esperar(ver(COM_AUTO_HUNT), 5000,
    () => `o botão do Comparador PvE não ficou logo acima do Auto Hunt (${vista})`)
  await js(wc, `window.__mutPAtivo = 0; new MutationObserver((l) => { window.__mutPAtivo += l.length })
    .observe(document.getElementById('p-ativo'), { childList: true })`)
  await new Promise((ok) => setTimeout(ok, 3200)) // passa duas voltas do intervalo de 1,5 s de cada um
  const ordem2 = await js<string>(wc, ordem)
  const mutacoes = await js<number>(wc, 'window.__mutPAtivo')
  if (ordem2 !== ordem1 || mutacoes !== 0) throw new Error(`os botões acima do pokémon brigaram: ${ordem1} → ${ordem2}, ${mutacoes} mudanças`)
  // O painel com um catálogo de uma espécie (o Blastoise do jogo) no lugar do carregarJogo e as duas fichas de exemplo
  // do comparador.html coladas: os números são os do motor original (tests/main/comparador-motor.test.ts).
  await js(wc, `window.__pokeidleHunt.carregarJogo = () => Promise.resolve({ especies: new Map([[9, ${JSON.stringify(BLASTOISE_SMOKE)}]]), versao: 'smoke' }); 0`)
  await js(wc, `document.querySelector('.pih-cmp-barra').click()`)
  await esperar(() => js<boolean>(wc, `!!document.querySelector('.pih-cmp-painel .pih-cmp-lado')`), 3000, () => 'o painel do Comparador PvE não abriu')
  await js(wc, `(() => {
    document.querySelector('.pih-cmp-painel [data-lado="a"] [data-modo="ficha"]').click();
    const [a, b] = document.querySelectorAll('.pih-cmp-painel .pih-cmp-ficha');
    a.value = ${JSON.stringify(FICHA_A_SMOKE)}; a.dispatchEvent(new Event('input'));
    b.value = ${JSON.stringify(FICHA_B_SMOKE)}; b.dispatchEvent(new Event('input'));
    document.querySelector('.pih-cmp-painel [data-acao="comparar"]').click() })()`)
  const lerPoderes = `[...document.querySelectorAll('.pih-cmp-painel .pih-cmp-poder strong')].map((e) => e.textContent).join(' x ')
    + ' ' + (document.querySelector('.pih-cmp-painel .pih-cmp-delta')?.firstChild?.textContent ?? '')`
  const poderes = await esperar(() => js<string>(wc, lerPoderes).then((t) => t.includes(' x ') && t), 5000,
    () => 'o Comparador PvE não mostrou o resultado das fichas de exemplo')
  if (poderes !== '2.496.351 x 2.408.340 -3,5%') throw new Error(`o Comparador PvE calculou ${poderes} (o original dá 2.496.351 x 2.408.340 -3,5%)`)
  // "Da conta" ordenado: dois Blastoise da conta (o de nível menor é o mais forte), por poder e depois por nível.
  // (A página do smoke é data: e não tem localStorage: a ordem não fica salva aqui; começa no padrão, por poder.)
  const errConta = await js<string>(wc, `(() => { try {
    const ivs = (n) => ({ hp: n, atk: n, def: n, spAtk: n, spDef: n, speed: n });
    window.__pokeidleHunt.emit('estado', { activeId: 1, pokemons: [
      { id: 1, nome: 'Fraco', speciesId: 9, level: 900, potencia: 1, quality: 0.9, shiny: false, ivs: ivs(5) },
      { id: 2, nome: 'Forte', speciesId: 9, level: 700, potencia: 5, quality: 1.7, shiny: false, ivs: ivs(32) }] });
    document.querySelector('.pih-cmp-painel [data-acao="recolher"]')?.click();
    document.querySelector('.pih-cmp-painel [data-lado="b"] [data-modo="conta"]').click(); return '' } catch (e) { return String(e && e.stack || e) } })()`)
  if (errConta) throw new Error(`"Da conta" no Comparador PvE: ${errConta}`)
  const listaConta = `[...document.querySelectorAll('.pih-cmp-painel [data-lado="b"] [data-conta] option')].slice(1).map((o) => o.textContent.split(' · ')[0]).join(',')`
  const porPoder = await esperar(() => js<string>(wc, listaConta).then((t) => t.includes(',') && t), 3000, () => 'a lista "Da conta" não apareceu')
  if (porPoder !== 'Forte,Fraco') throw new Error(`"Da conta" por poder estimado saiu ${porPoder} (esperado Forte,Fraco)`)
  await js(wc, `(() => { const s = document.querySelector('.pih-cmp-painel [data-lado="b"] [data-ordem]'); s.value = 'nivel'; s.dispatchEvent(new Event('change')) })()`)
  const porNivel = await js<string>(wc, listaConta)
  if (porNivel !== 'Fraco,Forte') throw new Error(`"Da conta" por nível saiu ${porNivel} (esperado Fraco,Forte)`)
  await js(wc, `document.querySelector('.pih-cmp-painel [data-lado="b"] [data-sentido]').click()`)
  if (await js<string>(wc, listaConta) !== 'Forte,Fraco') throw new Error('o botão de sentido não inverteu a lista "Da conta"')
  await js(wc, `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
  if (await js<boolean>(wc, `!!document.querySelector('.pih-cmp-painel')`)) throw new Error('Esc não fechou o painel do Comparador PvE')
  // Desfaz: sem o Auto Hunt o Auto capturar volta a flutuar no corpo (o passo 3 clica nele) e o "Em campo" sai.
  await js(wc, `document.querySelectorAll('#p-ativo .pih-barra').forEach((b) => b.remove())`)
  await esperar(() => js<boolean>(wc, `document.querySelector('label.pih-capt')?.parentElement === document.body`), 5000,
    () => 'o Auto capturar não voltou para o corpo da página')
  await js(wc, `document.getElementById('p-ativo').remove()`)

  // 3. Storage main → página (onChanged) e página → main (set).
  a.storeModulos.set(perfil.id, { enabled: false })
  await esperar(() => js<boolean>(wc, `document.documentElement.dataset.pihCaptura === '0'`), 5000, () => 'onChanged não chegou à página')
  await js(wc, `document.querySelector('label.pih-capt input').click()`)
  await esperar(() => a.storeModulos.get(perfil.id, 'enabled').enabled === true, 5000, () => 'o set da página não chegou ao storage')

  // 4. runtime.sendMessage da página e powerSaveBlocker.
  const resp = await js<unknown>(wc, `window.__bogoChrome.runtime.sendMessage({ action: 'OPEN_COCKPIT' })`)
  if (JSON.stringify(resp) !== JSON.stringify({ ok: true })) throw new Error(`OPEN_COCKPIT respondeu ${JSON.stringify(resp)}`)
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

  // 6a. "Passar para o jogo": a prévia não manda nada; o envio passa pelo validador do jogo, espera a confirmação dele e
  // só então desliga no Hub, ao vivo. A página é data: (sem o jogo): o barramento recebe uma conta de mentira, os módulos
  // do jogo e um servidor que confirma os comandos (as telas e os validadores de verdade ficam no teste manual).
  await js(wc, `(() => {
    const PIH = window.__pokeidleHunt;
    const eu = { gold: 1e6, servidorAgora: Date.now(), loja: { vipAte: Date.now() + 9e8 }, items: {}, casa: { lista: [] }, chocadeira: { total: 2 },
      pokemons: [{ id: 11, level: 40, slot: 0 }, { id: 12, level: 20, slot: 1 }], automation: {} };
    window.__mandados = [];
    const ws = new EventTarget(); ws.readyState = 1; ws.close = () => {};
    ws.send = (t) => { const { t: cmd, ...m } = JSON.parse(t); window.__mandados.push(cmd);
      const ev = { 'compras.auto': { k: 'comprasAuto', cfg: m }, 'chocadeira.auto': { k: 'chocaAuto', cfg: m }, 'xpfila.salvar': { k: 'filaXp', tipo: 'salvo', n: m.n } }[cmd];
      setTimeout(() => ws.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ t: 'batalha', ev: [ev] }) })), 50) };
    PIH.socket = ws;
    PIH.emit('welcome', { catalogoBolas: [{ id: 1, compravel: true }] });
    PIH.emit('estado', eu);
    const igual = (m) => m;
    PIH._importar = async () => ({ ITENS_DE_REPOSICAO: [{ ref: 'ball:1' }], comprasValidas: igual, chocadeiraAutoValida: igual, pedidoDeFilaXp: igual }) })()`)
  a.storeModulos.set(perfil.id, {
    hub_auto_hunt: { reporEstoque: true, regras: { 'ball:1': { min: 10, alvo: 50 } } }, hub_treinador: { nivelAlvo: 60 }, hub_chocadeira: { ovos: { shiny: false, p3: false, p2: false } }
  })
  const mandados = () => js<string[]>(wc, 'window.__mandados').then((l) => l.join(','))
  const passar = (enviar: boolean) => a.paraOJogo({ perfilId: perfil.id, enviar, grupos: [...GRUPOS_PARA_O_JOGO], tetoDia: 1000, desligar: true })
  const previa = await passar(false)
  const situacoes = previa.planos.map((p) => `${p.grupo}:${p.situacao}`).join(',')
  if (situacoes !== 'compras:vai,treino:vai,chocadeira:vai,captura:desligada,radar:vazia') throw new Error(`a prévia de "Passar para o jogo" saiu ${previa.situacao} ${situacoes}`)
  if (await mandados()) throw new Error(`a prévia de "Passar para o jogo" mandou ${await mandados()}`)
  await js(wc, 'window.__marca = 3')
  const passou = await passar(true)
  if (passou.resultados.map((r) => `${r.grupo}:${r.ok}:${r.desligou}`).join(',') !== 'compras:true:true,treino:true:true,chocadeira:true:true') throw new Error(`"Passar para o jogo" devolveu ${JSON.stringify(passou.resultados)}`)
  if (await mandados() !== 'compras.auto,xpfila.salvar,chocadeira.auto') throw new Error(`"Passar para o jogo" mandou ${await mandados()}`)
  const depois = a.store.dados.perfis.find((p) => p.id === perfil.id)!
  const guardado = a.storeModulos.get(perfil.id, null) as { hub_auto_hunt?: { reporEstoque?: boolean; regras?: unknown }; hub_treinador_ativo?: boolean; hub_chocadeira_ativo?: boolean }
  if (depois.modulos?.treinador !== false || depois.modulos.chocadeira !== false || guardado.hub_treinador_ativo !== false || guardado.hub_chocadeira_ativo !== false ||
    guardado.hub_auto_hunt?.reporEstoque !== false || JSON.stringify(guardado.hub_auto_hunt.regras) !== '{"ball:1":{"min":10,"alvo":50}}') {
    throw new Error(`"Passar para o jogo" deixou no Hub ${JSON.stringify([depois.modulos, guardado])}`)
  }
  if ((await js<number>(wc, 'window.__marca')) !== 3) throw new Error('"Passar para o jogo" recarregou a conta')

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

  // 6c. One Piece Idle: auto.js antes da página (WebSocket observado), loja publicada e config ao vivo
  // (ligar o Modo Economia clica no botão do jogo durante a "caçada").
  const op = a.store.novoPerfil(JOGO_ONEPIECE, 'Smoke One Piece')
  a.store.salvarPerfil(op)
  const vop = a.gvm.view(op.id)
  if (!vop) throw new Error('a view do perfil One Piece não foi criada')
  const wop = vop.webContents
  await esperar(async () => !wop.isLoading() && (await js<string>(wop, 'document.readyState')) === 'complete', 15_000, () => 'a página do One Piece não carregou')
  const sop = await js<Record<string, unknown>>(wop, 'window.__smoke')
  if (sop?.op !== 'object' || sop.ws !== 'WsHub' || sop.estado !== 'loading') throw new Error(`auto.js do One Piece não rodou antes da página: ${JSON.stringify(sop)}`)
  await esperar(() => Array.isArray(a.storeModulos.get(op.id, CHAVE_OP_LOJA)[CHAVE_OP_LOJA]), 10_000, () => 'o One Piece não publicou a loja')
  if ((await js<number>(wop, 'window.__eco')) !== 0) throw new Error('o Modo Economia foi ligado com a automação desligada')
  a.storeModulos.set(op.id, { [CHAVE_OP_AUTO]: { economia: true } })
  await esperar(() => js<boolean>(wop, 'window.__eco === 1'), 10_000, () => 'ligar a economia ao vivo não clicou no Modo Economia do jogo')

  // 6d. Vote e Ganhe do One Piece: com o "Votar sozinho" ligado, OP_VOTO abre uma janela OCULTA por site (TopIdle com
  // o topidle.js, IdleHub com o idlehub.js), as duas votam e fecham sozinhas e o resultado vai para hub_op_voto.
  const opVoto = `window.__bogoChrome.runtime.sendMessage({ action: 'OP_VOTO', id: 'luffy', nick: 'Luffy', ` +
    `topidle: { ligado: true, proximo: 0 }, idlehub: { ligado: true, proximo: 0, url: 'https://idlehub.io/jogo/one-idle-piece' } })`
  await js(wop, opVoto)
  if (a.voto.janelaAberta(op.id, 'topidle') || a.voto.janelaAberta(op.id, 'idlehub')) throw new Error('o voto do One Piece abriu com o "Votar sozinho" desligado')
  a.storeModulos.set(op.id, { [CHAVE_OP_AUTO]: { economia: true, votar: true } })
  await js(wop, opVoto)
  if (!a.voto.janelaAberta(op.id, 'topidle') || !a.voto.janelaAberta(op.id, 'idlehub')) throw new Error('o voto do One Piece não abriu as duas janelas ocultas')
  await esperar(() => !a.voto.janelaAberta(op.id, 'topidle') && !a.voto.janelaAberta(op.id, 'idlehub'), 20_000,
    () => `o voto do One Piece não concluiu: ${JSON.stringify(a.storeModulos.get(op.id, CHAVE_OP_VOTO))}`)
  const vop2 = statusVotoOpDe(a.storeModulos.get(op.id, CHAVE_OP_VOTO)[CHAVE_OP_VOTO])
  if (vop2.topidle?.ultimo?.ok !== true || vop2.topidle.ultimo.texto !== 'Voto confirmado (TI-SMOKE)' ||
    vop2.idlehub?.ultimo?.ok !== true || vop2.idlehub.ultimo.texto !== 'Voto registrado!') {
    throw new Error(`o voto do One Piece gravou ${JSON.stringify(vop2)}`)
  }
  if (a.voto.mostradas !== 0) throw new Error('a janela de voto do One Piece apareceu no smoke')
  a.store.removerPerfil(op.id)

  // 6e. Rubinidle: auto.js antes da página, já ligado sem nada gravado (pega o que caiu no chão e vende o que sobra),
  // a escolha por raridade valendo ao vivo e o estado publicado para o editor.
  const ri = a.store.novoPerfil(JOGO_RUBINIDLE, 'Smoke Rubinidle')
  a.store.salvarPerfil(ri)
  const vri = a.gvm.view(ri.id)
  if (!vri) throw new Error('a view do perfil Rubinidle não foi criada')
  const wri = vri.webContents
  await esperar(async () => !wri.isLoading() && (await js<string>(wri, 'document.readyState')) === 'complete', 15_000, () => 'a página do Rubinidle não carregou')
  const sri = await js<Record<string, unknown>>(wri, 'window.__smoke')
  if (sri?.ri !== 'object' || sri.estado !== 'loading') throw new Error(`auto.js do Rubinidle não rodou antes da página: ${JSON.stringify(sri)}`)
  const cmds = () => js<{ tipo: string; ids?: number[] }[]>(wri, 'window.__cmds')
  await esperar(async () => (await cmds()).length >= 2, 15_000, () => 'o Rubinidle não mandou nenhum comando')
  const deFabrica = JSON.stringify(await cmds())
  if (deFabrica !== JSON.stringify([{ tipo: 'clicar_evento' }, { tipo: 'vender_lista', ids: [1, 2, 3], perguntou: true }])) throw new Error(`o Rubinidle mandou ${deFabrica}`)
  a.storeModulos.set(ri.id, { [CHAVE_RI_AUTO]: { sobra: { comum: 'desmanchar', raro: 'guardar', epico: 'vender' } } })
  await js(wri, `window.RI.jogo.v.bolsa = [['comum', 11], ['raro', 12], ['epico', 13]].map(function (x) { return { id: x[1], raridade: x[0], tier: 0, status: [], transferencias: [] } })`)
  await esperar(async () => (await cmds()).length >= 4, 15_000, () => 'a escolha por raridade não valeu ao vivo')
  const porRaridade = JSON.stringify((await cmds()).slice(2))
  if (porRaridade !== JSON.stringify([{ tipo: 'desmanchar_lista', ids: [11], perguntou: true }, { tipo: 'vender_lista', ids: [13], perguntou: true }])) throw new Error(`por raridade, o Rubinidle mandou ${porRaridade}`)
  const eri = estadoRiDe(a.storeModulos.get(ri.id, CHAVE_RI_ESTADO)[CHAVE_RI_ESTADO])
  if (eri.situacao !== 'jogando' || eri.fase !== 5) throw new Error(`o Rubinidle publicou ${JSON.stringify(eri)}`)
  a.store.removerPerfil(ri.id)

  // 7. Remover o perfil: view fechada, storage apagado, PC liberado.
  a.store.removerPerfil(perfil.id)
  if (a.gvm.view(perfil.id)) throw new Error('a view do perfil removido continua aberta')
  if (existsSync(join(a.dirModulos, `${perfil.id}.json`))) throw new Error('o storage dos módulos do perfil removido ficou')
  if (a.modulos.acordado()) throw new Error('o powerSaveBlocker continuou ligado sem páginas com módulos')

  return `start antes da página (hook ${String(s1.ws)}, Rotom ${String(s2.rotom)}, Treinador de XP, Chocadeira, Recompensas do PvP), idle sob CSP, CSS (${posicao}), storage nos dois sentidos, ` +
    'Comparador PvE acima do Auto Hunt sem oscilar, com o poder do original e a lista da conta ordenada, sendMessage/enviarParaView, voto oculto concluído, recarga ao ligar, ' +
    'ao vivo ao desligar, automações passadas para o jogo e desligadas no Hub, One Piece (auto.js antes da página, loja publicada, Modo Economia ao vivo, voto oculto no TopIdle e no IdleHub), ' +
    'Rubinidle (auto.js antes da página, ligado de fábrica, bolsa por raridade ao vivo, estado publicado), powerSaveBlocker e limpeza'
}
