import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

const CODIGO = readFileSync(join(__dirname, '../../modulos/pokeidle-hub/auto-capture/src/engine.js'), 'utf8')

/** Carrega o engine.js num contexto isolado e devolve o `_interno`. */
function carregar() {
  const ctx: Record<string, unknown> = { console, Math, Number, String, Object, Array, Map, Set, JSON, Date }
  ctx.globalThis = ctx
  vm.createContext(ctx)
  vm.runInContext(CODIGO, ctx)
  return (ctx.__pokeidleHunt as any).engine._interno
}

// A regra do jogo (`escudoSazonal` de shared/dia-sazonal.mjs, jogo 1.539.5).
function escudoSazonal(nivel: unknown, mediana: unknown) {
  const alvo = Number(mediana)
  const n = Number(nivel)
  return Number.isFinite(alvo) && alvo > 1 && Number.isFinite(n) && n < alvo
}

describe('engine.js: tipo do dia lido do estado do jogo', () => {
  const { tipoDoDia } = carregar()

  it('usa eu.diaSazonal.tipo, como o tipoDoDiaSazonal do jogo', () => {
    expect(tipoDoDia({ diaSazonal: { tipo: 'DARK', fim: 1 } })).toBe('DARK')
  })

  it('estado com diaSazonal sem tipo válido: dia sem tipo (null)', () => {
    expect(tipoDoDia({ diaSazonal: { tipo: null } })).toBeNull()
    expect(tipoDoDia({ diaSazonal: { tipo: 'dark<script>' } })).toBeNull()
    expect(tipoDoDia({ diaSazonal: null })).toBeNull()
  })

  it('estado sem o campo: desconhecido (undefined), para quem chama cair no ícone da tela', () => {
    expect(tipoDoDia({ level: 10 })).toBeUndefined()
    expect(tipoDoDia(null)).toBeUndefined()
  })
})

describe('engine.js: Shield do Novato no dia sazonal', () => {
  const { escudoDoNovato } = carregar()
  const eu = (level: number) => ({ level, loja: { alvoAtrasados: 300, medianaServidor: 150 } })

  it('usa a mediana do servidor, como o jogo (não o alvo do Boost dos Atrasados)', () => {
    const mod = { sazonal: { escudoSazonal } }
    expect(escudoDoNovato({ mod, eu: eu(200) })).toBe(false)
    expect(escudoDoNovato({ mod, eu: eu(100) })).toBe(true)
  })

  it('sem o módulo do jogo, a cópia local segue a mesma regra', () => {
    expect(escudoDoNovato({ mod: {}, eu: eu(200) })).toBe(false)
    expect(escudoDoNovato({ mod: {}, eu: eu(100) })).toBe(true)
  })

  it('sem a mediana, ninguém tem o escudo', () => {
    const semMediana = { level: 10, loja: { alvoAtrasados: 300 } }
    expect(escudoDoNovato({ mod: { sazonal: { escudoSazonal } }, eu: semMediana })).toBe(false)
    expect(escudoDoNovato({ mod: {}, eu: semMediana })).toBe(false)
  })
})
