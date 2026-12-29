import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'
import { GRADES_RI, normalizarRiAuto, ordemDosRamosRi, VOCACOES_RI } from '../../src/shared/rubinidle'

const CODIGO = readFileSync(join(__dirname, '../../modulos/rubinidle/auto.js'), 'utf8')

type Obj = Record<string, any>
type Ouvinte = (c: Record<string, { newValue?: unknown }>) => void

/** Um herói como o jogo mostra (RI.jogo.v.herois[voc]), sem nada a fazer. */
const heroi = (over: Obj = {}): Obj => ({
  em_campo: true, level: 8, xp: 0, xp_do_level: 100, pontos_livres: 0, outfit_ativa: null,
  nos: { lamina: [{ n: 1, ligado: true, pode_ligar: false }], muralha: [{ n: 1, ligado: false, pode_ligar: false }], furia: [{ n: 1, ligado: false, pode_ligar: false }] },
  equip: [], ...over
})
/** Um item como o jogo mostra na bolsa ou vestido. */
const item = (id: number, over: Obj = {}): Obj => ({
  id, espaco: 'arma', nome: `Item ${id}`, raridade: 'raro', forca: 10, dono: 'Knight', slots: 1, status: [{ stat: 'dano', bonus: 0.08 }], tier: 0,
  custo_do_sorteio: 5, pode_sortear: true, pode_abrir_slot: false, escondida: false, travado: false, melhor_que_o_vestido: false,
  reservado_para_tier: false, guardado_pelo_tier: false, pode_subir_tier: false, chance_do_tier: 1, custo_do_tier: { po: 10, moedas: 100 }, tier_maximo: 10, base: `base-${id}`, nunca_vende: false, com_o_tier: null, transferencias: [], ...over
})
/** A visão do jogo (RI.jogo.v) sem nada para a automação fazer; cada teste muda só o que interessa. */
const visao = (over: Obj = {}): Obj => ({
  conta: { fase_mais_alta: 5, moedas: 0, po: 0, lucky_stones: 0, monstros: 0, espacos: { tem: 1, maximo: 3, preco_do_proximo: 350, pode_comprar: false } },
  level_da_conta: 8, em_campo: ['Knight'], herois: { Knight: heroi() },
  grupo: { ordem: ['Knight'], pode_trocar: false, trocas: [], forca: 120 },
  bolsa: [], valiosos: [], vestir: { todos: 'ja_esta_com_o_melhor' },
  bags: { fila: [], fila_maxima: 10, cheia: false }, bau_espera: { pronto: false, prontos: 0 }, sub: { ativo: false, pode_abrir_bau: false },
  missoes: { diarias: [], semanais: [], a_receber: 0 }, legacy: { pontos_livres: 0, casas: [] },
  loja: { outfits: [], melhorias: [] }, bencaos: { aberta: false, lista: [] }, loja_de_bags: { preco: 500, pode: false },
  espaco: { casas: 40, usadas: 0, livres: 40, cheia: false, preco_da_proxima: 300, pode_comprar: false },
  sorteio_pendente: null, raid: { fichas: 0, aberta: null, ultima: null, loja: [] },
  eventos: { ligado: true, ativo: null, proximo_em_s: 200, vistos: 0, pegos: 0 },
  fase: { atual: 5, maxima: 5, regiao: 1, por_regiao: 10, auto: true, alvo: null, farmando: 0 },
  parede: { forca: 120, melhor_fase: null, por_regiao: [{ regiao: 1, fase: 10, fracao: 0.4 }] },
  golpe: { pronto: false, ativo_s: 0, espera_s: 60 }, resumo_de_volta: null, ...over
})
const luta = (tipo = 'comum', over: Obj = {}): Obj => ({ fase: 'lutando', onda: { tipo, raro_clicado: false, monstros: [{ tipo: 'comum', vida: 5 }] }, ...over })
const estado = (over: Obj = {}): Obj => ({ elenco: ['Knight', null, null], luta: luta(), bau_do_boss: { relogio_s: 0, regioes: {} }, ...over })
const conta = (over: Obj = {}): Obj => ({ ...visao().conta, ...over })

/** Nada sai da bolsa. */
const GUARDA = Object.fromEntries(GRADES_RI.map((g) => [g, 'guardar']))
/** Lucky Stone, segundo sorteio e Grand Sanguine vêm desmarcados: os testes dessa parte marcam. */
const evolui = { cfg: { evoluir: true } }
/** Sem nenhuma parte que gaste Mystic Dust. */
const semPo = { tier: false, status: false }
/** O Knight vestido com estes itens. */
const vestindo = (...itens: Obj[]): Obj => ({ Knight: heroi({ equip: itens.map((i) => ({ espaco: i.espaco, item: i })) }) })

/** Os números do jogo que as contas da automação usam: a árvore, os bônus sorteados e o que cada espaço sorteia. */
const numeros = (): Obj => ({
  bau_do_boss: { cargas_maximas: 3, recarga_horas: 4 },
  arvore: { nos: { Knight: { muralha: Array(8).fill({}), lamina: Array(8).fill({}), furia: Array(8).fill({}) } } },
  slots: { valores: [{ bonus: 0.02, peso: 1 }, { bonus: 0.06, peso: 1 }], por_espaco: { arma: ['dano'], elmo: ['vida'] } },
  equipamento: { espacos: { arma: { nome: 'arma' }, elmo: { nome: 'elmo' } } }
})
/** Quanto cada coisa multiplica a força no motor de mentira. */
const PESO: Obj = { lamina: 0.05, muralha: 0.02, furia: 0.02, dano: 1, vida: 0.1, arma: 1, elmo: 0.1 }
/**
 * O motor do jogo (window.MotorRubiniIdle) em miniatura: a força do grupo é um produto simples, então o "e se" da automação
 * tem resposta conferível à mão. A arma e o status de dano valem 10 vezes o elmo e o de vida. O ramo Ira só rende XP.
 */
const motor = (over: Obj = {}): Obj => ({
  chamadas: 0,
  timeDe(this: Obj, _n: Obj, e: Obj) { this.chamadas++; return e },
  forcaDoGrupo: (_n: Obj, e: Obj) => Object.values(e.herois as Obj).reduce((f: number, h: Obj) => {
    for (const r of ['lamina', 'muralha']) f *= 1 + PESO[r] * h.nos[r]
    for (const i of h.equip) if (i) { f *= 1 + PESO[i.espaco] * i.forca / 100; for (const s of i.status) if (s) f *= 1 + PESO[s.stat] * s.bonus }
    return f
  }, 100),
  ritmoDaFase: (_n: Obj, e: Obj, fase: number) => ({ vence: fase < e.fase.maxima, xp: fase * (1 + PESO.furia * e.herois.Knight.nos.furia) }),
  forcaDoTier: (_n: Obj, tier: number) => 1 + 0.06 * tier,
  ...over
})
/** O estado do servidor com o Knight vestido (os itens como o jogo guarda: null no espaço vazio). */
const comKnight = (nos: Obj, ...itens: Obj[]): Obj => ({ fase: { maxima: 5 }, herois: { Knight: { nos: { muralha: 0, lamina: 0, furia: 0, ...nos }, equip: itens.map((i) => ({ forca_base: i.forca, ...i })) } } })

interface Opcoes {
  /** O motor do jogo na página (sem ele, a automação usa as regras simples). */
  motor?: Obj
  cfg?: Obj; v?: Obj; e?: Obj; modo?: string; live?: Obj | null; semSorteio?: boolean; local?: Record<string, string>; pagina?: string; nick?: string
  /** Resposta do jogo a cada comando (padrão: aceita). */
  responde?: (c: Obj, jogo: Obj) => Obj | void
  bauDaLive?: (id: string) => Obj
}

/** Carrega o auto.js num contexto isolado, com o jogo, o servidor, o storage do Hub e o relógio falsos. */
async function carregar(o: Opcoes = {}) {
  const storage: Obj = o.cfg ? { hub_ri_auto: o.cfg } : {}
  const local: Record<string, string> = { ...o.local }
  const ouvintes: Ouvinte[] = []
  const reports: { tipo: string; texto: string }[] = []
  const comandos: Obj[] = []      // pelo caminho dos botões (RI.jogo.cmd)
  const silenciosos: Obj[] = []   // pelo RI.mandaOSorteio (sem animação)
  const pedidosLive: string[] = []
  const noTutorial: [Obj, Obj][] = []
  const ouvintesEvento: ((ev: Obj) => void)[] = []
  const cliques: Record<string, ((e: Obj) => void)[]> = {}
  const mundo = { t: 1_000_000, modo: o.modo ?? 'servidor', fila: [] as Obj[], live: (o.live ?? null) as Obj | null, meta: null as Obj | null, recomecou: 0, pulsos: 0, seguraSorteio: false, presos: [] as (() => void)[] }
  let timers: { em: number; fn: () => void }[] = []
  const responde = (c: Obj): Obj => ({ ok: true, motivo: null, eventos: [], ...(o.responde?.(c, jogo) ?? {}) })
  const jogo: Obj = {
    v: visao(o.v), e: estado(o.e), N: numeros(), ui: {},
    cmd: (c: Obj, calado?: boolean) => { expect(calado).toBe(true); comandos.push(structuredClone(c)); return responde(c) },
    fechaVolta() { jogo.v.resumo_de_volta = null; comandos.push({ tipo: '(fechaVolta)' }) },
    fechaAchado() { jogo.ui.achado = null; comandos.push({ tipo: '(fechaAchado)' }) }
  }
  const RI: Obj = {
    jogo, ouvintesDeComando: [(c: Obj, r: Obj) => noTutorial.push([c, r])],
    aoEvento: (f: (ev: Obj) => void) => { ouvintesEvento.push(f) },
    pedeUmPulso: () => { mundo.pulsos++ }
  }
  if (!o.semSorteio) RI.mandaOSorteio = (c: Obj, h: Obj) => {
    silenciosos.push(structuredClone(c))
    const chega = () => h.chegou(responde(c))
    if (mundo.seguraSorteio) mundo.presos.push(chega); else chega()
  }
  const SITE = {
    sessao: { estado: () => ({ de_verdade: !!o.nick, nick: o.nick ?? null }) },
    jogoNoServidor: {
      modo: () => mundo.modo, live: () => mundo.live, metaDaLive: () => mundo.meta,
      recomecou: () => mundo.recomecou, viuORecomeco: () => { mundo.recomecou = 0; comandos.push({ tipo: '(viuORecomeco)' }) }, _fila: () => mundo.fila.slice(),
      pegaOBau: (id: string) => { pedidosLive.push(id); return Promise.resolve(o.bauDaLive?.(id) ?? { ok: true, motivo: null, ganhou: 0 }) }
    }
  }
  const portao = { cliques: 0, click() { this.cliques++ } }
  const doc: Obj = {
    getElementById: (id: string) => (id === 'portao-login-entrar' && (mundo.modo === 'sem_login' || mundo.modo === 'sessao_caiu') ? portao : null),
    querySelector: () => null, addEventListener: (t: string, f: (e: Obj) => void) => { (cliques[t] ??= []).push(f) }
  }
  const chrome = {
    storage: {
      local: {
        get: (k: string) => Promise.resolve(k in storage ? { [k]: structuredClone(storage[k]) } : {}),
        set: (x: Obj) => { Object.assign(storage, structuredClone(x)); return Promise.resolve() }
      },
      onChanged: { addListener: (cb: Ouvinte) => { ouvintes.push(cb) } }
    }
  }
  const ctx: Obj = {
    document: doc, chrome, location: { pathname: o.pagina ?? '/jogo/jogo.html' },
    localStorage: { getItem: (k: string) => local[k] ?? null, setItem: (k: string, v: string) => { local[k] = String(v) }, removeItem: (k: string) => { delete local[k] } },
    idleHub: { report: (r: { tipo: string; texto: string }) => reports.push({ ...r }) },
    setTimeout: (fn: () => void, ms: number) => { timers.push({ em: mundo.t + ms, fn }); return timers.length }, clearTimeout: () => {},
    console: { ...console, warn: () => {} }, Date: { now: () => mundo.t }, Math: Object.assign(Object.create(Math), { random: () => 0 })
  }
  if (o.pagina) { doc.querySelector = (s: string) => (s === 'iframe.jogo-quadro' ? { contentWindow: { RI, SITE, document: doc, MotorRubiniIdle: o.motor } } : null) }
  else { ctx.RI = RI; ctx.SITE = SITE; ctx.MotorRubiniIdle = o.motor }
  ctx.globalThis = ctx
  ctx.window = ctx
  vm.createContext(ctx)
  vm.runInContext(CODIGO, ctx)
  const folga = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)) }
  /** Anda o relógio rodando os setTimeout na hora certa. */
  const passar = async (ms: number) => {
    const fim = mundo.t + ms
    for (;;) {
      const prox = timers.filter((x) => x.em <= fim).sort((a, b) => a.em - b.em)[0]
      if (!prox) break
      timers = timers.filter((x) => x !== prox)
      mundo.t = Math.max(mundo.t, prox.em)
      prox.fn()
      await folga()
    }
    mundo.t = fim
  }
  await folga()
  const salvar = (cfg: Obj) => { storage.hub_ri_auto = cfg; for (const f of ouvintes) f({ hub_ri_auto: { newValue: cfg } }) }
  const evento = (ev: Obj) => { for (const f of ouvintesEvento) f(ev) }
  const clicar = (isTrusted = true) => { for (const f of cliques.pointerdown ?? []) f({ isTrusted }) }
  return { ctx, interno: ctx.__bogoRI._interno, jogo, mundo, storage, local, reports, comandos, silenciosos, pedidosLive, noTutorial, portao, RI, passar, salvar, evento, clicar }
}
type Carga = Awaited<ReturnType<typeof carregar>>
/** Só a decisão, sem mandar nada. */
async function decide(v: Obj, o: { cfg?: Obj; e?: Obj; mem?: Obj; pausado?: boolean; meta?: Obj; motor?: Obj } = {}) {
  const c = await carregar()
  const x = { v: visao(v), e: estado(o.e), N: c.jogo.N, M: o.motor, cfg: normalizarRiAuto(o.cfg), mem: { ...c.interno.memVazia(), ...o.mem }, t: c.mundo.t, pausado: !!o.pausado, meta: o.meta ?? null }
  const r = c.interno.proximo(x)
  return r ? r.cmd : null
}

