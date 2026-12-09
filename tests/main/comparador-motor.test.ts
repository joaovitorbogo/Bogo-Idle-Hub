import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

// O motor ORIGINAL (os <script> do comparador.html, sem o catálogo de 630 KB) contra o do Hub
// (modulos/pokeidle-hub/comparador/motor.js), com os mesmos dados.
// - especies-amostra.json: entradas do window.PI_ESPECIES do HTML (o formato compacto que o original lê);
// - criaturas-ao-vivo.json: as mesmas espécies no formato do catálogo que PIH.carregarJogo() monta
//   (creatures.json: pokeId, baseHp…, type1/type2, attacks[]). Surskit e Lileep são as entradas cruas
//   do creatures.json do jogo; as outras levam os valores do PI_ESPECIES (os golpes delas mudam no
//   caminho do cliente, que só roda na página).
const FIX = join(__dirname, '../fixtures/comparador-original')
const ORIGINAL = readFileSync(join(FIX, 'scripts-originais.js'), 'utf8')
const MOTOR = readFileSync(join(__dirname, '../../modulos/pokeidle-hub/comparador/motor.js'), 'utf8')
const AMOSTRA = JSON.parse(readFileSync(join(FIX, 'especies-amostra.json'), 'utf8')) as { id: number; n: string; b: number[]; m: unknown[][] }[]
const AO_VIVO = JSON.parse(readFileSync(join(FIX, 'criaturas-ao-vivo.json'), 'utf8')) as Record<string, unknown>[]

type Elemento = { value: string; hidden: boolean; innerHTML: string; textContent: string; className: string; h: Record<string, ((...a: unknown[]) => void)[]> }

/** Roda a página original num contexto vm com um DOM mínimo (só o que os scripts tocam). */
function paginaOriginal() {
  const els = new Map<string, Elemento>()
  const el = (id: string): Elemento => {
    if (!els.has(id)) {
      const e = {
        value: '', hidden: false, innerHTML: '', textContent: '', className: '', h: {} as Elemento['h'],
        classList: { toggle: () => {}, contains: () => false },
        setAttribute: () => {}, focus: () => {}, scrollIntoView: () => {},
        addEventListener(t: string, f: () => void) { (this.h[t] ??= []).push(f) }
      }
      els.set(id, e)
    }
    return els.get(id)!
  }
  const timers: (() => void)[] = []
  const ctx: Record<string, unknown> = {
    document: { getElementById: el },
    setTimeout: (f: () => void) => { timers.push(f); return timers.length }, clearTimeout: () => {}
  }
  ctx.globalThis = ctx
  ctx.window = ctx
  ctx.PI_ESPECIES = structuredClone(AMOSTRA)
  vm.createContext(ctx)
  vm.runInContext(ORIGINAL, ctx)
  const g = ctx as { PokeIdlePvePower: any; PokeIdleComparator: any }
  return {
    el, PvePower: g.PokeIdlePvePower, Comparator: g.PokeIdleComparator,
    clicar: (id: string, ...args: unknown[]) => el(id).h.click?.forEach((f) => f(...args)),
    rodarTimers: () => { for (const f of timers.splice(0)) f() }
  }
}

function motorHub() {
  const ctx: Record<string, unknown> = {}
  vm.createContext(ctx)
  vm.runInContext(MOTOR, ctx)
  const M = (ctx.__pokeidleHunt as { comparadorMotor: any }).comparadorMotor
  const cat = M.criarCatalogo(AO_VIVO.map(M.especieDoJogo))
  return { M, cat }
}

/** Os números do resultado renderizado pelo original: poder de cada lado, stats na ordem e a diferença. */
function lerResultado(html: string) {
  const poderes = [...html.matchAll(/<div class="summary-power"><span>[^<]*<\/span><strong>([^<]+)<\/strong><small>melhor golpe: ([^·]+) ·/g)]
    .map((m) => ({ poder: Number(m[1].replace(/\./g, '')), golpe: m[2].trim() }))
  const stats = [...html.matchAll(/<div class="stat-row"><span>[^<]+<\/span><div><strong[^>]*>([^<]+)<\/strong>/g)].map((m) => Number(m[1].replace(/\./g, '')))
  const delta = html.match(/<div class="delta [^"]+">([^<]+)<small>/)?.[1]
  return { poderes, stats, delta }
}

