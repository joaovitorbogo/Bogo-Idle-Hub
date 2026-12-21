// tests/shared/buffs.test.ts
import { describe, it, expect } from 'vitest'
import { buffDoTitulo, buffsDaConta, parceirosMaisRecentes, parceirosNovos, plataformaDaConta, restanteMs, sanearPlataformas, sincronizarParceiros, textoDuracao, VALIDADE_BUFF_MS } from '../../src/shared/buffs'

const H = 3_600_000
const AGORA = 1_800_000_000_000

describe('sanearPlataformas', () => {
  it('lê o evento de XP ativo (pct e fim) junto das plataformas', () => {
    const r = sanearPlataformas({ twitch: { bonus: {} }, evento: { xpTreinadorPct: 100, xpPokemonPct: 100, terminaEm: AGORA + H } }, AGORA)!
    expect(r.evento).toEqual({ pct: 100, terminaEm: AGORA + H })
    expect(sanearPlataformas({ twitch: { bonus: {} }, evento: { xpPokemonPct: 50, terminaEm: AGORA - 1 } }, AGORA)!.evento).toBeUndefined()
  })
  it('lê buffs, minutos, vínculo e parceiros de eu.twitch / eu.kick', () => {
    const r = sanearPlataformas({
      twitch: {
        bonus: { xp: AGORA + 2 * H, captura: 0, shiny: 'x', outro: 5 }, minutos: 60, vinculado: true,
        oficiais: [{ login: 'Canal_A', nome: 'Canal A', aoVivo: true, espectadores: 120, ativo: true }, { login: 'mal formado!' }, 'lixo']
      },
      kick: { bonus: {}, oficiais: [{ slug: 'canal-b', nome: 'B', aoVivo: false, espectadores: -3, ativo: false }] }
    }, AGORA)
    expect(r).toEqual({
      lidoEm: AGORA,
      twitch: { fim: { xp: AGORA + 2 * H }, minutos: 60, vinculado: true,
        parceiros: [{ canal: 'canal_a', nome: 'Canal A', aoVivo: true, espectadores: 120, ativo: true }] },
      kick: { fim: {}, minutos: 60, // sem "vinculado": desconhecido (não bloqueia)
        parceiros: [{ canal: 'canal-b', nome: 'B', aoVivo: false, espectadores: 0, ativo: false }] }
    })
  })
  it('recusa lixo e limita o tamanho das listas', () => {
    expect(sanearPlataformas(null, AGORA)).toBeUndefined()
    expect(sanearPlataformas({ twitch: 3 }, AGORA)).toBeUndefined()
    const muitos = Array.from({ length: 500 }, (_, i) => ({ login: `c${i}`, nome: 'x'.repeat(500), ativo: true }))
    const r = sanearPlataformas({ twitch: { oficiais: muitos, minutos: 99999 } }, AGORA)!
    expect(r.twitch!.parceiros).toHaveLength(100)
    expect(r.twitch!.parceiros[0].nome).toHaveLength(60)
    expect(r.twitch!.minutos).toBe(60) // fora da faixa: o padrão do jogo
  })
})

describe('restanteMs', () => {
  const b = { fim: { xp: AGORA + 2 * H }, minutos: 60, lidoEm: AGORA }
  it('tempo que falta do buff; buff vencido ou ausente = 0', () => {
    expect(restanteMs(b, 'xp', AGORA + 600_000, [])).toBe(2 * H - 600_000)
    expect(restanteMs(b, 'captura', AGORA, [])).toBe(0)
    expect(restanteMs({ ...b, fim: { xp: AGORA - 10 } }, 'xp', AGORA, [])).toBe(0)
  })
  it('sem leitura (jogo fechado) ou leitura velha = desconhecido', () => {
    expect(restanteMs(undefined, 'xp', AGORA, [])).toBeUndefined()
    expect(restanteMs(b, 'xp', AGORA + VALIDADE_BUFF_MS + 1, [])).toBeUndefined()
  })
  it('trocas feitas depois da leitura somam "minutos" cada (o jogo ainda não refletiu)', () => {
    expect(restanteMs(b, 'xp', AGORA + 1000, [AGORA - 5, AGORA + 500, AGORA + 900])).toBe(2 * H - 1000 + 2 * H)
    // buff vencido: o crédito conta a partir de agora
    expect(restanteMs({ ...b, fim: {} }, 'shiny', AGORA + 1000, [AGORA + 500])).toBe(H)
  })
})

describe('buffsDaConta', () => {
  it('fica com a leitura mais recente das contas de jogo vinculadas (vínculo desconhecido também vale)', () => {
    const lido = (lidoEm: number, xp: number, vinculado = true) => ({ lidoEm, twitch: { fim: { xp }, minutos: 30, vinculado, parceiros: [] } })
    expect(buffsDaConta([lido(10, 1), lido(20, 2), lido(30, 3, false)], 'twitch')).toEqual({ fim: { xp: 2 }, minutos: 30, lidoEm: 20 })
    expect(buffsDaConta([lido(10, 1, false)], 'twitch')).toBeUndefined()
    expect(buffsDaConta([{ lidoEm: 5, twitch: { fim: {}, minutos: 60, parceiros: [] } }], 'twitch')).toEqual({ fim: {}, minutos: 60, lidoEm: 5 })
    expect(buffsDaConta([lido(10, 1)], 'kick')).toBeUndefined()
    expect(buffsDaConta([], 'twitch')).toBeUndefined()
  })
})