describe('rubinidle/auto.js: a cópia da config no script', () => {
  it('valida igual a src/shared/rubinidle.ts (o script não importa nada)', async () => {
    const { interno } = await carregar()
    const casos = [undefined, null, {}, { ligado: false, raid: false, sobra: { comum: 'desmanchar', epico: 'guardar', sanguine: 'vender' }, furia: 'sempre', avisoItem: 'epico', reserva: 900.6 },
      { reserva: -1, trio: ['Monk', 'x', 'Monk'], ramo: { Druid: 'cura', Knight: 'gelo' }, sobra: 1 },
      { evoluir: true, hunt: 'indicada' }, { hunt: 'mista' }, { evoluir: 1, melhorar: true, avancar: false }, { hunt: 'x', avancar: true },
      { hunt: 'forte', tier: false }, { v: 2, hunt: 'forte', status: false }, { v: 1, hunt: 'forte' }, { v: '2', hunt: 'forte' },
      { ramo: { Knight: 'lamina', Monk: 'vento' } }, { v: 2, ramo: { Knight: 'lamina', Monk: 'vento', Druid: 'auto' } }]
    for (const c of casos) expect(JSON.parse(JSON.stringify(interno.normalizar(c)))).toEqual(normalizarRiAuto(c))
    for (const voc of VOCACOES_RI) for (const r of ['auto', 'lamina', 'vento', 'gelo', 'x']) expect([...interno.ordemDosRamos(voc, r)]).toEqual(ordemDosRamosRi(voc, r))
  })
})

describe('rubinidle/auto.js: o que aparece na faixa e tem hora para acabar', () => {
  it('pega sozinho o que cai no chão (baú perdido, brilho azul, altar, ladrão), sem nenhuma config gravada', async () => {
    for (const tipo of ['bau_perdido', 'poeira', 'altar', 'ladrao']) {
      const c = await carregar({ v: { eventos: { ligado: true, ativo: { id: 1, tipo, resta_s: 20 }, vistos: 1 } } })
      await c.passar(2000)
      expect(c.comandos).toEqual([{ tipo: 'clicar_evento' }])
    }
  })
  it('clica no monstro raro uma vez, enquanto ele está vivo', async () => {
    const raro = (over: Obj = {}) => ({ luta: luta('raro', { onda: { tipo: 'raro', raro_clicado: false, monstros: [{ tipo: 'raro', vida: 9 }], ...over } }) })
    expect(await decide({}, { e: raro() })).toEqual({ tipo: 'clicar_no_raro' })
    expect(await decide({}, { e: raro({ raro_clicado: true }) })).toBeNull()
    expect(await decide({}, { e: raro({ monstros: [{ tipo: 'raro', vida: 0 }] }) })).toBeNull()
    expect(await decide({}, { e: { luta: { fase: 'andando', onda: null } } })).toBeNull()
  })
  it('entra na Raid, antes de qualquer outra coisa', async () => {
    const v = { raid: { aberta: { id: 3, fase: 'entrada', pode_entrar: true, entrou: false } }, eventos: { ativo: { id: 1, tipo: 'altar' } }, bags: { fila: [1] } }
    expect(await decide(v)).toEqual({ tipo: 'entrar_na_raid' })
    expect(await decide(v, { cfg: { raid: false } })).toEqual({ tipo: 'clicar_evento' })
    expect(await decide(v, { cfg: { raid: false, chao: false } })).toEqual({ tipo: 'abrir_bag', todas: true })
  })
  it('fúria: no boss; na raid guarda para a luta; parada há muito tempo, usa na onda comum', async () => {
    const pronto = { golpe: { pronto: true } }
    const usa = { tipo: 'usar_golpe' }
    expect(await decide(pronto, { e: { luta: luta('boss') } })).toEqual(usa)
    expect(await decide(pronto)).toBeNull()
    expect(await decide(pronto, { cfg: { furia: 'sempre' } })).toEqual(usa)
    expect(await decide(pronto, { cfg: { furia: 'desligada' }, e: { luta: luta('boss') } })).toBeNull()
    expect(await decide(pronto, { mem: { furiaDesde: 1_000_000 - 6 * 60_000 } })).toEqual(usa)
    expect(await decide({ ...pronto, fase: { ...visao().fase, farmando: 4, alvo: 5 } })).toEqual(usa)
    const raid = (fase: string) => ({ ...pronto, raid: { aberta: { id: 1, fase, entrou: true, pode_entrar: false } } })
    expect(await decide(raid('entrada'), { e: { luta: luta('boss') } })).toBeNull()
    expect(await decide(raid('luta'), { e: { luta: { fase: 'parado' } } })).toEqual(usa)
  })
})

describe('rubinidle/auto.js: Meta da live', () => {
  const pronto = { golpe: { pronto: true }, frenesi: { fixo: true, ligado: false } }
  const usa = { tipo: 'usar_golpe' }
  it('enquanto a galera enche a barra, a Fúria sai assim que fica pronta (cada uso soma); com o Berserk ligado, volta a esperar o boss', async () => {
    const meta = { parte: 0.4 }
    expect(await decide(pronto, { meta })).toEqual(usa)
    expect(await decide(pronto)).toBeNull()
    expect(await decide({ ...pronto, frenesi: { fixo: true, ligado: true } }, { meta })).toBeNull()
    expect(await decide(pronto, { meta, cfg: { furia: 'desligada' } })).toBeNull()
    const raid = { ...pronto, raid: { aberta: { id: 1, fase: 'entrada', entrou: true, pode_entrar: false } } }
    expect(await decide(raid, { meta })).toBeNull() // guarda para a luta da Raid
  })
  it('lê a meta do servidor do jogo', async () => {
    const c = await carregar({ v: pronto })
    await c.passar(4000)
    expect(c.comandos).toEqual([])
    c.mundo.meta = { parte: 0.4 }
    await c.passar(2000)
    expect(c.comandos).toEqual([usa])
  })
})