describe('comparador: motor do Hub x motor do comparador.html', () => {
  it('as fichas de exemplo do HTML (Blastoise A e B) dão o mesmo poder, os mesmos stats e a mesma diferença', () => {
    const o = paginaOriginal()
    o.clicar('example')
    o.rodarTimers() // o "Carregar exemplo" agenda a comparação
    const fichaA = o.el('a').value
    const fichaB = o.el('b').value
    expect(fichaA).toContain('# Blastoise — ficha do PokeIdle')
    expect(o.el('message').className).toBe('message')
    const original = lerResultado(o.el('result').innerHTML)
    expect(original.poderes).toHaveLength(2)

    const { M, cat } = motorHub()
    const a = M.parseFicha(fichaA, cat)
    const b = M.parseFicha(fichaB, cat)
    M.validar(a, 'Pokémon A'); M.validar(b, 'Pokémon B')
    expect([a.speciesId, a.level, a.potency, a.quality, a.shiny]).toEqual([9, 1265, 2, 1.517, false])
    expect(b.ivs).toEqual({ hp: 28, atk: 28, def: 25, spAtk: 25, spDef: 27, speed: 27 })
    const r = M.comparar({ a, b, level: Math.max(a.level, b.level) }, cat.especie)
    expect(r.level).toBe(1265)
    expect([r.a.powerWithMoveCooldown, r.b.powerWithMoveCooldown]).toEqual(original.poderes.map((p) => p.poder))
    expect([r.a.bestMove, r.b.bestMove]).toEqual(original.poderes.map((p) => p.golpe))
    const stats = [...M.STATS.map((k: string) => r.a.stats[k]), ...M.STATS.map((k: string) => r.b.stats[k])]
    expect(stats).toEqual(original.stats)
    const pct = r.powerDeltaPct as number
    expect(`${pct > 0 ? '+' : ''}${pct.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`).toBe(original.delta)

    // O mesmo par direto no PokeIdleComparator original: lado a lado, campo a campo.
    const orig = o.Comparator.compare({ mine: a, shop: b, level: 1265 })
    for (const [meu, dele] of [[r.a, orig.mine], [r.b, orig.shop]]) {
      for (const k of ['power', 'powerWithMoveCooldown', 'bestMove', 'combatHP', 'cooldownDiscountPct', 'ivTotal', 'totalStats', 'level', 'potency', 'quality', 'shiny', 'name', 'speciesId']) {
        expect(meu[k], k).toEqual(dele[k])
      }
      expect({ ...meu.stats }).toEqual({ ...dele.stats })
      expect(meu.types).toEqual(dele.types)
    }
    expect(r.powerDeltaPct).toBe(orig.powerDeltaPct)
  })

  it('PokeIdlePvePower.calcular/normalizar: mesmo poder, stats e golpe em todas as espécies da amostra e casos de borda', () => {
    const o = paginaOriginal()
    const { M, cat } = motorHub()
    const casos = [
      { level: 1265, potencia: 2, quality: 1.517, shiny: false, ivs: { hp: 30, atk: 23, def: 29, spAtk: 23, spDef: 28, speed: 31 } },
      { level: 1, potencia: 1, quality: 0.8, shiny: false, ivs: { hp: 1, atk: 1, def: 1, spAtk: 1, spDef: 1, speed: 1 } },
      { level: 15, potencia: 5, quality: 1.8, shiny: true, ivs: { hp: 32, atk: 32, def: 32, spAtk: 32, spDef: 32, speed: 32 } }, // golpes por nível de aprendizado
      { level: 400, potencia: 3, quality: 1.2, shiny: 'true', ivs: { hp: 12, atk: 30, def: 5, spAtk: 2, spDef: 31, speed: 16 }, refino: { hp: 40, atk: 120.7, speed: 500 } },
      { level: 800, potencia: 4, quality: 1.33, shiny: 1, ivs: { hp: 20, atk: 20, def: 20, spAtk: 20, spDef: 20, speed: 20 }, refino: '{"spAtk":75,"spDef":9}', tmElemental: 'FIRE' },
      { level: 100, potencia: 2, quality: 1, shiny: false, ivs: { hp: 16, atk: 16, def: 16, spAtk: 16, spDef: 16, speed: 16 }, tmElemental: 'WATER' }
    ]
    let conferidos = 0
    for (const e of AMOSTRA) {
      const meu = cat.especie(e.id)
      expect(meu, `espécie ${e.id}`).not.toBeNull()
      for (const p of casos) {
        const dele = o.PvePower.calcular(p, e, 0, 'gold')
        const r = M.calcular(p, meu)
        expect({ power: r.power, move: r.move, combatHP: r.combatHP, stats: { ...r.stats } }, `${e.n} nv ${p.level}`)
          .toEqual({ power: dele.power, move: dele.move, combatHP: dele.combatHP, stats: dele.stats })
        const n1 = o.PvePower.normalizar(p, e, 0, 'gold')
        const n2 = M.normalizar(p, meu)
        expect([n2.power, n2.currentPower, n2.currentMove, n2.referenceLevel]).toEqual([n1.power, n1.currentPower, n1.currentMove, n1.referenceLevel])
        conferidos++
      }
    }
    expect(conferidos).toBe(AMOSTRA.length * casos.length)
    // Dado inválido: null nos dois.
    expect(M.calcular({ ...casos[0], potencia: 6 }, cat.especie(9))).toBeNull()
    expect(o.PvePower.calcular({ ...casos[0], potencia: 6 }, AMOSTRA[0], 0, 'gold')).toBeNull()
  })

  it('especieDoJogo: a entrada crua do creatures.json vira exatamente a do PI_ESPECIES (tipos, base e golpes)', () => {
    const { M } = motorHub()
    for (const c of AO_VIVO) {
      const compacta = M.especieDoJogo(c)
      const orig = AMOSTRA.find((e) => e.id === compacta.id)!
      expect([compacta.id, compacta.n, compacta.t, compacta.b]).toEqual([orig.id, orig.n, (orig as unknown as { t: string[] }).t, orig.b])
      expect(compacta.m).toEqual(orig.m)
      expect(compacta.look).toBe(c.looktype)
    }
  })

  it('a mesma mensagem de erro do original quando falta dado na ficha', () => {
    const o = paginaOriginal()
    const { M, cat } = motorHub()
    const ficha = '# Blastoise — ficha do PokeIdle\n- Espécie: Blastoise (#9)\n- Nível: 50\n- Potência: P2\n- Qualidade: 1.2\n\n| Stat | Base | IV (1–32) |\n|---|---|---|\n| HP | 79 | 30 |\n| ATK | 83 | 2 |'
    o.el('a').value = ficha
    o.el('b').value = ficha
    o.clicar('compare', true)
    expect(o.el('message').className).toBe('message error')
    expect(() => M.validar(M.parseFicha(ficha, cat), 'Pokémon A')).toThrow(o.el('message').textContent)
    expect(o.el('message').textContent).toBe('Pokémon A: faltam Shiny: sim/não; IVs individuais: DEF, SP.ATK, SP.DEF, SPD.')
  })

  it('ficha JSON e pokémon do jogo (estado do WebSocket) dão o mesmo lado que a ficha Markdown', () => {
    const { M, cat } = motorHub()
    const ivs = { hp: 30, atk: 23, def: 29, spAtk: 23, spDef: 28, speed: 31 }
    const json = M.parseFicha(JSON.stringify({ ficha: { especie: 'Blastoise', level: '1.265', potencia: 'P2', qualidade: '1,517', shiny: 'não', ivs: [30, 23, 29, 23, 28, 31] } }), cat)
    const doJogo = M.pokemonDoJogo({ id: 77, nome: 'Blastoise', speciesId: 9, level: 1265, potencia: 2, quality: 1.517, shiny: false, ivs, refino: null, tmElemental: null })
    expect(doJogo).toMatchObject({ speciesId: 9, level: 1265, potency: 2, quality: 1.517, shiny: false, ivs, refino: {}, tmElemental: null, tmFisico: false })
    const r1 = M.comparar({ a: json, b: doJogo, level: 1265 }, cat.especie)
    expect(r1.a.powerWithMoveCooldown).toBe(r1.b.powerWithMoveCooldown)
    expect(r1.powerDeltaPct).toBe(0)
    // Refino que o jogo manda como texto JSON entra na conta (como o normalizarRefino do jogo).
    const comRefino = M.pokemonDoJogo({ speciesId: 9, level: 1265, potencia: 2, quality: 1.517, shiny: false, ivs, refino: '{"atk":300,"spAtk":300}' })
    expect(comRefino.refino).toEqual({ atk: 300, spAtk: 300 })
    const r2 = M.comparar({ a: json, b: comRefino, level: 1265 }, cat.especie)
    expect(r2.powerDeltaPct).toBeGreaterThan(0)
  })

  it('TM elemental física só muda a categoria do golpe da TM (regra do jogo); sem tmFisico é a do original', () => {
    const o = paginaOriginal()
    const { M, cat } = motorHub()
    const p = { level: 900, potencia: 2, quality: 1.5, shiny: false, ivs: { hp: 30, atk: 32, def: 30, spAtk: 1, spDef: 30, speed: 30 }, tmElemental: 'WATER' }
    const especial = M.calcular(p, cat.especie(9))
    expect(especial.power).toBe(o.PvePower.calcular(p, AMOSTRA[0], 0, 'gold').power)
    const fisica = M.calcular({ ...p, tmFisico: true }, cat.especie(9))
    expect(fisica.move).toBe('TM WATER')
    expect(fisica.power).toBeGreaterThanOrEqual(especial.power)
  })

  it('lendários: a lista do original por padrão; ehLendario troca pela regra do jogo', () => {
    const { M, cat } = motorHub()
    const p = { level: 100, potencia: 1, quality: 1, shiny: false, ivs: { hp: 16, atk: 16, def: 16, spAtk: 16, spDef: 16, speed: 16 } }
    // 9150 (Mega Mewtwo X) não está na lista do original; 3150 (Mega Mewtwo Y) está.
    expect(M.lendarioPadrao(3150)).toBe(true)
    expect(M.lendarioPadrao(9150)).toBe(false)
    const semRegra = M.calcular(p, cat.especie(9150))
    const comRegra = M.calcular(p, cat.especie(9150), { ehLendario: (id: number) => id === 9150 })
    expect(comRegra.stats.hp).toBeGreaterThan(semRegra.stats.hp * 3.9)
    expect(comRegra.power).toBeGreaterThan(semRegra.power * 50) // ×4 em todos os stats: o poder sobe ~4⁴ vezes
  })

  describe('ordenarConta ("Da conta" ordenado por poder, nível, nota, IV ou nome)', () => {
    const ivs = (n: number) => ({ hp: n, atk: n, def: n, spAtk: n, spDef: n, speed: n })
    // Charizard alto nível e fraco de nota; Blastoise médio e ótimo; Surskit baixo; um sem IVs (dado incompleto).
    const pks = [
      { id: 1, nome: 'Charizard', speciesId: 6, level: 800, potencia: 1, quality: 0.9, shiny: false, ivs: ivs(10) },
      { id: 2, nome: 'Blastoise', speciesId: 9, level: 600, potencia: 5, quality: 1.7, shiny: false, ivs: ivs(32) },
      { id: 3, nome: 'Surskit', speciesId: 283, level: 50, potencia: 2, quality: 1.2, shiny: false, ivs: ivs(20) },
      { id: 4, nome: 'Abra', speciesId: 63, level: 900, potencia: 1, quality: 1.0, shiny: false, ivs: {} }
    ]
    const ids = (l: { pk: { id: number } }[]) => l.map((x) => x.pk.id)

    it('poder estimado sem nível da comparação: todos no maior nível da conta; sem dados para calcular vai para o fim', () => {
      const { M, cat } = motorHub()
      const r = M.ordenarConta(pks, { criterio: 'poder', desc: true, especieDe: cat.especie })
      expect(r.nivel).toBe(900) // o maior nível da conta (o Abra, mesmo sem poder calculável)
      const no900 = (i: number, esp: number) => M.ladoNoNivel(M.pokemonDoJogo(pks[i]), 900, cat.especie(esp)).powerWithMoveCooldown
      expect(r.map((x: { poder: number | null }) => x.poder)).toEqual([no900(1, 9), ...[no900(0, 6), no900(2, 283)].sort((a, b) => b - a), null])
      expect(ids(r)[0]).toBe(2)
      expect(ids(r)[3]).toBe(4)
      // Crescente: o sem poder continua no fim.
      expect(ids(M.ordenarConta(pks, { criterio: 'poder', desc: false, especieDe: cat.especie })).slice(-2)).toEqual([2, 4])
    })

    it('poder no nível da comparação: todos projetados no mesmo nível', () => {
      const { M, cat } = motorHub()
      const l = M.ordenarConta(pks, { criterio: 'poder', desc: true, especieDe: cat.especie, nivel: 1000 })
      expect(l.nivel).toBe(1000)
      expect(l[0].poder).toBe(M.ladoNoNivel(M.pokemonDoJogo(pks[1]), 1000, cat.especie(9)).powerWithMoveCooldown)
      expect(ids(l)[0]).toBe(2)
    })

    it('nível, nota (qualidade), IV total e nome; empate desempata pelo nome', () => {
      const { M } = motorHub()
      expect(ids(M.ordenarConta(pks, { criterio: 'nivel', desc: true }))).toEqual([4, 1, 2, 3])
      expect(ids(M.ordenarConta(pks, { criterio: 'nota', desc: true }))).toEqual([2, 3, 4, 1])
      expect(ids(M.ordenarConta(pks, { criterio: 'iv', desc: true }))).toEqual([2, 3, 1, 4])
      expect(ids(M.ordenarConta(pks, { criterio: 'nome', desc: false }))).toEqual([4, 2, 1, 3])
      const empate = [{ ...pks[0], id: 7, nome: 'Zubat', level: 5 }, { ...pks[0], id: 8, nome: 'Arbok', level: 5 }]
      expect(ids(M.ordenarConta(empate, { criterio: 'nivel', desc: true }))).toEqual([8, 7])
    })
  })
})
