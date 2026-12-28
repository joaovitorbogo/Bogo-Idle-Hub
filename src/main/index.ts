import { CHAVE_AUTO_HUNT, CHAVE_AUTO_HUNTS, CHAVE_AUTO_LIMITE, CHAVE_AUTO_LOJA } from '../shared/auto-hunt'
import { CHAVE_OP_AUTO, CHAVE_OP_ESTADO, CHAVE_OP_LOJA, CHAVE_OP_VOTO } from '../shared/onepiece'
import { CHAVE_RI_AUTO, CHAVE_RI_ESTADO } from '../shared/rubinidle'
import { app, BaseWindow, BrowserWindow, WebContentsView, dialog, powerSaveBlocker, session } from 'electron'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { IPC } from '../shared/ipc'
import type { Game, EstadoStream, CanalStatus, MoldeTroca, Recompensa } from '../shared/types'
import type { ContaFarm } from '../shared/farm-protocol'
import { FarmHost } from './farm/farm-host'
import { arqPerfis, arqVault, dirDados, dirEventos, dirExtensoes, dirModulos, raizModulosPokeIdle } from './paths'
import { ProfileStore } from './store/profile-store'
import { Vault, cifraSafeStorage } from './store/vault'
import { EventLog } from './store/event-log'
import { carregarCatalogo } from './games/catalog'
import { GameViewManager } from './views/game-view-manager'
import { Watchdog } from './watchdog/watchdog'
import { PerfGovernor } from './perf/perf-governor'
import { registrarHandlers } from './ipc-handlers'
import { EstatisticasJogo } from './estatisticas'
import { zerarSessoes } from './zerar-sessao'
import { buffsDaConta, parceirosMaisRecentes, sincronizarParceiros } from '../shared/buffs'
import { xpAtePorConta } from '../shared/evento-xp'
import { flagsDoPerfil, nenhumModulo } from '../shared/modulos'
import { autoDoVoto, marcarAuto, objetivosPadrao } from '../shared/objetivos'
import { KickBridge } from './kick/kick-bridge'
import { ModoAprender, exigeIntegridade } from './redeem/aprender'
import { PaginaTwitch } from './redeem/pagina-twitch'
import { limparConta } from './limpeza-conta'
import { fecharVaiParaBandeja } from './fechar-janela'
import { ExtensionHost } from './extensions/extension-host'
import { prepararSmokeExt, smokeExt } from './smoke-ext'
import { prepararSmokeModulos, smokeModulos, urlVotoSmoke } from './smoke-modulos'
import { smokeCockpit } from './smoke-cockpit'
import { StoreModulos } from './modulos/store-modulos'
import { ModulosHost } from './modulos/modulos-host'
import { Cockpit } from './modulos/cockpit'
import { ServicoVoto } from './modulos/voto'
import { criarParaOJogo } from './modulos/para-o-jogo'
import { criarBandeja, mostrarJanela, type BandejaHub } from './tray'
import { FiltroNotificacao } from './notify/regras'
import { Notifier, type Canal } from './notify/notifier'
import { dadosParaPainel, montarCanais, migrarSegredosNotificacao } from './notify/segredos'
import { relogioReal } from '../shared/relogio'
import { fpsMaximoValido } from '../shared/fps'
import { gpuLigadaNoArquivo } from './gpu'
import { Manutencao } from './manutencao'
import { MonitorPulso } from './modulos/monitor-pulso'
import { CHAVE_PULSO } from '../shared/pulso'
import { JanelaRelatorio } from './relatorio'
import { Atualizador, type UpdaterLike } from './atualizador'
import { bloquearPasskeys } from './sem-passkey'
import type { ResultadoTeste } from '../shared/ipc'

const aqui = dirname(fileURLToPath(import.meta.url))
const SMOKE = process.argv.includes('--smoke')
const SMOKE_TIMEOUT_MS = 20_000
const SMOKE_EXT = process.argv.includes('--smoke-ext')
const SMOKE_EXT_TIMEOUT_MS = 90_000
const SMOKE_MODULOS = process.argv.includes('--smoke-modulos')
const SMOKE_MODULOS_TIMEOUT_MS = 90_000
const SMOKE_COCKPIT = process.argv.includes('--smoke-cockpit')
const SMOKE_COCKPIT_TIMEOUT_MS = 60_000
const DEMO = process.argv.includes('--demo')
/** Iniciado pelo Windows no login: a janela começa escondida (só a bandeja). */
const MINIMIZADO = process.argv.includes('--minimizado')
const ARG_SCREENSHOT = process.argv.find((a) => a.startsWith('--screenshot='))?.slice('--screenshot='.length)
const ARG_MODO = process.argv.find((a) => a.startsWith('--modo='))?.slice('--modo='.length)
/** --screenshot com --tela=relatorio: captura o relatório flutuante (aberto oculto) em vez do painel. */
const ARG_TELA = process.argv.find((a) => a.startsWith('--tela='))?.slice('--tela='.length)
const SCREENSHOT_ESPERA_MS = 5000
/** Limite total do --screenshot (painel que nunca carrega não pode pendurar o processo). */
const SCREENSHOT_TIMEOUT_MS = 60_000
/** --bench=<segundos>: liga todos os perfis, mede CPU/RAM nos 3 modos e grava bench-<data>.json. */
const ARG_BENCH = process.argv.find((a) => a.startsWith('--bench='))?.slice('--bench='.length)
const BENCH_SEGUNDOS = ARG_BENCH !== undefined ? Number(ARG_BENCH) : undefined
const BENCH = BENCH_SEGUNDOS !== undefined && Number.isFinite(BENCH_SEGUNDOS) && BENCH_SEGUNDOS > 0
/** Opcional: roda o bench num userData à parte (ex.: perfis de teste), sem tocar nos dados reais. */
const ARG_BENCH_DADOS = process.argv.find((a) => a.startsWith('--bench-dados='))?.slice('--bench-dados='.length)
/** Pasta do bench-<data>.json (o scripts/bench.mjs passa a raiz do projeto). */
const ARG_BENCH_SAIDA = process.argv.find((a) => a.startsWith('--bench-saida='))?.slice('--bench-saida='.length)
/** Auto-update só no app instalado e nunca nos modos de teste. */
const SEM_UPDATE = SMOKE || SMOKE_EXT || SMOKE_MODULOS || SMOKE_COCKPIT || DEMO || !!ARG_SCREENSHOT || BENCH

app.setName('Bogo-Idle-Hub')
// O smoke roda num userData temporário e isolado: nunca toca nos dados reais
// (e o lock de instância única, que é por userData, não briga com a app aberta).
// --smoke-ext, --smoke-modulos, --screenshot e --demo também usam userData temporário (nunca semeiam perfis de teste nos dados reais).
// --bench: userData temporário por padrão; dados reais só com --bench-dados=<pasta> explícito.
if (BENCH && ARG_BENCH_DADOS) app.setPath('userData', ARG_BENCH_DADOS)
if (SMOKE || SMOKE_EXT || SMOKE_MODULOS || SMOKE_COCKPIT || ARG_SCREENSHOT || DEMO || (BENCH && !ARG_BENCH_DADOS)) app.setPath('userData', mkdtempSync(join(tmpdir(), 'bogo-idle-hub-smoke-')))
// Aceleração de GPU desligada por padrão (ver gpu.ts): tem de ser decidida antes do app ficar pronto.
if (!gpuLigadaNoArquivo(arqPerfis())) app.disableHardwareAcceleration()
// Toda sessão (jogo, popups de login, Twitch, Kick) sem o diálogo de passkey do Windows (ver sem-passkey.ts).
app.on('session-created', bloquearPasskeys)
// Nas fumaças nenhum erro vira a caixa modal do Electron (que trava o processo até alguém clicar OK):
// imprime e sai 1.
if (SMOKE || SMOKE_EXT || SMOKE_MODULOS || SMOKE_COCKPIT || BENCH || ARG_SCREENSHOT) {
  const rotulo = ARG_SCREENSHOT ? 'SCREENSHOT FALHOU' : SMOKE ? 'SMOKE FALHOU' : SMOKE_EXT ? 'EXT FALHOU' : SMOKE_MODULOS ? 'MODULOS FALHOU' : SMOKE_COCKPIT ? 'COCKPIT FALHOU' : 'BENCH FALHOU'
  const morrer = (tipo: string) => (e: unknown) => {
    console.error(`${rotulo}: ${tipo}: ${e instanceof Error ? e.stack ?? e.message : String(e)}`)
    sairJa(1)
  }
  process.on('uncaughtException', morrer('exceção não tratada'))
  process.on('unhandledRejection', morrer('promessa rejeitada sem tratamento'))
}