describe('rubinidle/auto.js: abrir, receber e equipar', () => {
  it('abre todas as bags, o baú com espera e o baú de sub; recebe as missões', async () => {
    expect(await decide({ bags: { fila: [{ id: 1 }, { id: 2 }] } })).toEqual({ tipo: 'abrir_bag', todas: true })
    expect(await decide({ bau_espera: { pronto: true, prontos: 1 } })).toEqual({ tipo: 'abrir_bau_de_espera' })
    expect(await decide({ sub: { ativo: true, pode_abrir_bau: true } })).toEqual({ tipo: 'abrir_bau_de_sub' })
    expect(await decide({ missoes: { diarias: [], a_receber: 2 } })).toEqual({ tipo: 'receber_missoes' })
    expect(await decide({ bags: { fila: [1] }, missoes: { diarias: [], a_receber: 1 } }, { cfg: { abrir: false, missoes: false } })).toBeNull()
  })
  it('Baú do Campeão: abre perto da fase mais alta (a grade vem da fase atual); longe dela, só com 5 guardados', async () => {
    const v = (baus_prontos: number, atual: number, maxima = 20) => ({ campeao: { pedacos: 40, por_bau: 40, baus_prontos, itens_do_bau: 2 }, fase: { ...visao().fase, atual, maxima, auto: true } })
    const abre = { tipo: 'abrir_bau_do_campeao' }
    expect(await decide(v(1, 20))).toEqual(abre)
    expect(await decide(v(1, 19))).toEqual(abre)
    expect(await decide(v(4, 12))).toBeNull()
    expect(await decide(v(5, 12))).toEqual(abre)
    expect(await decide(v(5, 12), { mem: { viagem: { regiao: 1, fase: 12, volta: 20, ate: 9e9 } }, cfg: { bauBoss: false } })).toBeNull() // no mapa do Baú do boss
    expect(await decide(v(0, 20))).toBeNull()
    expect(await decide(v(1, 20), { cfg: { abrir: false } })).toBeNull()
    expect(await decide({ campeao: null })).toBeNull()
  })
  it('Baú do Campeão: vai sem a cena de abertura e conta como abertura', async () => {
    const c = await carregar({ v: { campeao: { baus_prontos: 1 } }, responde: (_x, jogo) => { jogo.v.campeao.baus_prontos = 0 } })
    await c.passar(20_000)
    expect(c.silenciosos).toEqual([{ tipo: 'abrir_bau_do_campeao' }])
    expect(c.storage.hub_ri_estado).toMatchObject({ feito: { abertos: 1 }, msg: 'abri o Baú do Campeão' })
  })
  it('missão do dia que ia ficar aberta: troca por outra, com até 25% das moedas livres', async () => {
    const dia = (abertas: string[], troca: Obj = { pode: true, preco: 100, restam: 1 }) => ({
      conta: conta({ moedas: 1000 }),
      missoes: { a_receber: 0, troca, diarias: ['bosses', 'desmanchar', 'equipar', 'sortear'].map((t) => ({ id: 'dia-' + t, tarefa: t, fechada: !abertas.includes(t) })) }
    })
    const troca = (t: string) => ({ tipo: 'trocar_missao', id: 'dia-' + t })
    // Vestir algo melhor depende da sorte: troca só quando é a única que falta.
    expect(await decide(dia(['equipar']))).toEqual(troca('equipar'))
    expect(await decide(dia(['bosses', 'equipar']))).toBeNull()
    // Desmanchar fica presa quando nenhuma raridade escolhida vira pó.
    expect(await decide(dia(['bosses', 'desmanchar']))).toBeNull()
    expect(await decide(dia(['bosses', 'desmanchar']), { cfg: { sobra: GUARDA } })).toEqual(troca('desmanchar'))
    expect(await decide(dia(['bosses', 'desmanchar']), { cfg: { sobra: { ...GUARDA, dourado: 'desmanchar' } } })).toEqual(troca('desmanchar')) // cai pouco demais
    expect(await decide(dia(['bosses', 'desmanchar']), { cfg: { sobra: { ...GUARDA, incomum: 'desmanchar' } } })).toBeNull()
    // Sortear um status fica presa quando nada sorteia, ou quando é a única que falta e não há status vazio.
    expect(await decide(dia(['bosses', 'sortear']), { cfg: semPo })).toEqual(troca('sortear'))
    for (const cfg of [{ ...semPo, evoluir: true }, {}]) expect(await decide(dia(['bosses', 'sortear']), { cfg })).toBeNull()
    expect(await decide(dia(['sortear']))).toEqual(troca('sortear'))
    expect(await decide(dia(['sortear']), { cfg: { evoluir: true } })).toBeNull()
    expect(await decide({ ...dia(['sortear']), herois: vestindo(item(1, { status: [null], custo_do_sorteio: 30 })) })).toBeNull() // falta só o pó
    expect(await decide(dia(['equipar'], { pode: false, preco: 100, restam: 0 }))).toBeNull()
    expect(await decide(dia(['equipar'], { pode: true, preco: 300, restam: 1 }))).toBeNull()
    expect(await decide(dia(['equipar']), { cfg: { missoes: false } })).toBeNull()
  })
  it('veste o melhor quando o jogo diz que há algo melhor', async () => {
    expect(await decide({ vestir: { todos: null } })).toEqual({ tipo: 'vestir_o_melhor' })
    expect(await decide({ vestir: { todos: null } }, { cfg: { equipar: false } })).toBeNull()
  })
  const pedePo = { missoes: { diarias: [{ tarefa: 'desmanchar', fechada: false }], a_receber: 0 } }
  it('o que sobra, no automático: vende; falta pó para a próxima melhoria (ou a missão pede), vira pó, também o Common', async () => {
    const sobra = { bolsa: [item(1), item(2, { raridade: 'comum' })] }
    const vende = { tipo: 'vender_lista', ids: [1, 2], perguntou: true }, desmancha = { ...vende, tipo: 'desmanchar_lista' }
    expect(await decide(sobra)).toEqual(vende)
    const slotVazio = { herois: vestindo(item(9, { status: [null], custo_do_sorteio: 30 })) }
    expect(await decide({ ...sobra, ...slotVazio })).toEqual(desmancha)
    expect(await decide({ ...sobra, ...slotVazio }, { cfg: semPo })).toEqual(vende) // ninguém usa o pó
    expect(await decide({ ...sobra, ...slotVazio }, { cfg: { status: false } })).toEqual(vende)
    expect(await decide({ ...sobra, ...slotVazio, conta: conta({ po: 30 }) })).toEqual(vende) // já tem o pó: o sorteio vem depois
    const peloTier = { herois: vestindo(item(9, { base: 'espada', custo_do_tier: { po: 50, moedas: 0 } })), bolsa: [...sobra.bolsa, item(3, { base: 'espada', guardado_pelo_tier: true })] }
    expect(await decide(peloTier)).toEqual(desmancha) // e o igual que o tier vai gastar fica
    expect(await decide({ ...sobra, ...pedePo }, { cfg: semPo })).toEqual(desmancha)
  })
  it('o que sobra, por raridade: cada item sai (ou fica) como foi escolhido para a raridade dele', async () => {
    const bolsa = [item(1, { raridade: 'comum' }), item(2, { raridade: 'raro' }), item(3, { raridade: 'incomum' }), item(4, { raridade: 'epico' }), item(5, { raridade: 'dourado' }), item(6, { raridade: 'comum' })]
    const cfg = { sobra: { comum: 'desmanchar', incomum: 'desmanchar', raro: 'vender', epico: 'guardar', dourado: 'guardar' } }
    expect(await decide({ bolsa }, { cfg })).toEqual({ tipo: 'desmanchar_lista', ids: [1, 3, 6], perguntou: true })
    expect(await decide({ bolsa: bolsa.filter((i) => ![1, 3, 6].includes(i.id)) }, { cfg })).toEqual({ tipo: 'vender_lista', ids: [2], perguntou: true })
    expect(await decide({ bolsa: [bolsa[3], bolsa[4]] }, { cfg })).toBeNull()
    expect(await decide({ bolsa: [bolsa[4]] }, { cfg: { sobra: { dourado: 'desmanchar' } } })).toEqual({ tipo: 'desmanchar_lista', ids: [5], perguntou: true })
  })
  it('o "Vender sozinho" do jogo (de fábrica, todo Common que chega) só fica ligado até onde a escolha também é vender', async () => {
    const jogo = (ate: string | null, pode_ate = 'comum') => ({ vender_sozinho: { ate, pode_ate, grades: ['comum', 'incomum', 'raro', 'epico'] } })
    const ajusta = (ate: string | null) => ({ tipo: 'ajustar', vender_sozinho_ate: ate })
    // No automático quem decide é a automação (o Common vira pó quando falta pó). Sem usar pó para nada, vira moeda, menos com a missão do dia.
    for (const over of [{}, pedePo, { conta: conta({ po: 9999 }) }]) {
      expect(await decide({ ...jogo('comum'), ...over })).toEqual(ajusta(null))
      expect(await decide({ ...jogo(null), ...over })).toBeNull()
    }
    expect(await decide(jogo('comum'), { cfg: semPo })).toBeNull()
    expect(await decide({ ...jogo('comum'), ...pedePo }, { cfg: semPo })).toEqual(ajusta(null))
    expect(await decide(jogo(null), { cfg: semPo })).toEqual(ajusta('comum'))
    const desmancha = { cfg: { sobra: { comum: 'desmanchar' } } }
    expect(await decide(jogo('comum'), desmancha)).toEqual(ajusta(null))
    expect(await decide(jogo(null), desmancha)).toBeNull()
    expect(await decide(jogo('comum'), { cfg: { sobra: GUARDA } })).toEqual(ajusta(null))
    const vende = { cfg: { sobra: { comum: 'vender', incomum: 'vender', raro: 'guardar', epico: 'vender' } } }
    expect(await decide(jogo('comum'), vende)).toBeNull()
    expect(await decide(jogo(null), vende)).toEqual(ajusta('comum'))
    expect(await decide(jogo('comum', 'epico'), vende)).toEqual(ajusta('incomum')) // sub: para antes da raridade guardada
    // Vale também com o jogador mexendo: as bags continuam abrindo, e o jogo venderia o que sai delas.
    expect(await decide(jogo('comum'), { ...desmancha, pausado: true })).toEqual(ajusta(null))
  })
  it('a melhoria "abrir sozinho" do jogo vende tudo o que não veste: nunca é comprada e, se a conta já tem, fica desligada', async () => {
    const v = (ligado: boolean, tem = true) => ({
      ajustes: { abrir_sozinho: ligado }, loja: { outfits: [], melhorias: [{ id: 'abrir_sozinho', preco: 1, tem }] }, conta: conta({ moedas: 1000 })
    })
    expect(await decide(v(true))).toEqual({ tipo: 'ajuste', chave: 'abrir_sozinho', valor: false })
    expect(await decide(v(false))).toBeNull()
    expect(await decide(v(true, false))).toBeNull() // sem a melhoria a opção não faz nada
    expect(await decide(v(true), { cfg: { abrir: false } })).toBeNull() // é o jogo que abre: fica como está
    expect(await decide(v(true), { cfg: { sobra: Object.fromEntries(GRADES_RI.map((g) => [g, 'vender'])) } })).toBeNull()
  })
  it('manda no máximo 60 itens por vez e conta quantos vendeu e desmanchou', async () => {
    const bolsa = Array.from({ length: 70 }, (_, i) => item(i + 1, { raridade: 'comum' }))
    const c = await carregar({ v: { bolsa }, cfg: { sobra: { comum: 'desmanchar', raro: 'vender' } },
      responde: (x, jogo) => { if (x.ids) jogo.v.bolsa = jogo.v.bolsa.filter((i: Obj) => !x.ids.includes(i.id)) } })
    await c.passar(4000)
    expect(c.comandos.map((x) => [x.tipo, x.ids.length])).toEqual([['desmanchar_lista', 60], ['desmanchar_lista', 10]])
    c.jogo.v.bolsa = [item(90)]
    await c.passar(20_000)
    expect(c.storage.hub_ri_estado.feito).toMatchObject({ desmanchados: 70, vendidos: 1 })
  })
  it('nunca vende nem desmancha: item melhor que o vestido, único, com cadeado, da lista "Nunca vender" do jogo, ou de grade secreta', async () => {
    const tudo = { sobra: Object.fromEntries(GRADES_RI.map((g) => [g, 'desmanchar'])) }
    for (const over of [{ melhor_que_o_vestido: true }, { unico: true }, { travado: true }, { nunca_vende: true }, { escondida: true, raridade: 'sanguine' }, { raridade: 'sanguine' }]) {
      expect(await decide({ bolsa: [item(1, over)] })).toBeNull()
      expect(await decide({ bolsa: [item(1, over)] }, { cfg: tudo })).toBeNull()
    }
  })
  it('o igual que o jogo guarda para subir tier: fica enquanto a automação sobe tier (sem isso ele só enchia a bolsa)', async () => {
    const igual = { bolsa: [item(1, { reservado_para_tier: true, guardado_pelo_tier: true })] }
    const cfg = { sobra: { raro: 'desmanchar' } }
    expect(await decide(igual, { cfg })).toBeNull()
    expect(await decide(igual, { cfg: { ...cfg, tier: false } })).toEqual({ tipo: 'desmanchar_lista', ids: [1], perguntou: true })
    expect(await decide(igual, { cfg: { tier: false } })).toEqual({ tipo: 'vender_lista', ids: [1], perguntou: true })
    expect(await decide(igual, { cfg: { tier: false, sobra: GUARDA } })).toBeNull()
  })
  it('o que o jogo guarda por outro motivo: serve a um herói fora do grupo fica; Legendary só sai com escolha explícita', async () => {
    const desmancha = { cfg: { tier: false, sobra: { raro: 'desmanchar', dourado: 'desmanchar' } } }
    expect(await decide({ bolsa: [item(1, { guardado_pelo_tier: true, serve_a_quem_esta_fora: true })] }, desmancha)).toBeNull()
    const lenda = { bolsa: [item(1, { raridade: 'dourado', guardado_pelo_tier: true })] }
    expect(await decide(lenda, { cfg: { tier: false } })).toBeNull()
    expect(await decide(lenda, desmancha)).toEqual({ tipo: 'desmanchar_lista', ids: [1], perguntou: true })
  })
  it('a venda vai confirmada (o jogo pergunta nos itens bons), então o que a pergunta protegia fica de fora aqui', async () => {
    const epico = item(1, { raridade: 'epico', pede_certeza: true })
    expect(await decide({ bolsa: [epico] })).toEqual({ tipo: 'vender_lista', ids: [1], perguntou: true })
    // Num conjunto salvo pelo jogador, em qualquer herói.
    const conjuntos = [{ n: 0, salvo: true, itens: [1, 7] }, { n: 1, salvo: false, itens: null }]
    expect(await decide({ bolsa: [epico], herois: { Knight: heroi(), Monk: heroi({ em_campo: false, conjuntos }) } })).toBeNull()
    // Com o sorteio de status esperando a escolha.
    expect(await decide({ bolsa: [epico], sorteio_pendente: { id: 1, novo: { bonus: 1 }, antigo: { bonus: 2 } } })).toBeNull()
    // Item com tier não sai junto do resto, nem com o tier ainda por passar adiante.
    for (const cfg of [{}, { evoluir: true }]) expect(await decide({ bolsa: [item(1, { tier: 3 })] }, { cfg })).toBeNull()
  })
})

