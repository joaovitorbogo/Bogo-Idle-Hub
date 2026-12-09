import { EventEmitter } from 'node:events'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, extname, join, relative, resolve, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BrowserWindow, powerSaveBlocker, type BaseWindow, type Session, type WebContents } from 'electron'
import { ElectronChromeExtensions } from 'electron-chrome-extensions'
import type { ExtensaoInfo, Profile } from '../../shared/types'
import type { AcaoExtensao } from '../../shared/ipc'
import type { ProfileStore } from '../store/profile-store'
import type { Ret } from '../../shared/layout'

const aqui = dirname(fileURLToPath(import.meta.url))
/** O main é empacotado em out/main/index.js; o shim de chrome.power fica em out/preload/power-shim.cjs. */
export const PRELOAD_POWER = join(aqui, '../preload/power-shim.cjs')

const MIME_ICONE: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml' }
/** Tamanho preferido do ícone na BarraConta (botão de 16–20 px; 32 fica nítido em tela HiDPI). */
const ORDEM_ICONE = ['32', '16', '48', '38', '19', '24', '64', '128']

interface ManifestoBruto {
  manifest_version?: unknown
  name?: unknown
  version?: unknown
  permissions?: unknown
  action?: { default_title?: unknown; default_icon?: unknown; default_popup?: unknown }
  icons?: unknown
}

function slug(nome: string): string {
  const s = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return s || 'ext'
}

/** Id estável: slug do nome + 8 hex do hash do caminho de origem (reinstalar da mesma origem atualiza). */
function idDe(nome: string, origem: string): string {
  return `${slug(nome)}-${createHash('sha256').update(resolve(origem)).digest('hex').slice(0, 8)}`
}

/** Até 12 itens (2 níveis) da pasta, para a mensagem de erro dizer o que veio no lugar do manifest.json. */
function conteudo(pasta: string): string {
  try {
    const itens: string[] = []
    for (const x of readdirSync(pasta, { withFileTypes: true })) {
      itens.push(x.isDirectory() ? `${x.name}/` : x.name)
      if (x.isDirectory()) for (const y of readdirSync(join(pasta, x.name))) itens.push(`${x.name}/${y}`)
    }
    return itens.length ? ` (dentro: ${itens.slice(0, 12).join(', ')}${itens.length > 12 ? ', …' : ''})` : ' (pasta vazia)'
  } catch { return '' }
}

function lerJson(pasta: string): ManifestoBruto {
  const arq = join(pasta, 'manifest.json')
  if (!existsSync(arq)) throw new Error(`Não há manifest.json em ${pasta}${conteudo(pasta)}`)
  try {
    return JSON.parse(readFileSync(arq, 'utf8').replace(/^\uFEFF/, '')) as ManifestoBruto
  } catch (e) {
    throw new Error(`manifest.json inválido em ${pasta}: ${(e as Error).message}`)
  }
}

export function lerManifesto(pasta: string): { id: string; nome: string; versao: string; mv: number } {
  const m = lerJson(pasta)
  if (m.manifest_version !== 3) throw new Error(`Só extensões MV3 são aceitas (esta tem manifest_version ${String(m.manifest_version)})`)
  if (typeof m.name !== 'string' || !m.name.trim() || typeof m.version !== 'string') throw new Error('manifest.json sem "name" ou "version"')
  return { id: idDe(m.name, pasta), nome: m.name, versao: m.version, mv: 3 }
}

/** O Hub precisa ficar acordado quando algum perfil LIGADO usa uma extensão com permissão "power". */
export function exigeEnergia(perfis: Profile[], temPower: (extId: string) => boolean): boolean {
  return perfis.some((p) => p.ligado && p.extensoes.some(temPower))
}

function mesmaPasta(a: string, b: string): boolean {
  const n = (p: string) => (process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p))
  return n(a) === n(b)
}

/** Ícone do manifest (action.default_icon, senão icons) como data: URL; só arquivos dentro da pasta da extensão. */
function iconeDe(pasta: string, m: ManifestoBruto): string | undefined {
  const escolher = (v: unknown): string | undefined => {
    if (typeof v === 'string') return v
    if (!v || typeof v !== 'object') return undefined
    const mapa = v as Record<string, unknown>
    const chave = ORDEM_ICONE.find((k) => typeof mapa[k] === 'string') ?? Object.keys(mapa).find((k) => typeof mapa[k] === 'string')
    return chave ? (mapa[chave] as string) : undefined
  }
  const rel = escolher(m.action?.default_icon) ?? escolher(m.icons)
  if (!rel) return undefined
  const arq = resolve(pasta, rel.replace(/^\/+/, ''))
  const dentro = relative(resolve(pasta), arq)
  const mime = MIME_ICONE[extname(arq).toLowerCase()]
  if (!mime || dentro.startsWith('..') || isAbsolute(dentro) || !existsSync(arq)) return undefined
  return `data:${mime};base64,${readFileSync(arq).toString('base64')}`
}

