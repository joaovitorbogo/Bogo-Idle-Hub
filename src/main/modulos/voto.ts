import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BrowserWindow, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { CANAL_VOTO } from '../../shared/ipc'
import type { EventoHub } from '../../shared/types'
import type { ProfileStore } from '../store/profile-store'
import { MaquinaVoto, type UltimoVoto } from './voto-maquina'
import type { StoreModulos } from './store-modulos'

/** Sem o voto terminar em 3 min, a janela aparece para o usuário resolver (Cloudflare, login). */
export const LIMITE_VOTO_MS = 3 * 60_000
const TEXTO_MAX = 300

export interface DepsVoto {
  store: ProfileStore
  modulos: StoreModulos
  /** Registra uma ação de chrome.runtime.sendMessage vinda da página do jogo (ModulosHost.registrarAcao). */
  registrarAcao: (action: string, fn: (perfilId: string, msg: Record<string, unknown>) => unknown) => void
  log: { registrar(e: Omit<EventoHub, 'ts'>): unknown }
  /** Pasta modulos/pokeidle-hub. */
  raiz: string
  /** Arquivo do preload idlehub.cjs. */
  preload: string
  agora?: () => number
  /** Nos modos de fumaça: a janela nunca aparece (só conta quantas vezes foi pedida). */
  suprimirJanelas?: boolean
  /** Só o smoke troca o endereço da página de voto. */
  urlDe?: (urlPadrao: string) => string
  limiteMs?: number
}

interface Janela { win: BrowserWindow; timer: ReturnType<typeof setTimeout>; avisou: boolean }

/**
 * Voto automático no IdleHub: a página do jogo avisa (VOTO_DISPONIVEL), a MaquinaVoto decide e uma janela
 * OCULTA na partition da conta abre idlehub.io; voto/idlehub.js (sem alteração) preenche e conclui. A janela
 * só aparece quando precisa do usuário (desafio da Cloudflare, login) ou passou do tempo limite.
 */
export class ServicoVoto {
  readonly maquina: MaquinaVoto
  private readonly janelas = new Map<string, Janela>()
  private readonly entradas = new Map<string, BrowserWindow>()
  private codigo: string | undefined
  /** Quantas vezes a janela de voto foi mostrada (ou teria sido, com as janelas suprimidas). */
  mostradas = 0

  constructor(private readonly d: DepsVoto) {
    const agora = d.agora ?? Date.now
    const inicial: Record<string, { proxima: number; ultimo?: UltimoVoto }> = {}
    for (const p of d.store.dados.perfis) {
      const s = d.modulos.get(p.id, { voto_proxima: 0, voto_ultimo: null })
      inicial[p.id] = { proxima: Number(s.voto_proxima) || 0, ultimo: (s.voto_ultimo as UltimoVoto | null) ?? undefined }
    }
    this.maquina = new MaquinaVoto(agora, inicial)

    d.registrarAcao('VOTO_DISPONIVEL', (perfilId, msg) => this.disponivel(perfilId, msg.nick))
    ipcMain.on(CANAL_VOTO.codigo, (e: IpcMainEvent) => {
      try { e.returnValue = this.janelaDe(e.sender.id) ? this.lerCodigo() : null } catch (err) {
        console.error('Voto no IdleHub: falha ao ler o script:', (err as Error).message)
        e.returnValue = null
      }
    })
    ipcMain.handle(CANAL_VOTO.mensagem, (e: IpcMainInvokeEvent, msg: unknown) => this.mensagem(e.sender.id, msg))

    // Ligar o voto ou o passe zera o horário (como o popup da extensão).
    d.modulos.on('mudou', (perfilId: string, ch: Record<string, { newValue?: unknown }>) => {
      if (ch.hub_voto_auto?.newValue === true) { this.maquina.zerar(perfilId); this.gravar(perfilId) }
      if (ch.hub_passe_auto?.newValue === true) d.modulos.set(perfilId, { passe_proxima: 0 })
    })
    d.store.on('mudou', () => {
      for (const id of [...this.janelas.keys()]) if (!d.store.dados.perfis.some((p) => p.id === id)) this.fechar(id)
      for (const [id, w] of this.entradas) if (!d.store.dados.perfis.some((p) => p.id === id)) { this.entradas.delete(id); if (!w.isDestroyed()) w.close() }
    })
  }

  janelaAberta(perfilId: string): boolean { return this.janelas.has(perfilId) }

  /** "Entrar no idlehub.io nesta conta": janela visível na partition do perfil, para o login valer para o voto. */
  entrar(perfilId: string): void {
    const perfil = this.d.store.dados.perfis.find((p) => p.id === perfilId)
    if (!perfil) throw new Error('Perfil não encontrado')
    const atual = this.entradas.get(perfilId)
    if (atual && !atual.isDestroyed()) { atual.show(); atual.focus(); return }
    const w = new BrowserWindow({
      width: 1000, height: 760, title: `IdleHub — ${perfil.apelido}`, autoHideMenuBar: true,
      show: !this.d.suprimirJanelas,
      webPreferences: { partition: perfil.partition, contextIsolation: true, sandbox: true, nodeIntegration: false }
    })
    this.entradas.set(perfilId, w)
    w.on('closed', () => { if (this.entradas.get(perfilId) === w) this.entradas.delete(perfilId) })
    void w.loadURL('https://idlehub.io/')
  }

