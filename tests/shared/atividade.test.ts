// tests/shared/atividade.test.ts
import { describe, it, expect } from 'vitest'
import { contarNovidades, TIPOS_NOVIDADE } from '../../src/shared/atividade'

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