/**
 * Descompacta o .zip numa pasta temporária com o tar.exe do Windows (bsdtar, no Windows 10 1803+), sem dependência
 * nova. Antes era o Expand-Archive do PowerShell, que no runner do GitHub extraía em silêncio para uma pasta vazia;
 * o bsdtar lê zips do Explorer e do Compress-Archive (entradas com "\") e recusa caminhos com ".." ou absolutos.
 */
function descompactar(zip: string): Promise<string> {
  if (process.platform !== 'win32') return Promise.reject(new Error('Instalar de .zip só funciona no Windows; descompacte e escolha a pasta.'))
  const destino = mkdtempSync(join(tmpdir(), 'bogo-ext-'))
  // O do System32, não um tar do PATH (o GNU tar do Git não lê .zip).
  const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
  return new Promise((ok, falhou) => {
    // Argumentos separados (sem shell): nada do nome do arquivo vira comando.
    execFile(tar, ['-xf', zip, '-C', destino], { windowsHide: true, timeout: 120_000 },
      (e) => {
        if (!e) return ok(destino)
        rmSync(destino, { recursive: true, force: true })
        falhou(new Error(`Não foi possível descompactar o .zip: ${e.message}`))
      })
  })
}

/** .zip com uma pasta só dentro (o jeito comum de zipar uma extensão): a raiz é essa pasta. */
function raizDoZip(d: string): string {
  if (existsSync(join(d, 'manifest.json'))) return d
  const subs = readdirSync(d, { withFileTypes: true }).filter((x) => x.isDirectory())
  return subs.length === 1 && existsSync(join(d, subs[0].name, 'manifest.json')) ? join(d, subs[0].name) : d
}

/** Formato interno da v4 da lib: é o que o <browser-action-list> aciona por IPC ("browserAction.activate"). */
interface AcaoInterna {
  api: { browserAction: { activateClick(d: { eventType: 'click'; extensionId: string; tabId: number; anchorRect: Ret }): void } }
}

interface SessaoExt { ext: ElectronChromeExtensions; fila: Promise<void> }

interface JanelaExt { isDestroyed(): boolean; readonly webContents: WebContents }

/**
 * Janela aberta por extensão (createTab/createWindow) dona da aba, ou undefined. Os callbacks da lib recebem
 * também webContents já destruídos (a lib chama removeTab no 'destroyed' da aba): nada aqui pode lançar,
 * e a view do jogo, que não está em `janelas`, nunca é afetada.
 */
export function janelaDaAba<J extends JanelaExt>(tab: WebContents, janelas: Iterable<J>): J | undefined {
  try {
    if (tab.isDestroyed()) return undefined
    for (const w of janelas) if (!w.isDestroyed() && w.webContents === tab) return w
  } catch { /* objeto destruído no meio do caminho */ }
  return undefined
}

/**
 * Extensões MV3 por perfil: instala (copia para a pasta de extensões), carrega na sessão da partition só as
 * ligadas no perfil, registra a view como aba (chrome.tabs), abre popups e segura o PC acordado para "power".
 * Evento 'erro' (perfilId, texto): uma extensão não carregou.
 */
export class ExtensionHost extends EventEmitter {
  private readonly sessoes = new Map<Session, SessaoExt>()
  /** Aba (webContents da view) atual de cada perfil. */
  private readonly abas = new Map<string, WebContents>()
  /** Janelas abertas por extensões (chrome.tabs.create / chrome.windows.create). */
  private readonly janelasExt = new Set<BrowserWindow>()
  private bloqueio: number | undefined

  constructor(private readonly store: ProfileStore, private readonly dirExtensoes: string) { super() }