let janela: BaseWindow | null = null
let limiteSmoke: ReturnType<typeof setTimeout> | undefined
/** true a partir do app.quit(): aí fechar a janela é para valer (senão vai para a bandeja). */
let saindo = false
let bandejaAtual: BandejaHub | null = null
let farmAtual: FarmHost | null = null
/** app.exit não emite before-quit/closed: destrói a bandeja antes, para o ícone não ficar órfão na área de notificação. */
function sairJa(codigo: number): void {
  if (bandejaAtual && !bandejaAtual.isDestroyed()) bandejaAtual.destroy()
  try { farmAtual?.parar() } catch { /* já parado */ } // senão o utilityProcess do farm fica órfão
  app.exit(codigo)
}
app.on('before-quit', () => { saindo = true })

/** Registra/remove a app no início do Windows. Só instalada: em dev o executável seria o electron.exe puro. */
function aplicarAutostart(ligado: boolean): void {
  if (!app.isPackaged) return
  try { app.setLoginItemSettings({ openAtLogin: ligado, args: ['--minimizado'] }) } catch (e) { console.warn('Não foi possível ajustar o início com o Windows:', (e as Error).message) }
}

interface App {
  janela: BaseWindow
  painel: WebContentsView
  store: ProfileStore
  vault: Vault | null
  log: EventLog
  catalogo: Game[]
  gvm: GameViewManager
  ext: ExtensionHost
  modulos: ModulosHost
  cockpit: Cockpit
  voto: ServicoVoto
  storeModulos: StoreModulos
  paraOJogo: ReturnType<typeof criarParaOJogo>
  governor: PerfGovernor
  farm: FarmHost
  farmPronto: Promise<void>
  bandeja: BandejaHub | null
  relatorio: JanelaRelatorio
}