describe('rubinidle/auto.js: crescer', () => {
  it('compra o espaço de herói e preenche os vazios com o trio, sem trocar quem já joga', async () => {
    const espacos = { tem: 2, maximo: 3, preco_do_proximo: 700, pode_comprar: true }
    expect(await decide({ conta: conta({ moedas: 700, espacos }) }, { e: { elenco: ['Knight', 'Monk', null] } })).toEqual({ tipo: 'comprar_espaco' })
    expect(await decide({ conta: conta({ espacos: { ...espacos, pode_comprar: false } }) })).toEqual({ tipo: 'trocar_heroi', espaco: 1, vocacao: 'Sorcerer' })
    expect(await decide({ conta: conta({ espacos: { ...espacos, pode_comprar: false } }) }, { e: { elenco: ['Sorcerer', null, null] } }))
      .toEqual({ tipo: 'trocar_heroi', espaco: 1, vocacao: 'Knight' })
    expect(await decide({ conta: conta({ espacos: { ...espacos, pode_comprar: false } }) }, { e: { elenco: ['Monk', 'Paladin', null] } })).toBeNull()
  })
  const nos = (lamina: boolean, muralha: boolean, furia = true) => ({ lamina: [{ n: 1, pode_ligar: lamina }], muralha: [{ n: 1, pode_ligar: muralha }], furia: [{ n: 1, pode_ligar: furia }] })
  const gasta = (ramo: string) => ({ tipo: 'gastar_ponto', vocacao: 'Knight', ramo })
  it('gasta os pontos no ramo escolhido e passa para o próximo quando ele fecha; no automático sem o motor do jogo, na ordem padrão', async () => {
    const v = (a: boolean, b: boolean) => ({ herois: { Knight: heroi({ pontos_livres: 1, nos: nos(a, b) }) } })
    expect(await decide(v(true, true))).toEqual(gasta('lamina'))
    expect(await decide(v(false, true))).toEqual(gasta('muralha'))
    expect(await decide(v(true, true), { cfg: { ramo: { Knight: 'furia' } } })).toEqual(gasta('furia'))
    expect(await decide({ herois: { Knight: heroi(), Monk: heroi({ em_campo: false, pontos_livres: 3, nos: nos(true, true) }) } })).toBeNull()
  })
  it('árvore automática: gasta no ramo que falta para a divisão que mais fortalece (Power e XP, nas contas do próprio jogo)', async () => {
    const v = { herois: { Knight: heroi({ pontos_livres: 1, nos: nos(true, true) }) } }
    // No motor de mentira, cada ponto na Lâmina rende mais que nas outras duas.
    expect(await decide(v, { motor: motor(), e: comKnight({ lamina: 2 }) })).toEqual(gasta('lamina'))
    const xp = motor({ ritmoDaFase: (_n: Obj, e: Obj, fase: number) => ({ vence: fase < 5, xp: fase * (1 + e.herois.Knight.nos.furia) }) })
    expect(await decide(v, { motor: xp, e: comKnight({}) })).toEqual(gasta('furia'))
    // Com o ramo escolhido no editor, nada de conta.
    const m = motor()
    expect(await decide(v, { motor: m, e: comKnight({}), cfg: { ramo: { Knight: 'muralha' } } })).toEqual(gasta('muralha'))
    expect(m.chamadas).toBe(0)
  })
  it('árvore automática: refaz (é de graça no jogo) quando outra divisão deixa o grupo mais forte, e gasta os pontos no lugar certo', async () => {
    const refaz = { tipo: 'refazer_arvore', vocacao: 'Knight' }
    expect(await decide({}, { motor: motor(), e: comKnight({ muralha: 4 }) })).toEqual(refaz)
    expect(await decide({}, { motor: motor(), e: comKnight({ lamina: 4 }) })).toBeNull()
    expect(await decide({}, { motor: motor(), e: comKnight({ muralha: 4 }), cfg: { ramo: { Knight: 'muralha' } } })).toBeNull() // escolhida: não mexe
    expect(await decide({}, { motor: motor(), e: comKnight({ muralha: 4 }), cfg: { pontos: false } })).toBeNull()
    expect(await decide({}, { motor: motor(), e: { ...comKnight({ muralha: 4 }), luta: luta('boss') } })).toBeNull() // no meio de um boss, não
    expect(await decide({}, { e: comKnight({ muralha: 4 }) })).toBeNull() // página sem o motor
    const c = await carregar({ motor: motor(), e: comKnight({ muralha: 3 }), responde: (x, jogo) => {
      const h = jogo.v.herois.Knight, n = jogo.e.herois.Knight.nos
      if (x.tipo === 'refazer_arvore') { h.pontos_livres = 3; h.nos = nos(true, true); Object.assign(n, { muralha: 0, lamina: 0, furia: 0 }) }
      if (x.tipo === 'gastar_ponto') { h.pontos_livres--; n[x.ramo]++ }
    } })
    await c.passar(20_000)
    expect(c.comandos).toEqual([refaz, gasta('lamina'), gasta('lamina'), gasta('lamina')])
    expect(c.storage.hub_ri_estado.msg).toBe('gastei um ponto de Knight')
  })
  it('árvore automática: a conta (pesada) só se repete com ponto novo ou meia hora depois', async () => {
    const m = motor()
    const c = await carregar({ motor: m, e: comKnight({ lamina: 4 }) })
    await c.passar(4000)
    const umaVez = m.chamadas
    expect(umaVez).toBeGreaterThan(0)
    await c.passar(29 * 60_000)
    expect(m.chamadas).toBe(umaVez)
    await c.passar(2 * 60_000)
    expect(m.chamadas).toBe(umaVez * 2)
  })
  it('árvore automática: motor que o jogo mudou não derruba a parte; os pontos saem na ordem padrão', async () => {
    const quebrado = motor({ timeDe: () => { throw new Error('mudou') } })
    const v = { herois: { Knight: heroi({ pontos_livres: 1, nos: nos(true, true) }) } }
    expect(await decide(v, { motor: quebrado, e: comKnight({}) })).toEqual(gasta('lamina'))
    expect(await decide({}, { motor: quebrado, e: comKnight({ muralha: 4 }) })).toBeNull()
  })
  it('Legacy: acende a casa que mais fortalece por ponto; dano e vida só contam até o teto do jogo', async () => {
    const casas = [{ i: 0, custo: 1, acesa: true, efeito: { dano: 0.13 } }, { i: 1, custo: 1, pode_acender: true, efeito: { moedas: 0.02 } },
      { i: 2, custo: 3, pode_acender: true, efeito: { xp: 0.06 } }, { i: 3, custo: 1, pode_acender: true, efeito: { dano: 0.04 } }, { i: 4, custo: 1, efeito: { dano: 0.09 } }]
    const legacy = (teto_de_forca: number, pontos_livres = 3) => ({ legacy: { pontos_livres, teto_de_forca, casas } })
    expect(await decide(legacy(0.5))).toEqual({ tipo: 'acender_casa', i: 3 })
    expect(await decide(legacy(0.14))).toEqual({ tipo: 'acender_casa', i: 2 }) // do dano, só 1% ainda conta
    expect(await decide(legacy(0.5, 0))).toBeNull()
    // Todas iguais: a mais perto do centro (de lá se chega a todos os lados).
    const iguais = [[1, 0, 4], [2, 4, 2], [3, 5, 4]].map(([i, x, y]) => ({ i, x, y, custo: 1, pode_acender: true, efeito: { vida: 0.01 } }))
    expect(await decide({ legacy: { pontos_livres: 1, teto_de_forca: 0.15, centro: { x: 4, y: 4 }, casas: iguais } })).toEqual({ tipo: 'acender_casa', i: 3 })
  })
  it('arruma a ordem do grupo só quando a força melhora de verdade', async () => {
    const g = (depois: number) => ({ grupo: { pode_trocar: true, trocas: [{ a: 0, b: 1, forca_antes: 1000, forca_depois: depois }] } })
    expect(await decide(g(1100))).toEqual({ tipo: 'trocar_lugar', a: 0, b: 1 })
    expect(await decide(g(1000.5))).toBeNull()
  })
})

describe('rubinidle/auto.js: tier e primeiro sorteio do status (Mystic Dust)', () => {
  const s = (bonus: number, stat = 'dano') => ({ stat, bonus })
  /** Um vestido com o próximo tier a `po` e `moedas`, e o igual que ele gasta na bolsa. */
  const arma = (over: Obj = {}) => item(1, { base: 'espada', forca: 100, custo_do_tier: { po: 20, moedas: 100 }, ...over })
  const elmo = (over: Obj = {}) => item(2, { base: 'capuz', espaco: 'elmo', forca: 100, custo_do_tier: { po: 20, moedas: 100 }, ...over })
  const daEspada = item(11, { base: 'espada', guardado_pelo_tier: true }), doCapuz = item(12, { base: 'capuz', espaco: 'elmo', guardado_pelo_tier: true })
  const rico = conta({ moedas: 100_000, po: 1000 })
  const sobe = (id: number, gasta: number, po = 20) => ({ tipo: 'subir_tier', id, gasta, po })
  const sorteia = (id: number, slot: number) => ({ tipo: 'sortear_status', id, slot })

  it('já vem ligado: enche o status vazio, sobe o tier e passa o tier adiante, sem tocar na Lucky Stone nem em status que já saiu', async () => {
    const v = {
      conta: conta({ moedas: 1e6, po: 5000, lucky_stones: 3 }), espaco: { ...visao().espaco, livres: 30 },
      herois: vestindo(arma({ raridade: 'dourado', pode_abrir_slot: true, status: [s(0.01), null] }), elmo({ raridade: 'sanguine', tier: 10, pode_transformar: true, status: [s(0.02, 'vida')] })),
      bolsa: [item(11, { base: 'espada', raridade: 'dourado', guardado_pelo_tier: true }), item(3, { tier: 3, transferencias: [{ para: 1, heroi: 'Knight', tier: 3, preco: 10 }] })]
    }
    for (const cfg of [undefined, {}, { ligado: true, evoluir: false }]) {
      const c = await carregar({ v, cfg })
      await c.passar(12 * 60_000)
      expect([...new Set(c.comandos.map((x) => x.tipo))].sort()).toEqual(['sortear_status', 'subir_tier', 'transferir_tier'])
      expect(c.comandos.filter((x) => x.tipo === 'sortear_status').every((x) => x.slot === 1)).toBe(true)
    }
    const c = await carregar({ v, cfg: semPo })
    await c.passar(12 * 60_000)
    expect(c.comandos).toEqual([])
  })
  it('cada opção liga só a parte dela', async () => {
    const v = { conta: rico, herois: vestindo(arma({ status: [null] })), bolsa: [daEspada] }
    expect(await decide({ ...v, bolsa: [] }, { cfg: { tier: false } })).toEqual(sorteia(1, 0))
    expect(await decide(v, { cfg: { status: false } })).toEqual(sobe(1, 11))
  })
  it('gasta o pó no que mais aumenta o Power por pó, nas contas do próprio jogo', async () => {
    const arma1 = arma({ status: [s(0.08)] }), elmo1 = elmo({ status: [s(0.08, 'vida')] })
    const v = (...itens: Obj[]) => ({ conta: rico, renda_por_minuto: 1000, herois: vestindo(...itens), bolsa: [daEspada, doCapuz] })
    const o = (...itens: Obj[]) => ({ motor: motor(), e: comKnight({ lamina: 1 }, ...itens) })
    // O mesmo tier rende mais na arma do que no elmo, mesmo ela custando o dobro.
    const cara = arma({ status: [s(0.08)], custo_do_tier: { po: 40, moedas: 100 } })
    expect(await decide(v(elmo1, cara), o(elmo1, cara))).toEqual(sobe(1, 11, 40))
    // O status vazio da arma (5 de pó) passa na frente; o do elmo, dez vezes mais fraco e caro, não.
    const vazia = arma({ status: [null] }), elmoVazio = elmo({ status: [null], custo_do_sorteio: 40 })
    expect(await decide(v(elmo1, vazia), o(elmo1, vazia))).toEqual(sorteia(1, 0))
    expect(await decide(v(elmoVazio, arma1), o(elmoVazio, arma1))).toEqual(sobe(1, 11))
    // A chance do tier entra na conta.
    const azarada = arma({ status: [s(0.08)], chance_do_tier: 0.05 })
    expect(await decide(v(elmo1, azarada), o(elmo1, azarada))).toEqual(sobe(2, 12))
  })
  it('falta pó para a melhor opção: junta, em vez de gastar na segunda', async () => {
    const a = arma({ status: [s(0.08)], custo_do_tier: { po: 60, moedas: 100 } }), e = elmo({ status: [null], custo_do_sorteio: 40 })
    const v = (po: number) => ({ conta: conta({ moedas: 100_000, po }), herois: vestindo(a, e), bolsa: [daEspada] })
    expect(await decide(v(59), { motor: motor(), e: comKnight({ lamina: 1 }, a, e) })).toBeNull()
    expect(await decide(v(60), { motor: motor(), e: comKnight({ lamina: 1 }, a, e) })).toEqual(sobe(1, 11, 60))
  })
  it('sem o motor do jogo (ou com ele mudado), vai no mais barato; status vazio antes de tier do mesmo preço', async () => {
    const v = { conta: rico, herois: vestindo(arma({ status: [null], custo_do_sorteio: 20 }), elmo({ custo_do_tier: { po: 10, moedas: 0 } })), bolsa: [daEspada, doCapuz], renda_por_minuto: 100 }
    for (const m of [undefined, motor({ forcaDoTier: undefined })]) {
      expect(await decide(v, { motor: m, e: comKnight({ lamina: 1 }) })).toEqual(sobe(2, 12, 10))
      expect(await decide({ ...v, bolsa: [daEspada] }, { motor: m, e: comKnight({ lamina: 1 }) })).toEqual(sorteia(1, 0))
    }
  })
  it('tier: até 30% das moedas livres por tentativa, respeitando a reserva; no tier máximo ou sem item igual, nada', async () => {
    const v = (moedas: number, over: Obj = {}, bolsa = [daEspada]) => ({ conta: conta({ moedas, po: 100 }), herois: vestindo(arma(over)), bolsa })
    expect(await decide(v(334))).toEqual(sobe(1, 11))
    expect(await decide(v(333))).toBeNull()
    expect(await decide(v(1000), { cfg: { reserva: 700 } })).toBeNull()
    expect(await decide(v(1000, { tier: 10, custo_do_tier: null }))).toBeNull()
    expect(await decide(v(1000, {}, []))).toBeNull()
  })
  it('tier: gasta o igual que menos falta faz, e nunca um protegido (cadeado, único, "Nunca vender", conjunto salvo, melhor que o vestido, com tier)', async () => {
    const igual = (id: number, over: Obj = {}) => item(id, { base: 'espada', status: [], guardado_pelo_tier: true, ...over })
    const v = (bolsa: Obj[], conjuntos: Obj[] = []) => ({ conta: rico, herois: { Knight: heroi({ equip: [{ item: arma() }], conjuntos }) }, bolsa })
    expect(await decide(v([igual(21, { forca: 5, status: [s(0.05)] }), igual(22, { forca: 9 }), igual(23, { forca: 7 })]))).toEqual(sobe(1, 23))
    for (const over of [{ travado: true }, { unico: true }, { nunca_vende: true }, { melhor_que_o_vestido: true }, { raridade: 'epico' }, { base: 'outra' }]) expect(await decide(v([igual(21, over)]))).toBeNull()
    expect(await decide(v([igual(21)], [{ salvo: true, itens: [21] }]))).toBeNull()
    expect(await decide({ ...v([igual(21, { tier: 1 })]), espaco: { ...visao().espaco, livres: 30 } })).toBeNull()
  })
  it('Sanguine: o tier gasta o Legendary que o jogo aponta, se ele não estiver protegido', async () => {
    const v = (over: Obj = {}) => ({ conta: rico, herois: vestindo(arma({ raridade: 'sanguine', escondida: true, igual_para_o_tier: 31 })), bolsa: [item(31, { raridade: 'dourado', base: 'machado', guardado_pelo_tier: true, ...over })] })
    expect(await decide(v())).toEqual(sobe(1, 31))
    expect(await decide(v({ nunca_vende: true }))).toBeNull()
  })
  it('sorteio esperando a escolha do jogador: não escolhe por ele nem tenta sortear outro (o jogo recusaria)', async () => {
    const v = { conta: rico, herois: vestindo(arma({ status: [null] })), sorteio_pendente: { id: 9, slot: 0, antigo: s(0.04), novo: s(0.07) } }
    expect(await decide(v)).toBeNull()
    expect(await decide({ ...v, bolsa: [daEspada] })).toEqual(sobe(1, 11))
  })
  it('leva o tier do item que saiu de uso para o novo, sem mexer na reserva de moedas', async () => {
    const velho = item(7, { tier: 3, guardado_pelo_tier: true, transferencias: [{ para: 9, heroi: null, preco: 1 }, { para: 8, heroi: 'Knight', tier: 3, preco: 400 }] })
    const v = { bolsa: [velho], conta: conta({ moedas: 500 }) }
    expect(await decide(v)).toEqual({ tipo: 'transferir_tier', de: 7, para: 8, tier: 3 })
    expect(await decide(v, { cfg: { reserva: 200 } })).toBeNull()
    expect(await decide(v, { cfg: { tier: false, evoluir: true } })).toBeNull()
  })
  it('item da bolsa que só fica melhor com o tier do vestido: passa o tier para ele (o jogo o veste em seguida) e, até lá, não o vende', async () => {
    const novo = (over: Obj = {}) => item(8, { com_o_tier: { tier: 3, melhor: true, preco: 400 }, ...over })
    const v = (over: Obj = {}, moedas = 500, vestido: Obj = {}) => ({ conta: conta({ moedas }), herois: vestindo(arma({ tier: 3, custo_do_tier: null, ...vestido })), bolsa: [novo(over)] })
    expect(await decide(v())).toEqual({ tipo: 'transferir_tier', de: 1, para: 8, tier: 3 })
    expect(await decide(v({}, 399))).toBeNull() // falta moeda: guarda
    const vende = { tipo: 'vender_lista', ids: [8], perguntou: true }
    expect(await decide(v({ com_o_tier: { tier: 3, melhor: false, preco: 1 } }))).toEqual(vende)
    for (const cfg of [{ tier: false }, { equipar: false }]) expect(await decide(v(), { cfg })).toEqual(vende)
    expect(await decide(v({ dono: 'Druid' }))).toEqual(vende) // de um herói que não está no grupo
  })
  it('bolsa apertada: desmancha o item com tier que não serve para ninguém (o jogo devolve quase todo o pó); Legendary fica, no automático', async () => {
    const v = (over: Obj = {}) => ({ bolsa: [item(1, { tier: 2, guardado_pelo_tier: true, ...over })], espaco: { ...visao().espaco, livres: 10 } })
    expect(await decide(v())).toEqual({ tipo: 'desmanchar', id: 1 })
    expect(await decide(v(), { cfg: { sobra: { raro: 'vender' } } })).toEqual({ tipo: 'vender', id: 1 })
    expect(await decide(v(), { cfg: { sobra: GUARDA } })).toBeNull()
    expect(await decide(v(), { cfg: { tier: false } })).toBeNull()
    expect(await decide({ ...v(), espaco: { ...visao().espaco, livres: 30 } })).toBeNull()
    for (const over of [{ nunca_vende: true }, { travado: true }, { raridade: 'dourado' }]) expect(await decide(v(over))).toBeNull()
    expect(await decide(v({ raridade: 'dourado' }), { cfg: { sobra: { dourado: 'desmanchar' } } })).toEqual({ tipo: 'desmanchar', id: 1 })
  })
  it('conta os sorteios e os tiers que subiram, e diz no editor o que aconteceu', async () => {
    let certo = false
    const c = await carregar({ v: { conta: rico, herois: vestindo(arma({ status: [null] })), bolsa: [daEspada] }, responde: (x, jogo) => {
      const i = jogo.v.herois.Knight.equip[0].item
      if (x.tipo === 'sortear_status') { i.status = [s(0.06)]; return { eventos: [{ tipo: 'status_sorteado', id: 1, slot: 0, novo: s(0.06) }] } }
      if (!certo) { certo = true; i.chance_do_tier = 0.95; return { eventos: [{ tipo: 'tier_falhou', id: 1, tier: 0 }] } }
      i.tier = 1; jogo.v.bolsa = []
      return { eventos: [{ tipo: 'tier_subiu', id: 1, tier: 1 }] }
    } })
    const msgs: string[] = []
    for (let k = 0; k < 6; k++) { await c.passar(16_000); msgs.push(c.storage.hub_ri_estado.msg) }
    expect(c.comandos.map((x) => x.tipo)).toEqual(['sortear_status', 'subir_tier', 'subir_tier'])
    expect(c.storage.hub_ri_estado.feito).toMatchObject({ status: 1, tiers: 1 })
    expect(msgs.at(-1)).toBe('subi Item 1 para o tier 1')
  })
})

