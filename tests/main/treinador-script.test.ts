import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

const CODIGO = readFileSync(join(__dirname, '../../modulos/pokeidle-hub/treinador/treinador.js'), 'utf8')

type Ouvinte = (c: Record<string, { newValue?: unknown }>) => void
interface Opcoes {
  storage?: Record<string, unknown>
  /** Relógio controlado pelo teste (Date.now do script). */
  relogio?: { t: number }
  /** O que PIH.enviar devolve (false = socket fechado). */
  enviarOk?: boolean
  jogo?: unknown
  semPih?: boolean
}

/** Carrega o treinador.js num contexto isolado com __pokeidleHunt, chrome.storage e idleHub falsos. */
function carregar(opts: Opcoes = {}) {
  const storage: Record<string, unknown> = { ...(opts.storage ?? {}) }
  const ouvintes: Ouvinte[] = []
  const sets: Record<string, unknown>[] = []
  const enviados: Record<string, unknown>[] = []
  const relatos: { tipo: string; texto: string }[] = []
  const timeouts: { fn: () => void; ms: number }[] = []
  const handlers: Record<string, (m: unknown) => void> = {}
  const relogio = opts.relogio ?? { t: 1_000_000 }
  const chrome = {
    storage: {
      local: {
        get: (k: string | string[]) => {
          const chaves = Array.isArray(k) ? k : [k]
          return Promise.resolve(Object.fromEntries(chaves.filter((c) => c in storage).map((c) => [c, structuredClone(storage[c])])))
        },
        set: (o: Record<string, unknown>) => { sets.push(structuredClone(o)); Object.assign(storage, o); return Promise.resolve() }
      },
      onChanged: { addListener: (cb: Ouvinte) => { ouvintes.push(cb) } }
    }
  }
  const ctx: Record<string, unknown> = {
    chrome, console,
    setTimeout: (fn: () => void, ms: number) => { timeouts.push({ fn, ms }); return timeouts.length },
    clearTimeout: () => {},
    Date: { now: () => relogio.t },
    idleHub: { report: (r: { tipo: string; texto: string }) => { relatos.push(r) } },
    JSON, Math, Number, String, Object, Array, Map, Set, Promise
  }
  ctx.globalThis = ctx
  if (!opts.semPih) {
    ctx.__pokeidleHunt = {
      on: (ev: string, cb: (m: unknown) => void) => { handlers[ev] = cb },
      enviar: (m: Record<string, unknown>) => { enviados.push(m); return opts.enviarOk ?? true },
      carregarJogo: () => Promise.resolve(opts.jogo ?? null)
    }
  }
  vm.createContext(ctx)
  vm.runInContext(CODIGO, ctx)
  const tr = (ctx.__pokeidleHunt as any)?.treinador
  /** Muda o storage como o Hub faria (dispara o onChanged). */
  const mudar = (o: Record<string, unknown>) => {
    Object.assign(storage, o)
    const ch = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { newValue: v }]))
    for (const cb of ouvintes) cb(ch)
  }
  return { tr, interno: tr?._interno, storage, sets, enviados, relatos, timeouts, handlers, relogio, mudar }
}
const tick = () => new Promise((r) => setImmediate(r))

describe('treinador.js: carga', () => {
  it('sem o __pokeidleHunt não faz nada (e não quebra)', () => {
    expect(() => carregar({ semPih: true })).not.toThrow()
  })

  it('normaliza a config como o src/shared/treinador.ts', () => {
    const { interno } = carregar()
    expect(interno.normalizar(undefined)).toEqual({ nivelAlvo: 100, ordem: 'nivel', direcao: 'asc', notaMin: 0, shiny: 'todos', local: 'ambos' })
    expect(interno.normalizar({ nivelAlvo: 999, ordem: 'nota', direcao: 'desc', notaMin: 7.25, shiny: 'sem', local: 'equipe' }))
      .toEqual({ nivelAlvo: 200, ordem: 'nota', direcao: 'desc', notaMin: 7.3, shiny: 'sem', local: 'equipe' })
    expect(interno.normalizar({ nivelAlvo: 0, ordem: 'x', notaMin: -1, shiny: 'x', local: 'depot' }))
      .toEqual({ nivelAlvo: 100, ordem: 'nivel', direcao: 'asc', notaMin: 0, shiny: 'todos', local: 'ambos' })
  })

  it('lê a config e o liga/desliga do storage e acompanha ao vivo', async () => {
    const { interno, mudar } = carregar({ storage: { hub_treinador: { nivelAlvo: 50 }, hub_treinador_ativo: true } })
    expect(interno.pronto()).toBe(false)
    await tick()
    expect(interno.pronto()).toBe(true)
    expect(interno.cfg().nivelAlvo).toBe(50)
    expect(interno.ativo()).toBe(true)
    mudar({ hub_treinador: { nivelAlvo: 70, ordem: 'iv' }, hub_treinador_ativo: false })
    expect(interno.cfg()).toMatchObject({ nivelAlvo: 70, ordem: 'iv' })
    expect(interno.ativo()).toBe(false)
  })
})