function iniciar(): App {
  mkdirSync(dirDados(), { recursive: true })

  const store = new ProfileStore(arqPerfis())
  store.carregar()

  let vault: Vault | null = null
  try {
    vault = new Vault(arqVault(), cifraSafeStorage())
    vault.carregar()
  } catch (e) {
    // Sem cifragem do sistema não há cofre; o resto da app funciona (sem auto-relogin).
    console.error('Cofre indisponível:', (e as Error).message)
    vault = null
  }
  // Instalações antigas guardavam webhook/token em profiles.json: move para o cofre.
  if (vault) migrarSegredosNotificacao(store, vault)

  const log = new EventLog(dirEventos())
  try { log.limparAntigos(30) } catch (e) { console.warn('Não foi possível apagar eventos antigos:', (e as Error).message) }

  const catalogo = carregarCatalogo(app.isPackaged ? join(process.resourcesPath, 'games') : join(app.getAppPath(), 'games'))
  if (SMOKE) {
    catalogo.push({ id: 'smoke', nome: 'Smoke', url: 'data:text/html,<title>smoke</title><p>ok</p>', icone: '' })
  }

  if (SMOKE_EXT) catalogo.push(prepararSmokeExt(join(dirDados(), 'smoke-ext')))
  if (SMOKE_MODULOS || SMOKE_COCKPIT) prepararSmokeModulos(catalogo)

  if (DEMO) semearDemo(store, log, catalogo)

  const j = new BaseWindow({
    width: 1280, height: 800, minWidth: 800, minHeight: 500,
    backgroundColor: '#14161b', title: 'Bogo-Idle-Hub', show: !SMOKE && !SMOKE_EXT && !SMOKE_MODULOS && !SMOKE_COCKPIT && !BENCH && !MINIMIZADO
  })
  janela = j
  // Sem o menu padrão do Electron (File/Edit/View): no Windows ele é anexado depois que o painel já foi
  // dimensionado, sem 'resize', e empurrava o painel 26 px para baixo (o "+ Nova conta" do rodapé ficava
  // cortado ao meio até maximizar). O Hub não usa o menu; de quebra some o Ctrl+R que recarregava o painel.
  j.removeMenu()

  // Painel por baixo, ocupando a janela inteira; as views de jogo ficam por cima,
  // nos retângulos que o painel informa via IPC.areaViews.
  const painel = new WebContentsView({
    webPreferences: { preload: join(aqui, '../preload/hub.cjs'), contextIsolation: true, sandbox: true }
  })
  j.contentView.addChildView(painel)
  const ajustarPainel = () => {
    const { width, height } = j.getContentBounds()
    painel.setBounds({ x: 0, y: 0, width, height })
  }
  ajustarPainel()
  j.on('resize', ajustarPainel)
  // Em dev o electron-vite expõe a URL do servidor; em produção carrega o arquivo gerado.
  if (process.env.ELECTRON_RENDERER_URL) void painel.webContents.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void painel.webContents.loadFile(join(aqui, '../renderer/index.html'))

  // Relatório flutuante (sempre por cima): recebe os mesmos eventos do painel; o painel sabe se está aberto.
  // Atualização automática (GitHub Releases): só no app instalado e fora dos modos de teste.
  const atualizador = new Atualizador({
    ativo: app.isPackaged && !SEM_UPDATE, versao: app.getVersion(), carregar: carregarUpdater,
    enviar: (e) => enviar(IPC.atualizacao, e), registrar: (e) => log.registrar(e)
  })
  atualizador.iniciar()
  const relatorio = new JanelaRelatorio(aqui, () => enviar(IPC.relatorio, { aberto: false, mini: relatorio.ehMini() }), !!ARG_SCREENSHOT)
  const enviar = (canal: string, dados: unknown) => {
    if (!painel.webContents.isDestroyed()) painel.webContents.send(canal, dados)
    const rel = relatorio.webContents()
    if (rel && !rel.isDestroyed()) rel.send(canal, dados)
  }

  // Extensões MV3: carregadas na sessão do perfil antes do primeiro loadURL da view.
  const ext = new ExtensionHost(store, dirExtensoes())
  ext.on('erro', (perfilId: string, texto: string) => log.registrar({ tipo: 'erro', texto, perfilId }))
  // Jogos colados em "Outros" (sem automação) entram no catálogo como os de games/*.json.
  for (const g of store.dados.jogosExtras) if (!catalogo.some((x) => x.id === g.id)) catalogo.push(g)
  const gvm = new GameViewManager(j, store, catalogo, log, (perfil, wc) => ext.aplicar(perfil, wc, j))
  /** Registra um jogo colado: salvo, no catálogo (o painel o lê por IPC.jogos) e no GameViewManager. */
  const registrarJogo = (g: Game): void => {
    store.adicionarJogo(g)
    if (!catalogo.some((x) => x.id === g.id)) catalogo.push(g)
    gvm.registrarJogo(g)
  }
  gvm.on('destruida', (perfilId: string) => ext.soltar(perfilId))
  // Módulos PokeIdle nativos: precisa existir antes da primeira view (o preload pede os scripts ao carregar).
  const storeModulos = new StoreModulos(dirModulos())
  // O editor do Hub acompanha o que o jogo grava: Auto Hunt (config, loja, hunts e limite da Outland) e as automações do
  // One Piece e do Rubinidle.
  const chavesDoEditor = new Set([CHAVE_AUTO_HUNT, CHAVE_AUTO_LOJA, CHAVE_AUTO_HUNTS, CHAVE_AUTO_LIMITE, CHAVE_OP_AUTO, CHAVE_OP_LOJA, CHAVE_OP_ESTADO, CHAVE_OP_VOTO,
    CHAVE_RI_AUTO, CHAVE_RI_ESTADO])
  storeModulos.on('mudou', (perfilId: string, changes: Record<string, unknown>) => {
    const c = Object.fromEntries(Object.entries(changes).filter(([k]) => chavesDoEditor.has(k)))
    if (Object.keys(c).length) enviar(IPC.modulosMudou, { perfilId, changes: c })
  })

  const modulos = new ModulosHost({ store, gvm, modulos: storeModulos, raiz: raizModulosPokeIdle(),
    urlAceita: SMOKE_MODULOS || SMOKE_COCKPIT ? (u) => u.startsWith('data:') : undefined,
    urlAceitaAutomacao: SMOKE_MODULOS ? (u) => u.startsWith('data:') : undefined })
  const cockpit = new Cockpit(modulos, { store, raiz: raizModulosPokeIdle(), preload: join(aqui, '../preload/cockpit.cjs'), mostrar: !(SMOKE || SMOKE_EXT || SMOKE_MODULOS || SMOKE_COCKPIT || BENCH),
    pastaDownloads: SMOKE_COCKPIT ? () => dirDados() : undefined })
  // Voto automático no IdleHub: nos modos de fumaça a janela de voto nunca aparece.
  const voto = new ServicoVoto({ store, modulos: storeModulos, registrarAcao: (a, f) => modulos.registrarAcao(a, f), log,
    raiz: raizModulosPokeIdle(), preload: join(aqui, '../preload/idlehub.cjs'),
    suprimirJanelas: SMOKE || SMOKE_EXT || SMOKE_MODULOS || SMOKE_COCKPIT || DEMO || !!ARG_SCREENSHOT || BENCH,
    urlDe: SMOKE_MODULOS ? urlVotoSmoke : undefined,
    // "Testar voto agora": a página da conta responde (PokeIdle: voto/jogo.js com o nick e o link oficiais; One Piece:
    // onepiece/auto.js com o id, o nick e a situação do TopIdle e do IdleHub).
    infoDoJogo: (perfilId) => modulos.enviarParaView(perfilId, { action: 'VOTO_INFO' }),
    // Voto deu certo: marca a tarefa automática daquele site nos objetivos do jogo da conta.
    votou: (perfilId, site) => {
      const gameId = store.dados.perfis.find((p) => p.id === perfilId)?.gameId
      if (!gameId) return
      const c = store.dados.config
      const atual = c.objetivos?.[gameId] ?? objetivosPadrao(gameId)
      store.salvarConfig({ ...c, objetivos: { ...c.objetivos, [gameId]: marcarAuto(atual, autoDoVoto(site), Date.now()) } })
    } })
  const watchdog = new Watchdog(gvm, store, log, vault, enviar)
  // Estatísticas da sessão de hunt (relatório): só as contas ligadas; o painel recebe no máximo a cada 2 s.
  let relogioDemo = 0
  const estatisticas = new EstatisticasJogo(() => Date.now() + relogioDemo)
  if (DEMO) {
    // Duas sessões de exemplo com 40 min de amostras (o relógio volta no tempo só durante a semeadura).
    const [a, b] = store.dados.perfis
    for (let i = 40; i >= 0; i--) {
      relogioDemo = -i * 60_000
      const m = 40 - i
      const sessao = (ms: number, k: number) => JSON.stringify({ ms: ms + m * 60_000, xpTreinador: k * (3_442_013 + m * 340_000), xpPokemon: k * (1_200_000 + m * 120_000),
        gold: k * (146_481 + m * 14_600), abates: k * (1_800 + m * 18), capturas: 12 + m, shiniesVistos: 7 + Math.floor(m / 8), shinies: Math.floor(m / 20), bossTokens: k * 27, fragChave: 1, tmPecaAoe: 9 })
      if (a) estatisticas.registrar(a.id, 'sessao-hunt:', [{ chave: 'sessao-hunt:principal', valor: sessao(10 * 3_600_000, 1) }], undefined, String(42 + Math.floor(m / 10)))
      if (b) estatisticas.registrar(b.id, 'sessao-hunt:', [{ chave: 'sessao-hunt:altkick', valor: sessao(3 * 3_600_000, 0.4) }], undefined, String(17 + Math.floor(m / 20)))
    }
    relogioDemo = 0
    // Buffs e parceiros de exemplo (o que o jogo manda em eu.twitch).
    const agora = Date.now()
    const parceiros = [{ canal: 'canal_a', nome: 'Canal A', aoVivo: true, espectadores: 320, ativo: true },
      { canal: 'canal_b', nome: 'Canal B', aoVivo: false, espectadores: 0, ativo: true }]
    if (a) estatisticas.registrarPlataformas(a.id, { lidoEm: agora, twitch: { fim: { xp: agora + 130 * 60_000, shiny: agora + 40 * 60_000 }, minutos: 60, vinculado: true, parceiros } })
  }
  let envioEstatisticas: NodeJS.Timeout | null = null
  estatisticas.on('mudou', () => {
    envioEstatisticas ??= setTimeout(() => { envioEstatisticas = null; enviar(IPC.estatisticas, estatisticas.resumo()) }, 2000)
  })
  const governor = new PerfGovernor(gvm, () => fpsMaximoValido(store.dados.config.fpsMaximo), () => store.dados.config.economiaMaxima !== false)
  governor.pidPainel = () => (painel.webContents.isDestroyed() ? undefined : painel.webContents.getOSProcessId())
  // Recarga automática periódica e "Impedir o repouso do PC" (Configurações).
  const manutencao = new Manutencao({ gvm, blocker: powerSaveBlocker, config: () => store.dados.config, registrar: (e) => log.registrar(e) })
  // Automação parada com a página no ar (script morto ou sem o servidor do jogo): recarrega e, se não voltar, avisa.
  if (!SEM_UPDATE) {
    const pulso = new MonitorPulso({
      ids: () => gvm.ids(), comAutomacao: (id) => modulos.comAutomacao(id),
      pulso: (id) => storeModulos.get(id, CHAVE_PULSO)[CHAVE_PULSO], recarregar: (id) => gvm.recarregar(id),
      registrar: (e) => log.registrar(e), agora: () => Date.now()
    })
    setInterval(() => pulso.tick(), 60_000)
  }
  // FarmEngine (Twitch/Kick) num utilityProcess; out/main/farm.js fica ao lado do bundle principal.
  const farm = new FarmHost(join(aqui, 'farm.js'))
  farmAtual = farm
  const estadosStream: Record<string, { estado: EstadoStream; canais: CanalStatus[] }> = {}
  let marcarPronto: () => void = () => {}
  const farmPronto = new Promise<void>((ok) => { marcarPronto = ok })
  const montarContas = (): ContaFarm[] => store.dados.contas.map((c) => {
    // O vínculo Twitch/Kick ↔ jogo é feito no próprio jogo: basta uma conta ligada que use esta conta de stream.
    const podeTrocar = store.dados.perfis.some((p) => p.ligado && (c.plataforma === 'twitch' ? p.twitchId : p.kickId) === c.id)
    return {
      id: c.id, plataforma: c.plataforma, usuario: c.usuario, canais: c.canais, regras: c.regras, podeTrocar,
      twitch: c.plataforma === 'twitch' ? vault?.get<{ token: string; deviceId: string; userId: string }>(`twitch:${c.id}`) : undefined,
      kick: c.plataforma === 'kick' && c.userId ? { userId: c.userId } : undefined,
      molde: vault?.get<MoldeTroca>(`molde:${c.id}`),
      trocasHoje: log.trocasHoje(c.id)
    }
  })
  // Janela de ativação (twitch.tv/activate) na partition da conta, sem preload.
  const ativacoes = new Map<string, BrowserWindow>()
  const fecharAtivacao = (contaId: string) => {
    const w = ativacoes.get(contaId); ativacoes.delete(contaId)
    if (w && !w.isDestroyed()) w.close()
  }
  const abrirAtivacao = (contaId: string) => {
    const conta = store.dados.contas.find((c) => c.id === contaId)
    if (!conta) return
    fecharAtivacao(contaId)
    const w = new BrowserWindow({
      width: 500, height: 700, title: 'Ativar Twitch', autoHideMenuBar: true,
      webPreferences: { partition: conta.partition, contextIsolation: true, sandbox: true, nodeIntegration: false }
    })
    ativacoes.set(contaId, w)
    w.on('closed', () => { if (ativacoes.get(contaId) === w) ativacoes.delete(contaId) })
    void w.loadURL('https://www.twitch.tv/activate')
  }
  const enviarConfig = () => farm.enviar({ t: 'config', contas: montarContas() })
  // Buffs do jogo → farm ("manter no mínimo X horas de buff"): para cada conta de stream, a leitura mais recente
  // das contas de jogo ligadas que a usam. Só vai o que mudou (forcar: o farm reiniciou e perdeu tudo).
  const ultimosBuffs = new Map<string, string>()
  const enviarBuffs = (forcar = false) => {
    const leituras = estatisticas.plataformas()
    for (const c of store.dados.contas) {
      const perfis = store.dados.perfis.filter((p) => p.ligado && (c.plataforma === 'twitch' ? p.twitchId : p.kickId) === c.id)
      const lidas = perfis.map((p) => leituras[p.id]).filter((x) => x !== undefined)
      const lidos = buffsDaConta(lidas, c.plataforma)
      const cfgs = Object.fromEntries(perfis.map((p) => [p.id, storeModulos.get(p.id, CHAVE_AUTO_HUNT)[CHAVE_AUTO_HUNT]]))
      const xpAte = xpAtePorConta({ contaId: c.id, plataforma: c.plataforma, perfis, leituras, cfgs, agora: Date.now() })
      const buffs = lidos && xpAte !== undefined ? { ...lidos, xpAte } : lidos
      const s = JSON.stringify(buffs ?? null)
      if (!forcar && (ultimosBuffs.get(c.id) ?? 'null') === s) continue
      ultimosBuffs.set(c.id, s)
      farm.enviar({ t: 'buffs', contaId: c.id, buffs })
    }
  }
  // "Atualizar com os parceiros do PokeIdle" (conta de stream): os canais seguem os parceiros lidos do jogo, mesmo
  // com o editor fechado. Adiado: roda fora do 'mudou' da store e junta várias leituras seguidas numa gravação.
  let timerParceiros: NodeJS.Timeout | null = null
  const sincronizarCanaisParceiros = () => {
    timerParceiros ??= setTimeout(() => {
      timerParceiros = null
      const leituras = Object.values(estatisticas.plataformas())
      for (const c of [...store.dados.contas]) {
        if (!c.seguirParceiros) continue
        const canais = sincronizarParceiros(c.canais, parceirosMaisRecentes(leituras, c.plataforma))
        if (canais !== c.canais) store.salvarConta({ ...c, canais }) // 'mudou' reenvia a config ao farm
      }
    }, 1000)
  }
  let envioPlataformas: NodeJS.Timeout | null = null
  estatisticas.on('plataformas', () => {
    enviarBuffs()
    sincronizarCanaisParceiros()
    envioPlataformas ??= setTimeout(() => { envioPlataformas = null; enviar(IPC.plataformas, estatisticas.plataformas()) }, 2000)
  })
  // AutoBoost ligado/desligado ou % mudada no editor: o alvo do buff de XP muda junto.
  storeModulos.on('mudou', (_perfilId: string, changes: Record<string, unknown>) => { if (CHAVE_AUTO_HUNT in (changes ?? {})) enviarBuffs() })
  // Kick: REST dentro da sessão Chromium da conta; a janela de login/"Resolver" reenvia a config ao fechar
  // (o farm acorda a conta que estava em relogar/precisa_atencao).
  const kick = new KickBridge(store)
  kick.on('fechou', (contaId: string) => { enviarConfig(); enviar(IPC.kickFechou, { contaId }) })
  // Troca automática: página oculta da Twitch (molde com Client-Integrity), modo aprender e pedidos ao farm
  // que o painel espera (lista de recompensas, diagnóstico).
  const paginaTwitch = new PaginaTwitch()
  const aprender = new ModoAprender()
  const pedidosRecompensas = new Map<string, ((r: Recompensa[]) => void)[]>()
  const pedidosDiagnostico = new Map<string, ((r: { ok: boolean; detalhe: string }) => void)[]>()
  const esperarFarm = <T>(mapa: Map<string, ((r: T) => void)[]>, chave: string, ms: number, vazio: T, pedir: () => void): Promise<T> =>
    new Promise<T>((ok) => {
      const fila = mapa.get(chave) ?? []
      let feito = false
      const cb = (r: T) => { if (feito) return; feito = true; clearTimeout(t); ok(r) }
      const t = setTimeout(() => {
        const f = mapa.get(chave); const i = f?.indexOf(cb) ?? -1
        if (f && i >= 0) f.splice(i, 1)
        cb(vazio)
      }, ms)
      fila.push(cb)
      mapa.set(chave, fila)
      pedir()
    })
  const responderFarm = <T>(mapa: Map<string, ((r: T) => void)[]>, chave: string, r: T) => {
    const f = mapa.get(chave); mapa.delete(chave)
    for (const cb of f ?? []) cb(r)
  }
  // Notificações: Windows (se ligado), Discord (se webhook) e Telegram (se token + chat). As regras vêm da config atual.
  // Nas fumaças/demo nada é enviado (nem toast na tela do usuário).
  const semAvisos = SMOKE || SMOKE_EXT || SMOKE_MODULOS || SMOKE_COCKPIT || DEMO || !!ARG_SCREENSHOT || BENCH
  const canaisNomeados = (): { nome: ResultadoTeste['canal']; canal: Canal }[] => {
    return montarCanais(store.dados.config.notificacoes, vault)
  }
  const filtroNotif = new FiltroNotificacao(store.dados.config.notificacoes, () => relogioReal.agora())
  const notifier = new Notifier(filtroNotif, () => canaisNomeados().map((c) => c.canal))
  const apelidoDe = (id?: string) => store.dados.perfis.find((p) => p.id === id)?.apelido
  const avisar = (texto: string, perfilId: string) => {
    if (semAvisos) return
    void notifier.aoEvento({ ts: relogioReal.agora(), tipo: 'ext', texto, perfilId }, apelidoDe(perfilId))
  }
  const testarNotificacao = async (): Promise<ResultadoTeste[]> =>
    Promise.all(canaisNomeados().map(async ({ nome, canal }): Promise<ResultadoTeste> => {
      try { await canal.enviar('Bogo-Idle-Hub', 'Aviso de teste: as notificações estão funcionando.'); return { canal: nome, ok: true } }
      catch (e) { return { canal: nome, ok: false, erro: (e as Error).message } }
    }))
  // Respostas da ponte só valem para o processo do farm que pediu (reqId recomeça quando ele reinicia).
  let geracaoFarm = 0
  // Farm caiu: nada está farmando; limpa o "farmando" velho da UI.
  farm.on('caiu', () => {
    geracaoFarm++
    for (const id of Object.keys(estadosStream)) {
      estadosStream[id] = { estado: 'parado', canais: estadosStream[id].canais.map((c) => ({ ...c, assistindo: false })) }
    }
    enviar(IPC.estadosStream, { ...estadosStream })
    atualizarTooltip()
  })
  farm.on('mensagem', (m) => {
    if (m.t === 'pronto') {
      console.log('farm pronto'); marcarPronto()
      // O host reenvia a última config (com a contagem de trocas do dia de antes da queda): manda a atual por cima.
      enviarConfig()
      enviarBuffs(true)
    }
    else if (m.t === 'evento') log.registrar(m.evento)
    else if (m.t === 'twitch:codigo') {
      abrirAtivacao(m.contaId)
      enviar(IPC.twitchCodigo, { tipo: 'codigo', contaId: m.contaId, userCode: m.userCode, verificationUri: m.verificationUri, expiraEm: m.expiraEm })
    } else if (m.t === 'twitch:ok') {
      fecharAtivacao(m.contaId)
      const c = store.dados.contas.find((x) => x.id === m.contaId)
      if (!vault) enviar(IPC.twitchCodigo, { tipo: 'falhou', contaId: m.contaId, erro: 'Cofre indisponível' })
      else if (c) {
        vault.set(`twitch:${m.contaId}`, { token: m.token, deviceId: m.deviceId, userId: m.userId })
        store.salvarConta({ ...c, usuario: m.usuario, userId: m.userId }) // 'mudou' reenvia a config ao farm
        enviar(IPC.twitchCodigo, { tipo: 'ok', contaId: m.contaId, usuario: m.usuario })
      } // conta removida durante o login: não grava segredo órfão
    } else if (m.t === 'twitch:falhou') {
      fecharAtivacao(m.contaId)
      enviar(IPC.twitchCodigo, { tipo: 'falhou', contaId: m.contaId, erro: m.erro })
    } else if (m.t === 'estado') {
      estadosStream[m.contaId] = { estado: m.estado, canais: m.canais }
      enviar(IPC.estadosStream, { ...estadosStream })
      atualizarTooltip()
    } else if (m.t === 'recompensas') {
      responderFarm(pedidosRecompensas, `${m.contaId}|${m.canal}`, m.recompensas)
    } else if (m.t === 'diagnostico:resultado') {
      responderFarm(pedidosDiagnostico, m.contaId, { ok: m.ok, detalhe: m.detalhe })
    } else if (m.t === 'precisa_molde') {
      const c = store.dados.contas.find((x) => x.id === m.contaId)
      const nome = c ? `${c.plataforma === 'twitch' ? 'Twitch' : 'Kick'} ${c.usuario}` : 'conta'
      log.registrar({ tipo: 'precisa_atencao', texto: `Ensine a troca uma vez (${nome}): a troca automática não funcionou (${m.motivo}). Use "Ensinar a troca" no diagnóstico.`, contaId: m.contaId })
    } else if (m.t === 'regra:desativar') {
      const c = store.dados.contas.find((x) => x.id === m.contaId)
      if (c && c.regras.some((r) => r.id === m.regraId && r.ativa)) {
        store.salvarConta({ ...c, regras: c.regras.map((r) => (r.id === m.regraId ? { ...r, ativa: false } : r)) })
      }
    } else if (m.t === 'twitch:pagina') {
      const g = geracaoFarm
      const c = store.dados.contas.find((x) => x.id === m.contaId)
      const r = c ? paginaTwitch.executar(c, m.canal, { method: m.method, url: m.url, headers: m.headers, body: m.body })
        : Promise.resolve({ ok: false, status: 0, corpo: '', erro: 'conta não encontrada' } as { ok: boolean; status: number; corpo: string; erro?: string; nota?: string })
      void r.then((x) => {
        if (g !== geracaoFarm) return
        farm.enviar({ t: 'twitch:pagina:resposta', reqId: m.reqId, ok: x.ok, status: x.status, corpo: x.corpo,
          ...(x.erro !== undefined ? { erro: x.erro } : {}), ...(x.nota !== undefined ? { nota: x.nota } : {}) })
      })
    } else if (m.t === 'kick:requisicao') {
      const g = geracaoFarm
      void kick.executar(m.contaId, { method: m.method, url: m.url, headers: m.headers, body: m.body }).then((r) => {
        if (g !== geracaoFarm) return
        farm.enviar({ t: 'kick:resposta', reqId: m.reqId, ok: r.ok, status: r.status, corpo: r.corpo, ...(r.erro !== undefined ? { erro: r.erro } : {}) })
      }).catch((e) => {
        if (g !== geracaoFarm) return
        farm.enviar({ t: 'kick:resposta', reqId: m.reqId, ok: false, status: 0, corpo: '', erro: String((e as Error)?.message ?? e) })
      })
    }
  })
  /** Roda um script na página da conta; undefined = sem página aberta. */
  const naPagina = (id: string) => {
    const wc = gvm.view(id)?.webContents
    return wc && !wc.isDestroyed() ? (s: string): Promise<unknown> => wc.executeJavaScript(s) : undefined
  }
  const perfilDe = (id: string) => store.dados.perfis.find((p) => p.id === id)
  const paraOJogo = criarParaOJogo({
    codigo: () => readFileSync(join(raizModulosPokeIdle(), 'para-o-jogo', 'para-o-jogo.js'), 'utf8'),
    flags: (id) => { const p = perfilDe(id); return p ? flagsDoPerfil(p, store.dados.extensoes) : nenhumModulo() },
    estados: () => watchdog.estados(), executar: naPagina,
    ler: (id) => storeModulos.get(id, null), gravar: (id, itens) => storeModulos.set(id, itens),
    salvarModulos: (id, m) => { const p = perfilDe(id); if (p) store.salvarPerfil({ ...p, modulos: { ...p.modulos, ...m } }) },
    registrar: (e) => log.registrar(e)
  })
  registrarHandlers({ painel: () => painel.webContents, store,
    relatorio: () => relatorio.webContents(),
    atualizacao: (acao) => acao === 'verificar' ? atualizador.verificar()
      : acao === 'instalar' ? Promise.resolve((atualizador.instalar(), atualizador.estado()))
      : Promise.resolve(atualizador.estado()),
    relatorioAcao: (p, doRelatorio) => {
      if (p.acao === 'alternar' && !doRelatorio) relatorio.alternar()
      else if (p.acao === 'mini' && doRelatorio) relatorio.alternarMini()
      else if (p.acao === 'fechar') relatorio.fechar()
      else if (p.acao === 'focar' && doRelatorio && p.perfilId && store.dados.perfis.some((x) => x.id === p.perfilId)) {
        mostrarJanela(j)
        if (!painel.webContents.isDestroyed()) painel.webContents.send(IPC.focar, p.perfilId)
      }
      const estado = { aberto: relatorio.aberto(), mini: relatorio.ehMini() }
      if (!painel.webContents.isDestroyed()) painel.webContents.send(IPC.relatorio, estado)
      return estado
    }, log, vault, catalogo, registrarJogo, gvm, governor, watchdog, estatisticas, estadosStream: () => estadosStream,
    zerarSessao: (perfilIds) => zerarSessoes({
      perfis: () => store.dados.perfis, catalogo, estados: () => watchdog.estados(), executar: naPagina,
      zerarEstatisticas: (id) => estatisticas.zerar(id), registrar: (e) => log.registrar(e)
    }, perfilIds),
    twitchLogin: (contaId) => farm.enviar({ t: 'twitch:login', contaId }),
    twitchLoginCancelar: (contaId) => { fecharAtivacao(contaId); farm.enviar({ t: 'twitch:login:cancelar', contaId }) },
    kickLogin: (contaId) => { kick.abrirLogin(contaId) },
    kickToken: (contaId, token) => kick.entrarComToken(contaId, token),
    contaRemovida: (c) => limparConta(c, {
      apagarSegredo: (k) => { if (vault?.get(k) !== undefined) vault.apagar(k) },
      fecharAtivacao, cancelarLogin: (id) => farm.enviar({ t: 'twitch:login:cancelar', contaId: id }),
      cancelarAprender: (id) => aprender.cancelar(id), fecharPaginaTwitch: (id) => paginaTwitch.fechar(id),
      descartarKick: (x) => { void kick.descartar(x) },
      limparSessao: (p) => { void session.fromPartition(p).clearStorageData().catch(() => {}) },
      esquecerEstado: (id) => {
        delete estadosStream[id]
        enviar(IPC.estadosStream, { ...estadosStream })
        atualizarTooltip()
      }
    }),
    recompensas: (contaId, canal) => esperarFarm<Recompensa[]>(pedidosRecompensas, `${contaId}|${canal}`, 30_000, [],
      () => farm.enviar({ t: 'recompensas:listar', contaId, canal })),
    diagnostico: (p) => esperarFarm(pedidosDiagnostico, p.contaId, 120_000, { ok: false, detalhe: 'O farm não respondeu em 2 min.' },
      () => farm.enviar({ t: 'diagnostico:trocar', contaId: p.contaId, canal: p.canal, rewardId: p.rewardId })),
    aprender: (c, p) => {
      if (!vault) throw new Error('Cofre indisponível: o molde não teria onde ficar')
      aprender.iniciar(c, { canal: p.canal, rewardId: p.rewardId, cost: p.custo, title: p.titulo }, (molde) => {
        if (!store.dados.contas.some((x) => x.id === c.id)) return // conta removida durante o aprender: nada de molde órfão
        vault.set(`molde:${c.id}`, molde)
        enviarConfig()
        log.registrar({ tipo: 'info', texto: `Troca aprendida para ${c.usuario}${exigeIntegridade(molde) ? ' (com Client-Integrity: a troca roda numa página oculta da Twitch)' : ''}`, contaId: c.id })
        enviar(IPC.aprendeu, { contaId: c.id, ok: true, integridade: exigeIntegridade(molde) })
      }, (capturou) => { if (!capturou) enviar(IPC.aprendeu, { contaId: c.id, ok: false }) })
    },
    molde: (contaId, acao) => {
      const m = vault?.get<MoldeTroca>(`molde:${contaId}`)
      if (acao === 'apagar') {
        if (m) { vault!.apagar(`molde:${contaId}`); enviarConfig() }
        return { tem: false }
      }
      if (!m) return { tem: false }
      let host = ''
      try { host = new URL(m.url).host } catch { /* molde estranho */ }
      return { tem: true, metodo: m.method, host, integridade: exigeIntegridade(m) }
    },
    ext,
    escolherExtensao: async (zip) => {
      const r = await dialog.showOpenDialog(j, zip
        ? { title: 'Instalar extensão (.zip)', properties: ['openFile'], filters: [{ name: 'Extensão compactada', extensions: ['zip'] }] }
        : { title: 'Instalar extensão (pasta com manifest.json)', properties: ['openDirectory'] })
      return r.canceled ? undefined : r.filePaths[0]
    },
    escolherArquivo: async (modo) => {
      const filtros = [{ name: 'Bogo-Idle-Hub (JSON)', extensions: ['json'] }]
      if (modo === 'salvar') {
        const r = await dialog.showSaveDialog(j, { title: 'Exportar perfis e contas', defaultPath: 'bogo-idle-hub.json', filters: filtros })
        return r.canceled ? undefined : r.filePath
      }
      const r = await dialog.showOpenDialog(j, { title: 'Importar perfis e contas', properties: ['openFile'], filters: filtros })
      return r.canceled ? undefined : r.filePaths[0]
    },
    escolherTxt: async (nomePadrao) => {
      const r = await dialog.showSaveDialog(j, { title: 'Exportar atividade', defaultPath: nomePadrao, filters: [{ name: 'Texto', extensions: ['txt'] }] })
      return r.canceled ? undefined : r.filePath
    },
    testarNotificacao,
    avisar,
    modulos: storeModulos, paraOJogo, cockpit: (id, aba) => { cockpit.abrir(id, aba) },
    entrarIdlehub: (id, site) => voto.entrar(id, site), idlehubLogado: (id, site) => voto.logado(id, site), testarVoto: (id) => voto.testar(id) })

  log.on('evento', (e) => {
    enviar(IPC.evento, e)
    // 'ext' (relatos das extensões) só avisa pelo 'alerta' (handler do report); info/conquista não viram notificação.
    if (!semAvisos && e.tipo !== 'ext') void notifier.aoEvento(e, apelidoDe(e.perfilId))
  })
  governor.on('perf', (a) => enviar(IPC.perf, a))
  // Bandeja: menu, tooltip com contas ligadas e farmando.
  // Nos modos de fumaça/demo/screenshot nada aparece na tela do usuário: sem bandeja.
  const bandeja: BandejaHub | null = semAvisos ? null : criarBandeja({
    janela: j, icone: join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'resources', 'tray.png'),
    // Ao retomar, a config fresca (com as trocas do dia) entra antes: o farm guardou a de antes da pausa.
    pausarFarm: (pausado) => { if (!pausado) enviarConfig(); farm.enviar({ t: 'pausar', pausado }) },
    sair: () => app.quit()
  })
  const atualizarTooltip = () => bandeja?.atualizarTooltip(
    store.dados.perfis.filter((p) => p.ligado).length,
    Object.values(estadosStream).filter((s) => s.estado === 'farmando').length)
  bandejaAtual = bandeja
  atualizarTooltip()
  let autostart = store.dados.config.iniciarComWindows
  if (!semAvisos) aplicarAutostart(autostart)
  // Fechar a janela esconde na bandeja (as views continuam vivas); "Sair" e app.quit() fecham de verdade.
  j.on('close', (ev) => {
    // Sem bandeja (--demo, --screenshot...) não há como reabrir a janela: fechar sai de verdade.
    if (!fecharVaiParaBandeja({ saindo, temBandeja: !!bandeja, fecharParaBandeja: store.dados.config.fecharParaBandeja })) return
    ev.preventDefault()
    j.hide()
  })
  store.on('mudou', (dados) => {
    estatisticas.manter(store.dados.perfis.filter((p) => p.ligado).map((p) => p.id))
    enviarBuffs() // o vínculo conta de jogo ↔ conta de stream pode ter mudado
    sincronizarCanaisParceiros() // a opção pode ter sido ligada agora
    filtroNotif.atualizar(dados.config.notificacoes)
    if (dados.config.iniciarComWindows !== autostart) {
      autostart = dados.config.iniciarComWindows
      if (!semAvisos) aplicarAutostart(autostart)
    }
    atualizarTooltip()
    gvm.sincronizar()
    modulos.sincronizar()
    ext.atualizarEnergia()
    governor.reaplicar()
    manutencao.verificar()
    watchdog.emitirEstados()
    enviar(IPC.dados, dadosParaPainel(dados, vault))
    enviarConfig()
  })
  // Painel recarregado (F5/dev) recebe o estado atual de novo.
  painel.webContents.on('did-finish-load', () => watchdog.emitirEstados())

  gvm.sincronizar()
  governor.reaplicar()
  watchdog.iniciar()
  governor.iniciar()
  manutencao.iniciar()
  enviarConfig()
  farm.iniciar()

  j.on('closed', () => {
    janela = null
    bandeja?.destroy()
    watchdog.parar()
    governor.parar()
    manutencao.parar()
    relatorio.fechar()
    farm.parar()
    paginaTwitch.fecharTodas()
    voto.encerrar()
    // Views de uma BaseWindow não fecham sozinhas com ela.
    gvm.destruirTodas()
    if (!painel.webContents.isDestroyed()) painel.webContents.close()
    app.quit()
  })

  return { janela: j, painel, store, vault, log, catalogo, gvm, ext, modulos, cockpit, voto, storeModulos, paraOJogo, governor, farm, farmPronto, bandeja, relatorio }
}