describe('rubinidle/auto.js: Lucky Stone, segundo sorteio e Grand Sanguine (só quando marcado)', () => {
  const s = (bonus: number) => ({ stat: 'dano', bonus })
  const vestido = (over: Obj) => ({ herois: vestindo(item(4, over)) })
  it('sorteio: fica com o melhor, abre slot com Lucky Stone nos Legendary e troca o status fraco', async () => {
    expect(await decide({ sorteio_pendente: { id: 4, slot: 0, antigo: s(0.04), novo: s(0.07) } }, evolui)).toEqual({ tipo: 'escolher_status', fica: 'novo' })
    expect(await decide({ sorteio_pendente: { id: 4, slot: 0, antigo: s(0.08), novo: s(0.07) } }, evolui)).toEqual({ tipo: 'escolher_status', fica: 'antigo' })
    expect(await decide({ ...vestido({ raridade: 'dourado', pode_abrir_slot: true }), conta: conta({ lucky_stones: 1 }) }, evolui)).toEqual({ tipo: 'usar_lucky_stone', id: 4 })
    expect(await decide({ ...vestido({ raridade: 'epico', pode_abrir_slot: true }), conta: conta({ lucky_stones: 1 }) }, evolui)).toBeNull()
    expect(await decide({ ...vestido({ status: [s(0.03)] }), conta: conta({ po: 5 }) }, evolui)).toEqual({ tipo: 'sortear_status', id: 4, slot: 0 })
    expect(await decide({ ...vestido({ status: [s(0.09)] }), conta: conta({ po: 5 }) }, evolui)).toBeNull()
    // Com a missão de sortear aberta, sorteia mesmo com o status bom (e fica com o melhor dos dois).
    expect(await decide({ ...vestido({ status: [s(0.09)] }), conta: conta({ po: 5 }), missoes: { diarias: [{ tarefa: 'sortear', fechada: false }], a_receber: 0 } }, evolui))
      .toEqual({ tipo: 'sortear_status', id: 4, slot: 0 })
  })
  it('o status vazio vem antes do fraco, e o fraco entra na mesma conta do pó (o de 2% rende mais que o de 4%)', async () => {
    const i = item(4, { status: [s(0.04), s(0.02), null] }), po = { conta: conta({ po: 500 }) }
    const o = (x: Obj, cfg = evolui.cfg) => ({ cfg, motor: motor(), e: comKnight({ lamina: 1 }, x) })
    expect(await decide({ ...vestido(i), ...po }, o(i))).toEqual({ tipo: 'sortear_status', id: 4, slot: 2 })
    const cheio = { ...i, status: [s(0.04), s(0.02)] }
    expect(await decide({ ...vestido(cheio), ...po }, o(cheio))).toEqual({ tipo: 'sortear_status', id: 4, slot: 1 })
    expect(await decide({ ...vestido(cheio), ...po }, o(cheio, { evoluir: false }))).toBeNull()
  })
  it('Grand Sanguine: transforma o Sanguine vestido assim que o jogo deixa, e avisa', async () => {
    const v = (over: Obj) => ({ herois: vestindo(item(3, { raridade: 'sanguine', tier: 10, ...over })) })
    const transforma = { tipo: 'transformar_sanguine', id: 3 }
    expect(await decide(v({ pode_transformar: true }), evolui)).toEqual(transforma)
    expect(await decide(v({ pode_transformar: true }))).toBeNull()
    expect(await decide(v({ pode_transformar: false, falta_para_transformar: ['peca'] }), evolui)).toBeNull()
    const c = await carregar({ ...evolui, v: v({ pode_transformar: true }), responde: (_x, jogo) => { jogo.v.herois.Knight.equip = [] } })
    await c.passar(2000)
    expect(c.comandos).toEqual([transforma])
    expect(c.reports).toEqual([{ tipo: 'alerta', texto: 'Rubinidle: transformei um Sanguine em Grand Sanguine' }])
  })
})

describe('rubinidle/auto.js: comprar', () => {
  const loja = {
    outfits: [{ id: 'a', preco: 600, tenho: false, ativa_em: [] }, { id: 'raid', preco: 1, da_raid: true, tenho: false, ativa_em: [] }, { id: 'temp', preco: 1, da_temporada: true, tenho: false, ativa_em: [] },
      { id: 'b', preco: 0, tenho: true, ativa_em: ['Knight'], addons: 1, addons_max: 2, preco_do_addon: 400, bonus_agora: 0.05, familia: 'dano' }],
    melhorias: [{ id: 'conjuntos_salvos', preco: 10 }, { id: 'rally_rapido_1', preco: 500 }, { id: 'bau_rapido_2', preco: 5, falta_a_anterior: true }, { id: 'bau_rapido_1', preco: 900, tem: true }]
  }
  const vestida = { herois: { Knight: heroi({ outfit_ativa: 'b' }) } }
  it('o mais barato que cabe no bolso: addon da outfit em uso, melhoria útil ou outfit nova (as da raid e da temporada não se compram)', async () => {
    expect(await decide({ loja, ...vestida, conta: conta({ moedas: 450 }) })).toEqual({ tipo: 'comprar_addon', outfit: 'b' })
    const semAddon = { ...loja, outfits: loja.outfits.filter((o) => o.id !== 'b') }
    expect(await decide({ loja: semAddon, conta: conta({ moedas: 5000 }) })).toEqual({ tipo: 'comprar_melhoria', id: 'rally_rapido_1' })
    expect(await decide({ loja: { ...semAddon, melhorias: [] }, conta: conta({ moedas: 600 }) })).toEqual({ tipo: 'comprar_outfit', outfit: 'a' })
    expect(await decide({ loja: semAddon, conta: conta({ moedas: 5000 }) }, { cfg: { comprar: false } })).toBeNull()
    expect(await decide({ loja: semAddon, conta: conta({ moedas: 5000 }) }, { cfg: { reserva: 4800 } })).toBeNull()
  })
  it('melhoria em degraus: manda o número do próximo (sem ele o jogo recusa), e só com até 25% das moedas livres', async () => {
    const l = (degraus: Obj | null) => ({ loja: { outfits: [], melhorias: [{ id: 'bau_rapido_1', preco: 500, degraus }] } })
    expect(await decide({ ...l({ n: 0, de: 5 }), conta: conta({ moedas: 2000 }) })).toEqual({ tipo: 'comprar_melhoria', id: 'bau_rapido_1', degrau: 1 })
    expect(await decide({ ...l({ n: 3, de: 5 }), conta: conta({ moedas: 2000 }) })).toEqual({ tipo: 'comprar_melhoria', id: 'bau_rapido_1', degrau: 4 })
    for (const d of [null, { n: 0, de: 1 }]) expect(await decide({ ...l(d), conta: conta({ moedas: 2000 }) })).toEqual({ tipo: 'comprar_melhoria', id: 'bau_rapido_1' })
    expect(await decide({ ...l(null), conta: conta({ moedas: 1999 }) })).toBeNull()
  })
  it('compra recusada não trava a loja: as outras seguem, e ela volta a ser tentada uma hora depois', async () => {
    const duas = { outfits: [{ id: 'a', preco: 600, tenho: false, ativa_em: [] }], melhorias: [{ id: 'bau_rapido_1', preco: 500 }] }
    const c = await carregar({ v: { loja: duas, conta: conta({ moedas: 5000 }) }, responde: (x, jogo) => {
      if (x.tipo === 'comprar_melhoria') return { ok: false, motivo: 'degrau_mudou' }
      jogo.v.loja.outfits = []
    } })
    await c.passar(50 * 60_000)
    expect(c.comandos.map((x) => x.tipo)).toEqual(['comprar_melhoria', 'comprar_outfit'])
    await c.passar(15 * 60_000)
    expect(c.comandos.map((x) => x.tipo)).toEqual(['comprar_melhoria', 'comprar_outfit', 'comprar_melhoria'])
  })
  it('veste a outfit que mais rende em cada herói', async () => {
    const outfits = [{ id: 'a', tenho: true, bonus_agora: 0.02, familia: 'xp', ativa_em: ['Knight'], addons: 2, addons_max: 2 }, { id: 'b', tenho: true, bonus_agora: 0.05, familia: 'vida', ativa_em: [], addons: 2, addons_max: 2 }]
    expect(await decide({ loja: { outfits, melhorias: [] }, herois: { Knight: heroi({ outfit_ativa: 'a' }) } })).toEqual({ tipo: 'ativar_outfit', vocacao: 'Knight', outfit: 'b' })
    expect(await decide({ loja: { outfits, melhorias: [] }, herois: { Knight: heroi({ outfit_ativa: 'b' }) } })).toBeNull()
  })
  it('bênção quando acaba, bag da loja e linha da bolsa: só com até 25% das moedas livres', async () => {
    const bencaos = { aberta: true, lista: [{ id: 'xp', preco: 100, resta_s: 900, pode: true }, { id: 'sorte', preco: 100, resta_s: 0, pode: true }] }
    expect(await decide({ bencaos, conta: conta({ moedas: 400 }) })).toEqual({ tipo: 'comprar_bencao', id: 'sorte' })
    expect(await decide({ bencaos, conta: conta({ moedas: 399 }) })).toBeNull()
    const bag = { loja_de_bags: { preco: 100, pode: true } }
    expect(await decide({ ...bag, conta: conta({ moedas: 400 }) })).toEqual({ tipo: 'comprar_bag' })
    expect(await decide({ ...bag, conta: conta({ moedas: 400 }), espaco: { ...visao().espaco, livres: 3 } }, { cfg: { comprar: false } })).toBeNull()
    const linha = { espaco: { ...visao().espaco, pode_comprar: true, preco_da_proxima: 100 } }
    expect(await decide({ ...linha, conta: conta({ moedas: 400 }) })).toEqual({ tipo: 'comprar_linha' })
    expect(await decide({ ...linha, conta: conta({ moedas: 150 }) })).toBeNull()
    expect(await decide({ ...linha, conta: conta({ moedas: 150 }) }, { mem: { cheia: true } })).toEqual({ tipo: 'comprar_linha' }) // a bolsa encheu
  })
  it('loja da raid: junta fichas para a outfit; com ela na conta, a Lucky Stone; enfeite nunca', async () => {
    const l = (outfit: Obj, pedra: Obj) => ({ raid: { aberta: null, fichas: 200, loja: [{ id: 'aura_da_raid', preco: 60, pode: true }, { id: 'lucky_stone', preco: 30, ...pedra }, { id: 'outfit_da_raid', preco: 120, ...outfit }] } })
    expect(await decide(l({ pode: true }, { pode: true }))).toEqual({ tipo: 'comprar_na_raid', id: 'outfit_da_raid' })
    expect(await decide(l({ pode: false, motivo: 'sem_fichas' }, { pode: true }))).toBeNull()
    expect(await decide(l({ pode: false, motivo: 'ja_tem' }, { pode: true }))).toEqual({ tipo: 'comprar_na_raid', id: 'lucky_stone' })
    expect(await decide(l({ pode: false, motivo: 'ja_tem' }, { pode: false }))).toBeNull()
  })
})

