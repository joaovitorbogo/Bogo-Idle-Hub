import { describe, it, expect } from 'vitest'
import { criarT } from '../../src/renderer/lib/i18n'

describe('i18n', () => {
  it('troca variáveis', () => {
    const t = criarT('pt-BR'); expect(t('perfil.quedas', { n: 3 })).toBe('3 quedas hoje')
  })
  it('en cai para pt-BR quando falta chave', () => {
    const t = criarT('en'); expect(t('so.pt')).toBe('Só em português')
  })
  it('chave desconhecida volta a chave', () => { expect(criarT('en')('nao.existe')).toBe('nao.existe') })
})