/** --demo: 2 perfis PokeIdle e alguns eventos no userData temporário, para conferir o visual do painel. */
function semearDemo(store: ProfileStore, log: EventLog, catalogo: Game[]): void {
  const gameId = catalogo.find((g) => g.id === 'pokeidle')?.id ?? catalogo[0]?.id
  if (!gameId) return
  const a = { ...store.novoPerfil(gameId, 'Principal'), cor: '#7c5cff' }
  const b = { ...store.novoPerfil(gameId, 'Alt Kick'), cor: '#3ddc84' }
  const conta = store.novaConta('twitch', 'bogo_tv')
  conta.canais = [{ slug: 'canal_a', ativo: true }]
  conta.regras = [{ id: 'demo-xp', canal: 'canal_a', rewardId: 'r1', rewardTitulo: 'PokeIdle +50% XP (1 h)', modo: 'sempre', buff: 'xp', manterHoras: 3, ativa: true }]
  store.salvarConta(conta)
  store.salvarPerfil({ ...a, twitchId: conta.id })
  store.salvarPerfil(b)
  if (ARG_MODO === 'grade' || ARG_MODO === 'colunas' || ARG_MODO === 'foco' || ARG_MODO === 'painel') {
    store.salvarConfig({ ...store.dados.config, modo: ARG_MODO, focoPerfilId: a.id })
  }
  log.registrar({ tipo: 'conectada', texto: 'Conectada', perfilId: a.id })
  log.registrar({ tipo: 'caiu', texto: 'Sem heartbeat há 10 min', perfilId: a.id })
  log.registrar({ tipo: 'recarregou', texto: 'Recarregada pelo watchdog', perfilId: a.id })
  log.registrar({ tipo: 'voltou', texto: 'Voltou sozinha', perfilId: a.id })
  log.registrar({ tipo: 'conectada', texto: 'Conectada', perfilId: b.id })
}