describe('rubinidle/auto.js: fases', () => {
  const fase = (over: Obj) => ({ ...visao().fase, ...over })
  /** O grupo numa fase, e a que o jogo indica para farmar (null = ainda não venceu nenhuma). */
  const hunt = (melhor_fase: number | null, over: Obj) => ({ fase: fase(over), parede: { ...visao().parede, melhor_fase } })
  const avanca = (ligado: boolean) => ({ tipo: 'avancar_sozinho', ligado })
  /** O jogo obedece aos comandos de fase (e cada um deles cancela o recuo). */
  const obedece = (x: Obj, jogo: Obj) => {
    const f = jogo.v.fase
    if (x.tipo === 'ir_para_melhor_fase') Object.assign(f, { atual: jogo.v.parede.melhor_fase, auto: false, alvo: null, farmando: 0 })
    if (x.tipo === 'ir_para_fase') Object.assign(f, { atual: x.fase, alvo: null, farmando: 0 })
    if (x.tipo === 'avancar_sozinho') Object.assign(f, { auto: x.ligado, alvo: null, farmando: 0 })
  }
  const forte = { cfg: { v: 2, hunt: 'forte' } }
  it('seguir a mais forte: vai para a fase mais alta e deixa o "avançar sozinho" ligado', async () => {
    expect(await decide(hunt(3, { auto: false, atual: 3 }), forte)).toEqual({ tipo: 'ir_para_fase', fase: 5 })
    expect(await decide(hunt(3, { auto: false }), forte)).toEqual(avanca(true))
    expect(await decide(hunt(3, {}), forte)).toBeNull()
    expect(await decide(hunt(3, { atual: 4, alvo: 5, farmando: 3 }), forte)).toBeNull() // recuou para farmar: o próprio jogo volta
  })
  it('o padrão é a mista, também na conta com a config antiga em "mais forte" (era o padrão até a 0.3.27)', async () => {
    const caiu = hunt(3, { atual: 8, maxima: 9, alvo: 9, farmando: 4 })
    for (const cfg of [undefined, {}, { hunt: 'forte' }, { hunt: 'mista' }]) expect(await decide(caiu, { cfg })).toEqual({ tipo: 'ir_para_melhor_fase' })
    expect(await decide(caiu, forte)).toBeNull()
  })
  it('ficar na indicada: vai para a melhor fase para farmar do jogo, fica nela e acompanha quando ela muda', async () => {
    const cfg = { cfg: { hunt: 'indicada' } }
    const vai = { tipo: 'ir_para_melhor_fase' }
    expect(await decide(hunt(3, {}), cfg)).toEqual(vai)
    expect(await decide(hunt(3, { atual: 3, auto: false }), cfg)).toBeNull()
    expect(await decide(hunt(4, { atual: 3, maxima: 9, auto: false }), cfg)).toEqual(vai)
    // Já está nela, mas com o "avançar sozinho" ligado sairia ao vencer.
    expect(await decide(hunt(3, { atual: 3 }), cfg)).toEqual(avanca(false))
  })
  it('ficar na indicada, em conta nova: sem nenhuma fase vencida o jogo não indica nada, então segue avançando', async () => {
    const cfg = { cfg: { hunt: 'indicada' } }
    expect(await decide(hunt(null, { atual: 1, maxima: 1 }), cfg)).toBeNull()
    expect(await decide(hunt(null, { atual: 1, maxima: 1, auto: false }), cfg)).toEqual(avanca(true))
  })
  it('ficar na indicada, quando ela já é a última vencida: abre a próxima (o jogo só indica entre as vencidas) e volta se cair', async () => {
    const cfg = { cfg: { hunt: 'indicada' } }
    expect(await decide(hunt(4, { atual: 4, auto: false }), cfg)).toEqual({ tipo: 'ir_para_fase', fase: 5 })
    expect(await decide(hunt(4, { auto: false }), cfg)).toEqual(avanca(true))
    expect(await decide(hunt(4, {}), cfg)).toBeNull() // lutando para abrir a 5
    // Caiu: o jogo recua para farmar e guarda no alvo a fase em que caiu.
    expect(await decide(hunt(4, { atual: 4, alvo: 5, farmando: 8 }), cfg)).toEqual(avanca(false))
    expect(await decide(hunt(4, { atual: 3, alvo: 4, farmando: 8 }), cfg)).toEqual({ tipo: 'ir_para_melhor_fase' })
  })
  it('ficar na indicada: depois de cair na fase nova, só tenta de novo com o grupo 5% mais forte ou meia hora depois', async () => {
    const caiu = { atual: 4, alvo: 5, farmando: 8 }
    const tenta = [{ tipo: 'ir_para_fase', fase: 5 }, avanca(true)]
    const c = await carregar({ cfg: { hunt: 'indicada' }, v: hunt(4, caiu), responde: obedece })
    await c.passar(10 * 60_000)
    expect(c.comandos).toEqual([avanca(false)])
    c.jogo.v.parede.forca = 125 // era 120: +4%
    await c.passar(60_000)
    expect(c.comandos).toHaveLength(1)
    c.jogo.v.parede.forca = 126
    await c.passar(10_000)
    expect(c.comandos.slice(1)).toEqual(tenta)
    Object.assign(c.jogo.v.fase, caiu)
    await c.passar(29 * 60_000)
    expect(c.comandos.slice(3)).toEqual([avanca(false)])
    await c.passar(2 * 60_000)
    expect(c.comandos.slice(4)).toEqual(tenta)
    // Venceu: a fase nova vira a última vencida, e a seguinte já pode ser tentada.
    Object.assign(c.jogo.v.fase, { atual: 6, maxima: 6 }); c.jogo.v.parede.melhor_fase = 5
    await c.passar(60_000)
    expect(c.comandos).toHaveLength(6)
    // Venceu mais uma, mas a melhor ficou para trás: vai farmar nela.
    Object.assign(c.jogo.v.fase, { atual: 7, maxima: 7 })
    await c.passar(60_000)
    expect(c.comandos.slice(6)).toEqual([{ tipo: 'ir_para_melhor_fase' }])
  })
  it('hunt mista: abre fases até cair, farma na indicada e volta a tentar mais forte', async () => {
    const cfg = { cfg: { hunt: 'mista' } }
    expect(await decide(hunt(3, { atual: 9, maxima: 9 }), cfg)).toBeNull() // avançando, mesmo com a indicada bem atrás
    expect(await decide(hunt(3, { atual: 8, maxima: 9, alvo: 9, farmando: 4 }), cfg)).toEqual({ tipo: 'ir_para_melhor_fase' })
    const c = await carregar({ ...cfg, v: hunt(3, { atual: 8, maxima: 9, alvo: 9, farmando: 4 }), responde: obedece })
    await c.passar(5 * 60_000)
    expect(c.comandos).toEqual([{ tipo: 'ir_para_melhor_fase' }])
    c.jogo.v.parede.forca = 127
    await c.passar(10_000)
    expect(c.comandos.slice(1)).toEqual([{ tipo: 'ir_para_fase', fase: 9 }, avanca(true)])
  })
  it('hunt mista: só avança enquanto a fase da frente rende pelo menos metade do XP da indicada', async () => {
    const xp: Record<number, number> = { 3: 100, 9: 49 }
    const comXp = { motor: motor({ ritmoDaFase: (_n: Obj, _e: Obj, f: number) => ({ vence: true, xp: xp[f] }) }) }
    const abrindo = hunt(3, { atual: 9, maxima: 9 }), vai = { tipo: 'ir_para_melhor_fase' }
    expect(await decide(abrindo, comXp)).toEqual(vai)
    expect(await decide(abrindo, { ...comXp, e: { luta: luta('boss') } })).toBeNull() // trocar de fase jogaria fora o boss
    expect(await decide(abrindo, { ...comXp, ...forte })).toBeNull()
    xp[9] = 50
    expect(await decide(abrindo, comXp)).toBeNull()
    // Mais forte, a fase da frente passa a render; vencida, a próxima pode voltar a não render.
    xp[9] = 49
    const c = await carregar({ ...comXp, v: abrindo, responde: obedece })
    await c.passar(10 * 60_000)
    expect(c.comandos).toEqual([vai])
    xp[9] = 60
    await c.passar(70_000)
    expect(c.comandos.slice(1)).toEqual([{ tipo: 'ir_para_fase', fase: 9 }, avanca(true)])
    xp[10] = 40
    Object.assign(c.jogo.v.fase, { atual: 10, maxima: 10 })
    await c.passar(10_000)
    expect(c.comandos.slice(3)).toEqual([vai])
  })
  it('caiu e a Garra subiu: tenta a fase de novo sem esperar a força', async () => {
    for (const h of ['indicada', 'mista']) {
      const c = await carregar({ cfg: { hunt: h }, v: hunt(4, { atual: 4, alvo: 5, farmando: 8 }), responde: obedece })
      c.jogo.v.parede.garra = 0
      await c.passar(5 * 60_000)
      expect(c.comandos).toEqual([avanca(false)])
      c.jogo.v.parede.garra = 1
      await c.passar(10_000)
      expect(c.comandos.slice(1)).toEqual([{ tipo: 'ir_para_fase', fase: 5 }, avanca(true)])
    }
  })
  it('trocar de fase recomeça a atual: não sai no meio de um boss', async () => {
    const boss = { luta: luta('boss') }
    expect(await decide(hunt(3, {}), { cfg: { hunt: 'indicada' }, e: boss })).toBeNull()
    expect(await decide(hunt(3, { auto: false, atual: 3 }), { e: boss })).toBeNull()
    expect(await decide(hunt(3, { atual: 3 }), { cfg: { hunt: 'indicada' }, e: boss })).toEqual(avanca(false)) // isto não recomeça nada
  })
  it('eu escolho no jogo: não mexe na fase nem no "avançar sozinho"', async () => {
    for (const v of [hunt(3, {}), hunt(3, { auto: false }), hunt(3, { auto: false, atual: 1 })]) expect(await decide(v, { cfg: { hunt: 'livre' } })).toBeNull()
  })
  it('trocar a escolha no editor vale na hora, nos dois sentidos', async () => {
    const c = await carregar({ v: hunt(3, {}), responde: obedece })
    await c.passar(10_000)
    expect(c.comandos).toEqual([])
    c.salvar({ hunt: 'indicada' })
    await c.passar(60_000)
    expect(c.comandos).toEqual([{ tipo: 'ir_para_melhor_fase' }])
    expect(c.storage.hub_ri_estado).toMatchObject({ fase: 3, faseMaxima: 5, indicada: 3, msg: 'fui para a hunt indicada (fase 3)' })
    c.salvar({ v: 2, hunt: 'forte' })
    await c.passar(60_000)
    expect(c.comandos.slice(1)).toEqual([{ tipo: 'ir_para_fase', fase: 5 }, avanca(true)])
  })
  it('Baú do boss: vai ao mapa mais alto que o grupo aguenta e tem carga, e volta quando a carga acaba', async () => {
    const parede = { forca: 900, por_regiao: [{ regiao: 1, fase: 10, fracao: 3 }, { regiao: 2, fase: 20, fracao: 1.2 }, { regiao: 3, fase: 30, fracao: 0.8 }, { regiao: 4, fase: 40, fracao: 0.4 }] }
    const boss = (cargas: number, relogio = 0) => ({ relogio_s: relogio, regioes: { 1: { cargas: 1, marca_s: 0 }, 2: { cargas, marca_s: 0 }, 3: { cargas: 3, marca_s: 0 } } })
    const c = await carregar({ v: { fase: fase({ atual: 34, maxima: 34 }), parede }, e: { bau_do_boss: boss(1) } })
    await c.passar(2000)
    expect(c.comandos).toEqual([{ tipo: 'ir_para_fase', fase: 20 }])
    c.jogo.v.fase.atual = 20
    await c.passar(6000)
    expect(c.comandos).toHaveLength(1) // fica lá até o baú cair
    c.jogo.e.bau_do_boss = boss(0); c.jogo.v.fase.atual = 21
    await c.passar(2000)
    expect(c.comandos.at(-1)).toEqual({ tipo: 'ir_para_fase', fase: 34 })
    c.jogo.v.fase.atual = 34
    await c.passar(20 * 60_000)
    expect(c.comandos).toHaveLength(2) // próxima viagem só meia hora depois
    await c.passar(12 * 60_000)
    expect(c.comandos.at(-1)).toEqual({ tipo: 'ir_para_fase', fase: 10 })
  })
  it('Baú do boss: com o "avançar sozinho" desligado (hunt indicada ou escolhida no jogo), volta para a fase em que estava', async () => {
    const parede = { forca: 900, por_regiao: [{ regiao: 1, fase: 10, fracao: 3 }, { regiao: 2, fase: 20, fracao: 1.2 }] }
    const boss = (cargas: number) => ({ relogio_s: 0, regioes: { 2: { cargas, marca_s: 0 } } })
    for (const [hunt, atual] of [['indicada', 24], ['livre', 24], ['livre', 7]] as const) {
      const c = await carregar({ cfg: { hunt }, v: { fase: fase({ atual, maxima: 34, auto: false }), parede: { ...parede, melhor_fase: 24 } }, e: { bau_do_boss: boss(1) } })
      await c.passar(2000)
      expect(c.comandos).toEqual([{ tipo: 'ir_para_fase', fase: 20 }])
      c.jogo.v.fase.atual = 20
      await c.passar(10_000)
      expect(c.comandos).toHaveLength(1) // na viagem, a hunt espera
      c.jogo.e.bau_do_boss = boss(0)
      await c.passar(2000)
      expect(c.comandos.at(-1)).toEqual({ tipo: 'ir_para_fase', fase: atual })
      c.jogo.v.fase.atual = atual
      await c.passar(60_000)
      expect(c.comandos).toHaveLength(2)
    }
  })
  it('Baú do boss: a carga também se conta pelo tempo (uma a cada 4 h) e não sai no meio de um boss', async () => {
    const v = { fase: fase({ atual: 14, maxima: 14 }), parede: { por_regiao: [{ regiao: 1, fase: 10, fracao: 2 }] } }
    const e = (relogio: number, tipo = 'comum') => ({ e: { bau_do_boss: { relogio_s: relogio, regioes: { 1: { cargas: 0, marca_s: 100 } } }, luta: luta(tipo) } })
    expect(await decide(v, e(14_000))).toBeNull()
    expect(await decide(v, e(14_500))).toEqual({ tipo: 'ir_para_fase', fase: 10 })
    expect(await decide(v, e(14_500, 'boss'))).toBeNull()
    expect(await decide(v, { ...e(14_500), cfg: { bauBoss: false } })).toBeNull()
  })
  it('Baú do boss: se não conseguir em 15 min, desiste e volta', async () => {
    const v = { fase: fase({ atual: 14, maxima: 14 }), parede: { por_regiao: [{ regiao: 1, fase: 10, fracao: 2 }] } }
    const c = await carregar({ v, e: { bau_do_boss: { relogio_s: 0, regioes: { 1: { cargas: 1, marca_s: 0 } } } } })
    await c.passar(2000)
    c.jogo.v.fase.atual = 10
    await c.passar(16 * 60_000)
    expect(c.comandos).toEqual([{ tipo: 'ir_para_fase', fase: 10 }, { tipo: 'ir_para_fase', fase: 14 }])
  })
})

