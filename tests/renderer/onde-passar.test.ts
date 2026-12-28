// Onde o botão "Passar para o jogo" aparece. As telas são desenhadas de verdade (HTML do Svelte, sem navegador), com as
// stores que elas leem: o botão já existiu só com o PokeIdle escolhido no topo, e quem ficava em "Todos" não o achava.
import { render } from 'svelte/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import EditorPerfil from '../../src/renderer/components/EditorPerfil.svelte'
import Inicio from '../../src/renderer/components/Inicio.svelte'
import TopoJogo from '../../src/renderer/components/TopoJogo.svelte'
import { abaJogo, dados, jogos } from '../../src/renderer/lib/stores'
import { CONFIG_PADRAO, type Profile } from '../../src/shared/types'

// Antes dos imports: o Node escreve um aviso na saída quando alguém toca no localStorage dele, e o painel vive sem ele.
vi.hoisted(() => { Object.defineProperty(globalThis, 'localStorage', { value: undefined, configurable: true, writable: true }) })

const JOGOS = [['pokeidle', 'PokeIdle'], ['oneidlepiece', 'One Piece Idle'], ['rubinidle', 'Rubinidle']].map(([id, nome]) => ({ id, nome, url: `https://${id}.exemplo/` }))
const conta = (id: string, gameId: string, ligado = true): Profile => ({
  id, gameId, apelido: `Conta ${id}`, cor: '#8b5cf6', partition: `persist:${id}`, extensoes: [], abasExtras: [],
  vinculoConfirmado: { twitch: false, kick: false }, autoRelogin: false, ligado
})
const usar = (...perfis: Profile[]) => dados.set({ perfis, contas: [], jogos: [], extensoes: [], config: CONFIG_PADRAO } as never)
const nada = () => {}

const topo = () => render(TopoJogo, { props: { relatorioAberto: false, onrelatorio: nada, onpassar: nada } }).body
const inicio = () => render(Inicio, { props: { relatorioAberto: false, onrelatorio: nada, onpassar: nada } }).body
const editor = (id: string) => render(EditorPerfil, { props: { id, onfechar: nada, onpassar: nada } }).body

beforeEach(() => {
  vi.stubGlobal('window', { hub: { invoke: async () => ({}), on: () => nada } })
  jogos.set(JOGOS as never)
  abaJogo.set(undefined)
  usar(conta('a', 'oneidlepiece'), conta('b', 'pokeidle'), conta('c', 'pokeidle'), conta('d', 'rubinidle'))
})
afterAll(() => { vi.unstubAllGlobals() })

describe('botão "Passar para o jogo"', () => {
  it('no topo da página do jogo: com o PokeIdle escolhido e também em "Todos"', () => {
    expect(topo()).toContain('Passar para o jogo')
    abaJogo.set('pokeidle')
    expect(topo()).toContain('Passar para o jogo')
  })
  it('no topo, some na aba de outro jogo e para quem não tem conta do PokeIdle', () => {
    abaJogo.set('oneidlepiece')
    expect(topo()).not.toContain('Passar para o jogo')
    abaJogo.set(undefined)
    usar(conta('a', 'oneidlepiece'), conta('d', 'rubinidle'))
    expect(topo()).not.toContain('Passar para o jogo')
  })
  it('na tela Início, para quem tem conta do PokeIdle', () => {
    expect(inicio()).toContain('Passar para o jogo')
    usar(conta('a', 'oneidlepiece'), conta('d', 'rubinidle'))
    expect(inicio()).not.toContain('Passar para o jogo')
  })
  it('no editor da conta do PokeIdle, onde a compra é configurada; não em outro jogo nem em conta nova', () => {
    expect(editor('b')).toContain('Salvar e passar para o jogo')
    expect(editor('a')).not.toContain('passar para o jogo')
    usar(conta('b', 'pokeidle'))
    expect(editor('novo')).not.toContain('passar para o jogo')
  })
})