// ---------- conta de mentira ----------
type Pk = Record<string, unknown>
const pk = (id: number, level: number, extra: Pk = {}): Pk => ({ id, level, slot: null, speciesId: 25, quality: 0, potencia: 1, ivs: {}, ...extra })
/** Conta com as casas dadas ([raridade, postos]), os pokémons e `xp` Exp. Share na mochila. Coleção ★ = `travados`. */
function conta(o: { casas?: [string, (number | null)[]][]; pokemons: Pk[]; travados?: number[]; xp?: number; activeId?: number }) {
  return {
    activeId: o.activeId ?? 999,
    pokemons: o.pokemons,
    items: { 70050: o.xp ?? 0 },
    automation: { pokemonTravado: o.travados ?? o.pokemons.map((p) => p.id) },
    casa: { lista: (o.casas ?? []).map(([raridade, postos], i) => ({ id: 100 + i, raridade, postos, emUso: true, anunciada: false })) }
  }
}
const CFG = (c: Pk = {}) => ({ nivelAlvo: 100, ordem: 'nivel', direcao: 'asc', notaMin: 0, shiny: 'todos', local: 'ambos', ...c })
const semNota = () => null

describe('treinador.js: candidatos', () => {
  const { interno } = carregar()
  const ids = (l: Pk[]) => l.map((p) => p.id)

  it('ordem por nível crescente e decrescente; empate pelo id', () => {
    const eu = conta({ pokemons: [pk(3, 20), pk(1, 50), pk(2, 20)] })
    expect(ids(interno.candidatos(eu, CFG(), semNota))).toEqual([2, 3, 1])
    expect(ids(interno.candidatos(eu, CFG({ direcao: 'desc' }), semNota))).toEqual([1, 2, 3])
  })

  it('ordem por qualidade, potência, IV total, recentes e nota', () => {
    const eu = conta({ pokemons: [
      pk(1, 5, { quality: 0.9, potencia: 1, ivs: { hp: 1, atk: 1 } }),
      pk(2, 5, { quality: 0.2, potencia: 3, ivs: { hp: 30, atk: 30 } }),
      pk(3, 5, { quality: 0.5, potencia: 2, ivs: { hp: 10, atk: 0 } })
    ] })
    expect(ids(interno.candidatos(eu, CFG({ ordem: 'qualidade', direcao: 'desc' }), semNota))).toEqual([1, 3, 2])
    expect(ids(interno.candidatos(eu, CFG({ ordem: 'potencia', direcao: 'desc' }), semNota))).toEqual([2, 3, 1])
    expect(ids(interno.candidatos(eu, CFG({ ordem: 'iv', direcao: 'desc' }), semNota))).toEqual([2, 3, 1])
    expect(ids(interno.candidatos(eu, CFG({ ordem: 'recentes', direcao: 'desc' }), semNota))).toEqual([3, 2, 1])
    const nota = (p: Pk) => ({ 1: 5, 2: 9, 3: 7 } as Record<number, number>)[p.id as number]
    expect(ids(interno.candidatos(eu, CFG({ ordem: 'nota', direcao: 'desc' }), nota))).toEqual([2, 3, 1])
  })

  it('filtros: nunca o Depot nem o pokémon de batalha; local, shiny e nota mínima', () => {
    const eu = conta({
      activeId: 5,
      travados: [2, 3, 4, 5],
      pokemons: [pk(1, 5), pk(2, 5, { slot: 0 }), pk(3, 5, { shiny: true }), pk(4, 5), pk(5, 5)]
    })
    expect(ids(interno.candidatos(eu, CFG(), semNota))).toEqual([2, 3, 4]) // 1 = Depot, 5 = em batalha
    expect(ids(interno.candidatos(eu, CFG({ local: 'equipe' }), semNota))).toEqual([2])
    expect(ids(interno.candidatos(eu, CFG({ local: 'colecao' }), semNota))).toEqual([3, 4])
    expect(ids(interno.candidatos(eu, CFG({ shiny: 'so' }), semNota))).toEqual([3])
    expect(ids(interno.candidatos(eu, CFG({ shiny: 'sem' }), semNota))).toEqual([2, 4])
    const nota = (p: Pk) => (p.id === 4 ? 8 : p.id === 2 ? 6 : null)
    expect(ids(interno.candidatos(eu, CFG({ notaMin: 7 }), nota))).toEqual([4]) // nota desconhecida não passa
  })

  it('Coleção ★ também como objeto { id: true }', () => {
    const eu = { ...conta({ pokemons: [pk(1, 5), pk(2, 5)] }), automation: { pokemonTravado: { 2: true } } }
    expect(ids(interno.candidatos(eu, CFG(), semNota))).toEqual([2])
  })
})

