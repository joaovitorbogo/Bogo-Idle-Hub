import { describe, it, expect, beforeEach, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// ipcMain e powerSaveBlocker falsos: os handlers ficam guardados para o teste chamar.
const ipc = vi.hoisted(() => ({ on: new Map<string, (...a: any[]) => any>(), handle: new Map<string, (...a: any[]) => any>() }))
vi.mock('electron', () => ({
  ipcMain: {
    on: (canal: string, fn: (...a: any[]) => any) => { ipc.on.set(canal, fn) },
    handle: (canal: string, fn: (...a: any[]) => any) => { ipc.handle.set(canal, fn) }
  },
  powerSaveBlocker: { start: () => 1, stop: () => {}, isStarted: () => true }
}))

import { ModulosHost } from '../../src/main/modulos/modulos-host'
import { StoreModulos } from '../../src/main/modulos/store-modulos'
import { ProfileStore } from '../../src/main/store/profile-store'
import { CANAL_MODULOS } from '../../src/shared/ipc'
import type { Profile } from '../../src/shared/types'

function wcFalso() {
  return { isDestroyed: () => false, send: vi.fn(), on: vi.fn(), insertCSS: vi.fn(async () => '') }
}

/** GameViewManager falso: uma view por perfil, recarregar() só anota. */
class GvmFalso extends EventEmitter {
  views = new Map<string, { webContents: ReturnType<typeof wcFalso> }>()
  recarregar = vi.fn()
  ids() { return [...this.views.keys()] }
  view(id: string) { return this.views.get(id) }
}

describe('ModulosHost.sincronizar', () => {
  let store: ProfileStore
  let gvm: GvmFalso
  let host: ModulosHost
  let a: Profile
  let b: Profile

  /** O preload da view do perfil pede os scripts ao carregar `url`. */
  const carregar = (perfilId: string, url: string) => {
    const e = { sender: gvm.views.get(perfilId)!.webContents, returnValue: undefined as unknown }
    ipc.on.get(CANAL_MODULOS.scripts)!(e, url)
    return e.returnValue
  }
  const salvar = (p: Profile) => { store.salvarPerfil(p); host.sincronizar() }

  beforeEach(() => {
    ipc.on.clear(); ipc.handle.clear()
    const dir = mkdtempSync(join(tmpdir(), 'mh-'))
    store = new ProfileStore(join(dir, 'profiles.json')); store.carregar()
    a = store.novoPerfil('pokeidle', 'A'); b = store.novoPerfil('pokeidle', 'B')
    store.salvarPerfil(a); store.salvarPerfil(b)
    gvm = new GvmFalso()
    gvm.views.set(a.id, { webContents: wcFalso() })
    host = new ModulosHost({ store, gvm: gvm as any, modulos: new StoreModulos(join(dir, 'modulos')), raiz: resolve('modulos/pokeidle-hub') })
  })

  it('view fora de pokeidle.io: nenhum "mudou" recarrega a conta', () => {
    expect(carregar(a.id, 'https://outro.site/pagina')).toBeNull()
    store.salvarConfig({ ...store.dados.config, modo: 'grade' }); host.sincronizar()
    salvar({ ...a, apelido: 'A2' })
    salvar({ ...a, modulos: { rate: false } })
    expect(gvm.recarregar).not.toHaveBeenCalled()
  })

  it('mudança de outro perfil ou de campo que não é módulo não recarrega a conta', () => {
    expect(carregar(a.id, 'https://pokeidle.io/app')).not.toBeNull()
    salvar({ ...b, modulos: { rate: false, rotomSniper: true } })
    salvar({ ...a, apelido: 'A2' })
    store.salvarConfig({ ...store.dados.config, modo: 'grade' }); host.sincronizar()
    expect(gvm.recarregar).not.toHaveBeenCalled()
  })

  it('desligar módulo sem chaveAoVivo do próprio perfil numa página aceita recarrega', () => {
    carregar(a.id, 'https://pokeidle.io/app')
    salvar({ ...a, modulos: { rate: false } })
    expect(gvm.recarregar).toHaveBeenCalledTimes(1)
    expect(gvm.recarregar).toHaveBeenCalledWith(a.id)
  })
})

describe('ModulosHost: automação do Rubinidle', () => {
  let store: ProfileStore
  let gvm: GvmFalso
  let host: ModulosHost
  let ri: Profile
  let op: Profile
  let modulos: StoreModulos
  const JOGO = 'https://rubini.live/jogo/jogo.html?tela=cheia'

  const carregar = (perfilId: string, url: string) => {
    const e = { sender: gvm.views.get(perfilId)!.webContents, returnValue: undefined as unknown }
    ipc.on.get(CANAL_MODULOS.scripts)!(e, url)
    return e.returnValue as { scripts: { codigo: string; quando: string }[] } | null
  }

  beforeEach(() => {
    ipc.on.clear(); ipc.handle.clear()
    const dir = mkdtempSync(join(tmpdir(), 'mh-ri-'))
    store = new ProfileStore(join(dir, 'profiles.json')); store.carregar()
    ri = store.novoPerfil('rubinidle', 'RI'); op = store.novoPerfil('oneidlepiece', 'OP')
    store.salvarPerfil(ri); store.salvarPerfil(op)
    gvm = new GvmFalso()
    gvm.views.set(ri.id, { webContents: wcFalso() })
    gvm.views.set(op.id, { webContents: wcFalso() })
    modulos = new StoreModulos(join(dir, 'modulos'))
    host = new ModulosHost({ store, gvm: gvm as any, modulos, raiz: resolve('modulos/pokeidle-hub') })
  })

  it('conta do Rubinidle no site do jogo recebe só o auto.js dele, no document_start, e conta como automação (pulso)', () => {
    const r = carregar(ri.id, JOGO)
    expect(r?.scripts).toHaveLength(1)
    expect(r!.scripts[0].quando).toBe('start')
    expect(r!.scripts[0].codigo).toContain('__bogoRI')
    expect(r!.scripts[0].codigo).toContain('bogo-modulos://rubinidle/auto.js')
    expect(host.comAutomacao(ri.id)).toBe(true)
  })
  it('na tela da Twitch, ou em conta de outro jogo: nada', () => {
    expect(carregar(ri.id, 'https://id.twitch.tv/oauth2/authorize?x=1')).toBeNull()
    expect(host.comAutomacao(ri.id)).toBe(false)
    expect(carregar(op.id, JOGO)).toBeNull()
    expect(carregar(ri.id, 'https://oneidlepiece.com/jogar')).toBeNull()
  })
  it('usa o storage da própria conta', async () => {
    carregar(ri.id, JOGO)
    await ipc.handle.get(CANAL_MODULOS.storageSet)!({ sender: gvm.views.get(ri.id)!.webContents }, { hub_ri_estado: { fase: 7 } })
    expect(modulos.get(ri.id, 'hub_ri_estado')).toEqual({ hub_ri_estado: { fase: 7 } })
    expect(modulos.get(op.id, 'hub_ri_estado')).toEqual({})
  })
})

describe('ModulosHost: automação do One Piece Idle', () => {
  let store: ProfileStore
  let gvm: GvmFalso
  let host: ModulosHost
  let op: Profile
  let poke: Profile
  let modulos: StoreModulos

  const carregar = (perfilId: string, url: string) => {
    const e = { sender: gvm.views.get(perfilId)!.webContents, returnValue: undefined as unknown }
    ipc.on.get(CANAL_MODULOS.scripts)!(e, url)
    return e.returnValue as { scripts: { codigo: string; quando: string }[] } | null
  }

  beforeEach(() => {
    ipc.on.clear(); ipc.handle.clear()
    const dir = mkdtempSync(join(tmpdir(), 'mh-op-'))
    store = new ProfileStore(join(dir, 'profiles.json')); store.carregar()
    op = store.novoPerfil('oneidlepiece', 'OP'); poke = store.novoPerfil('pokeidle', 'P')
    store.salvarPerfil(op); store.salvarPerfil(poke)
    gvm = new GvmFalso()
    gvm.views.set(op.id, { webContents: wcFalso() })
    gvm.views.set(poke.id, { webContents: wcFalso() })
    modulos = new StoreModulos(join(dir, 'modulos'))
    host = new ModulosHost({ store, gvm: gvm as any, modulos, raiz: resolve('modulos/pokeidle-hub') })
  })

  it('conta do One Piece no site do jogo recebe o auto.js no document_start', () => {
    const r = carregar(op.id, 'https://oneidlepiece.com/jogar')
    expect(r?.scripts).toHaveLength(1)
    expect(r!.scripts[0].quando).toBe('start')
    expect(r!.scripts[0].codigo).toContain('__bogoOP')
    expect(r!.scripts[0].codigo).toContain('bogo-modulos://onepiece/auto.js')
  })
  it('fora do site do jogo, ou conta de outro jogo no site do One Piece: nada', () => {
    expect(carregar(op.id, 'https://accounts.google.com/')).toBeNull()
    expect(carregar(poke.id, 'https://oneidlepiece.com/jogar')).toBeNull()
  })
  it('comAutomacao: só a página atual que recebeu uma automação com pulso (auto.js do One Piece / Auto Hunt)', () => {
    expect(host.comAutomacao(op.id)).toBe(false) // ainda não carregou
    carregar(op.id, 'https://oneidlepiece.com/jogar')
    expect(host.comAutomacao(op.id)).toBe(true)
    carregar(op.id, 'https://accounts.google.com/')
    expect(host.comAutomacao(op.id)).toBe(false)
    carregar(poke.id, 'https://pokeidle.io/app') // padrão: "Onde caçar? + Auto Hunt" ligado
    expect(host.comAutomacao(poke.id)).toBe(true)
    store.salvarPerfil({ ...poke, modulos: { ondeCacar: false } })
    carregar(poke.id, 'https://pokeidle.io/app')
    expect(host.comAutomacao(poke.id)).toBe(false)
  })
  it('a página do One Piece usa o storage da própria conta (config ao vivo e estado publicado)', async () => {
    carregar(op.id, 'https://oneidlepiece.com/jogar')
    const e = { sender: gvm.views.get(op.id)!.webContents }
    await ipc.handle.get(CANAL_MODULOS.storageSet)!(e, { hub_op_estado: { berries: 10 } })
    expect(modulos.get(op.id, 'hub_op_estado')).toEqual({ hub_op_estado: { berries: 10 } })
  })
})