/** --screenshot=<arquivo>: 5 s depois de carregar, salva o PNG do painel e sai. */
function capturarTela(a: App, arquivo: string): void {
  if (ARG_TELA === 'relatorio') {
    a.relatorio.abrir()
    setTimeout(() => {
      const wc = a.relatorio.webContents()
      if (!wc) { console.error('SCREENSHOT FALHOU: relatório não abriu'); sairJa(1); return }
      wc.capturePage().then((img) => { writeFileSync(arquivo, img.toPNG()); console.log(`SCREENSHOT OK (${arquivo})`); sairJa(0) })
        .catch((e: Error) => { console.error(`SCREENSHOT FALHOU: ${e.message}`); sairJa(1) })
    }, SCREENSHOT_ESPERA_MS)
    return
  }
  // A captura de janela oculta às vezes falha (UnknownVizError) num quadro: tenta de novo até 4 vezes.
  const capturar = (wc: Electron.WebContents, tentativa = 1): Promise<Electron.NativeImage> =>
    wc.capturePage().catch((e: Error) => {
      if (tentativa >= 4) throw e
      return new Promise((ok) => setTimeout(ok, 1500)).then(() => capturar(wc, tentativa + 1))
    })
  const salvar = () => setTimeout(() => {
    capturar(a.painel.webContents).then(async (img) => {
      writeFileSync(arquivo, img.toPNG())
      // O capturePage do painel não inclui as views nativas dos jogos: salva cada uma à parte, com os bounds.
      for (const id of a.gvm.ids()) {
        const v = a.gvm.view(id)
        if (!v || v.webContents.isDestroyed()) continue
        console.log(`VIEW ${id} bounds ${JSON.stringify(v.getBounds())} visivel ${a.janela.contentView.children.includes(v)}`)
        const vi = await capturar(v.webContents).catch(() => null)
        if (!vi) continue
        writeFileSync(arquivo.replace(/\.png$/i, '') + `-view-${id.slice(0, 6)}.png`, vi.toPNG())
      }
      console.log(`SCREENSHOT OK (${arquivo})`)
      sairJa(0)
    }).catch((e: Error) => { console.error(`SCREENSHOT FALHOU: ${e.message}`); sairJa(1) })
  }, SCREENSHOT_ESPERA_MS)
  // --tela=<página do painel> (inicio, jogo, atividade, extensoes, configuracoes): abre essa página antes da captura.
  if (ARG_TELA && /^[a-z]+$/.test(ARG_TELA)) {
    const wc = a.painel.webContents
    const abrir = () => { void wc.executeJavaScript(`localStorage.setItem('hub.pagina', ${JSON.stringify(JSON.stringify(ARG_TELA))}); location.reload()`).catch(() => {}) }
    if (wc.isLoading()) wc.once('did-finish-load', () => { abrir(); wc.once('did-finish-load', salvar) })
    else { abrir(); wc.once('did-finish-load', salvar) }
    return
  }
  if (a.painel.webContents.isLoading()) a.painel.webContents.once('did-finish-load', salvar); else salvar()
}