  /** Instala de uma pasta ou de um .zip (só Windows). Reinstalar da mesma origem atualiza a extensão. */
  async instalar(origem: string): Promise<ExtensaoInfo> {
    const abs = resolve(origem)
    const zip = /\.zip$/i.test(abs)
    const temp = zip ? await descompactar(abs) : undefined
    try {
      const fonte = temp ? raizDoZip(temp) : abs
      const m = lerManifesto(fonte)
      const id = zip ? idDe(m.nome, abs) : m.id
      const pasta = join(this.dirExtensoes, id)
      if (!mesmaPasta(fonte, pasta)) {
        // A versão antiga sai das sessões antes de os arquivos serem trocados.
        this.descarregarDeTodas(pasta)
        mkdirSync(this.dirExtensoes, { recursive: true })
        rmSync(pasta, { recursive: true, force: true })
        cpSync(fonte, pasta, { recursive: true })
      }
      const info: ExtensaoInfo = { id, nome: m.nome, versao: m.versao, pasta }
      const lista = [...this.store.dados.extensoes]
      const i = lista.findIndex((e) => e.id === id)
      if (i >= 0) lista[i] = info; else lista.push(info)
      this.store.salvarExtensoes(lista)
      return info
    } finally {
      if (temp) rmSync(temp, { recursive: true, force: true })
    }
  }

  /** Descarrega de todas as sessões, tira do store (e dos perfis) e apaga a pasta. */
  remover(id: string): void {
    const info = this.store.dados.extensoes.find((e) => e.id === id)
    if (!info) return
    this.descarregarDeTodas(info.pasta)
    this.store.removerExtensao(id)
    try { rmSync(info.pasta, { recursive: true, force: true }) } catch (e) {
      console.warn(`Não foi possível apagar a pasta da extensão ${info.nome}:`, (e as Error).message)
    }
  }

  /**
   * Carrega na sessão da view só as extensões ligadas no perfil (descarrega as desligadas) e registra a view
   * como aba. Chamar ANTES do loadURL: content scripts com run_at document_start só entram em páginas
   * carregadas depois da extensão.
   */
  async aplicar(perfil: Profile, wc: WebContents, janela: BaseWindow): Promise<void> {
    const ses = wc.session
    // Sessão que nunca teve extensão e perfil sem nenhuma: nada a carregar nem descarregar (a lib nem entra).
    if (!this.sessoes.has(ses) && perfil.extensoes.length === 0) return
    const s = this.sessao(ses, janela)
    // Uma fila por sessão: duas views recriadas em seguida não carregam a mesma extensão duas vezes.
    // Um passo que falha não trava os próximos.
    const vez = s.fila.then(() => this.carregarDoPerfil(perfil, ses))
    s.fila = vez.catch(() => {})
    await vez
    if (!wc.isDestroyed()) {
      s.ext.addTab(wc, janela)
      this.abas.set(perfil.id, wc)
      wc.once('destroyed', () => { if (this.abas.get(perfil.id) === wc) this.abas.delete(perfil.id) })
    }
    this.atualizarEnergia()
  }

  /** Tira a view do perfil do chrome.tabs ANTES de ela ser destruída (o GameViewManager avisa em 'destruida'). */
  soltar(perfilId: string): void {
    const wc = this.abas.get(perfilId)
    this.abas.delete(perfilId)
    if (!wc || wc.isDestroyed()) return
    try { this.sessoes.get(wc.session)?.ext.removeTab(wc) } catch (e) {
      console.warn('Falha ao soltar a aba da extensão:', (e as Error).message)
    }
  }

  /** Botões da BarraConta: extensões ligadas no perfil que têm "action" no manifest. */
  acoes(perfilId: string): AcaoExtensao[] {
    const perfil = this.store.dados.perfis.find((p) => p.id === perfilId)
    if (!perfil) return []
    const out: AcaoExtensao[] = []
    for (const info of this.store.dados.extensoes) {
      if (!perfil.extensoes.includes(info.id)) continue
      let m: ManifestoBruto
      try { m = lerJson(info.pasta) } catch { continue }
      if (!m.action || typeof m.action !== 'object') continue
      const titulo = typeof m.action.default_title === 'string' && m.action.default_title ? m.action.default_title : info.nome
      const icone = iconeDe(info.pasta, m)
      out.push(icone ? { extId: info.id, titulo, icone } : { extId: info.id, titulo })
    }
    return out
  }

  /** Abre o popup da extensão ancorado no botão (retângulo em coordenadas da área de conteúdo da janela). */
  abrirPopup(perfilId: string, extId: string, ancora: Ret): void {
    const wc = this.abas.get(perfilId)
    const info = this.store.dados.extensoes.find((e) => e.id === extId)
    if (!wc || wc.isDestroyed()) throw new Error('A conta não está aberta')
    if (!info) throw new Error('Extensão não instalada')
    const s = this.sessoes.get(wc.session)
    const carregada = wc.session.extensions.getAllExtensions().find((e) => mesmaPasta(e.path, info.pasta))
    if (!s || !carregada) throw new Error(`A extensão ${info.nome} não está ligada nesta conta`)
    // A v4 não tem API pública para abrir o popup fora do <browser-action-list>; esta é a mesma chamada que ele faz.
    ;(s.ext as unknown as AcaoInterna).api.browserAction.activateClick({
      eventType: 'click', extensionId: carregada.id, tabId: wc.id,
      anchorRect: { x: Math.round(ancora.x), y: Math.round(ancora.y), width: Math.round(ancora.width), height: Math.round(ancora.height) }
    })
  }

