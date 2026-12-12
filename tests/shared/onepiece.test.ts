import { describe, it, expect } from 'vitest'
import { AVISOS_SOMBRA_OP, estadoOpDe, lojaOpDe, normalizarOpAuto, statusVotoOpDe, URL_ONEPIECE } from '../../src/shared/onepiece'

describe('normalizarOpAuto', () => {
  it('sem nada: tudo desligado (menos entrar ao recarregar), base no menor nível, sem margem nem reserva', () => {
    expect(normalizarOpAuto(undefined)).toEqual({ comprar: false, zarpar: false, economia: false, votar: false, selar: false, entrar: true,
      frasco: 'Frasco de Sombra', avisoSombra: 'lendario', base: 'menor', margem: 0, reserva: 0, regras: {} })
  })
  it('valida booleanos, base, números inteiros >= 0 e alvo nunca menor que o mínimo', () => {
    const c = normalizarOpAuto({ comprar: 1, zarpar: true, economia: 'sim', votar: 1, selar: 1, entrar: false, frasco: 'Frasco Real',
      avisoSombra: 'croma', base: 'maior', margem: 2.6, reserva: -5, regras: { Onigiri: { min: 20, alvo: 10 }, Carne: { min: '5', alvo: 50 }, lixo: 3 } })
    expect(c).toEqual({ comprar: true, zarpar: true, economia: true, votar: true, selar: true, entrar: false, frasco: 'Frasco Real',
      avisoSombra: 'croma', base: 'maior', margem: 3, reserva: 0, regras: { Onigiri: { min: 20, alvo: 20 }, Carne: { min: 5, alvo: 50 } } })
  })
  it('margem fica entre -10 e 10 e base desconhecida volta para "menor"', () => {
    expect(normalizarOpAuto({ margem: 99, base: 'x' })).toMatchObject({ margem: 10, base: 'menor' })
    expect(normalizarOpAuto({ margem: -40 }).margem).toBe(-10)
  })
  it('base "ativo" (o pirata selecionado no jogo) vale; frasco vazio ou estranho volta para o Frasco de Sombra', () => {
    expect(normalizarOpAuto({ base: 'ativo' }).base).toBe('ativo')
    expect(normalizarOpAuto({ frasco: '' }).frasco).toBe('Frasco de Sombra')
    expect(normalizarOpAuto({ frasco: 'x'.repeat(80) }).frasco).toBe('Frasco de Sombra')
  })
  it('aviso de sombra: os níveis conhecidos valem; o resto volta para "lendario"', () => {
    for (const n of AVISOS_SOMBRA_OP) expect(normalizarOpAuto({ avisoSombra: n }).avisoSombra).toBe(n)
    expect(AVISOS_SOMBRA_OP).toEqual(['desligado', 'croma', 'raro', 'epico', 'lendario', 'mitico'])
    expect(normalizarOpAuto({ avisoSombra: 'comum' }).avisoSombra).toBe('lendario')
  })
})

describe('lojaOpDe e estadoOpDe (o que a página publica)', () => {
  it('loja: só itens com nome, preço > 0 e grupo; ícone só se for texto curto', () => {
    expect(lojaOpDe([{ nome: 'Onigiri', preco: 30, grupo: 'Comida', ic: '🍙' }, { nome: '', preco: 1, grupo: 'x' }, { nome: 'A', preco: 0, grupo: 'x' },
      { nome: 'Frasco Real', preco: 750, grupo: 'Frascos', ic: 'x'.repeat(50) }, 'lixo'])).toEqual([
      { nome: 'Onigiri', preco: 30, grupo: 'Comida', ic: '🍙' }, { nome: 'Frasco Real', preco: 750, grupo: 'Frascos' }])
    expect(lojaOpDe(null)).toEqual([])
  })
  it('estado: números finitos, textos curtos; o resto cai fora', () => {
    expect(estadoOpDe({ berries: 1200, nivel: 33, itens: { Onigiri: 40, Carne: -1, X: 'a' }, local: 'caca', ilha: 'Orange Town', sugerida: 'Syrup Village', msg: 'ok', em: 5, lixo: 1 }))
      .toEqual({ berries: 1200, nivel: 33, itens: { Onigiri: 40 }, local: 'caca', ilha: 'Orange Town', sugerida: 'Syrup Village', msg: 'ok', em: 5 })
    expect(estadoOpDe('x')).toEqual({ itens: {} })
  })
  it('estado: papel na party só "lider" ou "membro"', () => {
    expect(estadoOpDe({ grupo: 'lider' }).grupo).toBe('lider')
    expect(estadoOpDe({ grupo: 'membro' }).grupo).toBe('membro')
    expect(estadoOpDe({ grupo: 'chefe' })).not.toHaveProperty('grupo')
  })
})

describe('URL_ONEPIECE', () => {
  it('só o site do jogo, em https', () => {
    expect(URL_ONEPIECE.test('https://oneidlepiece.com/jogar')).toBe(true)
    expect(URL_ONEPIECE.test('http://oneidlepiece.com/jogar')).toBe(false)
    expect(URL_ONEPIECE.test('https://oneidlepiece.com.evil.io/')).toBe(false)
  })
})

describe('statusVotoOpDe (último voto e próximo horário por site, gravados pelo Hub)', () => {
  it('lê os dois sites; o que não for válido cai fora', () => {
    expect(statusVotoOpDe({ topidle: { proxima: 50, ultimo: { quando: 10, ok: true, texto: 'Voto confirmado' } }, idlehub: { proxima: 'x' }, lixo: 1 }))
      .toEqual({ topidle: { proxima: 50, ultimo: { quando: 10, ok: true, texto: 'Voto confirmado' } }, idlehub: { proxima: 0 } })
    expect(statusVotoOpDe({ topidle: { proxima: 1, ultimo: { quando: 'a' } } })).toEqual({ topidle: { proxima: 1 } })
    expect(statusVotoOpDe(null)).toEqual({})
  })
})
