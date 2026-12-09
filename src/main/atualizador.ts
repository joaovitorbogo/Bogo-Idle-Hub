// Atualização automática pelo GitHub Releases (electron-updater; o destino vem do app-update.yml que o
// electron-builder grava no pacote a partir do `publish` do electron-builder.yml). Checa logo depois do boot e de
// tempos em tempos, baixa sozinho e instala ao reiniciar pelo botão do painel ou ao fechar o app.
import type { EventoHub } from '../shared/types'
import type { EstadoAtualizacao } from '../shared/atualizacao'

export const PRIMEIRA_CHECAGEM_MS = 30_000
export const INTERVALO_ATUALIZACAO_MS = 6 * 60 * 60 * 1000
const ERRO_MAX = 300

/** O que é usado do autoUpdater (o teste injeta um falso). */
export interface UpdaterLike {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  checkForUpdates(): Promise<unknown>
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void
  on(evento: string, fn: (...a: any[]) => void): unknown
}

export interface DepsAtualizador {
  /** false fora do app instalado e nos modos de teste: nada é carregado nem checado. */
  ativo: boolean
  versao: string
  carregar: () => Promise<UpdaterLike>
  /** Manda o estado novo ao painel. */
  enviar: (e: EstadoAtualizacao) => void
  registrar: (e: Omit<EventoHub, 'ts'>) => unknown
  agora?: () => number
}

export class Atualizador {
  private e: EstadoAtualizacao
  private updater: Promise<UpdaterLike> | null = null
  private pronto: UpdaterLike | null = null
  private timers: ReturnType<typeof setTimeout>[] = []

  constructor(private readonly d: DepsAtualizador) {
    this.e = { fase: d.ativo ? 'parada' : 'desligada', versaoAtual: d.versao }
  }

  estado(): EstadoAtualizacao { return { ...this.e } }

  iniciar(): void {
    if (!this.d.ativo) return
    this.timers.push(setTimeout(() => void this.verificar(), PRIMEIRA_CHECAGEM_MS))
    this.timers.push(setInterval(() => void this.verificar(), INTERVALO_ATUALIZACAO_MS))
  }

  parar(): void {
    for (const t of this.timers) { clearTimeout(t); clearInterval(t) }
    this.timers = []
  }

  /** Checa agora (também o botão "Verificar agora"). Nunca rejeita: falha vira a fase 'erro'. */
  async verificar(): Promise<EstadoAtualizacao> {
    if (!this.d.ativo) return this.estado()
    try {
      const u = await this.carregarUpdater()
      await u.checkForUpdates()
    } catch (err) {
      this.falhou(err)
    }
    return this.estado()
  }

  /** Fecha o app e instala a versão baixada (em silêncio, reabrindo). false se não há versão pronta. */
  instalar(): boolean {
    if (this.e.fase !== 'pronta' || !this.pronto) return false
    this.pronto.quitAndInstall(true, true)
    return true
  }

  private carregarUpdater(): Promise<UpdaterLike> {
    return (this.updater ??= this.d.carregar().then((u) => {
      u.autoDownload = true
      u.autoInstallOnAppQuit = true
      u.on('checking-for-update', () => this.mudar({ fase: 'verificando' }))
      u.on('update-not-available', () => this.mudar({ fase: 'sem_novidade', verificadoEm: (this.d.agora ?? Date.now)() }))
      u.on('update-available', (info: { version?: string }) => this.mudar({ fase: 'baixando', nova: info?.version, progresso: 0 }))
      u.on('download-progress', (p: { percent?: number }) => {
        if (this.e.fase === 'baixando') this.mudar({ ...this.e, progresso: Math.round(Number(p?.percent) || 0) })
      })
      u.on('update-downloaded', (info: { version?: string }) => {
        this.pronto = u
        this.mudar({ fase: 'pronta', nova: info?.version ?? this.e.nova })
        this.d.registrar({ tipo: 'info', texto: `Atualização ${info?.version ?? ''} baixada: reinicie o Hub para instalar`.replace('  ', ' ') })
      })
      u.on('error', (err: unknown) => this.falhou(err))
      return u
    }).catch((err) => { this.updater = null; throw err }))
  }

  private falhou(err: unknown): void {
    const msg = String((err as Error)?.message ?? err).slice(0, ERRO_MAX)
    console.warn('Atualização automática:', msg)
    if (this.e.fase !== 'pronta') this.mudar({ fase: 'erro', erro: msg })
  }

  /** Troca o estado (a versão atual sempre vai junto). Depois de pronta, só uma instalação muda a fase. */
  private mudar(novo: Omit<EstadoAtualizacao, 'versaoAtual'>): void {
    if (this.e.fase === 'pronta' && novo.fase !== 'pronta') return
    this.e = { ...novo, versaoAtual: this.d.versao }
    this.d.enviar(this.estado())
  }
}
