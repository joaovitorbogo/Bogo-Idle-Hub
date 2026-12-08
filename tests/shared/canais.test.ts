import { describe, it, expect } from 'vitest'
import { slugDeCanal, slugsDeTexto, adicionarCanal, adicionarCanais, moverCanal, contasParaRemover } from '../../src/shared/canais'

describe('slugDeCanal (o que a pessoa cola no campo vira o nome do canal)', () => {
  it('aceita nome, @nome e endereço do canal, em minúsculas', () => {
    expect(slugDeCanal('Gaules', 'twitch')).toBe('gaules')
    expect(slugDeCanal('  @Gaules ', 'twitch')).toBe('gaules')
    expect(slugDeCanal('https://www.twitch.tv/gaules', 'twitch')).toBe('gaules')
    expect(slugDeCanal('twitch.tv/gaules/videos', 'twitch')).toBe('gaules')
    expect(slugDeCanal('https://kick.com/meu-canal_1', 'kick')).toBe('meu-canal_1')
  })
  it('recusa vazio, espaço no meio e caracteres inválidos', () => {
    expect(slugDeCanal('', 'twitch')).toBeNull()
    expect(slugDeCanal('dois nomes', 'twitch')).toBeNull()
    expect(slugDeCanal('com-hifen', 'twitch')).toBeNull()
    expect(slugDeCanal('a', 'kick')).toBeNull()
    expect(slugDeCanal('https://youtube.com/@x', 'twitch')).toBeNull()
  })
})

describe('slugsDeTexto (vários canais de uma vez, um por linha)', () => {
  it('lê um por linha, na ordem, sem repetir, ignorando linhas vazias', () => {
    const r = slugsDeTexto('Gaules\n\n  @loud_coringa \r\nhttps://www.twitch.tv/casimiro\ngaules\n', 'twitch')
    expect(r).toEqual({ validos: ['gaules', 'loud_coringa', 'casimiro'], invalidos: [] })
  })
  it('também separa por vírgula, ponto e vírgula ou espaço (lista colada de outro lugar)', () => {
    expect(slugsDeTexto('gaules, casimiro; alanzoka  baiano', 'twitch').validos).toEqual(['gaules', 'casimiro', 'alanzoka', 'baiano'])
  })
  it('devolve à parte o que não é nome de canal, sem perder os válidos', () => {
    expect(slugsDeTexto('gaules\ncom-hifen\nyoutube.com/@x', 'twitch')).toEqual({ validos: ['gaules'], invalidos: ['com-hifen', 'youtube.com/@x'] })
    expect(slugsDeTexto('kick.com/meu-canal\nx', 'kick')).toEqual({ validos: ['meu-canal'], invalidos: ['x'] })
  })
})

describe('lista de canais (ordem = prioridade)', () => {
  const l = [{ slug: 'a', ativo: true }, { slug: 'b', ativo: false }, { slug: 'c', ativo: true }]
  it('adiciona no fim, ligado, sem repetir', () => {
    expect(adicionarCanal(l, 'd').map((c) => c.slug)).toEqual(['a', 'b', 'c', 'd'])
    expect(adicionarCanal(l, 'd').at(-1)).toEqual({ slug: 'd', ativo: true })
    expect(adicionarCanal(l, 'b')).toBe(l)
  })
  it('adiciona vários no fim, na ordem, pulando os que já estão na lista', () => {
    expect(adicionarCanais(l, ['d', 'b', 'e']).map((c) => c.slug)).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(adicionarCanais(l, ['a', 'c'])).toBe(l)
  })
  it('move para cima/baixo e ignora o que sairia da lista', () => {
    expect(moverCanal(l, 2, -1).map((c) => c.slug)).toEqual(['a', 'c', 'b'])
    expect(moverCanal(l, 0, 1).map((c) => c.slug)).toEqual(['b', 'a', 'c'])
    expect(moverCanal(l, 0, -1)).toBe(l)
    expect(moverCanal(l, 2, 1)).toBe(l)
  })
})

describe('contasParaRemover (contas criadas no editor e fechado sem salvar)', () => {
  it('conta que já conectou nunca é apagada; a não conectada e não usada sai', () => {
    const conectadas = new Set(['t1'])
    expect(contasParaRemover(['t1', 't2'], { salvo: false, usadas: ['t1', 't2'], conectadas })).toEqual(['t2'])
  })
  it('salvo: fica a que o perfil usa; sai a não usada e não conectada', () => {
    expect(contasParaRemover(['t1', 't2', 'k1'], { salvo: true, usadas: ['t2', 'k1'], conectadas: new Set() })).toEqual(['t1'])
  })
})