  temPermissao(extId: string, permissao: string): boolean {
    const info = this.store.dados.extensoes.find((e) => e.id === extId)
    if (!info) return false
    try {
      const p = lerJson(info.pasta).permissions
      return Array.isArray(p) && p.includes(permissao)
    } catch { return false }
  }

  /** Com "power" em algum perfil ligado, o Hub inteiro fica acordado (não depende do chrome.power da extensão). */
  atualizarEnergia(): void {
    const precisa = exigeEnergia(this.store.dados.perfis, (id) => this.temPermissao(id, 'power'))
    if (precisa && this.bloqueio === undefined) this.bloqueio = powerSaveBlocker.start('prevent-app-suspension')
    else if (!precisa && this.bloqueio !== undefined) {
      powerSaveBlocker.stop(this.bloqueio)
      this.bloqueio = undefined
    }
  }

  acordado(): boolean {
    return this.bloqueio !== undefined && powerSaveBlocker.isStarted(this.bloqueio)
  }

  /** Instância da lib por sessão (criada uma vez) com o shim de chrome.power. */
  private sessao(ses: Session, janela: BaseWindow): SessaoExt {
    const existente = this.sessoes.get(ses)
    if (existente) return existente
    // Shim de chrome.power (só age se a API faltar). Roda ANTES do preload da lib, que congela o objeto chrome.
    ses.registerPreloadScript({ id: 'bogo-power-shim', type: 'service-worker', filePath: PRELOAD_POWER })
    const filha = (url?: string, largura?: number, altura?: number): BrowserWindow => {
      const w = new BrowserWindow({
        parent: janela, width: largura ?? 1100, height: altura ?? 800, autoHideMenuBar: true,
        webPreferences: { session: ses, contextIsolation: true, sandbox: true, spellcheck: false }
      })
      this.janelasExt.add(w)
      w.once('closed', () => this.janelasExt.delete(w))
      if (url) void w.loadURL(url).catch(() => { /* a janela mostra o erro */ })
      return w
    }
    const ext: ElectronChromeExtensions = new ElectronChromeExtensions({
      session: ses,
      // chrome.tabs.create: janela filha com a mesma partition.
      createTab: async (d) => {
        const w = filha(d.url)
        return [w.webContents, w]
      },
      // selectTab/removeTab só mexem em janelas abertas por extensões (nunca na view do jogo nem na janela
      // principal) e não podem lançar: a lib chama removeTab no 'destroyed' da aba, até no app.exit.
      selectTab: (tab) => { try { janelaDaAba(tab, this.janelasExt)?.focus() } catch { /* janela fechando */ } },
      removeTab: (tab) => { try { janelaDaAba(tab, this.janelasExt)?.close() } catch { /* janela fechando */ } },
      // chrome.windows.create (ex.: o cockpit da pokeidle-hub): janela filha cuja página vira aba dela.
      createWindow: async (d) => {
        const url = Array.isArray(d.url) ? d.url[0] : d.url
        const w = filha(url, d.width, d.height)
        ext.addTab(w.webContents, w)
        return w
      }
    })
    const s: SessaoExt = { ext, fila: Promise.resolve() }
    this.sessoes.set(ses, s)
    return s
  }

  private async carregarDoPerfil(perfil: Profile, ses: Session): Promise<void> {
    const ligadas = new Set(perfil.extensoes)
    const carregadas = ses.extensions.getAllExtensions()
    for (const info of this.store.dados.extensoes) {
      const atual = carregadas.find((e) => mesmaPasta(e.path, info.pasta))
      if (ligadas.has(info.id) && !atual) {
        try {
          await ses.extensions.loadExtension(info.pasta, { allowFileAccess: true })
        } catch (e) {
          this.emit('erro', perfil.id, `A extensão ${info.nome} não carregou: ${(e as Error).message}`)
        }
      } else if (!ligadas.has(info.id) && atual) {
        ses.extensions.removeExtension(atual.id)
      }
    }
  }

  private descarregarDeTodas(pasta: string): void {
    for (const ses of this.sessoes.keys()) {
      const e = ses.extensions.getAllExtensions().find((x) => mesmaPasta(x.path, pasta))
      if (e) ses.extensions.removeExtension(e.id)
    }
  }
}