describe('rubinidle/auto.js: como manda os comandos', () => {
  const comBag = { bags: { fila: [{ id: 1 }] } }
  it('bags, baús e missões vão sem animação e avisam os ouvintes do jogo (o tutorial anda)', async () => {
    const c = await carregar({ v: comBag })
    await c.passar(2000)
    expect(c.silenciosos).toEqual([{ tipo: 'abrir_bag', todas: true }])
    expect(c.comandos).toEqual([])
    expect(c.noTutorial).toEqual([[{ tipo: 'abrir_bag', todas: true }, { do_servidor: true, ok: true, motivo: null, eventos: [] }]])
  })
  it('sem o caminho silencioso (jogo sem servidor), usa o mesmo dos botões', async () => {
    const c = await carregar({ v: comBag, semSorteio: true, modo: 'desligado' })
    await c.passar(2000)
    expect(c.comandos).toEqual([{ tipo: 'abrir_bag', todas: true }])
  })
  it('um comando por vez: espera a resposta e a fila do jogo esvaziar', async () => {
    const c = await carregar({ v: { ...comBag, eventos: { ativo: { id: 1, tipo: 'altar' } } }, cfg: { chao: false } })
    c.mundo.seguraSorteio = true
    c.mundo.fila = [{ id: 'x' }]
    await c.passar(6000)
    expect(c.silenciosos).toHaveLength(0)
    c.mundo.fila = []
    await c.passar(2000)
    expect(c.silenciosos).toHaveLength(1)
    c.mundo.fila = [{ id: 'y' }]
    await c.passar(6000)
    expect(c.silenciosos).toHaveLength(1)
    c.mundo.fila = []; c.mundo.presos.shift()!()
    await c.passar(2000)
    expect(c.silenciosos).toHaveLength(2)
  })
  it('recusado: espera um minuto antes de insistir, e as outras partes seguem', async () => {
    const c = await carregar({ v: { ...comBag, vestir: { todos: null } }, responde: (x) => (x.tipo === 'abrir_bag' ? { ok: false, motivo: 'erro' } : {}) })
    await c.passar(50_000)
    expect(c.silenciosos).toHaveLength(1)
    expect(c.comandos.some((x) => x.tipo === 'vestir_o_melhor')).toBe(true)
    await c.passar(20_000)
    expect(c.silenciosos).toHaveLength(2)
  })
  it('bolsa cheia: compra uma linha com o que tiver e avisa se continuar cheia por 10 min', async () => {
    const espaco = { ...visao().espaco, livres: 0, pode_comprar: true, preco_da_proxima: 300 }
    const c = await carregar({ v: { ...comBag, espaco, conta: conta({ moedas: 310 }) }, cfg: { sobra: GUARDA }, responde: (x) => (x.tipo === 'abrir_bag' ? { ok: false, motivo: 'bolsa_cheia' } : {}) })
    await c.passar(6000)
    expect(c.comandos).toContainEqual({ tipo: 'comprar_linha' })
    c.jogo.v.espaco.pode_comprar = false
    await c.passar(12 * 60_000)
    expect(c.reports.filter((r) => r.tipo === 'alerta')).toEqual([{ tipo: 'alerta', texto: expect.stringContaining('bolsa') }])
  })
  it('comando que o jogo aceita e não muda nada: para de repetir por 10 min', async () => {
    const c = await carregar({ v: { vestir: { todos: null } } })
    await c.passar(5 * 60_000)
    expect(c.comandos.length).toBe(40)
    await c.passar(6 * 60_000)
    expect(c.comandos.length).toBe(40)
    await c.passar(60_000)
    expect(c.comandos.length).toBeGreaterThan(40) // tenta de novo mais tarde
  })
  it('o jogador está mexendo: a gestão espera 20 s, a coleta não', async () => {
    const c = await carregar({ v: { bolsa: [item(1)] } })
    c.clicar(false)
    expect(c.interno.pausado(c.mundo.t)).toBe(false) // clique de script não conta
    c.clicar()
    await c.passar(17_000)
    expect(c.comandos).toEqual([])
    c.jogo.v.eventos = { ligado: true, ativo: { id: 2, tipo: 'ladrao' }, vistos: 1 }
    await c.passar(1500)
    c.jogo.v.eventos.ativo = null
    expect(c.comandos).toEqual([{ tipo: 'clicar_evento' }])
    await c.passar(6000)
    expect(c.comandos).toContainEqual({ tipo: 'vender_lista', ids: [1], perguntou: true })
  })
  it('desligar no editor vale na hora, e ligar de volta também', async () => {
    const c = await carregar({ v: comBag })
    c.salvar({ ligado: false })
    await c.passar(10_000)
    expect(c.silenciosos).toHaveLength(0)
    c.salvar({})
    await c.passar(2000)
    expect(c.silenciosos).toHaveLength(1)
  })
  it('uma regra que não entende o jogo não derruba as outras, e avisa uma vez só', async () => {
    const c = await carregar({ v: { ...comBag, missoes: { a_receber: 'x' }, bolsa: 'mudou', legacy: { pontos_livres: 1, casas: 7 } } })
    await c.passar(20_000)
    expect(c.silenciosos.length).toBeGreaterThan(0)
    expect(c.reports.filter((r) => r.tipo === 'alerta')).toHaveLength(1)
    expect(c.reports[0].texto).toContain('o jogo pode ter mudado')
  })
  it('acha o jogo também dentro do iframe da página /jogos/', async () => {
    const c = await carregar({ v: comBag, pagina: '/jogos/' })
    await c.passar(2000)
    expect(c.silenciosos).toHaveLength(1)
  })
})

describe('rubinidle/auto.js: com a conta fora da tela (o jogo só se atualiza no pulso)', () => {
  it('estado velho na hora do próximo evento (ele dura 30 s): pede um pulso, sem insistir', async () => {
    const c = await carregar({ v: { eventos: { ligado: true, ativo: null, proximo_em_s: 30, vistos: 4 } } })
    await c.passar(28_000)
    expect(c.mundo.pulsos).toBe(0)
    await c.passar(8000)
    expect(c.mundo.pulsos).toBe(1)
    await c.passar(60_000)
    expect(c.mundo.pulsos).toBeLessThanOrEqual(4)
  })
  it('com o pulso normal do jogo (20 s) o estado nunca fica velho: não pede nada a mais ao servidor', async () => {
    const c = await carregar({ v: { eventos: { ligado: true, ativo: null, proximo_em_s: 5, vistos: 4 } }, e: { contadores: { tempo_de_jogo_s: 0 } } })
    for (let i = 1; i <= 10; i++) { await c.passar(20_000); c.jogo.e.contadores.tempo_de_jogo_s = i * 20 }
    expect(c.mundo.pulsos).toBe(0)
  })
  it('evento novo visto: mede de novo a partir dele', async () => {
    const c = await carregar({ v: { eventos: { ligado: true, ativo: null, proximo_em_s: 10, vistos: 4 } } })
    await c.passar(6000)
    c.jogo.v.eventos = { ligado: true, ativo: null, proximo_em_s: 200, vistos: 5 }
    await c.passar(60_000)
    expect(c.mundo.pulsos).toBe(0)
  })
  it('fecha sozinho o painel de "o jogo recomeçou do zero" depois de 15 s, e registra', async () => {
    const c = await carregar()
    c.mundo.recomecou = 2
    await c.passar(12_000)
    expect(c.comandos).toEqual([])
    await c.passar(10_000)
    expect(c.comandos).toEqual([{ tipo: '(viuORecomeco)' }])
    expect(c.reports).toEqual([{ tipo: 'info', texto: 'Rubinidle: o jogo recomeçou do zero para todos (temporada ou versão nova)' }])
  })
  it('fecha sozinho o resumo de volta e o painel de achados depois de 15 s', async () => {
    const c = await carregar({ v: { resumo_de_volta: { horas: 3 } } })
    c.jogo.ui.achado = { mostrado_em: c.mundo.t }
    await c.passar(12_000)
    expect(c.comandos).toEqual([])
    await c.passar(10_000)
    expect(c.comandos.map((x) => x.tipo).sort()).toEqual(['(fechaAchado)', '(fechaVolta)'])
  })
})

