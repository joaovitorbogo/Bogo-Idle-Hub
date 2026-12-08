import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const criadas: unknown[] = []
vi.mock('electron', () => {
  class WebContentsView {
    webContents = {
      setWindowOpenHandler: vi.fn(), loadURL: vi.fn(() => Promise.resolve()),
      isDestroyed: () => false, close: vi.fn()
    }
    constructor() { criadas.push(this) }
  }
  return { WebContentsView, BrowserWindow: class {}, shell: {} }
})

import { GameViewManager } from '../../src/main/views/game-view-manager'
import { ProfileStore } from '../../src/main/store/profile-store'
import type { Game } from '../../src/shared/types'

const jogo = { id: 'pokeidle', nome: 'PokeIdle', url: 'https://pokeidle.example/' } as Game
const log = { registrar: vi.fn() } as never
const janela = { contentView: { addChildView: vi.fn(), removeChildView: vi.fn() }, isDestroyed: () => false } as never

describe('GameViewManager e extensões', () => {
  beforeEach(() => { criadas.length = 0 })

  it('remover uma extensão pelo store recria a view da conta que a usava', () => {
    const store = new ProfileStore(join(mkdtempSync(join(tmpdir(), 'gvm-')), 'profiles.json')); store.carregar()
    const p = { ...store.novoPerfil('pokeidle', 'A'), extensoes: ['extX'] }
    store.salvarPerfil(p)
    const gvm = new GameViewManager(janela, store, [jogo], log)
    store.on('mudou', () => gvm.sincronizar())
    gvm.sincronizar()
    expect(criadas).toHaveLength(1)
    store.removerExtensao('extX')
    expect(criadas).toHaveLength(2)
  })
})
