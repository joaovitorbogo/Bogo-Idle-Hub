import { describe, it, expect } from 'vitest'
import { CANAL_TODOS, casarRecompensa, porCustoCrescente } from '../../src/shared/recompensas'

describe('porCustoCrescente ("Buscar recompensas" do mais barato para o mais caro)', () => {
  it('ordena pelo custo e, no empate, pelo nome; não altera a lista original', () => {
    const l = [{ titulo: 'Hidratar', custo: 5000 }, { titulo: 'b', custo: 100 }, { titulo: 'A', custo: 100 }, { titulo: 'VIP', custo: 50_000 }]
    expect(porCustoCrescente(l).map((r) => r.titulo)).toEqual(['A', 'b', 'Hidratar', 'VIP'])
    expect(l[0].titulo).toBe('Hidratar')
  })
})

describe('casarRecompensa', () => {
  const lista = [
    { id: 'a1', titulo: 'PokeIdle  +50% XP (1 h)', custo: 1000, ativa: true, pausada: false, emEstoque: true, pedeTexto: false },
    { id: 'a2', titulo: 'Shiny', custo: 500, ativa: true, pausada: false, emEstoque: true, pedeTexto: false }
  ]
  it('canal fixo: pelo id', () => {
    expect(casarRecompensa(lista, { canal: 'c', rewardId: 'a2', rewardTitulo: 'outro nome' })?.id).toBe('a2')
  })
  it('todos os canais: pelo título, sem diferenciar maiúsculas nem espaços', () => {
    expect(casarRecompensa(lista, { canal: CANAL_TODOS, rewardId: 'zz', rewardTitulo: ' pokeidle +50% xp (1 H) ' })?.id).toBe('a1')
    expect(casarRecompensa(lista, { canal: CANAL_TODOS, rewardId: 'a2', rewardTitulo: 'Nada' })).toBeUndefined()
  })
})

describe('casarRecompensa com buff (troca inteligente pelo tipo)', () => {
  const rec = (id: string, titulo: string, custo: number, extra: Record<string, unknown> = {}) =>
    ({ id, titulo, custo, ativa: true, pausada: false, emEstoque: true, pedeTexto: false, ...extra })
  const lista = [
    rec('s', 'Shiny Boost', 800),
    rec('x2', 'Boost de XP (caro)', 5000),
    rec('x1', 'PokeIdle XP Boost', 1000),
    rec('c', 'Boost de Captura', 900),
    rec('h', 'Hidratar', 100)
  ]
  it('regra só por tipo (sem recompensa escolhida): a mais barata do tipo no canal', () => {
    expect(casarRecompensa(lista, { canal: CANAL_TODOS, rewardId: '', rewardTitulo: 'XP · automático', buff: 'xp' })?.id).toBe('x1')
    expect(casarRecompensa(lista, { canal: CANAL_TODOS, rewardId: '', rewardTitulo: 'x', buff: 'captura' })?.id).toBe('c')
    expect(casarRecompensa(lista, { canal: CANAL_TODOS, rewardId: '', rewardTitulo: 'x', buff: 'shiny' })?.id).toBe('s')
  })
  it('o nome exato vem primeiro quando é do mesmo tipo', () => {
    expect(casarRecompensa(lista, { canal: CANAL_TODOS, rewardId: '', rewardTitulo: 'boost de xp (caro)', buff: 'xp' })?.id).toBe('x2')
  })
  it('recompensa de outro tipo não vale: o tipo escolhido manda', () => {
    expect(casarRecompensa(lista, { canal: CANAL_TODOS, rewardId: '', rewardTitulo: 'Shiny Boost', buff: 'xp' })?.id).toBe('x1')
    expect(casarRecompensa(lista, { canal: 'c', rewardId: 's', rewardTitulo: 'Shiny Boost', buff: 'captura' })?.id).toBe('c')
  })
  it('canal fixo: pelo id; se o canal recriou a recompensa (id sumiu), acha pelo tipo', () => {
    expect(casarRecompensa(lista, { canal: 'c', rewardId: 'x2', rewardTitulo: 'Boost de XP (caro)', buff: 'xp' })?.id).toBe('x2')
    expect(casarRecompensa(lista, { canal: 'c', rewardId: 'sumiu', rewardTitulo: 'velha', buff: 'xp' })?.id).toBe('x1')
  })
  it('prefere a do tipo que dá para trocar agora (ativa, com estoque, sem texto)', () => {
    const l = [rec('a', 'XP Boost', 100, { pausada: true }), rec('b', 'XP Boost 2', 300), rec('c', 'XP com texto', 50, { pedeTexto: true })]
    expect(casarRecompensa(l, { canal: CANAL_TODOS, rewardId: '', rewardTitulo: 'x', buff: 'xp' })?.id).toBe('b')
    // Nenhuma trocável: devolve a primeira do tipo, para o motivo aparecer (pausada etc.).
    expect(casarRecompensa([l[0]], { canal: CANAL_TODOS, rewardId: '', rewardTitulo: 'x', buff: 'xp' })?.id).toBe('a')
  })
  it('nome que o Hub não reconhece continua valendo: a pessoa disse o tipo', () => {
    const l = [rec('p', 'Pokébola do streamer', 700), rec('x', 'XP Boost', 300)]
    expect(casarRecompensa(l, { canal: 'c', rewardId: 'p', rewardTitulo: 'Pokébola do streamer', buff: 'xp' })?.id).toBe('p')
    expect(casarRecompensa(l, { canal: CANAL_TODOS, rewardId: '', rewardTitulo: 'pokébola do streamer', buff: 'xp' })?.id).toBe('p')
  })
  it('pula a do tipo em cooldown quando sabe a hora', () => {
    const l = [rec('a', 'XP Boost', 100, { cooldownAte: 2000 }), rec('b', 'XP Boost 2', 300)]
    expect(casarRecompensa(l, { canal: CANAL_TODOS, rewardId: '', rewardTitulo: 'x', buff: 'xp' }, 1000)?.id).toBe('b')
    expect(casarRecompensa(l, { canal: CANAL_TODOS, rewardId: '', rewardTitulo: 'x', buff: 'xp' }, 3000)?.id).toBe('a')
  })
  it('canal sem recompensa do tipo: nenhuma', () => {
    expect(casarRecompensa([rec('h', 'Hidratar', 100)], { canal: CANAL_TODOS, rewardId: '', rewardTitulo: 'x', buff: 'shiny' })).toBeUndefined()
  })
})
