import { describe, it, expect } from 'vitest'
import {
  AVISOS_ITEM_RI, estadoRiDe, GRADES_RI, HUNTS_RI, normalizarRiAuto, ordemDosRamosRi, RAMOS_RI, SOBRAS_RI, TRIO_RI_PADRAO, URL_RUBINIDLE, VOCACOES_RI
} from '../../src/shared/rubinidle'

const LIGADOS = ['ligado', 'entrar', 'chao', 'abrir', 'equipar', 'missoes', 'pontos', 'grupo', 'comprar', 'bencaos', 'bags',
  'bauBoss', 'bauLive', 'raid', 'avisoLive'] as const

describe('normalizarRiAuto', () => {
  it('sem nada: conta nova já joga sozinha (tudo ligado, menos evoluir os itens), segue a hunt mais forte e decide o que sobra', () => {
    const c = normalizarRiAuto(undefined)
    for (const k of LIGADOS) expect(c[k], k).toBe(true)
    expect(c).toMatchObject({ evoluir: false, hunt: 'forte', furia: 'boss', reserva: 0, avisoItem: 'dourado', trio: ['Knight', 'Sorcerer', 'Druid'] })
    expect(c.sobra).toEqual({ comum: 'auto', incomum: 'auto', raro: 'auto', epico: 'auto', dourado: 'auto' })
    expect(c.ramo).toEqual({ Knight: 'lamina', Paladin: 'mira', Sorcerer: 'fogo', Druid: 'companheiro', Monk: 'punhos' })
  })
  it('só o false desliga: valor estranho ou ausente continua ligado', () => {
    const c = normalizarRiAuto({ raid: false, abrir: 0, chao: 'não', missoes: null })
    expect(c.raid).toBe(false)
    expect(c.abrir && c.chao && c.missoes).toBe(true)
  })
  it('evoluir os itens gasta pó, moedas e Lucky Stone: só liga marcado, e a opção antiga (nascia ligada) não vale mais', () => {
    expect(normalizarRiAuto({ evoluir: true }).evoluir).toBe(true)
    for (const v of [{ evoluir: false }, { evoluir: 1 }, { evoluir: 'sim' }, { melhorar: true }]) expect(normalizarRiAuto(v).evoluir).toBe(false)
    expect(normalizarRiAuto({ melhorar: true })).not.toHaveProperty('melhorar')
  })
  it('hunt: valor estranho volta para a mais forte; quem tinha desligado o "avançar sozinho" continua escolhendo no jogo', () => {
    for (const h of HUNTS_RI) expect(normalizarRiAuto({ hunt: h }).hunt).toBe(h)
    expect(HUNTS_RI).toEqual(['forte', 'mista', 'indicada', 'livre'])
    expect(normalizarRiAuto({ hunt: 'x' }).hunt).toBe('forte')
    expect(normalizarRiAuto({ avancar: false }).hunt).toBe('livre')
    expect(normalizarRiAuto({ avancar: false, hunt: 'indicada' }).hunt).toBe('indicada')
    expect(normalizarRiAuto({ avancar: false })).not.toHaveProperty('avancar')
  })
  it('escolhas desconhecidas voltam para o padrão; reserva é inteira e nunca negativa', () => {
    expect(normalizarRiAuto({ furia: 'x', avisoItem: 'raro', reserva: -5 })).toMatchObject({ furia: 'boss', avisoItem: 'dourado', reserva: 0 })
    expect(normalizarRiAuto({ reserva: '1500.4' }).reserva).toBe(1500)
    for (const a of AVISOS_ITEM_RI) expect(normalizarRiAuto({ avisoItem: a }).avisoItem).toBe(a)
  })
  it('o que sobra: uma escolha por raridade; valor estranho volta para o automático e grade secreta não entra', () => {
    expect(GRADES_RI).toEqual(['comum', 'incomum', 'raro', 'epico', 'dourado'])
    for (const s of SOBRAS_RI) expect(normalizarRiAuto({ sobra: { raro: s } }).sobra.raro).toBe(s)
    expect(normalizarRiAuto({ sobra: { comum: 'desmanchar', epico: 'guardar', raro: 'queimar', sanguine: 'desmanchar' } }).sobra)
      .toEqual({ comum: 'desmanchar', incomum: 'auto', raro: 'auto', epico: 'guardar', dourado: 'auto' })
    expect(normalizarRiAuto({ sobra: 'desmanchar' }).sobra.comum).toBe('auto')
  })
  it('ramo de cada vocação: só um dos três dela', () => {
    expect(normalizarRiAuto({ ramo: { Knight: 'muralha', Druid: 'fogo', Outro: 'x' } }).ramo).toEqual({
      Knight: 'muralha', Paladin: 'mira', Sorcerer: 'fogo', Druid: 'companheiro', Monk: 'punhos'
    })
  })
  it('trio: três vocações diferentes; o que faltar ou repetir é completado com o padrão', () => {
    expect(normalizarRiAuto({ trio: ['Monk', 'Paladin', 'Druid'] }).trio).toEqual(['Monk', 'Paladin', 'Druid'])
    expect(normalizarRiAuto({ trio: ['Monk', 'Monk', 'x'] }).trio).toEqual(['Monk', 'Knight', 'Sorcerer'])
    expect(normalizarRiAuto({ trio: 'Knight' }).trio).toEqual([...TRIO_RI_PADRAO])
  })
})

