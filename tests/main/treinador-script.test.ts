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
    const PADRAO = {
      nivelAlvo: 100, nivelAlvo2: 0, nivelAlvo3: 0, ordem: 'nivel', direcao: 'asc', notaMin: 0, shiny: 'todos', local: 'ambos',
      postosXp: true, equipe: false, equipeVagas: 2, equipeOrigem: 'ambos', equipeIntervaloMin: 15
    }
    expect(interno.normalizar(undefined)).toEqual(PADRAO)
    expect(interno.normalizar({
      nivelAlvo: 9999, nivelAlvo2: 199.6, nivelAlvo3: 5000, ordem: 'nota', direcao: 'desc', notaMin: 7.25, shiny: 'sem', local: 'equipe',
      postosXp: false, equipe: true, equipeVagas: 9, equipeOrigem: 'depot', equipeIntervaloMin: 1
    })).toEqual({
      nivelAlvo: 1000, nivelAlvo2: 200, nivelAlvo3: 1000, ordem: 'nota', direcao: 'desc', notaMin: 7.3, shiny: 'sem', local: 'equipe',
      postosXp: false, equipe: true, equipeVagas: 4, equipeOrigem: 'depot', equipeIntervaloMin: 5
    })
    expect(interno.normalizar({
      nivelAlvo: 0, nivelAlvo2: -3, nivelAlvo3: 'x', ordem: 'x', notaMin: -1, shiny: 'x', local: 'depot',
      postosXp: 'nao', equipe: 'sim', equipeVagas: 0, equipeOrigem: 'equipe', equipeIntervaloMin: 'x'
    })).toEqual(PADRAO)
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
const CFG = (c: Pk = {}) => ({
  nivelAlvo: 100, nivelAlvo2: 0, nivelAlvo3: 0, ordem: 'nivel', direcao: 'asc', notaMin: 0, shiny: 'todos', local: 'ambos',
  postosXp: true, equipe: false, equipeVagas: 2, equipeOrigem: 'ambos', equipeIntervaloMin: 15, ...c
})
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

  it('vaga sem candidato fica com quem já está nela (posto e Exp. Share)', () => {
    const eu = conta({ casas: [['rara', [7]], ['comum', [null]]], activeId: 7,
      pokemons: [pk(7, 10), pk(8, 10, { shiny: true, heldItemId: 70050 }), pk(9, 10)] })
    const pl = plano(eu, { shiny: 'sem' }) // candidatos: só o 9
    expect(desejados(pl)).toEqual([9, null]) // o 9 toma o posto maior; o comum continua vazio
    expect(pl.xpShare.desejados).toEqual([8]) // ninguém da fila sobrou: o 8 continua com o item
    const sem9 = plano(conta({ casas: [['rara', [7]]], activeId: 7, pokemons: [pk(7, 10)] }))
    expect(desejados(sem9)).toEqual([7]) // nenhum candidato: o 7 fica no posto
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

  it('menos candidatos que vagas: o posto e o Exp. Share ficam com quem está (nenhum passo)', () => {
    // 7 está no posto e 8 segura o Exp. Share, mas nenhum dos dois passa nos filtros (7 é o de batalha, 8 é shiny);
    // sem outro candidato, esvaziar não daria XP a ninguém.
    const eu = conta({ casas: [['rara', [7]]], activeId: 7, pokemons: [pk(7, 10), pk(8, 10, { shiny: true, heldItemId: 70050 })] })
    expect(msgs(lista(eu, { shiny: 'sem' }))).toEqual([])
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

describe('treinador.js: rotação da equipe (fila)', () => {
  const { interno } = carregar()
  const EQ = (c: Pk = {}) => CFG({ equipe: true, equipeVagas: 2, ...c })
  const desejadosEq = (pl: any) => pl.equipe.vagas.map((v: Pk) => v.desejado)

  it('rotação desligada: sem vagas de equipe e postos/Exp. Share como hoje', () => {
    const eu = conta({ casas: [['rara', [null]]], xp: 1, pokemons: [pk(1, 10, { slot: 4 }), pk(2, 20)] })
    const pl = interno.planejar(eu, CFG(), semNota)
    expect(pl.equipe).toEqual({ vagas: [], trocas: 0, abaixo: 0 })
    expect(pl.postos.map((p: Pk) => p.desejado)).toEqual([1])
    expect(pl.xpShare.desejados).toEqual([2])
  })

  it('as últimas N vagas: quem chegou em X sai e o próximo da fila entra; as primeiras não mudam', () => {
    // 1 luta (vaga 0), 2 é forte (vaga 2), 3 treina na vaga 3 e já está em X, 4 treina na vaga 4 (nível 50).
    const eu = conta({ activeId: 1, travados: [], pokemons: [
      pk(1, 300, { slot: 0 }), pk(2, 250, { slot: 2 }), pk(3, 100, { slot: 3 }), pk(4, 50, { slot: 4 }), pk(5, 5), pk(6, 7)] })
    const pl = interno.planejar(eu, EQ(), semNota)
    expect(pl.equipe.vagas).toEqual([
      { slot: 3, atual: 3, desejado: 5, congelada: false },
      { slot: 4, atual: 4, desejado: 4, congelada: false }])
    expect(pl.equipe.trocas).toBe(1)
    expect(pl.equipe.abaixo).toBe(2)
  })

  it('a vaga de quem luta fica congelada (o Modo Pokédex trocou o pokémon de batalha)', () => {
    const eu = conta({ activeId: 4, travados: [], pokemons: [
      pk(1, 300, { slot: 0 }), pk(3, 100, { slot: 3 }), pk(4, 100, { slot: 4 }), pk(5, 5), pk(6, 7)] })
    const pl = interno.planejar(eu, EQ(), semNota)
    expect(pl.equipe.vagas).toEqual([
      { slot: 3, atual: 3, desejado: 5, congelada: false },
      { slot: 4, atual: 4, desejado: 4, congelada: true }])
    expect(pl.equipe.trocas).toBe(1)
  })

  it('origem: só Depot, só Coleção ★ ou os dois; membro em treino conta pela origem para onde voltaria', () => {
    // 3 e 5 são da Coleção ★; 4 e 6 do Depot. 3 e 4 treinam e já estão em X.
    const base = () => conta({ activeId: 1, travados: [3, 5], pokemons: [
      pk(1, 300, { slot: 0 }), pk(3, 100, { slot: 3 }), pk(4, 100, { slot: 4 }), pk(5, 5), pk(6, 7)] })
    const d = (origem: string) => desejadosEq(interno.planejar(base(), EQ({ equipeOrigem: origem }), semNota))
    expect(d('ambos')).toEqual([5, 6])
    expect(d('colecao')).toEqual([3, 5])
    expect(d('depot')).toEqual([6, 4])
  })

  it('membro em treino não vai para o posto, mesmo sendo o primeiro da fila', () => {
    const eu = conta({ activeId: 1, casas: [['rara', [null]]], travados: [3, 5, 6], pokemons: [
      pk(1, 300, { slot: 0 }), pk(3, 1, { slot: 4 }), pk(5, 5), pk(6, 50)] })
    const pl = interno.planejar(eu, EQ({ equipeVagas: 1 }), semNota)
    expect(pl.postos.map((p: Pk) => p.desejado)).toEqual([5])
    expect(desejadosEq(pl)).toEqual([3])
  })

  it('quem está num posto não entra na equipe (com Postos e Exp. Share desligado, o Hub não mexe no posto)', () => {
    const eu = conta({ activeId: 1, casas: [['rara', [5]]], travados: [5, 6], pokemons: [
      pk(1, 300, { slot: 0 }), pk(5, 5), pk(6, 50)] })
    const pl = interno.planejar(eu, EQ({ equipeVagas: 1, postosXp: false }), semNota)
    expect(pl.postos.map((p: Pk) => p.desejado)).toEqual([5])
    expect(pl.equipe.vagas).toEqual([{ slot: 4, atual: null, desejado: 6, congelada: false }])
    expect(pl.equipe.trocas).toBe(1)
  })

  it('sem candidato: a vaga fica com quem está (nenhuma troca)', () => {
    const eu = conta({ activeId: 1, travados: [], pokemons: [pk(1, 300, { slot: 0 }), pk(3, 100, { slot: 3 }), pk(4, 120, { slot: 4 })] })
    const pl = interno.planejar(eu, EQ({ equipeOrigem: 'colecao' }), semNota)
    expect(desejadosEq(pl)).toEqual([3, 4])
    expect(pl.equipe.trocas).toBe(0)
  })

  it('Exp. Share primeiro em quem treina na equipe; quem sai para o Depot perde o item', () => {
    // 2 Exp. Share: o 3 (sai da equipe, nível 100) segura um; 1 na mochila. 7 é da Coleção ★ (nível 30).
    const eu = conta({ activeId: 1, xp: 1, travados: [7], pokemons: [
      pk(1, 300, { slot: 0 }), pk(3, 100, { slot: 3, heldItemId: 70050 }), pk(4, 50, { slot: 4 }), pk(5, 5), pk(7, 30)] })
    const pl = interno.planejar(eu, EQ(), semNota)
    expect(desejadosEq(pl)).toEqual([5, 4])
    expect(pl.xpShare.desejados).toEqual([5, 4])
  })

  it('passos: não equipa Exp. Share em quem ainda vai entrar na equipe (só depois da ida ao Centro)', () => {
    const eu = conta({ activeId: 1, xp: 1, travados: [7], pokemons: [
      pk(1, 300, { slot: 0 }), pk(3, 100, { slot: 3, heldItemId: 70050 }), pk(4, 50, { slot: 4 }), pk(5, 5), pk(7, 30)] })
    const lista = interno.passos(eu, interno.planejar(eu, EQ(), semNota)).map((p: any) => p.msg)
    expect(lista).toEqual([{ t: 'xpshareheld.remover', pokemonId: 3 }, { t: 'xpshareheld.equipar', pokemonId: 4 }])
  })

  it('motivoParaNaoAgir: com a rotação, vaga da equipe repetida ou fora de 0..4 = esperando sincronizar', () => {
    const eu = conta({ pokemons: [pk(1, 10, { slot: 4 }), pk(2, 20, { slot: 4 })] })
    expect(interno.motivoParaNaoAgir(eu, EQ(), semNota)).toBe('esperando a conta sincronizar (equipe)')
    ;(eu.pokemons[1] as Pk).slot = 7
    expect(interno.motivoParaNaoAgir(eu, EQ(), semNota)).toBe('esperando a conta sincronizar (equipe)')
    expect(interno.motivoParaNaoAgir(eu, CFG(), semNota)).toBeNull()
  })
})

describe('treinador.js: passoEquipe e naHuntComum', () => {
  const { interno } = carregar()

  it('naHuntComum: hunt comum sim; Centro, Safari, casa, arena, torre, místico ou sem hunt não', () => {
    expect(interno.naHuntComum({ huntSlug: 'rota-1' })).toBe(true)
    for (const extra of [{ noCentro: true }, { safari: { dentro: true } }, { casa: { dentro: 5 } }, { boss: { arena: { key: 'x' } } }, { torre: { andar: 1 } }, { mistico: { speciesId: 1 } }]) {
      expect(interno.naHuntComum({ huntSlug: 'rota-1', ...extra })).toBe(false)
    }
    expect(interno.naHuntComum({ huntSlug: null })).toBe(false)
  })

  it('da última vaga para a primeira: tira o ocupante, depois põe o desejado', () => {
    const eu = conta({ activeId: 1, travados: [3], pokemons: [
      pk(1, 300, { slot: 0 }), pk(3, 100, { slot: 3 }), pk(4, 100, { slot: 4 }), pk(5, 5), pk(6, 7)] })
    const plano = { equipe: { vagas: [
      { slot: 3, atual: 3 as number | null, desejado: 5, congelada: false },
      { slot: 4, atual: 4 as number | null, desejado: 6, congelada: false }], trocas: 2, abaixo: 2 } }
    const p1 = interno.passoEquipe(eu, plano)
    expect(p1.msg).toEqual({ t: 'team.move', pokemonId: 4, slot: null })
    expect(p1.chave).toBe('equipe-tirar:4')
    expect(p1.xp).toBe(false)
    expect(p1.texto).toBe('#4 saiu da equipe (Depot)')
    expect(p1.confere(eu)).toBe(false)
    ;(eu.pokemons[2] as Pk).slot = null
    expect(p1.confere(eu)).toBe(true)

    plano.equipe.vagas[1].atual = null
    const p2 = interno.passoEquipe(eu, plano)
    expect(p2.msg).toEqual({ t: 'team.move', pokemonId: 6, slot: 4 })
    expect(p2.chave).toBe('equipe-por:4:6')
    expect(p2.texto).toBe('#6 entrou na equipe (vaga 5)')
    expect(p2.confere(eu)).toBe(false)
    ;(eu.pokemons[4] as Pk).slot = 4
    expect(p2.confere(eu)).toBe(true)

    plano.equipe.vagas[1].atual = 6
    const p3 = interno.passoEquipe(eu, plano)
    expect(p3.msg).toEqual({ t: 'team.move', pokemonId: 3, slot: null })
    expect(p3.texto).toBe('#3 saiu da equipe (Coleção ★)')
  })

  it('vaga congelada ou já certa: nenhum passo', () => {
    const plano = { equipe: { vagas: [
      { slot: 3, atual: 3, desejado: 3, congelada: false },
      { slot: 4, atual: 4, desejado: 9, congelada: true }], trocas: 0, abaixo: 0 } }
    expect(interno.passoEquipe(conta({ pokemons: [pk(3, 1, { slot: 3 }), pk(4, 1, { slot: 4 })] }), plano)).toBeNull()
  })
})

describe('treinador.js: metas de nível', () => {
  const { interno } = carregar()
  const METAS = { nivelAlvo: 100, nivelAlvo2: 200, nivelAlvo3: 500 }
  const plano = (eu: unknown, c: Pk = {}) => interno.planejarMetas(eu, CFG({ ...METAS, ...c }), semNota)
  const desejados = (pl: any) => pl.postos.map((p: Pk) => p.desejado)

  it('metasDe: crescentes, sem as desligadas', () => {
    expect(interno.metasDe(CFG(METAS))).toEqual([100, 200, 500])
    expect(interno.metasDe(CFG({ nivelAlvo2: 50, nivelAlvo3: 300 }))).toEqual([100, 300])
    expect(interno.metasDe(CFG())).toEqual([100])
  })

  it('alguém abaixo da meta 1: segue a meta 1 (quem passou de 100 não disputa com quem está abaixo)', () => {
    const eu = conta({ casas: [['rara', [null]]], pokemons: [pk(1, 150), pk(2, 90), pk(3, 120)] })
    const pl = plano(eu)
    expect(pl.meta).toBe(100)
    expect(desejados(pl)).toEqual([2])
    expect(pl.abaixo).toBe(1)
  })

  it('todos na meta 1: passa para a meta 2', () => {
    const eu = conta({ casas: [['rara', [null]]], pokemons: [pk(1, 150), pk(2, 100), pk(3, 120)] })
    const pl = plano(eu)
    expect(pl.meta).toBe(200)
    expect(desejados(pl)).toEqual([2]) // ordem por nível asc: o mais baixo abaixo de 200
    expect(pl.abaixo).toBe(3)
  })

  it('todos na meta 2: passa para a meta 3', () => {
    const eu = conta({ casas: [['rara', [null]]], pokemons: [pk(1, 250), pk(2, 200), pk(3, 499)] })
    expect(plano(eu).meta).toBe(500)
  })

  it('todos na última meta: fica nela e as vagas seguem o topo da ordem (fallback)', () => {
    const eu = conta({ casas: [['rara', [2]], ['comum', [null]]], pokemons: [pk(1, 520), pk(2, 500), pk(3, 600)] })
    const pl = plano(eu, { direcao: 'desc' })
    expect(pl.meta).toBe(500)
    expect(pl.abaixo).toBe(0)
    expect(desejados(pl)).toEqual([2, 3])
  })

  it('captura nova abaixo da meta 1 faz voltar para a meta 1', () => {
    const eu = conta({ casas: [['rara', [null]]], pokemons: [pk(1, 150), pk(2, 180), pk(9, 5)] })
    const pl = plano(eu)
    expect(pl.meta).toBe(100)
    expect(desejados(pl)).toEqual([9])
  })

  it('a rotação da equipe também conta: só a equipe ligada, a meta segue quem pode entrar nas vagas de treino', () => {
    const eu = conta({ pokemons: [pk(1, 100, { slot: 0 }), pk(2, 100, { slot: 1 }), pk(3, 100, { slot: 2 }), pk(4, 100, { slot: 3 }), pk(5, 100, { slot: 4 }), pk(6, 150)], activeId: 1 })
    const pl = plano(eu, { postosXp: false, equipe: true, equipeVagas: 1 })
    expect(pl.meta).toBe(200)
    expect(pl.equipe.abaixo).toBe(1)
  })

  it('com postos e Exp. Share desligados, quem só serviria para um posto não segura a meta 1', () => {
    // O 7 (nível 50) está na Coleção ★: candidato a posto, mas a rotação só puxa do Depot.
    const time = [1, 2, 3, 4, 5].map((id, slot) => pk(id, 100, { slot }))
    const eu = conta({ casas: [['rara', [null]]], pokemons: [...time, pk(6, 150), pk(7, 50)], travados: [7], activeId: 1 })
    expect(plano(eu, { postosXp: false, equipe: true, equipeVagas: 1, equipeOrigem: 'depot' }).meta).toBe(200)
    expect(plano(eu, { postosXp: true, equipe: true, equipeVagas: 1, equipeOrigem: 'depot' }).meta).toBe(100)
  })
})

describe('treinador.js: ciclo', () => {
  /** Pronto e ligado, com a conta dada já recebida pelo `estado`. */
  async function ligado(eu: any, o: Opcoes & { cfg?: Pk } = {}) {
    const r = carregar({ ...o, storage: { hub_treinador: CFG(o.cfg), hub_treinador_ativo: true, ...(o.storage ?? {}) } })
    await tick()
    r.enviados.length = 0
    r.handlers.estado(eu)
    return r
  }
  const contaBase = () => conta({ casas: [['rara', [null]]], xp: 1, pokemons: [pk(1, 10, { apelido: 'Pika' }), pk(2, 20)] })
  /** Sem Exp. Share: o único passo é o posto (para ver a espera crescente sem outro passo no meio). */
  const contaSoPosto = () => conta({ casas: [['rara', [null]]], pokemons: [pk(1, 10, { apelido: 'Pika' }), pk(2, 20)] })

  it('desligado ou antes de ler o storage: nada é enviado', async () => {
    const r = carregar({ storage: { hub_treinador_ativo: false } })
    r.handlers.estado(contaBase())
    await tick()
    r.tr.ciclo()
    expect(r.enviados).toEqual([])
  })

  it('sem casa ou sem pokemons no estado: nada é enviado', async () => {
    const r = await ligado({ pokemons: [] })
    r.tr.ciclo()
    expect(r.enviados).toEqual([])
  })

  it('envia um comando por vez e espera a confirmação', async () => {
    const r = await ligado(contaBase())
    expect(r.enviados).toEqual([{ t: 'xpshare.escolher', casaId: 100, slot: 0, pokemonId: 1 }])
    r.relogio.t += 5000
    r.tr.ciclo() // ainda sem confirmação, dentro dos 15 s: nada novo
    expect(r.enviados).toHaveLength(1)
  })

  it('confirmado pelo estado: registra no Histórico e segue para o próximo, 3 s depois', async () => {
    const eu = contaBase()
    const r = await ligado(eu)
    eu.casa.lista[0].postos = [1]
    r.relogio.t += 1000
    r.handlers.estado(eu)
    expect(r.relatos).toContainEqual({ tipo: 'info', texto: 'Treinador: Pika entrou no posto da Casa #100 (Rara, 75%)' })
    expect(r.enviados).toHaveLength(1) // freio de 3 s
    r.relogio.t += 2000
    r.tr.ciclo()
    expect(r.enviados[1]).toEqual({ t: 'xpshareheld.equipar', pokemonId: 2 })
  })

  it('sem confirmação em 15 s: o passo espera 5 s, depois 10 s…', async () => {
    const r = await ligado(contaSoPosto())
    r.relogio.t += 15_001
    r.tr.ciclo() // venceu: marca a falha; o mesmo passo fica 5 s parado
    expect(r.enviados).toHaveLength(1)
    r.relogio.t += 5000
    r.tr.ciclo()
    expect(r.enviados).toHaveLength(2)
    r.relogio.t += 15_001
    r.tr.ciclo() // segunda falha: 10 s
    r.relogio.t += 5000
    r.tr.ciclo()
    expect(r.enviados).toHaveLength(2)
    r.relogio.t += 5000
    r.tr.ciclo()
    expect(r.enviados).toHaveLength(3)
  })

  it('socket fechado (enviar = false): não conta como enviado nem marca falha', async () => {
    const r = await ligado(contaBase(), { enviarOk: false })
    expect(r.interno.pendente()).toBeNull()
    r.relogio.t += 1000
    r.tr.ciclo()
    expect(r.enviados).toHaveLength(2)
  })

  it('no máximo 60 comandos por hora', async () => {
    // 100 casas Comuns vazias e 100 pokémons: sem o freio sairiam 1 comando a cada 4 s.
    const casas = Array.from({ length: 100 }, () => ['comum', [null]] as [string, (number | null)[]])
    const eu = conta({ casas, pokemons: Array.from({ length: 100 }, (_, i) => pk(i + 1, 10)) })
    const r = await ligado(eu)
    const inicio = r.relogio.t
    while (r.relogio.t - inicio < 3_500_000) {
      const m = r.enviados[r.enviados.length - 1] as any
      eu.casa.lista.find((c) => c.id === m.casaId)!.postos[m.slot] = m.pokemonId // o jogo aplica o comando
      r.relogio.t += 4000
      r.tr.ciclo()
    }
    expect(r.enviados).toHaveLength(60)
  })

  it('nota necessária (ordem por nota) e ainda não carregada: espera, sem enviar', async () => {
    const r = await ligado(contaBase(), { cfg: { ordem: 'nota' } })
    expect(r.enviados).toEqual([])
    r.interno.usarNota((p: Pk) => (p.id === 2 ? 9 : 3), new Map())
    r.relogio.t += 1000
    r.tr.ciclo()
    expect(r.enviados).toEqual([{ t: 'xpshare.escolher', casaId: 100, slot: 0, pokemonId: 1 }]) // asc: nota 3 primeiro
  })

  it('avisa quando um pokémon numa vaga chega ao nível alvo', async () => {
    const eu = conta({ casas: [['rara', [1]]], pokemons: [pk(1, 99, { apelido: 'Pika' }), pk(2, 20)] })
    const r = await ligado(eu)
    ;(eu.pokemons[0] as Pk).level = 100
    r.relogio.t += 1000
    r.handlers.estado(eu)
    expect(r.relatos).toContainEqual({ tipo: 'info', texto: 'Treinador: Pika chegou ao nível 100' })
  })

  it('metas: avisa quando todos chegam numa meta e a próxima começa; na última, o alerta de sempre', async () => {
    const eu = conta({ casas: [['rara', [1]]], pokemons: [pk(1, 99, { apelido: 'Pika' })] })
    const r = await ligado(eu, { cfg: { nivelAlvo2: 200, nivelAlvo3: 500 } })
    ;(eu.pokemons[0] as Pk).level = 100
    r.relogio.t += 1000
    r.handlers.estado(eu)
    expect(r.relatos).toContainEqual({ tipo: 'info', texto: 'Treinador: Pika chegou ao nível 100' })
    expect(r.relatos).toContainEqual({ tipo: 'info', texto: 'Treinador: todos os filtrados chegaram ao nível 100; agora a meta é o nível 200' })
    ;(eu.pokemons[0] as Pk).level = 200
    r.relogio.t += 1000
    r.handlers.estado(eu)
    expect(r.relatos).toContainEqual({ tipo: 'info', texto: 'Treinador: todos os filtrados chegaram ao nível 200; agora a meta é o nível 500' })
    ;(eu.pokemons[0] as Pk).level = 500
    r.relogio.t += 1000
    r.handlers.estado(eu)
    r.relogio.t += 1000
    r.handlers.estado(eu)
    expect(r.relatos.filter((x) => x.tipo === 'alerta')).toEqual([{ tipo: 'alerta', texto: 'Treinador: todos os filtrados chegaram ao nível 500; as vagas ficam com o topo da ordem' }])
    expect(r.relatos.filter((x) => /chegou ao nível/.test(x.texto)).map((x) => x.texto)).toEqual([
      'Treinador: Pika chegou ao nível 100', 'Treinador: Pika chegou ao nível 200', 'Treinador: Pika chegou ao nível 500'
    ])
  })

  it('metas: o estado publicado traz a meta atual', async () => {
    const eu = conta({ casas: [['rara', [null]]], pokemons: [pk(1, 120), pk(2, 150)] })
    const r = await ligado(eu, { cfg: { nivelAlvo2: 200 } })
    expect((r.storage.hub_treinador_estado as any).meta).toBe(200)
  })

  it('fila vazia: um alerta só, até a fila voltar a ter alguém', async () => {
    const eu = conta({ casas: [['rara', [1]]], pokemons: [pk(1, 99)] })
    const r = await ligado(eu)
    ;(eu.pokemons[0] as Pk).level = 100
    r.relogio.t += 1000
    r.handlers.estado(eu)
    r.relogio.t += 1000
    r.handlers.estado(eu)
    const alertas = r.relatos.filter((x) => x.tipo === 'alerta')
    expect(alertas).toEqual([{ tipo: 'alerta', texto: 'Treinador: todos os filtrados chegaram ao nível 100; as vagas ficam com o topo da ordem' }])
  })

  it('publica o estado para o editor com freio de 5 s', async () => {
    const r = await ligado(contaBase())
    const est = r.storage.hub_treinador_estado as any
    expect(est).toMatchObject({ postos: 0, postosTotal: 1, xpShare: 0, xpShareTotal: 1, fila: 2 })
    expect(est.proximo).toBe('esperando o jogo confirmar')
    const n = r.sets.filter((s) => 'hub_treinador_estado' in s).length
    r.relogio.t += 1000
    r.tr.ciclo()
    expect(r.sets.filter((s) => 'hub_treinador_estado' in s).length).toBe(n) // mesmo estado: não regrava
  })

  it('laço por setTimeout (conta oculta não tem quadros)', () => {
    const r = carregar()
    expect(r.timeouts.some((x) => x.ms === 10_000)).toBe(true)
  })
})

describe('treinador.js: falha fechado com estado incompleto', () => {
  async function ligado(eu: any, o: Opcoes & { cfg?: Pk } = {}) {
    const r = carregar({ ...o, storage: { hub_treinador: CFG(o.cfg), hub_treinador_ativo: true, ...(o.storage ?? {}) } })
    await tick()
    r.enviados.length = 0
    r.handlers.estado(eu)
    return r
  }
  const estadoGravado = (r: any) => r.storage.hub_treinador_estado as any
  const ultimoEstado = (r: any) => r.sets.filter((s: any) => 'hub_treinador_estado' in s).length
  /** Deixa o freio de 5 s passar e roda o ciclo de novo. */
  const reciclar = (r: any, eu?: any) => { r.relogio.t += 6000; if (eu) r.handlers.estado(eu); else r.tr.ciclo() }

  it('motivoParaNaoAgir devolve null numa conta normal', () => {
    const { interno } = carregar()
    const eu = conta({ casas: [['rara', [1]]], pokemons: [pk(1, 10), pk(2, 20)] })
    expect(interno.motivoParaNaoAgir(eu, CFG(), (p: Pk) => (p.id === 1 ? 5 : 6))).toBeNull()
  })

  it('lista de pokémons vazia: não envia e diz o motivo', async () => {
    const r = await ligado({ ...conta({ casas: [['rara', [1]]], xp: 1, pokemons: [pk(1, 10)] }), pokemons: [] })
    expect(r.enviados).toEqual([])
    expect(estadoGravado(r).proximo).toBe('esperando a lista de pokémons da conta')
  })

  it('pokémon do posto fora da lista: não envia e diz o motivo', async () => {
    const r = await ligado(conta({ casas: [['rara', [7]]], xp: 1, pokemons: [pk(1, 10), pk(2, 20)] }))
    expect(r.enviados).toEqual([])
    expect(estadoGravado(r).proximo).toBe('esperando a conta sincronizar (pokémon do posto fora da lista)')
  })

  it('ocupante de posto que parece Depot (Coleção ★ não reconhecida): não envia', async () => {
    const r = await ligado(conta({ casas: [['rara', [1]]], xp: 1, travados: [], pokemons: [pk(1, 10), pk(2, 20)] }))
    expect(r.enviados).toEqual([])
    expect(estadoGravado(r).proximo).toBe('não reconheci a Coleção ★ desta conta; nada será trocado')
  })

  it('nota ausente para mais da metade: não envia', async () => {
    const eu = conta({ casas: [['rara', [null]]], pokemons: [pk(1, 10), pk(2, 20), pk(3, 30)] })
    const r = await ligado(eu, { cfg: { notaMin: 5 } })
    r.interno.usarNota(() => undefined, new Map())
    reciclar(r)
    expect(r.enviados).toEqual([])
    expect(estadoGravado(r).proximo).toBe('a nota do jogo não veio para estes pokémons; nada será trocado')
  })

  it('reconexão: estado sem pokémons não esvazia o posto, e o estado completo volta a manter o 1', async () => {
    const eu = conta({ casas: [['rara', [1]]], pokemons: [pk(1, 10), pk(2, 20)] })
    const r = await ligado(eu)
    expect(r.enviados).toEqual([])
    reciclar(r, { ...eu, pokemons: [] })
    expect(r.enviados).toEqual([])
    reciclar(r, eu)
    expect(r.enviados).toEqual([])
    expect(eu.casa.lista[0].postos).toEqual([1])
  })

  it('3ª falha seguida ao carregar a nota: alerta uma vez só', async () => {
    const eu = conta({ casas: [['rara', [null]]], pokemons: [pk(1, 10), pk(2, 20)] })
    const r = await ligado(eu, { cfg: { notaMin: 5 } })
    let usados = 0
    const rodar = async () => {
      await tick(); await tick()
      for (; usados < r.timeouts.length; usados++) if (r.timeouts[usados].ms === 60000) r.timeouts[usados].fn()
    }
    const alertas = () => r.relatos.filter((x) => x.tipo === 'alerta' && x.texto.includes('não consegui carregar a nota'))
    await rodar(); r.relogio.t += 61_000; r.tr.ciclo()
    await rodar(); expect(alertas()).toHaveLength(0)
    r.relogio.t += 61_000; r.tr.ciclo()
    await rodar(); expect(alertas()).toHaveLength(1)
    r.relogio.t += 61_000; r.tr.ciclo()
    await rodar(); expect(alertas()).toHaveLength(1)
    expect(alertas()[0].texto).toBe('Treinador: não consegui carregar a nota do jogo; com filtro ou ordem por nota o Treinador fica parado')
  })

  it('estado que volta ao gravado dentro dos 5 s: o timer atrasado não grava o velho', async () => {
    const eu = conta({ casas: [['rara', [null]]], pokemons: [pk(1, 10, { apelido: 'Pika' }), pk(2, 20)] })
    const r = await ligado(eu)
    const n = ultimoEstado(r)
    const antes = r.timeouts.length
    r.relogio.t += 1000
    eu.pokemons.push(pk(3, 5)); (eu.automation.pokemonTravado as number[]).push(3)
    r.tr.ciclo() // muda a fila (2 -> 3): fica pendente
    eu.pokemons.pop(); (eu.automation.pokemonTravado as number[]).pop()
    r.relogio.t += 1000
    r.tr.ciclo() // volta ao gravado
    for (const t of r.timeouts.slice(antes)) if (t.ms < 6000) t.fn()
    expect(ultimoEstado(r)).toBe(n)
  })
})

describe('treinador.js: ida ao Centro', () => {
  async function ligado(eu: any, o: Opcoes & { cfg?: Pk } = {}) {
    const r = carregar({ ...o, storage: { hub_treinador: CFG({ equipe: true, equipeVagas: 1, ...o.cfg }), hub_treinador_ativo: true, ...(o.storage ?? {}) } })
    await tick()
    r.enviados.length = 0
    r.handlers.estado(eu)
    return r
  }
  /** Equipe: 1 luta (vaga 0); 4 treina na vaga 4 e já está em X; 5 (Depot, nível 5) espera a vaga. Na hunt rota-1. */
  const contaHunt = (extra: Pk = {}): any => ({
    ...conta({ activeId: 1, travados: [], pokemons: [pk(1, 300, { slot: 0 }), pk(4, 100, { slot: 4 }), pk(5, 5)] }),
    huntSlug: 'rota-1', noCentro: false, ...extra
  })
  /** O jogo aplica uma mudança e um estado novo chega 3 s depois (freio de 3 s vencido). */
  const passo = (r: any, eu: any, mudar?: (e: any) => void) => { if (mudar) mudar(eu); r.relogio.t += 3000; r.handlers.estado(eu) }
  const noCentro = (e: any) => { e.noCentro = true; e.huntSlug = null }
  const ALERTA_TROCA = { tipo: 'alerta', texto: 'Treinador: não consegui trocar a equipe; voltando para a hunt' }

  it('ida completa: centro.ir → tira → põe → volta para a hunt, confirmando cada passo', async () => {
    const eu = contaHunt()
    const r = await ligado(eu)
    expect(r.enviados).toEqual([{ t: 'centro.ir' }])
    expect(r.relatos).toContainEqual({ tipo: 'info', texto: 'Treinador: indo ao Centro para trocar a equipe' })
    expect(r.storage.hub_treinador_viagem).toMatchObject({ viagem: { fase: 'ir', huntSlug: 'rota-1', nossa: true } })
    passo(r, eu, noCentro)
    expect(r.enviados[1]).toEqual({ t: 'team.move', pokemonId: 4, slot: null })
    passo(r, eu, (e) => { e.pokemons[1].slot = null })
    expect(r.enviados[2]).toEqual({ t: 'team.move', pokemonId: 5, slot: 4 })
    passo(r, eu, (e) => { e.pokemons[2].slot = 4 })
    expect(r.enviados[3]).toEqual({ t: 'hunt.select', slug: 'rota-1' })
    passo(r, eu, (e) => { e.noCentro = false; e.huntSlug = 'rota-1' })
    expect(r.enviados).toHaveLength(4)
    expect(r.storage.hub_treinador_viagem).toEqual({ viagem: null, ultimaIdaEm: r.relogio.t })
    expect(r.relatos.map((x: any) => x.texto)).toEqual(expect.arrayContaining([
      'Treinador: no Centro Pokémon', 'Treinador: #4 saiu da equipe (Depot)',
      'Treinador: #5 entrou na equipe (vaga 5)', 'Treinador: de volta à hunt rota-1']))
  })

  it('não vai de novo antes do intervalo mínimo; o estado mostra a próxima ida', async () => {
    const eu = contaHunt()
    const ultima = 1_000_000 - 60_000
    const r = await ligado(eu, { storage: { hub_treinador_viagem: { viagem: null, ultimaIdaEm: ultima } } })
    expect(r.enviados).toEqual([])
    expect(r.storage.hub_treinador_estado).toMatchObject({ equipe: 1, equipeTotal: 1, proximaIdaEm: ultima + 15 * 60_000 })
    r.relogio.t += 14 * 60_000
    r.tr.ciclo()
    expect(r.enviados).toEqual([{ t: 'centro.ir' }])
  })

  it('fora de uma hunt comum (Safari): não sai', async () => {
    const r = await ligado(contaHunt({ safari: { dentro: true } }))
    expect(r.enviados).toEqual([])
  })

  it('a hunt não libera a saída em 10 min: desiste da ida e avisa', async () => {
    const eu = contaHunt({ centroLivreEm: 2_000_000_000, servidorAgora: 1 })
    const r = await ligado(eu)
    expect(r.enviados).toEqual([])
    expect((r.storage.hub_treinador_estado as any).proximo).toBe('esperando a hunt liberar a saída para o Centro')
    r.relogio.t += 601_000
    r.tr.ciclo()
    expect(r.relatos).toContainEqual({ tipo: 'alerta', texto: 'Treinador: a hunt não liberou a ida ao Centro em 10 min; a troca da equipe fica para a próxima' })
    expect(r.storage.hub_treinador_viagem).toEqual({ viagem: null, ultimaIdaEm: r.relogio.t })
    expect(r.enviados).toEqual([])
  })

  it('só sai se a ida inteira couber no limite de 60 por hora', async () => {
    const casas = Array.from({ length: 100 }, () => ['comum', [null]] as [string, (number | null)[]])
    const colecao = Array.from({ length: 100 }, (_, i) => pk(11 + i, 10))
    const time = [pk(1, 300, { slot: 0 }), pk(2, 100, { slot: 1 }), pk(3, 100, { slot: 2 }), pk(4, 100, { slot: 3 }), pk(5, 100, { slot: 4 })]
    const depot = [101, 102, 103, 104].map((id) => pk(id, 5))
    const eu: any = { ...conta({ activeId: 1, casas, travados: colecao.map((p) => p.id as number), pokemons: [...time, ...colecao, ...depot] }), huntSlug: 'rota-1', noCentro: false }
    const r = await ligado(eu, { cfg: { equipe: false } })
    const aplicar = () => {
      const m = r.enviados[r.enviados.length - 1] as any
      if (m?.t === 'xpshare.escolher') eu.casa.lista.find((c: any) => c.id === m.casaId).postos[m.slot] = m.pokemonId
    }
    for (let i = 0; i < 200 && r.enviados.length < 51; i++) { aplicar(); r.relogio.t += 4000; r.tr.ciclo() }
    expect(r.enviados).toHaveLength(51)
    r.mudar({ hub_treinador: CFG({ equipe: true, equipeVagas: 4 }) }) // 4 trocas = 10 comandos: 51 + 10 > 60
    for (let i = 0; i < 200 && r.enviados.length < 60; i++) { aplicar(); r.relogio.t += 4000; r.tr.ciclo() }
    expect(r.enviados).toHaveLength(60)
    expect(r.enviados.some((m: any) => m.t === 'centro.ir')).toBe(false)
  })

  it('conta já no Centro (o jogador foi à mão): troca sem esperar o intervalo e não leva para a hunt', async () => {
    const eu = contaHunt({ noCentro: true, huntSlug: null })
    const r = await ligado(eu, { storage: { hub_treinador_viagem: { viagem: null, ultimaIdaEm: 1_000_000 } } })
    expect(r.enviados).toEqual([{ t: 'team.move', pokemonId: 4, slot: null }])
    passo(r, eu, (e) => { e.pokemons[1].slot = null })
    passo(r, eu, (e) => { e.pokemons[2].slot = 4 })
    passo(r, eu)
    expect(r.enviados).toHaveLength(2)
    expect(r.storage.hub_treinador_viagem).toMatchObject({ viagem: null })
  })

  it('trocas que passam de 2 min: volta para a hunt com alerta', async () => {
    const eu = contaHunt()
    const r = await ligado(eu)
    passo(r, eu, noCentro) // chegou; manda tirar o 4, que o jogo nunca aplica
    r.relogio.t += 121_000
    r.tr.ciclo()
    expect(r.relatos).toContainEqual(ALERTA_TROCA)
    expect(r.enviados[r.enviados.length - 1]).toEqual({ t: 'hunt.select', slug: 'rota-1' })
  })

  it('troca recusada 3 vezes: desiste das trocas e volta para a hunt', async () => {
    const eu = contaHunt()
    const r = await ligado(eu)
    passo(r, eu, noCentro)
    for (let i = 0; i < 6; i++) { r.relogio.t += 16_000; r.tr.ciclo() }
    expect(r.enviados.filter((m: any) => m.t === 'team.move')).toHaveLength(3)
    expect(r.enviados[r.enviados.length - 1]).toEqual({ t: 'hunt.select', slug: 'rota-1' })
    expect(r.relatos).toContainEqual(ALERTA_TROCA)
  })

  it('volta recusada: repete com espera crescente, fora do limite por hora, e avisa uma vez', async () => {
    const eu = contaHunt({ noCentro: true, huntSlug: null })
    const viagem = { fase: 'voltar', huntSlug: 'rota-1', desde: 1, faseDesde: 1, nossa: true }
    const r = await ligado(eu, { storage: { hub_treinador_viagem: { viagem, ultimaIdaEm: 0 } } })
    expect(r.enviados).toEqual([{ t: 'hunt.select', slug: 'rota-1' }])
    for (let i = 0; i < 40; i++) { r.relogio.t += 16_000; r.tr.ciclo() }
    expect(r.enviados.filter((m: any) => m.t === 'hunt.select').length).toBeGreaterThanOrEqual(4)
    expect(r.relatos.filter((x: any) => x.texto === 'Treinador: não consegui voltar para a hunt rota-1; a conta está no Centro')).toHaveLength(1)
    expect(r.interno.envios()).toEqual([])
  })

  it('página recarregada no meio da ida: retoma pela fase gravada', async () => {
    const eu = contaHunt({ noCentro: true, huntSlug: null })
    const viagem = { fase: 'ir', huntSlug: 'rota-1', desde: 1_000_000, faseDesde: 1_000_000, nossa: true }
    const r = await ligado(eu, { storage: { hub_treinador_viagem: { viagem, ultimaIdaEm: 0 } } })
    expect(r.enviados).toEqual([{ t: 'team.move', pokemonId: 4, slot: null }])
    expect(r.storage.hub_treinador_viagem).toMatchObject({ viagem: { fase: 'trocar', huntSlug: 'rota-1', nossa: true } })
  })

  it('desligar o módulo no meio da ida: espera o comando em andamento, para as trocas e volta para a hunt', async () => {
    const eu = contaHunt()
    const r = await ligado(eu)
    passo(r, eu, noCentro) // manda tirar o 4
    passo(r, eu, (e) => { e.pokemons[1].slot = null }) // tirou: manda pôr o 5
    r.relogio.t += 3000
    r.mudar({ hub_treinador_ativo: false }) // o pôr ainda não foi confirmado
    expect(r.enviados).toHaveLength(3)
    passo(r, eu, (e) => { e.pokemons[2].slot = 4 })
    expect(r.enviados[r.enviados.length - 1]).toEqual({ t: 'hunt.select', slug: 'rota-1' })
    expect(r.enviados.filter((m: any) => m.t === 'team.move')).toHaveLength(2)
  })

  it('durante a ida, postos e Exp. Share esperam', async () => {
    const eu: any = { ...conta({ activeId: 1, casas: [['rara', [null]]], travados: [7], pokemons: [
      pk(1, 300, { slot: 0 }), pk(4, 100, { slot: 4 }), pk(5, 5), pk(7, 10)] }), huntSlug: 'rota-1', noCentro: false }
    const r = await ligado(eu)
    expect(r.enviados).toEqual([{ t: 'centro.ir' }])
    passo(r, eu, noCentro)
    expect(r.enviados[1]).toEqual({ t: 'team.move', pokemonId: 4, slot: null })
  })
})

describe('treinador.js: ida ao Centro, correções da revisão', () => {
  async function ligado(eu: any, o: Opcoes & { cfg?: Pk } = {}) {
    const r = carregar({ ...o, storage: { hub_treinador: CFG({ equipe: true, equipeVagas: 1, ...o.cfg }), hub_treinador_ativo: true, ...(o.storage ?? {}) } })
    await tick()
    r.enviados.length = 0
    r.handlers.estado(eu)
    return r
  }
  const contaHunt = (extra: Pk = {}): any => ({
    ...conta({ activeId: 1, travados: [], pokemons: [pk(1, 300, { slot: 0 }), pk(4, 100, { slot: 4 }), pk(5, 5)] }),
    huntSlug: 'rota-1', noCentro: false, ...extra
  })
  const passo = (r: any, eu: any, mudar?: (e: any) => void) => { if (mudar) mudar(eu); r.relogio.t += 3000; r.handlers.estado(eu) }
  const noCentro = (e: any) => { e.noCentro = true; e.huntSlug = null }
  const ALERTA_TROCA = { tipo: 'alerta', texto: 'Treinador: não consegui trocar a equipe; voltando para a hunt' }

  it('chega ao Centro com o estado duvidoso: em 2 min volta para a hunt', async () => {
    const eu = contaHunt()
    const r = await ligado(eu)
    passo(r, eu, (e) => { noCentro(e); e.pokemons[2].slot = 4 }) // dois pokémons na vaga 4
    r.relogio.t += 121_000
    r.tr.ciclo()
    expect(r.relatos).toContainEqual(ALERTA_TROCA)
    expect(r.enviados[r.enviados.length - 1]).toEqual({ t: 'hunt.select', slug: 'rota-1' })
  })

  it('chega ao Centro sem a casa no estado: em 2 min volta para a hunt', async () => {
    const eu = contaHunt()
    const r = await ligado(eu)
    passo(r, eu, (e) => { noCentro(e); delete e.casa })
    r.relogio.t += 121_000
    r.tr.ciclo()
    expect(r.enviados[r.enviados.length - 1]).toEqual({ t: 'hunt.select', slug: 'rota-1' })
  })

  it('Centro à mão com o jogo recusando tudo: no máximo 3 trocas e 1 alerta por visita', async () => {
    const eu = contaHunt({ noCentro: true, huntSlug: null })
    const r = await ligado(eu)
    for (let i = 0; i < 225; i++) { r.relogio.t += 16_000; r.tr.ciclo() }
    expect(r.enviados.filter((m: any) => m.t === 'team.move').length).toBeLessThanOrEqual(3)
    expect(r.enviados.some((m: any) => m.t === 'hunt.select')).toBe(false)
    expect(r.relatos.filter((x: any) => x.texto === 'Treinador: não consegui trocar a equipe')).toHaveLength(1)
    expect(r.relatos).not.toContainEqual(ALERTA_TROCA)
    const antes = r.enviados.length
    // O recusado fica 6 h fora da rotação; depois disso, a nova visita ao Centro tenta de novo. Sai para fora de uma hunt
    // comum para nenhuma ida do Hub começar no meio.
    r.relogio.t += 6 * 3_600_000
    passo(r, eu, (e) => { e.noCentro = false; e.huntSlug = null })
    passo(r, eu, noCentro)
    expect(r.enviados.length).toBeGreaterThan(antes)
  })

  it('a ida esperando a trava: o jogador entra no Safari e nenhum centro.ir sai', async () => {
    const eu = contaHunt({ centroLivreEm: 2_000_000_000, servidorAgora: 1 })
    const r = await ligado(eu)
    expect((r.storage.hub_treinador_viagem as any).viagem.fase).toBe('ir')
    eu.safari = { dentro: true }
    eu.centroLivreEm = 0
    r.relogio.t += 4000
    r.tr.ciclo()
    r.relogio.t += 4000
    r.tr.ciclo()
    expect(r.enviados).toEqual([])
    expect((r.storage.hub_treinador_viagem as any).viagem).toBeNull()
  })

  it('volta com a conta já fora do Centro e fora de uma hunt: não manda hunt.select', async () => {
    const eu = contaHunt({ huntSlug: null, safari: { dentro: true } })
    const viagem = { fase: 'voltar', huntSlug: 'rota-1', desde: 1, faseDesde: 1, nossa: true }
    const r = await ligado(eu, { storage: { hub_treinador_viagem: { viagem, ultimaIdaEm: 0 } } })
    expect(r.enviados).toEqual([])
    expect((r.storage.hub_treinador_viagem as any).viagem).toBeNull()
  })

  it('durante a ida e a volta, nenhum xpshare.escolher sai', async () => {
    const eu: any = { ...conta({ activeId: 1, casas: [['rara', [null]]], travados: [7], pokemons: [
      pk(1, 300, { slot: 0 }), pk(4, 100, { slot: 4 }), pk(5, 5), pk(7, 10)] }), huntSlug: 'rota-1', noCentro: false }
    const r = await ligado(eu)
    passo(r, eu, noCentro)
    passo(r, eu, (e) => { e.pokemons[1].slot = null })
    passo(r, eu, (e) => { e.pokemons[2].slot = 4 })
    expect(r.enviados[r.enviados.length - 1]).toEqual({ t: 'hunt.select', slug: 'rota-1' })
    expect(r.enviados.some((m: any) => m.t === 'xpshare.escolher')).toBe(false)
  })
})

describe('treinador.js: correções da revisão final da rotação', () => {
  async function ligado(eu: any, o: Opcoes & { cfg?: Pk } = {}) {
    const r = carregar({ ...o, storage: { hub_treinador: CFG({ equipe: true, equipeVagas: 1, ...o.cfg }), hub_treinador_ativo: true, ...(o.storage ?? {}) } })
    await tick()
    r.enviados.length = 0
    r.handlers.estado(eu)
    return r
  }
  /** Equipe: 1 luta (vaga 0); 4 treina na vaga 4 e já está em X; 5 (Depot, nível 5) espera a vaga. Na hunt rota-1. */
  const contaHunt = (extra: Pk = {}, mais: Pk[] = []): any => ({
    ...conta({ activeId: 1, travados: [], pokemons: [pk(1, 300, { slot: 0 }), pk(4, 100, { slot: 4 }), pk(5, 5), ...mais] }),
    huntSlug: 'rota-1', noCentro: false, ...extra
  })
  const passo = (r: any, eu: any, mudar?: (e: any) => void) => { if (mudar) mudar(eu); r.relogio.t += 3000; r.handlers.estado(eu) }
  const noCentro = (e: any) => { e.noCentro = true; e.huntSlug = null }
  const naHunt = (e: any) => { e.noCentro = false; e.huntSlug = 'rota-1' }
  const ALERTA_TROCA = { tipo: 'alerta', texto: 'Treinador: não consegui trocar a equipe; voltando para a hunt' }
  const idas = (r: any) => r.enviados.filter((m: any) => m.t === 'centro.ir').length
  /** O jogo recusa tudo: avança 16 s por vez até a volta para a hunt sair. */
  const ateVoltar = (r: any) => {
    for (let i = 0; i < 30 && !r.enviados.some((m: any) => m.t === 'hunt.select'); i++) { r.relogio.t += 16_000; r.tr.ciclo() }
    expect(r.enviados[r.enviados.length - 1]).toEqual({ t: 'hunt.select', slug: 'rota-1' })
  }

  // A. A trava de saída como o Auto Hunt faz.
  it('trava vencida sem estado novo: o alarme manda o centro.ir quando o relógio local passa da trava + 500 ms', async () => {
    const eu = contaHunt({ servidorAgora: 1_000_000, centroLivreEm: 1_003_000 })
    const r = await ligado(eu)
    expect(r.enviados).toEqual([])
    r.relogio.t += 1000
    r.handlers.estado(eu) // o mesmo retrato de novo: não arma um segundo alarme
    const alarmes = r.timeouts.filter((x: any) => x.ms === 3550 || x.ms === 2550)
    expect(alarmes).toEqual([expect.objectContaining({ ms: 3550 })])
    r.relogio.t = 1_003_550
    alarmes[0].fn()
    expect(r.enviados).toEqual([{ t: 'centro.ir' }])
  })

  it('trava vencida sem estado novo: o laço também manda o centro.ir', async () => {
    const eu = contaHunt({ servidorAgora: 1_000_000, centroLivreEm: 1_003_000 })
    const r = await ligado(eu)
    r.relogio.t += 2000
    r.tr.ciclo()
    expect(r.enviados).toEqual([])
    r.relogio.t += 2000
    r.tr.ciclo()
    expect(r.enviados).toEqual([{ t: 'centro.ir' }])
  })

  it('entre ondas (combateOndaSeq < ondaSeq): libera na hora', async () => {
    const r = await ligado(contaHunt({ servidorAgora: 1_000_000, centroLivreEm: 1_003_000, combateOndaSeq: 3, ondaSeq: 4 }))
    expect(r.enviados).toEqual([{ t: 'centro.ir' }])
  })

  it('pacote campo com todos os selvagens mortos: libera e manda o centro.ir', async () => {
    const r = await ligado(contaHunt({ servidorAgora: 1_000_000, centroLivreEm: 1_003_000 }))
    r.handlers['campo.init']({ t: 'campo.init', mobs: [{ s: 0 }, { s: 1 }] })
    expect(r.enviados).toEqual([])
    r.relogio.t += 1000
    r.handlers.campo({ t: 'campo', mobs: [{ s: 0, x: true }] })
    expect(r.enviados).toEqual([])
    r.relogio.t += 1000
    r.handlers.campo({ t: 'campo', mobs: [{ s: 1, x: true }] })
    expect(r.enviados).toEqual([{ t: 'centro.ir' }])
  })

  it('sem ida em andamento, o pacote campo não manda nada', async () => {
    const eu = conta({ casas: [['rara', [null]]], xp: 1, pokemons: [pk(1, 10), pk(2, 20)] })
    const r = await ligado(eu, { cfg: { equipe: false } })
    expect(r.enviados).toEqual([{ t: 'xpshare.escolher', casaId: 100, slot: 0, pokemonId: 1 }])
    ;(eu.casa.lista[0].postos as (number | null)[])[0] = 1 // aplicado: o próximo passo seria o Exp. Share
    r.relogio.t += 4000
    r.handlers['campo.init']({ t: 'campo.init', mobs: [{ s: 0 }] })
    r.handlers.campo({ t: 'campo', mobs: [{ s: 0, x: true }] })
    expect(r.enviados).toHaveLength(1)
  })

  // B. Troca que o jogo sempre recusa.
  it('troca sempre recusada: um alerta só e nenhuma ida nova com o mesmo pokémon', async () => {
    const eu = contaHunt()
    const r = await ligado(eu)
    passo(r, eu, noCentro) // manda tirar o 4, que o jogo nunca aplica
    ateVoltar(r)
    passo(r, eu, naHunt)
    expect((r.storage.hub_treinador_viagem as any).viagem).toBeNull()
    expect([...r.interno.recusados().keys()]).toEqual([4])
    for (let i = 0; i < 6; i++) { r.relogio.t += 16 * 60_000; r.tr.ciclo() }
    expect(idas(r)).toBe(1)
    expect(r.relatos.filter((x: any) => x.tipo === 'alerta')).toEqual([ALERTA_TROCA])
  })

  it('troca recusada com um segundo candidato: a ida seguinte tenta o segundo', async () => {
    const eu = contaHunt({}, [pk(6, 6)])
    const r = await ligado(eu)
    passo(r, eu, noCentro)
    expect(r.enviados[1]).toEqual({ t: 'team.move', pokemonId: 4, slot: null })
    passo(r, eu, (e) => { e.pokemons[1].slot = null }) // tirou o 4; manda pôr o 5, que o jogo recusa
    expect(r.enviados[2]).toEqual({ t: 'team.move', pokemonId: 5, slot: 4 })
    ateVoltar(r)
    passo(r, eu, naHunt)
    expect([...r.interno.recusados().keys()]).toEqual([5])
    r.relogio.t += 16 * 60_000
    r.tr.ciclo()
    expect(idas(r)).toBe(2)
    passo(r, eu, noCentro)
    expect(r.enviados[r.enviados.length - 1]).toEqual({ t: 'team.move', pokemonId: 6, slot: 4 })
  })

  it('depois de 6 h, o recusado volta a ser candidato', async () => {
    const eu = contaHunt()
    const r = await ligado(eu)
    passo(r, eu, noCentro)
    ateVoltar(r)
    passo(r, eu, naHunt)
    r.relogio.t += 5 * 3_600_000
    r.tr.ciclo()
    expect(idas(r)).toBe(1)
    r.relogio.t += 3_600_000
    r.tr.ciclo()
    expect(idas(r)).toBe(2)
    expect(r.interno.recusados().size).toBe(0)
  })

  // C. Alerta falso de fila vazia.
  it('fila vazia: não avisa com alguém ainda treinando na equipe; avisa uma vez quando ele chega em X', async () => {
    // 2 (Coleção ★) no posto; 4 treina na vaga 4. Ninguém mais.
    const eu = conta({ activeId: 1, casas: [['rara', [2]]], travados: [2], pokemons: [pk(1, 300, { slot: 0 }), pk(2, 99), pk(4, 50, { slot: 4 })] })
    const r = await ligado(eu)
    const ALERTA_FILA = { tipo: 'alerta', texto: 'Treinador: todos os filtrados chegaram ao nível 100; as vagas ficam com o topo da ordem' }
    ;(eu.pokemons[1] as Pk).level = 100
    r.relogio.t += 1000
    r.handlers.estado(eu)
    expect(r.relatos).not.toContainEqual(ALERTA_FILA)
    ;(eu.pokemons[2] as Pk).level = 100
    r.relogio.t += 1000
    r.handlers.estado(eu)
    r.relogio.t += 1000
    r.handlers.estado(eu)
    expect(r.relatos.filter((x: any) => x.tipo === 'alerta')).toEqual([ALERTA_FILA])
    expect(r.enviados).toEqual([])
  })

  // D1. A volta só termina com a conta explicitamente fora do Centro.
  it('volta com o estado sem o campo noCentro: manda o hunt.select', async () => {
    const eu = contaHunt({ huntSlug: null })
    delete eu.noCentro
    const viagem = { fase: 'voltar', huntSlug: 'rota-1', desde: 1, faseDesde: 1, nossa: true }
    const r = await ligado(eu, { storage: { hub_treinador_viagem: { viagem, ultimaIdaEm: 0 } } })
    expect(r.enviados).toEqual([{ t: 'hunt.select', slug: 'rota-1' }])
    expect((r.storage.hub_treinador_viagem as any).viagem).toMatchObject({ fase: 'voltar' })
  })

  it('volta com o estado sem o campo noCentro mas numa hunt: a ida termina sem hunt.select', async () => {
    const eu = contaHunt({ huntSlug: 'rota-1' })
    delete eu.noCentro
    const viagem = { fase: 'voltar', huntSlug: 'rota-1', desde: 1, faseDesde: 1, nossa: true }
    const r = await ligado(eu, { storage: { hub_treinador_viagem: { viagem, ultimaIdaEm: 0 } } })
    expect(r.enviados).toEqual([])
    expect((r.storage.hub_treinador_viagem as any).viagem).toBeNull()
  })

  // D2. centro.ir aplicado depois de a ida ser abandonada.
  it('ida abandonada com o centro.ir já enviado: a conta aparece no Centro e o Hub a leva de volta para a hunt', async () => {
    const eu = contaHunt()
    const r = await ligado(eu)
    expect(r.enviados).toEqual([{ t: 'centro.ir' }])
    r.relogio.t += 1000
    r.mudar({ hub_treinador_ativo: false }) // desligado com o centro.ir ainda sem resposta
    r.relogio.t += 16_000
    r.tr.ciclo() // o centro.ir venceu: a ida é encerrada
    expect((r.storage.hub_treinador_viagem as any).viagem).toBeNull()
    passo(r, eu, noCentro) // o servidor aplicou o centro.ir atrasado
    expect(r.enviados[r.enviados.length - 1]).toEqual({ t: 'hunt.select', slug: 'rota-1' })
  })

  it('ida abandonada: a conta no Centro depois de 60 s não é levada para a hunt', async () => {
    const eu = contaHunt()
    const r = await ligado(eu)
    r.relogio.t += 1000
    r.mudar({ hub_treinador_ativo: false })
    r.relogio.t += 16_000
    r.tr.ciclo()
    r.relogio.t += 60_000
    passo(r, eu, noCentro)
    expect(r.enviados).toEqual([{ t: 'centro.ir' }])
  })

  // D3. Guarda no passoEquipe.
  it('passoEquipe: vaga vazia com desejado null ou undefined = nenhum passo', () => {
    const { interno } = carregar()
    const eu = conta({ pokemons: [pk(3, 1)] })
    expect(interno.passoEquipe(eu, { equipe: { vagas: [{ slot: 4, atual: null, desejado: null, congelada: false }] } })).toBeNull()
    expect(interno.passoEquipe(eu, { equipe: { vagas: [{ slot: 4, atual: null, desejado: undefined, congelada: false }] } })).toBeNull()
  })

  // D4. Regra (d) nas vagas de treino.
  it('regra (d): todos em X ou acima, a vaga livre e a de quem saiu dos filtros recebem o topo da ordem', () => {
    const { interno } = carregar()
    const eu = conta({ activeId: 1, travados: [], pokemons: [
      pk(1, 300, { slot: 0 }), pk(3, 150, { slot: 3, shiny: true }), pk(5, 120), pk(6, 110), pk(7, 130)] })
    const pl = interno.planejar(eu, CFG({ equipe: true, equipeVagas: 2, shiny: 'sem' }), semNota)
    expect(pl.equipe.vagas.map((v: Pk) => [v.atual, v.desejado])).toEqual([[3, 6], [null, 5]])
    expect(pl.equipe.trocas).toBe(2)
    expect(pl.equipe.abaixo).toBe(0)
  })

  it('regra (d): vaga vazia sem nenhum candidato continua vazia', () => {
    const { interno } = carregar()
    const eu = conta({ activeId: 1, travados: [], pokemons: [pk(1, 300, { slot: 0 }), pk(5, 5)] })
    const pl = interno.planejar(eu, CFG({ equipe: true, equipeVagas: 1, equipeOrigem: 'colecao' }), semNota)
    expect(pl.equipe.vagas).toEqual([{ slot: 4, atual: null, desejado: null, congelada: false }])
    expect(pl.equipe.trocas).toBe(0)
    expect(interno.passoEquipe(eu, pl)).toBeNull()
  })
})
