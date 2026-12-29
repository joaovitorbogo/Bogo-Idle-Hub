import { describe, it, expect } from 'vitest'
import { criarT } from '../../src/renderer/lib/i18n'
import { FRAGMENTOS_OUTLAND } from '../../src/shared/auto-hunt'
import { AVISOS_ITEM_RI, FEITOS_RI, FURIAS_RI, GRADES_RI, HUNTS_RI, PARTES_RI, RAMOS_RI, SOBRAS_RI } from '../../src/shared/rubinidle'

describe('i18n', () => {
  it('troca variáveis', () => {
    const t = criarT('pt-BR'); expect(t('perfil.quedas', { n: 3 })).toBe('3 quedas hoje')
  })
  it('en cai para pt-BR quando falta chave', () => {
    const t = criarT('en'); expect(t('so.pt')).toBe('Só em português')
  })
  it('chave desconhecida volta a chave', () => { expect(criarT('en')('nao.existe')).toBe('nao.existe') })
})

describe('textos montados em tempo de execução', () => {
  it('Auto Hunt: cada fragmento do limite da Outland tem nome', () => {
    for (const idioma of ['pt-BR', 'en'] as const) {
      const t = criarT(idioma)
      expect(FRAGMENTOS_OUTLAND.map((id) => `auto.frag_${id}`).filter((k) => t(k) === k)).toEqual([])
    }
  })
  it('Rubinidle: cada parte, raridade, escolha, ramo e contador do editor tem texto', () => {
    const chaves = [
      ...[...PARTES_RI, 'evoluir', ...HUNTS_RI.map((h) => `hunt_${h}`)].flatMap((k) => [`ri.${k}`, `ri.${k}_dica`]),
      ...GRADES_RI.map((g) => `ri.grade_${g}`), ...SOBRAS_RI.map((s) => `ri.sobra_${s}`),
      ...AVISOS_ITEM_RI.map((a) => `ri.aviso_${a}`), ...FURIAS_RI.map((f) => `ri.furia_${f}`), ...FEITOS_RI.map((f) => `ri.feito_${f}`),
      ...['auto', ...Object.values(RAMOS_RI).flat()].map((r) => `ri.ramo_${r}`)
    ]
    const pt = criarT('pt-BR'), en = criarT('en')
    expect(chaves.filter((k) => pt(k) === k)).toEqual([])
    // Sem a tradução, o inglês cai para o português: as dicas são frases, então iguais = faltou traduzir.
    expect(chaves.filter((k) => k.endsWith('_dica') && en(k) === pt(k))).toEqual([])
  })
})