describe('ordemDosRamosRi', () => {
  it('o ramo escolhido primeiro, depois os outros dois na ordem padrão', () => {
    expect(ordemDosRamosRi('Knight', 'lamina')).toEqual(['lamina', 'muralha', 'furia'])
    expect(ordemDosRamosRi('Knight', 'furia')).toEqual(['furia', 'lamina', 'muralha'])
    expect(ordemDosRamosRi('Knight', 'nada')).toEqual(['lamina', 'muralha', 'furia'])
  })
  it('cinco vocações com três ramos cada', () => {
    expect(VOCACOES_RI).toEqual(['Knight', 'Paladin', 'Sorcerer', 'Druid', 'Monk'])
    for (const v of VOCACOES_RI) expect(new Set(RAMOS_RI[v]).size).toBe(3)
  })
})

describe('estadoRiDe (o que a página publica)', () => {
  it('números finitos, textos curtos e a situação conhecida; o resto cai fora', () => {
    expect(estadoRiDe({ situacao: 'jogando', fase: 72, faseMaxima: 74, indicada: 70, garra: 1, garraDe: 2, garraParada: true, power: 11630.4, level: 88, moedas: 1e6, po: 12, live: 1, msg: 'ok', em: 9, lixo: {}, feito: { chao: 3, raros: 'x', outro: 4, desmanchados: 12 } }))
      .toEqual({ situacao: 'jogando', fase: 72, faseMaxima: 74, indicada: 70, garra: 1, garraDe: 2, garraParada: true, power: 11630.4, level: 88, moedas: 1e6, po: 12, live: true, msg: 'ok', em: 9, feito: { chao: 3, desmanchados: 12 } })
    expect(estadoRiDe({ situacao: 'x', fase: NaN, msg: 'y'.repeat(500) })).toEqual({ live: false, feito: {} })
    expect(estadoRiDe(null)).toEqual({ live: false, feito: {} })
  })
})

describe('URL_RUBINIDLE', () => {
  it('só o site do jogo, em https', () => {
    expect(URL_RUBINIDLE.test('https://rubini.live/jogo/jogo.html?tela=cheia')).toBe(true)
    expect(URL_RUBINIDLE.test('http://rubini.live/jogo/jogo.html')).toBe(false)
    expect(URL_RUBINIDLE.test('https://rubini.live.evil.io/')).toBe(false)
    expect(URL_RUBINIDLE.test('https://id.twitch.tv/oauth2/authorize')).toBe(false)
  })
})