describe('treinador.js: postosDe', () => {
  const { interno } = carregar()

  it('só casas em uso, do maior % para o menor; a Lendária tem 2 postos', () => {
    const eu = conta({ pokemons: [], casas: [['comum', [null]], ['lendaria', [7, null]], ['rara', [8]]] })
    eu.casa.lista.push({ id: 200, raridade: 'mitica', postos: [null], emUso: true, anunciada: true }) // anunciada: fora
    eu.casa.lista.push({ id: 201, raridade: 'incomum', postos: [null], emUso: false, anunciada: false }) // guardada: fora
    const p = interno.postosDe(eu)
    expect(p.map((x: Pk) => [x.casaId, x.slot, x.pct, x.atual])).toEqual([[101, 0, 100, 7], [101, 1, 100, null], [102, 0, 75, 8], [100, 0, 25, null]])
    expect(p[0].nome).toBe('Lendária')
  })
})

describe('treinador.js: planejar', () => {
  const { interno } = carregar()
  const plano = (eu: unknown, c: Pk = {}) => interno.planejar(eu, CFG(c), semNota)
  const desejados = (pl: any) => pl.postos.map((p: Pk) => p.desejado)

  it('postos antes do Exp. Share, na ordem da fila; vagas de Exp. Share = mochila + equipados', () => {
    const eu = conta({ casas: [['rara', [null]], ['comum', [null]]], xp: 1,
      pokemons: [pk(1, 10), pk(2, 20), pk(3, 30), pk(4, 40, { heldItemId: 70050 })] })
    const pl = plano(eu)
    expect(desejados(pl)).toEqual([1, 2])
    expect(pl.xpShare).toEqual({ atuais: [4], desejados: [4, 3], total: 2, naBolsa: 1 })
    expect(pl.abaixo).toBe(4)
    expect(pl.candidatos).toBe(4)
  })

  it('não troca a cada nível: quem está abaixo de X fica na vaga', () => {
    // 1 posto ocupado pelo 2 (nível 15); o 1 (nível 10) vem antes na fila, mas o 2 ainda não chegou em X.
    const eu = conta({ casas: [['rara', [2]]], pokemons: [pk(1, 10), pk(2, 15)] })
    expect(desejados(plano(eu))).toEqual([2])
  })

  it('captura nova abaixo de X toma a vaga de quem já passou de X', () => {
    const eu = conta({ casas: [['rara', [2]]], pokemons: [pk(2, 100), pk(9, 5)] })
    expect(desejados(plano(eu))).toEqual([9])
  })

  it('sem ninguém abaixo de X: fica quem já ocupa; as vagas livres vão para o topo da ordem', () => {
    const eu = conta({ casas: [['rara', [2]], ['comum', [null]]], pokemons: [pk(1, 120), pk(2, 100), pk(3, 150)] })
    const pl = plano(eu, { direcao: 'desc' })
    expect(desejados(pl)).toEqual([2, 3])
    expect(pl.abaixo).toBe(0)
  })

  it('quem saiu dos filtros perde a vaga', () => {
    const eu = conta({ casas: [['rara', [2]]], pokemons: [pk(1, 10), pk(2, 15, { shiny: true })] })
    expect(desejados(plano(eu, { shiny: 'sem' }))).toEqual([1])
  })

  it('menos candidatos que vagas: o resto fica vazio', () => {
    const eu = conta({ casas: [['rara', [5]], ['comum', [null]]], pokemons: [pk(1, 10)] })
    expect(desejados(plano(eu))).toEqual([1, null])
  })

  it('posto livre: sobe quem está no Exp. Share se vier antes na fila', () => {
    const eu = conta({ casas: [['rara', [null]]], pokemons: [pk(1, 10, { heldItemId: 70050 }), pk(2, 20)] })
    const pl = plano(eu)
    expect(desejados(pl)).toEqual([1])
    expect(pl.xpShare.desejados).toEqual([2])
  })

  it('Exp. Share de quem não passa nos filtros (ex.: o de batalha) vai para outro', () => {
    const eu = conta({ activeId: 1, pokemons: [pk(1, 10, { heldItemId: 70050 }), pk(2, 20)] })
    expect(plano(eu).xpShare).toEqual({ atuais: [1], desejados: [2], total: 1, naBolsa: 0 })
  })
})

