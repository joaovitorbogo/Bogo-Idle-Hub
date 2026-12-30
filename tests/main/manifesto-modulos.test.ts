import { describe, it, expect } from 'vitest'
import { existsSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { cssDoPerfil, scriptsDoPerfil } from '../../src/main/modulos/manifesto'
import { MODULOS_POKEIDLE } from '../../src/shared/modulos'

const RAIZ = resolve('modulos/pokeidle-hub')
const rel = (a: string) => relative(RAIZ, a).replace(/\\/g, '/')
const lista = (flags: Parameters<typeof scriptsDoPerfil>[1]) =>
  scriptsDoPerfil(RAIZ, flags).map((s) => `${rel(s.arquivo)}@${s.quando}`)

const BASE = ['hook', 'game', 'ritmo', 'engine', 'geo'].map((n) => `auto-capture/src/${n}.js@start`)

describe('scriptsDoPerfil / cssDoPerfil', () => {
  it('nada ligado = nada injetado', () => {
    expect(scriptsDoPerfil(RAIZ, {})).toEqual([])
    expect(cssDoPerfil(RAIZ, {})).toEqual([])
  })

  it('ondeCacar = base + ui + auto + preços dos drops, na ordem do manifest, todos em start', () => {
    expect(lista({ ondeCacar: true })).toEqual([...BASE, 'auto-capture/src/ui.js@start', 'auto-capture/src/auto.js@start', 'precos-drops/precos-drops.js@start'])
    expect(cssDoPerfil(RAIZ, { ondeCacar: true }).map(rel)).toEqual(['auto-capture/src/ui.css'])
  })

  it('autoCaptura acrescenta captura-oculta (start) e content.js (idle), sem auto.js', () => {
    expect(lista({ autoCaptura: true })).toEqual([
      'auto-capture/src/hook.js@start', 'auto-capture/src/captura-oculta.js@start',
      ...BASE.slice(1), 'auto-capture/content.js@idle'
    ])
    // O manifest prende o ui.css ao content.js (a caixa "Auto capturar" usa o estilo).
    expect(cssDoPerfil(RAIZ, { autoCaptura: true }).map(rel)).toEqual(['auto-capture/src/ui.css'])
  })

  it('comparador sozinho = hook e game.js (estado e catálogo ao vivo), motor e tela; ui.css + comparador.css', () => {
    expect(lista({ comparador: true })).toEqual([
      'auto-capture/src/hook.js@start', 'auto-capture/src/game.js@start',
      'comparador/motor.js@start', 'comparador/comparador.js@start'
    ])
    // A moldura do painel e o botão dourado são do ui.css; o comparador.css vem depois e só acrescenta.
    expect(cssDoPerfil(RAIZ, { comparador: true }).map(rel)).toEqual(['auto-capture/src/ui.css', 'comparador/comparador.css'])
  })

  it('comparador com o Onde caçar: depois do ui.js e do auto.js, sem repetir a base', () => {
    expect(lista({ comparador: true, ondeCacar: true })).toEqual([
      ...BASE, 'auto-capture/src/ui.js@start', 'auto-capture/src/auto.js@start', 'precos-drops/precos-drops.js@start',
      'comparador/motor.js@start', 'comparador/comparador.js@start'
    ])
  })

  it('treinador sozinho = hook e game.js (estado e catálogo) e o treinador.js, sem CSS', () => {
    expect(lista({ treinador: true })).toEqual([
      'auto-capture/src/hook.js@start', 'auto-capture/src/game.js@start', 'treinador/treinador.js@start'
    ])
    expect(cssDoPerfil(RAIZ, { treinador: true })).toEqual([])
  })

  it('treinador com o Onde caçar e o Comparador: por último entre os start, sem repetir a base', () => {
    expect(lista({ treinador: true, ondeCacar: true, comparador: true })).toEqual([
      ...BASE, 'auto-capture/src/ui.js@start', 'auto-capture/src/auto.js@start', 'precos-drops/precos-drops.js@start',
      'comparador/motor.js@start', 'comparador/comparador.js@start', 'treinador/treinador.js@start'
    ])
  })

  it('chocadeira sozinha = só o hook (estado da conta e envio pelo socket) e o chocadeira.js, sem CSS', () => {
    expect(lista({ chocadeira: true })).toEqual(['auto-capture/src/hook.js@start', 'chocadeira/chocadeira.js@start'])
    expect(cssDoPerfil(RAIZ, { chocadeira: true })).toEqual([])
  })

  it('quests de PvP sozinhas = só o hook e o pvp-quests.js, sem CSS', () => {
    expect(lista({ pvpQuests: true })).toEqual(['auto-capture/src/hook.js@start', 'pvp-quests/pvp-quests.js@start'])
    expect(cssDoPerfil(RAIZ, { pvpQuests: true })).toEqual([])
  })

  it('chocadeira com o Treinador: logo depois dele, sem repetir o hook', () => {
    expect(lista({ chocadeira: true, treinador: true })).toEqual([
      'auto-capture/src/hook.js@start', 'auto-capture/src/game.js@start', 'treinador/treinador.js@start', 'chocadeira/chocadeira.js@start'
    ])
  })

  it('antiThrottle sozinho = só segundo-plano.js; com a base ele fica logo depois do hook', () => {
    expect(lista({ antiThrottle: true })).toEqual(['auto-capture/src/segundo-plano.js@start'])
    expect(lista({ antiThrottle: true, ondeCacar: true }).slice(0, 3))
      .toEqual(['auto-capture/src/hook.js@start', 'auto-capture/src/segundo-plano.js@start', 'auto-capture/src/game.js@start'])
  })

  it('rotomSniper = content_script.js, items_db.js, injected.js em start (ponte, catálogo, motor)', () => {
    expect(lista({ rotomSniper: true })).toEqual(['content_script.js@start', 'items_db.js@start', 'injected.js@start'])
    expect(cssDoPerfil(RAIZ, { rotomSniper: true })).toEqual([])
  })

  it('rate, potencial, passe e voto em idle', () => {
    expect(lista({ rate: true })).toEqual(['rate/rate.js@idle', 'rate/mercado.js@idle'])
    expect(lista({ potencial: true })).toEqual(['potencial/content.js@idle'])
    expect(lista({ passe: true })).toEqual(['voto/passe.js@idle'])
    expect(lista({ voto: true })).toEqual(['voto/jogo.js@idle'])
    expect(cssDoPerfil(RAIZ, { rate: true }).map(rel)).toEqual(['rate/rate.css'])
    expect(cssDoPerfil(RAIZ, { potencial: true }).map(rel)).toEqual(['potencial/content.css'])
  })

  it('tudo ligado: start antes de idle, cada um na ordem do manifest', () => {
    const tudo = Object.fromEntries(MODULOS_POKEIDLE.map((m) => [m.id, true]))
    expect(lista(tudo)).toEqual([
      'auto-capture/src/hook.js@start', 'auto-capture/src/segundo-plano.js@start', 'auto-capture/src/captura-oculta.js@start',
      'auto-capture/src/game.js@start', 'auto-capture/src/ritmo.js@start', 'auto-capture/src/engine.js@start',
      'auto-capture/src/geo.js@start', 'auto-capture/src/ui.js@start', 'auto-capture/src/auto.js@start', 'precos-drops/precos-drops.js@start',
      'comparador/motor.js@start', 'comparador/comparador.js@start', 'treinador/treinador.js@start', 'chocadeira/chocadeira.js@start', 'pvp-quests/pvp-quests.js@start',
      'content_script.js@start', 'items_db.js@start', 'injected.js@start',
      'auto-capture/content.js@idle', 'potencial/content.js@idle', 'rate/rate.js@idle', 'rate/mercado.js@idle',
      'voto/jogo.js@idle', 'voto/passe.js@idle'
    ])
    expect(cssDoPerfil(RAIZ, tudo).map(rel)).toEqual(['auto-capture/src/ui.css', 'comparador/comparador.css', 'potencial/content.css', 'rate/rate.css'])
  })

  it('todos os arquivos existem na cópia', () => {
    const tudo = Object.fromEntries(MODULOS_POKEIDLE.map((m) => [m.id, true]))
    for (const s of scriptsDoPerfil(RAIZ, tudo)) expect(existsSync(s.arquivo), s.arquivo).toBe(true)
    for (const c of cssDoPerfil(RAIZ, tudo)) expect(existsSync(c), c).toBe(true)
    expect(existsSync(join(RAIZ, 'loja'))).toBe(false)
  })
})
