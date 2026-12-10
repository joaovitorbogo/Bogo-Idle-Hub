// tests/shared/atividade.test.ts
import { describe, it, expect } from 'vitest'
import { contarNovidades, tiposDaAba, TIPOS_EVENTO, TIPOS_NOVIDADE, TIPOS_PONTOS, textoAtividade } from '../../src/shared/atividade'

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

describe('textoAtividade', () => {
  const ts = (h: number, m: number, s: number) => new Date(2026, 11, 10, h, m, s).getTime()
  const nomes = { perfil: (id?: string) => (id === 'p1' ? 'Principal' : undefined), conta: (id?: string) => (id === 'c1' ? 'Twitch conta1' : undefined) }
  const rotulo = (t: string) => ({ troca_falhou: 'Troca falhou', troca_pulada: 'Troca pulada' } as Record<string, string>)[t] ?? t

  it('ordem cronológica, quem/canal na linha e o detalhe recuado', () => {
    const eventos = [ // recentes() devolve do mais novo para o mais velho
      { ts: ts(8, 46, 2), tipo: 'troca_falhou' as const, texto: 'XP: PROPERTIES_MISMATCH', contaId: 'c1', canal: 'canal1', detalhe: 'Canal: canal1\nResposta bruta:\nHTTP 200' },
      { ts: ts(8, 45, 52), tipo: 'troca_pulada' as const, texto: 'XP: saldo insuficiente', perfilId: 'p1' }
    ]
    const txt = textoAtividade(eventos, { ...nomes, rotulo, geradoEm: ts(9, 0, 0), versao: '0.3.8' })
    expect(txt).toBe([
      'Bogo-Idle-Hub 0.3.8 · atividade exportada em 10/12/2026 09:00:00',
      '2 eventos',
      '',
      '[10/12/2026 08:45:52] Troca pulada · Principal',
      '  XP: saldo insuficiente',
      '',
      '[10/12/2026 08:46:02] Troca falhou · Twitch conta1 · canal canal1',
      '  XP: PROPERTIES_MISMATCH',
      '    Canal: canal1',
      '    Resposta bruta:',
      '    HTTP 200',
      ''
    ].join('\n'))
  })
  it('sem eventos', () => {
    expect(textoAtividade([], { ...nomes, rotulo, geradoEm: ts(9, 0, 0), versao: '1' })).toContain('0 eventos')
  })
})