  /** Fecha tudo (saída da app ou fim do smoke). */
  encerrar(): void {
    for (const id of [...this.janelas.keys()]) this.fechar(id)
    for (const w of this.entradas.values()) if (!w.isDestroyed()) w.close()
    this.entradas.clear()
  }

  private disponivel(perfilId: string, nick: unknown): { ok: boolean } {
    if (typeof nick !== 'string' || !nick.trim() || nick.length > 64) return { ok: false }
    const ligado = this.d.modulos.get(perfilId, { hub_voto_auto: false }).hub_voto_auto === true
    const r = this.maquina.disponivel(perfilId, nick.trim(), ligado)
    if (!r) return { ok: true }
    this.gravar(perfilId)
    this.abrir(perfilId, this.d.urlDe ? this.d.urlDe(r.abrir) : r.abrir)
    return { ok: true }
  }

  private abrir(perfilId: string, url: string): void {
    const perfil = this.d.store.dados.perfis.find((p) => p.id === perfilId)
    if (!perfil) { this.maquina.janelaFechada(perfilId); return }
    const win = new BrowserWindow({
      width: 520, height: 720, title: `Voto no IdleHub — ${perfil.apelido}`, autoHideMenuBar: true, show: false,
      webPreferences: { partition: perfil.partition, preload: this.d.preload, contextIsolation: true, sandbox: true,
        nodeIntegration: false, backgroundThrottling: false }
    })
    const timer = setTimeout(() => this.precisaAtencao(perfilId), this.d.limiteMs ?? LIMITE_VOTO_MS)
    this.janelas.set(perfilId, { win, timer, avisou: false })
    win.on('closed', () => {
      const j = this.janelas.get(perfilId)
      if (j?.win !== win) return
      clearTimeout(j.timer); this.janelas.delete(perfilId); this.maquina.janelaFechada(perfilId)
    })
    void win.loadURL(url).catch((e: Error) => {
      // Página que não carrega: o horário (30 min) já vale; só libera o perfil.
      console.warn('Voto no IdleHub: a página não carregou:', e.message)
      this.fechar(perfilId)
    })
  }

  private mensagem(wcId: number, msg: unknown): unknown {
    const perfilId = this.janelaDe(wcId)
    if (!perfilId) throw new Error('Remetente que não é uma janela de voto')
    const m = (msg && typeof msg === 'object' ? msg : {}) as Record<string, unknown>
    switch (m.action) {
      case 'VOTO_AUTO_PERGUNTA': return { auto: true }
      case 'VOTO_AUTO_ATENCAO': this.precisaAtencao(perfilId); return undefined
      case 'VOTO_AUTO_FIM': {
        const ok = m.ok === true
        const texto = String(m.texto ?? '').slice(0, TEXTO_MAX)
        const r = this.maquina.fim(perfilId, ok, texto)
        this.gravar(perfilId)
        if (ok) this.d.log.registrar({ tipo: 'info', texto: 'Voto enviado no IdleHub', perfilId })
        if (r.fechar) this.fechar(perfilId)
        else if (r.mostrar) this.precisaAtencao(perfilId)
        return undefined
      }
      default: return undefined
    }
  }

  /** Traz a janela à frente e avisa uma vez por janela. */
  private precisaAtencao(perfilId: string): void {
    const j = this.janelas.get(perfilId)
    if (!j || j.win.isDestroyed()) return
    this.mostradas++
    if (!this.d.suprimirJanelas) { j.win.show(); j.win.focus() }
    if (!j.avisou) {
      j.avisou = true
      this.d.log.registrar({ tipo: 'precisa_atencao', texto: 'Voto no IdleHub precisa de você', perfilId })
    }
  }

  private fechar(perfilId: string): void {
    const j = this.janelas.get(perfilId)
    if (!j) return
    clearTimeout(j.timer)
    this.janelas.delete(perfilId)
    if (!j.win.isDestroyed()) j.win.close()
  }

  private janelaDe(wcId: number): string | undefined {
    for (const [id, j] of this.janelas) if (!j.win.isDestroyed() && j.win.webContents.id === wcId) return id
    return undefined
  }

  private gravar(perfilId: string): void {
    const e = this.maquina.estado(perfilId)
    this.d.modulos.set(perfilId, e.ultimo ? { voto_proxima: e.proxima, voto_ultimo: e.ultimo } : { voto_proxima: e.proxima })
  }

  private lerCodigo(): string {
    this.codigo ??= readFileSync(join(this.d.raiz, 'voto', 'idlehub.js'), 'utf8').replace(/^﻿/, '') +
      '\n//# sourceURL=bogo-modulos://voto/idlehub.js'
    return this.codigo
  }
}
