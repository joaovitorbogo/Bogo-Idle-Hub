import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { criarT, type Idioma } from '../../src/renderer/lib/i18n'
import { textoDaFrase } from '../../src/renderer/lib/para-o-jogo'
import { GRUPOS_PARA_O_JOGO, MOTIVOS_PARA_O_JOGO, SITUACOES_PARA_O_JOGO, type Frase } from '../../src/shared/para-o-jogo'

const texto = (f: Frase, i: Idioma = 'pt-BR') => textoDaFrase(f, criarT(i), i)
const ler = (arq: string) => readFileSync(new URL(`../../${arq}`, import.meta.url), 'utf8')

describe('textoDaFrase', () => {
  it('números com separador do idioma, listas por vírgula e nomes que também se traduzem', () => {
    const busca = (nota: number): Frase => ({ chave: 'pj.f.busca', dados: { n: 2, nome: { chave: 'pj.n.nota', dados: { nota } }, preco: { chave: 'pj.n.coins_ou_gemas', dados: { gold: 1500000, gemas: 30 } } } })
    expect(texto(busca(7.25))).toBe('compra 2× pokémon com nota 7,25 ou mais por até 1.500.000 Coins ou 30 gemas')
    expect(texto(busca(7.25), 'en')).toBe('buys 2× pokémon rated 7.25 or higher for up to 1,500,000 Coins or 30 gems')
    expect(texto({ chave: 'pj.a.radar_cheio', dados: { nomes: ['Eevee', { chave: 'pj.n.shiny' }] } })).toContain('Eevee, qualquer Shiny')
  })
  it('sem dados, é o texto puro; nome com chaves não vira variável', () => {
    expect(texto({ chave: 'pj.n.p5' })).toBe('qualquer P5')
    expect(texto({ chave: 'pj.f.busca_feita', dados: { nome: '{n}' } })).toContain('{n}')
  })
})

describe('textos da tela "Passar para o jogo"', () => {
  // As chaves escritas por extenso na conversão e na tela, mais as que elas montam.
  const porExtenso = (arq: string) => [...ler(arq).matchAll(/'(pj\.[\w.]+)'/g)].map((m) => m[1])
  const daConversao = porExtenso('src/shared/para-o-jogo.ts')
  const daTela = ['ParaOJogo', 'TopoJogo', 'Inicio', 'EditorPerfil'].flatMap((c) => porExtenso(`src/renderer/components/${c}.svelte`))
  const montadas = [
    'pj.f.fila_expShare', 'pj.f.fila_casa', ...GRUPOS_PARA_O_JOGO.flatMap((g) => [`pj.g.${g}`, `pj.g.${g}_dica`]),
    ...SITUACOES_PARA_O_JOGO.filter((s) => s !== 'ok').map((s) => `pj.s.${s}`), ...MOTIVOS_PARA_O_JOGO.map((m) => `pj.m.${m}`),
    ...['vazia', 'semVip', 'igual', 'vai'].map((s) => `pj.p.${s}`)
  ]
  const usadas = [...new Set([...daConversao, ...daTela, ...montadas])]
  const pt = criarT('pt-BR'), en = criarT('en')

  it('toda chave usada tem texto, e em inglês não cai no português', () => {
    expect(daConversao.length).toBeGreaterThan(20)
    expect(daTela.length).toBeGreaterThan(10)
    expect(usadas.filter((k) => pt(k) === k)).toEqual([])
    // Iguais nas duas línguas de propósito: nomes do jogo.
    expect(usadas.filter((k) => en(k) === pt(k)).sort()).toEqual(['pj.n.coins', 'pj.vip'])
  })
  it('nenhuma chave da tela sobrou sem uso, e as duas línguas usam as mesmas variáveis', () => {
    const noDicionario = [...new Set([...ler('src/renderer/lib/i18n.ts').matchAll(/'(pj\.[\w.]+)':/g)].map((m) => m[1]))]
    expect(noDicionario.filter((k) => !usadas.includes(k))).toEqual([])
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join()
    expect(usadas.filter((k) => vars(pt(k)) !== vars(en(k)))).toEqual([])
  })
})