/** O autoUpdater do electron-updater (CommonJS: import dinâmico, para um erro de carga cair no tratador). */
async function carregarUpdater(): Promise<UpdaterLike> {
  const m = (await import('electron-updater')) as unknown as { autoUpdater?: UpdaterLike; default?: { autoUpdater: UpdaterLike } }
  const au = m.autoUpdater ?? m.default?.autoUpdater
  if (!au) throw new Error('electron-updater sem autoUpdater')
  return au
}

interface Medida { ramMB: number[]; cpu: number[] }
const media = (v: number[]) => (v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : 0)
const pico = (v: number[]) => (v.length ? Math.round(Math.max(...v) * 10) / 10 : 0)

/** --bench=<s>: liga todos os perfis, alterna painel/foco/grade (1/3 do tempo cada), amostra CPU/RAM
 *  e grava bench-<data>.json no diretório atual. Sai 0 ao terminar, 1 em qualquer falha. */
async function bench(a: App, segundos: number): Promise<void> {
  // Sem --bench-dados o userData é temporário e vazio: semeia 2 perfis de teste (descartados com a pasta).
  if (!ARG_BENCH_DADOS && a.store.dados.perfis.length === 0) {
    const gameId = a.catalogo.find((g) => g.id === 'pokeidle')?.id ?? a.catalogo[0]?.id
    if (gameId) for (const n of ['Bench A', 'Bench B']) a.store.salvarPerfil(a.store.novoPerfil(gameId, n))
  }
  const perfis = a.store.dados.perfis
  if (perfis.length === 0) throw new Error('nenhum perfil para medir')
  // Liga só em memória (nada de salvarPerfil: o 'ligado' real do usuário nunca é gravado) e restaura ao sair.
  const antes = perfis.map((p) => [p, p.ligado] as const)
  for (const p of perfis) p.ligado = true
  a.gvm.sincronizar()
  const modos = ['painel', 'foco', 'grade'] as const
  const terco = (segundos * 1000) / 3
  const intervalo = Math.min(10_000, Math.max(200, terco / 3))
  const medidas: Record<string, Medida> = Object.fromEntries(modos.map((m) => [m, { ramMB: [], cpu: [] }]))
  const area = () => { const { width, height } = a.janela.getContentBounds(); return { x: 0, y: 0, width, height } }
  const foco = a.gvm.ids()[0]
  let atual = -1
  const inicio = Date.now()
  await new Promise<void>((ok) => {
    const passo = () => {
      const i = Math.min(2, Math.floor((Date.now() - inicio) / terco))
      if (i !== atual) { atual = i; a.governor.aplicar(modos[i], area(), { focoId: foco }) }
      const am = a.governor.amostrar()
      medidas[modos[i]].ramMB.push(am.total.ramMB)
      medidas[modos[i]].cpu.push(am.total.cpu)
      if (Date.now() - inicio >= segundos * 1000) { clearInterval(t); ok() }
    }
    const t = setInterval(passo, intervalo)
    passo()
  })
  const resultado = {
    data: new Date().toISOString(), segundos, perfis: perfis.length,
    modos: Object.fromEntries(modos.map((m) => [m, {
      amostras: medidas[m].ramMB.length,
      ramMediaMB: media(medidas[m].ramMB), ramPicoMB: pico(medidas[m].ramMB),
      cpuMediaPct: media(medidas[m].cpu), cpuPicoPct: pico(medidas[m].cpu)
    }]))
  }
  for (const [p, l] of antes) p.ligado = l
  const pastaSaida = ARG_BENCH_SAIDA ?? ARG_BENCH_DADOS ?? process.cwd()
  const arquivo = join(pastaSaida, `bench-${resultado.data.slice(0, 19).replace(/[:T]/g, '-')}.json`)
  writeFileSync(arquivo, JSON.stringify(resultado, null, 2))
  console.log(`BENCH OK ${arquivo}`)
  console.log(`BENCH_JSON ${JSON.stringify(resultado)}`)
  sairJa(0)
}

