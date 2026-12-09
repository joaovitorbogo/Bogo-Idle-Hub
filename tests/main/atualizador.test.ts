import { EventEmitter } from 'node:events'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Atualizador, INTERVALO_ATUALIZACAO_MS, PRIMEIRA_CHECAGEM_MS } from '../../src/main/atualizador'
import type { EstadoAtualizacao } from '../../src/shared/atualizacao'

/** O que o Atualizador usa do autoUpdater do electron-updater. */
class UpdaterFalso extends EventEmitter {
  autoDownload = false
  autoInstallOnAppQuit = false
  checagens = 0
  instalou: unknown[] | null = null
  falhaNaChecagem: Error | null = null
  async checkForUpdates() {
    this.checagens++
    if (this.falhaNaChecagem) throw this.falhaNaChecagem
    this.emit('checking-for-update')
    return null
  }
  quitAndInstall(...a: unknown[]) { this.instalou = a }
}

function montar(o: { ativo?: boolean } = {}) {
  const up = new UpdaterFalso()
  const enviados: EstadoAtualizacao[] = []
  const log = vi.fn()
  const at = new Atualizador({
    ativo: o.ativo ?? true, versao: '0.2.0', carregar: async () => up,
    enviar: (e) => enviados.push(e), registrar: log, agora: () => 1000
  })
  return { up, at, enviados, log }
}

describe('Atualizador (electron-updater com estado para o painel)', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('fora do app instalado fica desligado: não carrega o updater nem checa', async () => {
    const c = montar({ ativo: false })
    c.at.iniciar()
    await vi.advanceTimersByTimeAsync(PRIMEIRA_CHECAGEM_MS + 1)
    expect(c.up.checagens).toBe(0)
    expect(c.at.estado()).toEqual({ fase: 'desligada', versaoAtual: '0.2.0' })
    await expect(c.at.verificar()).resolves.toMatchObject({ fase: 'desligada' })
  })

  it('checa depois do boot e de tempos em tempos, baixando sozinho e instalando ao sair', async () => {
    const c = montar()
    c.at.iniciar()
    expect(c.up.checagens).toBe(0)
    await vi.advanceTimersByTimeAsync(PRIMEIRA_CHECAGEM_MS)
    expect(c.up.checagens).toBe(1)
    expect(c.up.autoDownload).toBe(true)
    expect(c.up.autoInstallOnAppQuit).toBe(true)
    await vi.advanceTimersByTimeAsync(INTERVALO_ATUALIZACAO_MS)
    expect(c.up.checagens).toBe(2)
    c.at.parar()
    await vi.advanceTimersByTimeAsync(INTERVALO_ATUALIZACAO_MS)
    expect(c.up.checagens).toBe(2)
  })

  it('sem novidade, baixando com progresso e pronta: o painel recebe cada fase', async () => {
    const c = montar()
    await c.at.verificar()
    expect(c.at.estado().fase).toBe('verificando')
    c.up.emit('update-not-available', { version: '0.2.0' })
    expect(c.at.estado()).toEqual({ fase: 'sem_novidade', versaoAtual: '0.2.0', verificadoEm: 1000 })
    c.up.emit('update-available', { version: '0.3.0' })
    expect(c.at.estado()).toMatchObject({ fase: 'baixando', nova: '0.3.0', progresso: 0 })
    c.up.emit('download-progress', { percent: 42.7 })
    expect(c.at.estado().progresso).toBe(43)
    c.up.emit('update-downloaded', { version: '0.3.0' })
    expect(c.at.estado()).toMatchObject({ fase: 'pronta', nova: '0.3.0' })
    expect(c.log).toHaveBeenCalledTimes(1) // uma linha no histórico, só quando fica pronta
    expect(c.enviados.map((e) => e.fase)).toEqual(['verificando', 'sem_novidade', 'baixando', 'baixando', 'pronta'])
  })

  it('pronta: nova checagem não volta o estado atrás (a versão baixada continua valendo)', async () => {
    const c = montar()
    await c.at.verificar()
    c.up.emit('update-downloaded', { version: '0.3.0' })
    c.up.emit('checking-for-update')
    c.up.emit('update-not-available', { version: '0.3.0' })
    expect(c.at.estado().fase).toBe('pronta')
  })

  it('erro (sem rede, repositório sem versões) vira estado "erro" com a mensagem, sem quebrar', async () => {
    const c = montar()
    c.up.falhaNaChecagem = new Error('HttpError: 404 Not Found')
    await expect(c.at.verificar()).resolves.toMatchObject({ fase: 'erro', erro: 'HttpError: 404 Not Found' })
    c.up.emit('error', new Error('net::ERR_INTERNET_DISCONNECTED'))
    expect(c.at.estado()).toMatchObject({ fase: 'erro', erro: 'net::ERR_INTERNET_DISCONNECTED' })
  })

  it('instalar só com a atualização pronta: fecha e instala em silêncio, reabrindo o app', async () => {
    const c = montar()
    await c.at.verificar()
    expect(c.at.instalar()).toBe(false)
    expect(c.up.instalou).toBeNull()
    c.up.emit('update-downloaded', { version: '0.3.0' })
    expect(c.at.instalar()).toBe(true)
    expect(c.up.instalou).toEqual([true, true])
  })
})