describe('treinador.js: passos', () => {
  const { interno } = carregar()
  const lista = (eu: any, c: Pk = {}) => interno.passos(eu, interno.planejar(eu, CFG(c), semNota))
  const msgs = (l: any[]) => l.map((p) => p.msg)

  it('põe o desejado no posto e depois equipa o Exp. Share', () => {
    const eu = conta({ casas: [['rara', [null]]], xp: 1, pokemons: [pk(1, 10, { apelido: 'Pika' }), pk(2, 20)] })
    const l = lista(eu)
    expect(msgs(l)).toEqual([
      { t: 'xpshare.escolher', casaId: 100, slot: 0, pokemonId: 1 },
      { t: 'xpshareheld.equipar', pokemonId: 2 }
    ])
    expect(l[0].xp).toBe(false)
    expect(l[1].xp).toBe(true)
    expect(l[0].texto).toBe('Pika entrou no posto da Casa #100 (Rara, 75%)')
    // confere: o estado mostra o posto com o desejado
    expect(l[0].confere(eu)).toBe(false)
    eu.casa.lista[0].postos = [1]
    expect(l[0].confere(eu)).toBe(true)
  })

  it('menos candidatos que vagas: esvazia o posto', () => {
    const eu = conta({ casas: [['rara', [7]]], pokemons: [pk(7, 10)], activeId: 7 })
    expect(msgs(lista(eu))).toEqual([{ t: 'xpshare.escolher', casaId: 100, slot: 0, pokemonId: null }])
  })

  it('quem sobe do Exp. Share para o posto: remove o item antes', () => {
    const eu = conta({ casas: [['rara', [null]]], pokemons: [pk(1, 10, { heldItemId: 70050 }), pk(2, 20)] })
    const l = lista(eu)
    // remover do 1 (para o posto); equipar no 2 só depois que o item voltar para a mochila (próximo estado)
    expect(msgs(l)).toEqual([{ t: 'xpshareheld.remover', pokemonId: 1 }])
    expect(l[0].xp).toBe(true)
  })

  it('remove o Exp. Share de quem não deve segurar e equipa só com item na mochila', () => {
    const eu = conta({ activeId: 1, xp: 0, pokemons: [pk(1, 10, { heldItemId: 70050 }), pk(2, 20)] })
    expect(msgs(lista(eu))).toEqual([{ t: 'xpshareheld.remover', pokemonId: 1 }])
  })

  it('tudo no lugar = nenhum passo', () => {
    const eu = conta({ casas: [['rara', [1]]], pokemons: [pk(1, 10), pk(2, 20, { heldItemId: 70050 })] })
    expect(lista(eu)).toEqual([])
  })

  it('nomeDe: apelido, nome, espécie do catálogo ou #id', () => {
    const eu = conta({ pokemons: [pk(1, 1, { apelido: 'Zé' }), pk(2, 1, { nome: 'Eevee' }), pk(3, 1)] })
    expect(interno.nomeDe(eu, 1)).toBe('Zé')
    expect(interno.nomeDe(eu, 2)).toBe('Eevee')
    expect(interno.nomeDe(eu, 3)).toBe('#3')
    expect(interno.nomeDe(eu, 4)).toBe('#4')
  })

  it('não equipa Exp. Share em quem ainda está num posto (o jogo recusa); volta no ciclo seguinte', () => {
    const eu = conta({ casas: [['rara', [1]]], xp: 1, pokemons: [pk(1, 10), pk(2, 20)] })
    const plano = {
      postos: [{ casaId: 100, raridade: 'rara', nome: 'Rara', slot: 0, pct: 75, atual: 1, desejado: 2 }],
      xpShare: { atuais: [], desejados: [1], total: 1, naBolsa: 1 },
      abaixo: 2,
      candidatos: 2
    }
    expect(msgs(interno.passos(eu, plano))).toEqual([{ t: 'xpshare.escolher', casaId: 100, slot: 0, pokemonId: 2 }])
  })

  it('o desejado está noutro posto: esvazia aquele outro posto primeiro', () => {
    const eu = conta({ casas: [['rara', [1]], ['rara', [2]]], pokemons: [pk(1, 10), pk(2, 20)] })
    const plano = {
      postos: [
        { casaId: 100, raridade: 'rara', nome: 'Rara', slot: 0, pct: 75, atual: 1, desejado: 2 },
        { casaId: 101, raridade: 'rara', nome: 'Rara', slot: 0, pct: 75, atual: 2, desejado: 1 }
      ],
      xpShare: { atuais: [], desejados: [], total: 0, naBolsa: 0 },
      abaixo: 2,
      candidatos: 2
    }
    const l = interno.passos(eu, plano)
    expect(l[0].msg).toEqual({ t: 'xpshare.escolher', casaId: 101, slot: 0, pokemonId: null })
    expect(l[0].texto).toBe('#2 saiu do posto da Casa #101 (Rara, 75%)')
  })

  it('texto e confere do equipar e do remover', () => {
    const eu = conta({ activeId: 1, xp: 1, pokemons: [pk(1, 10, { heldItemId: 70050 }), pk(2, 20)] })
    const remover = interno.passos(eu, interno.planejar(eu, CFG(), semNota)).find((p: any) => p.msg.t === 'xpshareheld.remover')
    expect(remover.texto).toBe('Exp. Share tirado de #1')
    expect(remover.confere(eu)).toBe(false)
    eu.pokemons[0].heldItemId = undefined
    expect(remover.confere(eu)).toBe(true)

    const eu2 = conta({ xp: 1, pokemons: [pk(2, 20)] })
    const equipar = interno.passos(eu2, { postos: [], xpShare: { atuais: [], desejados: [2], total: 1, naBolsa: 1 }, abaixo: 0, candidatos: 1 })[0]
    expect(equipar.msg).toEqual({ t: 'xpshareheld.equipar', pokemonId: 2 })
    expect(equipar.texto).toBe('Exp. Share em #2')
    expect(equipar.confere(eu2)).toBe(false)
    eu2.pokemons[0].heldItemId = 70050
    expect(equipar.confere(eu2)).toBe(true)
  })
})

describe('treinador.js: proximoPasso', () => {
  const { interno } = carregar()
  const P = (chave: string, xp: boolean) => ({ chave, xp, msg: {}, confere: () => false, texto: chave })
  const rel = (o: Pk = {}) => ({ agora: 100_000, ultimoXp: 0, bloqueado: () => false, ...o })

  it('o primeiro da lista', () => {
    expect(interno.proximoPasso([P('a', false), P('b', true)], rel()).chave).toBe('a')
  })

  it('Exp. Share espera 61 s do último envio; enquanto isso os postos seguem', () => {
    const l = [P('xp', true), P('posto', false)]
    expect(interno.proximoPasso(l, rel({ ultimoXp: 100_000 - 60_000 })).chave).toBe('posto')
    expect(interno.proximoPasso(l, rel({ ultimoXp: 100_000 - 61_000 })).chave).toBe('xp')
    expect(interno.proximoPasso([P('xp', true)], rel({ ultimoXp: 100_000 - 1000 }))).toBeNull()
  })

  it('pula os passos bloqueados (espera depois de falhar)', () => {
    expect(interno.proximoPasso([P('a', false), P('b', false)], rel({ bloqueado: (c: string) => c === 'a' })).chave).toBe('b')
  })
})
