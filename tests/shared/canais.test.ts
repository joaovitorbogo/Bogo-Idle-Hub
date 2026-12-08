import { describe, it, expect } from 'vitest'
import { slugDeCanal, adicionarCanal, moverCanal, contasParaRemover } from '../../src/shared/canais'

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

describe('lista de canais (ordem = prioridade)', () => {
  const l = [{ slug: 'a', ativo: true }, { slug: 'b', ativo: false }, { slug: 'c', ativo: true }]
  it('adiciona no fim, ligado, sem repetir', () => {
    expect(adicionarCanal(l, 'd').map((c) => c.slug)).toEqual(['a', 'b', 'c', 'd'])
    expect(adicionarCanal(l, 'd').at(-1)).toEqual({ slug: 'd', ativo: true })
    expect(adicionarCanal(l, 'b')).toBe(l)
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
