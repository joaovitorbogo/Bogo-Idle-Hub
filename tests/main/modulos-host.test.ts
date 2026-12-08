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