describe('plataformaDaConta e textoDuracao', () => {
  it('devolve os dados inteiros (parceiros inclusive) da leitura escolhida', () => {
    const tw = { fim: {}, minutos: 60, parceiros: [{ canal: 'a', nome: 'A', aoVivo: true, espectadores: 3, ativo: true }] }
    expect(plataformaDaConta([{ lidoEm: 7, twitch: tw }], 'twitch')).toEqual({ dados: tw, lidoEm: 7 })
  })
  it('formata o tempo que falta', () => {
    expect(textoDuracao(0)).toBe('—')
    expect(textoDuracao(59_999)).toBe('—')
    expect(textoDuracao(40 * 60_000)).toBe('40 min')
    expect(textoDuracao(125 * 60_000)).toBe('2 h 05 min')
  })
})

describe('buffDoTitulo', () => {
  it('sugere o buff pelo nome da recompensa', () => {
    expect(buffDoTitulo('PokeIdle +50% XP (1h)')).toBe('xp')
    expect(buffDoTitulo('Bônus de EXP')).toBe('xp')
    expect(buffDoTitulo('PokeIdle Capture Boost')).toBe('captura')
    expect(buffDoTitulo('Chance de captura')).toBe('captura')
    expect(buffDoTitulo('Shiny Boost 2h')).toBe('shiny')
    expect(buffDoTitulo('Catch Boost')).toBe('captura')
    expect(buffDoTitulo('Pokémon brilhante 2x')).toBe('shiny')
    expect(buffDoTitulo('Experiência em dobro')).toBe('xp')
    expect(buffDoTitulo('Hidratar o streamer')).toBeUndefined()
  })
})

describe('parceirosNovos', () => {
  it('parceiros com recompensas ativas que ainda não estão na lista de canais', () => {
    const ps = [
      { canal: 'a', nome: 'A', aoVivo: true, espectadores: 1, ativo: true },
      { canal: 'b', nome: 'B', aoVivo: false, espectadores: 0, ativo: true },
      { canal: 'c', nome: 'C', aoVivo: true, espectadores: 9, ativo: false }
    ]
    expect(parceirosNovos(ps, [{ slug: 'A', ativo: true }]).map((p) => p.canal)).toEqual(['b'])
  })
})

describe('sincronizarParceiros', () => {
  const p = (canal: string, ativo = true) => ({ canal, nome: canal.toUpperCase(), aoVivo: false, espectadores: 0, ativo })
  it('acrescenta no fim os parceiros ativos que faltam, marcados como parceiro', () => {
    const l = [{ slug: 'meu', ativo: true }]
    expect(sincronizarParceiros(l, [p('a'), p('b', false)])).toEqual([{ slug: 'meu', ativo: true }, { slug: 'a', ativo: true, parceiro: true }])
  })
  it('marca o canal que já estava e é parceiro, mantendo a posição e o ligado/desligado', () => {
    const l = [{ slug: 'a', ativo: false }, { slug: 'meu', ativo: true }]
    expect(sincronizarParceiros(l, [p('a')])).toEqual([{ slug: 'a', ativo: false, parceiro: true }, { slug: 'meu', ativo: true }])
  })
  it('tira os que vieram dos parceiros e saíram da lista (ou desligaram as recompensas); os da pessoa ficam', () => {
    const l = [{ slug: 'x', ativo: true, parceiro: true }, { slug: 'meu', ativo: true }, { slug: 'y', ativo: true, parceiro: true }, { slug: 'a', ativo: true, parceiro: true }]
    expect(sincronizarParceiros(l, [p('a'), p('y', false)])).toEqual([{ slug: 'meu', ativo: true }, { slug: 'a', ativo: true, parceiro: true }])
  })
  it('sem leitura de parceiros não mexe; nada mudou → a mesma lista (não regrava)', () => {
    const l = [{ slug: 'x', ativo: true, parceiro: true }]
    expect(sincronizarParceiros(l, [])).toBe(l)
    const ok = [{ slug: 'a', ativo: true, parceiro: true }]
    expect(sincronizarParceiros(ok, [p('a'), p('b', false)])).toBe(ok)
  })
  it('compara sem diferenciar maiúsculas', () => {
    expect(sincronizarParceiros([{ slug: 'A', ativo: true }], [p('a')])).toEqual([{ slug: 'A', ativo: true, parceiro: true }])
  })
})

describe('parceirosMaisRecentes', () => {
  it('a lista não vazia da leitura mais recente da plataforma (a lista é a mesma para todo jogador)', () => {
    const lido = (lidoEm: number, canais: string[]) => ({ lidoEm, kick: { fim: {}, minutos: 60, parceiros: canais.map((canal) => ({ canal, nome: canal, aoVivo: false, espectadores: 0, ativo: true })) } })
    expect(parceirosMaisRecentes([lido(10, ['a']), lido(30, []), lido(20, ['b'])], 'kick').map((x) => x.canal)).toEqual(['b'])
    expect(parceirosMaisRecentes([lido(10, ['a'])], 'twitch')).toEqual([])
  })
})
