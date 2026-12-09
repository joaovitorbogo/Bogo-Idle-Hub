// tests/shared/atividade.test.ts
import { describe, it, expect } from 'vitest'
import { contarNovidades, tiposDaAba, TIPOS_EVENTO, TIPOS_NOVIDADE, TIPOS_PONTOS } from '../../src/shared/atividade'

describe('contarNovidades', () => {
  const ev = (tipo: string, ts: number) => ({ tipo, ts, texto: '' }) as any
  it('conta só os avisos (quedas, atenção, trocas falhas, relogar, erro) depois da última visita', () => {
    const lista = [ev('caiu', 50), ev('pontos', 60), ev('precisa_atencao', 70), ev('erro', 10), ev('troca_falhou', 80)]
    expect(contarNovidades(lista, 40)).toBe(3)
    expect(contarNovidades(lista, 0)).toBe(4)
    expect(contarNovidades(lista, 100)).toBe(0)
  })
  it('os tipos de novidade são os de aviso', () => {
    expect([...TIPOS_NOVIDADE].sort()).toEqual(['caiu', 'erro', 'precisa_atencao', 'relogar', 'troca_falhou'])
  })
})

describe('tiposDaAba (Atividade: avisos separados dos pontos da Twitch/Kick)', () => {
  it('os pontos por assistir e os bônus ficam só na aba de pontos', () => {
    expect([...TIPOS_PONTOS].sort()).toEqual(['bonus', 'pontos'])
    expect(tiposDaAba('pontos')).toEqual(['pontos', 'bonus'])
    const avisos = tiposDaAba('avisos')
    expect(avisos).not.toContain('pontos')
    expect(avisos).not.toContain('bonus')
    expect(avisos.length).toBe(TIPOS_EVENTO.length - 2)
    expect(avisos).toContain('troca_ok')
  })
  it('o filtro de tipo vale só dentro da aba; tipo de outra aba ou desconhecido vira a aba inteira', () => {
    expect(tiposDaAba('avisos', 'caiu')).toEqual(['caiu'])
    expect(tiposDaAba('pontos', 'bonus')).toEqual(['bonus'])
    expect(tiposDaAba('avisos', 'pontos')).toEqual(tiposDaAba('avisos'))
    expect(tiposDaAba('pontos', 'caiu')).toEqual(['pontos', 'bonus'])
    expect(tiposDaAba('avisos', 'xyz')).toEqual(tiposDaAba('avisos'))
  })
})
