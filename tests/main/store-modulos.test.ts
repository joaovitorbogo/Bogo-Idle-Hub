import { describe, it, expect, beforeEach } from 'vitest'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { StoreModulos } from '../../src/main/modulos/store-modulos'

type Mudanca = Record<string, { oldValue?: unknown; newValue?: unknown }>

describe('StoreModulos', () => {
  let dir: string
  let s: StoreModulos
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'sm-')); s = new StoreModulos(dir) })

  it('get com objeto usa os valores do objeto como padrão', () => {
    s.set('a', { enabled: true })
    expect(s.get('a', { enabled: false, intervalMs: 800 })).toEqual({ enabled: true, intervalMs: 800 })
  })

  it('get null devolve tudo; string e array só as chaves que existem', () => {
    s.set('a', { x: 1, y: [2], z: { w: 3 } })
    expect(s.get('a', null)).toEqual({ x: 1, y: [2], z: { w: 3 } })
    expect(s.get('a', 'x')).toEqual({ x: 1 })
    expect(s.get('a', 'nao')).toEqual({})
    expect(s.get('a', ['x', 'z', 'nao'])).toEqual({ x: 1, z: { w: 3 } })
  })

  it('o estado publicado pelo Rubinidle também só fica na memória (muda a cada poucos segundos)', () => {
    s.set('a', { hub_ri_estado: { fase: 3 } })
    expect(existsSync(join(dir, 'a.json'))).toBe(false)
    s.set('a', { hub_ri_auto: { raid: false } })
    expect(JSON.parse(readFileSync(join(dir, 'a.json'), 'utf8'))).toEqual({ hub_ri_auto: { raid: false } })
    expect(s.get('a', 'hub_ri_estado')).toEqual({ hub_ri_estado: { fase: 3 } })
  })
  it('hub_pulso fica só na memória: um set só dele não grava em disco, mas avisa e é lido', () => {
    const mudou: Mudanca[] = []
    s.on('mudou', (_id: string, m: Mudanca) => mudou.push(m))
    s.set('a', { hub_pulso: { em: 1 } })
    expect(existsSync(join(dir, 'a.json'))).toBe(false)
    expect(s.get('a', 'hub_pulso')).toEqual({ hub_pulso: { em: 1 } })
    expect(mudou).toHaveLength(1)
    s.set('a', { x: 1 })
    expect(JSON.parse(readFileSync(join(dir, 'a.json'), 'utf8'))).toEqual({ x: 1 })
  })

  it('a contagem do limite da Outland só fica na memória (muda a cada consulta); a lista de hunts vai para o disco', () => {
    s.set('a', { hub_auto_limite: { ate: 1, itens: [] } })
    expect(existsSync(join(dir, 'a.json'))).toBe(false)
    s.set('a', { hub_auto_hunts: [{ slug: 'k1' }] })
    expect(JSON.parse(readFileSync(join(dir, 'a.json'), 'utf8'))).toEqual({ hub_auto_hunts: [{ slug: 'k1' }] })
    expect(s.get('a', 'hub_auto_limite')).toEqual({ hub_auto_limite: { ate: 1, itens: [] } })
  })

  it('get devolve cópia: mexer no resultado não muda o guardado', () => {
    s.set('a', { regras: [{ id: 1 }] })
    const r = s.get('a', 'regras') as { regras: { id: number }[] }
    r.regras.push({ id: 2 })
    expect(s.get('a', 'regras')).toEqual({ regras: [{ id: 1 }] })
  })

  it('perfis isolados e persistidos em <dir>/<perfilId>.json', () => {
    s.set('a', { enabled: true })
    s.set('b', { enabled: false })
    expect(s.get('a', 'enabled')).toEqual({ enabled: true })
    expect(s.get('b', 'enabled')).toEqual({ enabled: false })
    expect(JSON.parse(readFileSync(join(dir, 'a.json'), 'utf8'))).toEqual({ enabled: true })
    const outro = new StoreModulos(dir)
    expect(outro.get('a', null)).toEqual({ enabled: true })
    expect(outro.get('b', null)).toEqual({ enabled: false })
    expect(outro.get('c', null)).toEqual({})
  })

  it("'mudou' só com valores diferentes, com oldValue/newValue", () => {
    const eventos: [string, Mudanca][] = []
    s.on('mudou', (perfilId: string, ch: Mudanca) => eventos.push([perfilId, ch]))
    s.set('a', { enabled: true, intervalMs: 800 })
    s.set('a', { enabled: true, intervalMs: 500, regras: [] })
    s.set('a', { enabled: true, regras: [] }) // nada mudou: sem evento
    expect(eventos).toEqual([
      ['a', { enabled: { newValue: true }, intervalMs: { newValue: 800 } }],
      ['a', { intervalMs: { oldValue: 800, newValue: 500 }, regras: { newValue: [] } }]
    ])
  })

  it("remove apaga e emite 'mudou' só para chaves que existiam", () => {
    s.set('a', { x: 1, y: 2 })
    const eventos: Mudanca[] = []
    s.on('mudou', (_p: string, ch: Mudanca) => eventos.push(ch))
    s.remove('a', ['x', 'nao'])
    s.remove('a', 'nao')
    expect(eventos).toEqual([{ x: { oldValue: 1 } }])
    expect(new StoreModulos(dir).get('a', null)).toEqual({ y: 2 })
  })

  it('apagarPerfil some com o arquivo e os dados do perfil', () => {
    s.set('a', { x: 1 })
    s.set('b', { x: 2 })
    s.apagarPerfil('a')
    expect(existsSync(join(dir, 'a.json'))).toBe(false)
    expect(s.get('a', null)).toEqual({})
    expect(s.get('b', null)).toEqual({ x: 2 })
  })

  it('recusa perfilId que sairia da pasta', () => {
    expect(() => s.set('../fora', { x: 1 })).toThrow()
  })

  it('hub_auto_hunt: grava por campo e funde regras item a item (Hub e jogo não se sobrescrevem)', () => {
    s.set('a', { hub_auto_hunt: { regras: { 'ball:2': { min: 5, alvo: 9 } }, reservaOuro: 300 } })
    s.set('a', { hub_auto_hunt: { soOutland: true } })
    s.set('a', { hub_auto_hunt: { regras: { 'item:1': { min: 3, alvo: 1 } } } })
    expect(s.get('a', 'hub_auto_hunt').hub_auto_hunt).toEqual({
      regras: { 'ball:2': { min: 5, alvo: 9 }, 'item:1': { min: 3, alvo: 3 } }, reservaOuro: 300, soOutland: true
    })
  })
  it('hub_auto_hunt: valida números e emite só a mudança real', () => {
    const ev: unknown[] = []
    s.on('mudou', (_id, ch) => ev.push(ch))
    s.set('a', { hub_auto_hunt: { reservaOuro: -3 } })
    s.set('a', { hub_auto_hunt: { reservaOuro: 0 } })
    expect(ev).toHaveLength(1)
  })
})