describe('rubinidle/auto.js: live', () => {
  const live = (over: Obj = {}, t = 1_000_000) => ({ ligada: true, bau: null, palavra: null, prova: null, recebido_em: t, ...over })
  it('pega o Baú da live uma vez só, e registra', async () => {
    const c = await carregar({ live: live({ bau: { id: 77, pego: false, resta_s: 60 } }), bauDaLive: () => ({ ok: true, ganhou: 50 }) })
    await c.passar(30_000)
    expect(c.pedidosLive).toEqual(['77'])
    expect(c.reports).toEqual([{ tipo: 'info', texto: expect.stringContaining('Baú da live') }])
  })
  it('não tenta o já pego, o vencido, nem com a opção desligada', async () => {
    for (const [bau, cfg] of [[{ id: 1, pego: true, resta_s: 60 }, {}], [{ id: 1, pego: false, resta_s: 1 }, {}], [{ id: 1, pego: false, resta_s: 60 }, { bauLive: false }]] as [Obj, Obj][]) {
      const c = await carregar({ live: live({ bau }), cfg })
      await c.passar(20_000)
      expect(c.pedidosLive).toEqual([])
    }
  })
  it('sem rede ou muitos pedidos: tenta de novo com calma, com teto', async () => {
    const c = await carregar({ live: live({ bau: { id: 5, pego: false, resta_s: 600 } }), bauDaLive: () => ({ ok: false, motivo: 'muitos_pedidos' }) })
    await c.passar(20_000)
    expect(c.pedidosLive).toHaveLength(2)
    await c.passar(5 * 60_000)
    expect(c.pedidosLive).toHaveLength(8)
  })
  it('"Ainda está aí?" e a Palavra da live: avisa uma vez cada, e nunca responde por conta própria', async () => {
    const c = await carregar({ live: live({ palavra: { id: 1, acertou: false, resta_s: 60 }, prova: { id: 9, vencida: false, resta_s: 90 } }) })
    await c.passar(30_000)
    const alertas = c.reports.filter((r) => r.tipo === 'alerta').map((r) => r.texto)
    expect(alertas).toHaveLength(2)
    expect(alertas.some((x) => x.includes('Ainda está aí?'))).toBe(true)
    expect(alertas.some((x) => x.includes('Palavra'))).toBe(true)
    const mudo = await carregar({ cfg: { avisoLive: false }, live: live({ palavra: { id: 1, acertou: false, resta_s: 60 }, prova: { id: 9, vencida: false, resta_s: 90 } }) })
    await mudo.passar(30_000)
    expect(mudo.reports).toEqual([])
  })
  it('registra quando a live começa e acaba (e não ao recarregar no meio dela)', async () => {
    const c = await carregar({ live: live() })
    await c.passar(4000)
    expect(c.reports).toEqual([])
    c.mundo.live = live({ ligada: false })
    await c.passar(2000)
    c.mundo.live = live()
    await c.passar(2000)
    expect(c.reports.map((r) => r.tipo)).toEqual(['info', 'info'])
  })
  it('registra o resultado da Raid quando ele muda (não o antigo, ao abrir a conta)', async () => {
    const c = await carregar({ v: { raid: { aberta: null, loja: [], ultima: { id: 1, venceu: true, resultado: 'vitoria', lugar: 2 } } } })
    await c.passar(4000)
    expect(c.reports).toEqual([])
    c.jogo.v.raid.ultima = { id: 2, venceu: true, resultado: 'vitoria', lugar: 3, meu_dano: 1000 }
    await c.passar(4000)
    expect(c.reports).toEqual([{ tipo: 'info', texto: expect.stringMatching(/Raid.*vitória.*3º/) }])
  })
})

describe('rubinidle/auto.js: aviso de item', () => {
  const cai = (over: Obj, ev: Obj = {}) => ({ tipo: 'item', origem: 'bag', destino: 'bolsa', item: { id: 1, nome: 'Magic Plate Armor', raridade: 'dourado', ...over }, ...ev })
  it('avisa da grade escolhida para cima, e item único sempre; troca de item na bolsa não é achado', async () => {
    const c = await carregar()
    await c.passar(2000)
    c.evento(cai({ id: 1, raridade: 'epico' }))
    c.evento(cai({ id: 2 }))
    c.evento(cai({ id: 2 }))
    c.evento(cai({ id: 3 }, { origem: 'bolsa' }))
    c.evento(cai({ id: 4, raridade: 'raro', unico: true }))
    c.evento(cai({ id: 5, raridade: 'sanguine' }))
    expect(c.reports.map((r) => r.tipo)).toEqual(['alerta', 'alerta', 'alerta'])
    expect(c.reports[0].texto).toContain('Magic Plate Armor')
    expect(c.reports[0].texto).toContain('Legendary')
  })
  it('vale também para o que sai das bags abertas sem animação', async () => {
    const c = await carregar({ v: { bags: { fila: [1] } }, responde: () => ({ eventos: [cai({ id: 8 })] }) })
    await c.passar(2000)
    expect(c.reports).toHaveLength(1)
  })
  it('desligado: nada', async () => {
    const c = await carregar({ cfg: { avisoItem: 'desligado' } })
    await c.passar(2000)
    c.evento(cai({})); c.evento(cai({ id: 2, unico: true }))
    expect(c.reports).toEqual([])
  })
})

describe('rubinidle/auto.js: entrar de novo com a Twitch', () => {
  it('conta que já jogou: clica em "entrar" quando a sessão cai, no máximo uma vez a cada 10 min, e avisa', async () => {
    const c = await carregar({ modo: 'sessao_caiu', local: { hub_ri_entrou: '1' } })
    await c.passar(4000)
    expect(c.portao.cliques).toBe(1)
    expect(c.reports).toEqual([{ tipo: 'alerta', texto: expect.stringContaining('Twitch') }])
    await c.passar(5 * 60_000)
    expect(c.portao.cliques).toBe(1)
    await c.passar(6 * 60_000)
    expect(c.portao.cliques).toBe(2)
  })
  it('conta nova: não clica em nada; avisa uma vez que falta entrar', async () => {
    const c = await carregar({ modo: 'sem_login' })
    await c.passar(2 * 60_000)
    expect(c.reports).toEqual([])
    await c.passar(20 * 60_000)
    expect(c.portao.cliques).toBe(0)
    expect(c.reports).toEqual([{ tipo: 'alerta', texto: expect.stringContaining('entre com a Twitch') }])
  })
  it('opção desligada: só avisa', async () => {
    const c = await carregar({ modo: 'sessao_caiu', local: { hub_ri_entrou: '1' }, cfg: { entrar: false } })
    await c.passar(10 * 60_000)
    expect(c.portao.cliques).toBe(0)
    expect(c.reports).toHaveLength(1)
  })
  it('jogando no servidor: guarda a marca de que a conta já entrou', async () => {
    const c = await carregar({ local: { hub_ri_volta: '{"em":1,"n":1}' } })
    await c.passar(2000)
    expect(c.local.hub_ri_entrou).toBe('1')
    expect(c.local.hub_ri_volta).toBeUndefined()
  })
})

describe('rubinidle/auto.js: pulso e estado para o Hub', () => {
  const pulso = (c: Carga) => c.storage.hub_pulso
  it('pulso por minuto: ativo jogando; na tela de login ou desligado, nada a vigiar', async () => {
    const c = await carregar()
    await c.passar(60_000)
    expect(pulso(c)).toMatchObject({ ativo: true, semJogoDesde: 0 })
    expect(c.mundo.t - pulso(c).em).toBeLessThanOrEqual(60_000)
    c.mundo.modo = 'sem_login'
    await c.passar(60_000)
    expect(pulso(c)).toMatchObject({ ativo: false, semJogoDesde: 0 })
    c.mundo.modo = 'servidor'; c.salvar({ ligado: false })
    await c.passar(60_000)
    expect(pulso(c).ativo).toBe(false)
  })
  it('servidor do jogo fora do ar, ou comando preso na fila: conta desde quando', async () => {
    const c = await carregar({ modo: 'esperando' })
    await c.passar(3 * 60_000)
    expect(pulso(c).ativo).toBe(true)
    expect(pulso(c).semJogoDesde).toBeGreaterThan(0)
    c.mundo.modo = 'servidor'
    await c.passar(60_000)
    expect(pulso(c).semJogoDesde).toBe(0)
    c.mundo.fila = [{ id: 'preso' }]
    await c.passar(5 * 60_000)
    expect(pulso(c).semJogoDesde).toBeGreaterThan(0)
  })
  it('publica fase, power, moedas e o que já fez, com freio', async () => {
    const c = await carregar({ v: { bags: { fila: [1] }, conta: conta({ moedas: 1234.7, po: 9 }), eventos: { ativo: { id: 1, tipo: 'altar' }, vistos: 1 } },
      responde: (x, jogo) => { if (x.tipo === 'clicar_evento') jogo.v.eventos.ativo = null } })
    await c.passar(20_000)
    expect(c.storage.hub_ri_estado).not.toHaveProperty('indicada') // o jogo ainda não indica nenhuma
    const est = c.storage.hub_ri_estado
    expect(est).toMatchObject({ situacao: 'jogando', fase: 5, faseMaxima: 5, power: 120, level: 8, moedas: 1234, po: 9, live: false })
    expect(est.feito.chao).toBeGreaterThan(0)
    expect(est.feito.abertos).toBeGreaterThan(0)
    expect(typeof est.msg).toBe('string')
    c.mundo.modo = 'sem_login'
    await c.passar(16_000)
    expect(c.storage.hub_ri_estado.situacao).toBe('login')
  })
})

describe('rubinidle/auto.js: a sessão para o Resumo do Hub', () => {
  const contadores = (tempo: number, lendas = 0) => ({ contadores: { tempo_de_jogo_s: tempo, legendary_encontrados: lendas } })
  const lida = (c: Carga) => JSON.parse(c.local['hub-ri-sessao'])
  /** O jogo anda: o servidor devolve o estado novo. */
  const anda = async (c: Carga, tempo: number, v: Obj, lendas = 0) => { Object.assign(c.jogo.v, v); Object.assign(c.jogo.e, contadores(tempo, lendas)); await c.passar(20_000) }
  const cena = (over: Obj = {}) => ({ v: { conta: conta({ moedas: 1000, monstros: 500 }), herois: { Knight: heroi({ level: 8, xp: 90, xp_do_level: 100 }) }, ...over }, e: contadores(1000, 3) })

  it('soma o que entrou desde a primeira leitura: XP (também ao subir de level), moedas, abates e Legendary', async () => {
    const c = await carregar(cena())
    await c.passar(20_000)
    expect(lida(c)).toMatchObject({ ri: 1, ms: 0, xpTreinador: 0, gold: 0, abates: 0, shinies: 0, nivel: 8 })
    await anda(c, 1020, { conta: conta({ moedas: 1300, monstros: 512 }), herois: { Knight: heroi({ level: 9, xp: 25, xp_do_level: 140 }) }, level_da_conta: 9 }, 4)
    expect(lida(c)).toMatchObject({ ms: 20_000, xpTreinador: 35, gold: 300, abates: 12, shinies: 1, nivel: 9 })
    await anda(c, 1040, { herois: { Knight: heroi({ level: 9, xp: 65, xp_do_level: 140 }), Druid: heroi({ level: 1, xp: 5 }) } }, 4)
    expect(lida(c)).toMatchObject({ ms: 40_000, xpTreinador: 75, gold: 300 })
  })
  it('gastou mais do que entrou: conta a renda que o jogo estima para o intervalo', async () => {
    const c = await carregar(cena({ renda_por_minuto: 600 }))
    await c.passar(20_000)
    await anda(c, 1030, { conta: conta({ moedas: 200, monstros: 500 }) }, 3)
    expect(lida(c)).toMatchObject({ ms: 30_000, gold: 300 })
  })
  it('correção do servidor (o relógio volta um pouco) não conta duas vezes', async () => {
    const c = await carregar(cena())
    await c.passar(20_000)
    await anda(c, 1020, { conta: conta({ moedas: 1200, monstros: 500 }) }, 3)
    await anda(c, 1019, { conta: conta({ moedas: 1190, monstros: 500 }) }, 3)
    await anda(c, 1040, { conta: conta({ moedas: 1400, monstros: 500 }) }, 3)
    expect(lida(c)).toMatchObject({ ms: 40_000, gold: 400 })
  })
  it('o que rendeu com o jogo fechado não entra (resumo de volta na tela)', async () => {
    const c = await carregar({ ...cena({ resumo_de_volta: { moedas: 9000 } }), cfg: { ligado: false } })
    await c.passar(20_000)
    await anda(c, 1020, { conta: conta({ moedas: 10_000, monstros: 5000 }) }, 3)
    expect(lida(c)).toMatchObject({ ms: 0, gold: 0, abates: 0 })
    await anda(c, 1040, { resumo_de_volta: null }, 3)
    await anda(c, 1060, { conta: conta({ moedas: 10_100, monstros: 5001 }) }, 3)
    expect(lida(c)).toMatchObject({ ms: 20_000, gold: 100, abates: 1 })
  })
  it('recarregou: continua a mesma sessão; mais de 30 min fechada: começa outra', async () => {
    const antes = (em: number) => ({ 'hub-ri-sessao': JSON.stringify({ ri: 1, em, ms: 5000, xpTreinador: 10, gold: 20, abates: 30, shinies: 1 }) })
    const c = await carregar({ ...cena(), local: antes(1_000_000 - 5 * 60_000) })
    await c.passar(20_000)
    expect(lida(c)).toMatchObject({ ms: 5000, gold: 20, shinies: 1 })
    const d = await carregar({ ...cena(), local: antes(1_000_000 - 31 * 60_000) })
    await d.passar(20_000)
    expect(lida(d)).toMatchObject({ ms: 0, gold: 0, shinies: 0 })
  })
  it('leva o nick da conta do site; conta com o jogo sem esses números não quebra a automação', async () => {
    const c = await carregar({ ...cena(), nick: 'Fulano' })
    await c.passar(20_000)
    expect(lida(c).nick).toBe('Fulano')
    const d = await carregar({ v: { eventos: { ativo: { id: 1, tipo: 'altar' }, vistos: 1 }, herois: null } })
    await d.passar(2000)
    expect(d.comandos).toEqual([{ tipo: 'clicar_evento' }])
  })
})