/** --smoke: perfil temporário numa página local, espera carregar (painel e jogo), confere
 *  preload do jogo e cofre, imprime SMOKE OK e sai 0; qualquer falha ou 20 s → sai 1. */
async function smoke(a: App): Promise<void> {
  const falhar = (motivo: string) => { console.error(`SMOKE FALHOU: ${motivo}`); sairJa(1) }
  try {
    const carregou = (wc: Electron.WebContents) => new Promise<void>((ok, erro) => {
      if (!wc.isLoading() && wc.getURL()) return ok()
      wc.once('did-finish-load', () => ok())
      wc.once('did-fail-load', (_e, cod, desc, _u, principal) => { if (principal) erro(new Error(`${desc} (${cod})`)) })
    })

    const perfil = a.store.novoPerfil('smoke', 'Smoke')
    a.store.salvarPerfil(perfil) // dispara 'mudou' → sincronizar cria a view
    const view = a.gvm.view(perfil.id)
    if (!view) throw new Error('a view do perfil não foi criada')
    await Promise.all([carregou(view.webContents), carregou(a.painel.webContents)])

    const preload = await view.webContents.executeJavaScript(
      'typeof window.idleHub + "/" + (window.idleHub && window.idleHub.versao) + "/" + typeof window.__bogoSetFps')
    if (preload !== 'object/1/function') throw new Error(`preload do jogo não rodou: ${preload}`)

    // Grade: a view entra na janela e recebe fps; a amostra de CPU/RAM acha o processo dela.
    a.governor.aplicar('grade', { x: 0, y: 0, width: 800, height: 600 }, {})
    if (!a.janela.contentView.children.includes(view)) throw new Error('a view não entrou na janela no modo grade')
    const amostra = a.governor.amostrar()
    if (!amostra.porPerfil[perfil.id] || amostra.total.ramMB <= 0) throw new Error('amostra de CPU/RAM vazia')

    if (!a.vault) throw new Error('cofre indisponível (safeStorage)')
    a.vault.set('smoke:teste', { ok: 42 })
    const releitura = new Vault(arqVault(), cifraSafeStorage())
    releitura.carregar()
    if (releitura.get<{ ok: number }>('smoke:teste')?.ok !== 42) throw new Error('cofre não releu o valor gravado')

    if (a.bandeja) throw new Error('a bandeja não deveria existir no smoke')
    await a.farmPronto // o limite de 20 s do smoke cobre a espera

    clearTimeout(limiteSmoke)
    console.log(`SMOKE OK (userData ${dirDados()}, jogos no catálogo: ${a.catalogo.map((g) => g.id).join(', ')})`)
    sairJa(0)
  } catch (e) {
    clearTimeout(limiteSmoke)
    falhar((e as Error).message)
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // Segunda instância: foca a janela já aberta.
  app.on('second-instance', () => {
    if (janela) {
      mostrarJanela(janela)
    }
  })
  void app.whenReady().then(() => {
    // O limite do smoke vale desde antes da inicialização: init que falha ou trava sai 1, não pendura.
    if (SMOKE) limiteSmoke = setTimeout(() => { console.error('SMOKE FALHOU: tempo esgotado (20 s)'); sairJa(1) }, SMOKE_TIMEOUT_MS)
    if (SMOKE_EXT) limiteSmoke = setTimeout(() => { console.error('EXT FALHOU: tempo esgotado (90 s)'); sairJa(1) }, SMOKE_EXT_TIMEOUT_MS)
    if (SMOKE_MODULOS) limiteSmoke = setTimeout(() => { console.error('MODULOS FALHOU: tempo esgotado (90 s)'); sairJa(1) }, SMOKE_MODULOS_TIMEOUT_MS)
    if (SMOKE_COCKPIT) limiteSmoke = setTimeout(() => { console.error('COCKPIT FALHOU: tempo esgotado (60 s)'); sairJa(1) }, SMOKE_COCKPIT_TIMEOUT_MS)
    const a = iniciar()
    if (SMOKE) void smoke(a)
    else if (SMOKE_EXT) {
      void smokeExt(a, join(dirDados(), 'smoke-ext'))
        .then((r) => { clearTimeout(limiteSmoke); console.log(`EXT OK (${r})`); sairJa(0) })
        .catch((e: Error) => { clearTimeout(limiteSmoke); console.error(`EXT FALHOU: ${e.message}`); sairJa(1) })
    }
    else if (SMOKE_MODULOS) {
      void smokeModulos({ store: a.store, gvm: a.gvm, modulos: a.modulos, voto: a.voto, storeModulos: a.storeModulos, paraOJogo: a.paraOJogo, dirModulos: dirModulos() })
        .then((r) => { clearTimeout(limiteSmoke); console.log(`MODULOS OK (${r})`); sairJa(0) })
        .catch((e: Error) => { clearTimeout(limiteSmoke); console.error(`MODULOS FALHOU: ${e.message}`); sairJa(1) })
    }
    else if (SMOKE_COCKPIT) {
      void smokeCockpit({ store: a.store, gvm: a.gvm, modulos: a.modulos, storeModulos: a.storeModulos, cockpit: a.cockpit, dirDownloads: dirDados() })
        .then((r) => { clearTimeout(limiteSmoke); console.log(`COCKPIT OK (${r})`); sairJa(0) })
        .catch((e: Error) => { clearTimeout(limiteSmoke); console.error(`COCKPIT FALHOU: ${e.message}`); sairJa(1) })
    }
    else if (BENCH) void bench(a, BENCH_SEGUNDOS!).catch((e: Error) => { console.error(`BENCH FALHOU: ${e.message}`); sairJa(1) })
    else if (ARG_SCREENSHOT) {
      limiteSmoke = setTimeout(() => { console.error('SCREENSHOT FALHOU: tempo esgotado (60 s)'); sairJa(1) }, SCREENSHOT_TIMEOUT_MS)
      capturarTela(a, ARG_SCREENSHOT)
    }
  }).catch((e) => { console.error(e); sairJa(1) })
  app.on('window-all-closed', () => app.quit())
}
