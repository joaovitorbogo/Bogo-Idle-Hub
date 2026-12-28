import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { criarParaOJogo } from '../../src/main/modulos/para-o-jogo'
import { StoreModulos } from '../../src/main/modulos/store-modulos'
import { flagsEfetivas, type ModuloPokeIdle } from '../../src/shared/modulos'
import type { PedidoParaOJogo } from '../../src/shared/para-o-jogo'

const FOTO = {
  situacao: 'ok', vip: true, gold: 100, refs: ['ball:1'], bolas: [1, 2], pokemons: [{ id: 5, nivel: 3, local: 'equipe' }], casas: 1, chocadeiras: 1,
  ovos: {}, auto: { semParar: false, bolasMarcadas: [] }
}
type Resposta = unknown | ((script: string) => unknown)

let dir: string
const REGRAS = { 'ball:1': { min: 5, alvo: 9 } }

function deps(o: { estado?: string; semPagina?: boolean; ler?: Resposta; enviar?: Resposta; modulos?: Partial<Record<ModuloPokeIdle, boolean>>; storage?: Record<string, unknown> } = {}) {
  // O store de verdade: é ele que funde o hub_auto_hunt por campo e troca as outras chaves inteiras.
  const store = new StoreModulos(mkdtempSync(join(dir, 'm-')))
  store.set('a', o.storage ?? { hub_auto_hunt: { reporEstoque: true, regras: REGRAS } })
  const perfil = { id: 'a', apelido: 'Ash', gameId: 'pokeidle', extensoes: [], modulos: { autoCaptura: true, ...o.modulos } }
  const scripts: string[] = []
  const registrar = vi.fn()
  const gravar = vi.fn((id: string, itens: Record<string, unknown>) => store.set(id, itens))
  const salvarModulos = vi.fn((_: string, m: Record<string, boolean>) => { perfil.modulos = { ...perfil.modulos, ...m } })
  const executar = async (s: string) => {
    scripts.push(s)
    // `in`, e não `??`: uma resposta null da página também é um caso de teste.
    const r = s.includes('paraOJogo.enviar(') ? ('enviar' in o ? o.enviar : comandosDe(s).map((c) => ({ id: c.id, ok: true }))) : 'ler' in o ? o.ler : FOTO
    return typeof r === 'function' ? r(s) : r
  }
  const paraOJogo = criarParaOJogo({
    codigo: () => '/*codigo*/', flags: () => flagsEfetivas(perfil.modulos), estados: () => ({ a: o.estado ?? 'conectada' }),
    executar: () => (o.semPagina ? undefined : executar), ler: (id) => store.get(id, null), gravar, salvarModulos, registrar, agora: () => 777
  })
  return { paraOJogo, scripts, registrar, gravar, salvarModulos, perfil, store, guardado: (k: string) => store.get('a', k)[k] }
}
/** Os comandos que foram no script de envio. */
const comandosDe = (s: string): { id: string; msg: Record<string, unknown> }[] => JSON.parse(/paraOJogo\.enviar\((.*)\)/s.exec(s)![1])
const pedido = (x: Partial<PedidoParaOJogo> = {}): PedidoParaOJogo => ({ perfilId: 'a', enviar: true, grupos: ['compras', 'captura'], tetoDia: 50, desligar: true, ...x })

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'para-o-jogo-')); vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers(); rmSync(dir, { recursive: true, force: true }) })

describe('criarParaOJogo', () => {
  it('prévia: só lê, não manda, não grava e não registra nada', async () => {
    const t = deps()
    const r = await t.paraOJogo(pedido({ enviar: false, grupos: [] }))
    expect([r.situacao, r.vip, r.resultados]).toEqual(['ok', true, []])
    expect(r.planos.map((p) => [p.grupo, p.situacao])).toEqual([['compras', 'vai'], ['treino', 'desligada'], ['chocadeira', 'desligada'], ['captura', 'vai'], ['radar', 'desligada']])
    expect(t.scripts.length).toBe(1)
    expect(t.scripts[0]).toContain('/*codigo*/')
    expect(t.scripts[0]).toContain('paraOJogo.ler({"nota":false,"itens":[],"especies":[]})')
    expect(t.gravar).not.toHaveBeenCalled()
    expect(t.salvarModulos).not.toHaveBeenCalled()
    expect(t.registrar).not.toHaveBeenCalled()
  })
  it('manda só os grupos marcados, marca o que passou e desliga no Hub o confirmado', async () => {
    const t = deps()
    const r = await t.paraOJogo(pedido())
    expect(comandosDe(t.scripts[1]).map((c) => c.id)).toEqual(['compras', 'pokebola'])
    expect(comandosDe(t.scripts[1])[0].msg.teto).toBe(50)
    expect(r.resultados).toEqual([{ grupo: 'compras', ok: true, desligou: true }, { grupo: 'captura', ok: true, desligou: true }])
    expect(t.guardado('hub_para_o_jogo')).toEqual({ compras: 777, captura: 777 })
    // Só o liga/desliga muda: as regras de compra continuam no Hub, para religar quando quiser.
    expect(t.guardado('hub_auto_hunt')).toMatchObject({ reporEstoque: false, regras: REGRAS })
    expect(t.salvarModulos).toHaveBeenCalledWith('a', { autoCaptura: false })
    expect(t.registrar).toHaveBeenCalledWith({ tipo: 'info', perfilId: 'a', texto: 'Passado para as Automações do jogo: Repor itens, Pokebola (desligado no Hub: Repor itens, Pokebola)' })
    const so = deps()
    await so.paraOJogo(pedido({ grupos: ['captura'] }))
    expect(comandosDe(so.scripts[1]).map((c) => c.id)).toEqual(['pokebola'])
  })
  it('sem "desligar no Hub", os módulos ficam como estão', async () => {
    const t = deps()
    const r = await t.paraOJogo(pedido({ desligar: false }))
    expect(r.resultados.map((x) => x.desligou)).toEqual([false, false])
    expect(t.salvarModulos).not.toHaveBeenCalled()
    expect(Object.keys(t.gravar.mock.calls[0][1])).toEqual(['hub_para_o_jogo'])
  })
  it('o que o jogo recusou não é desligado no Hub nem marcado, e o motivo aparece', async () => {
    const t = deps({ enviar: [{ id: 'compras', ok: false, motivo: 'recusado', detalhe: 'rep.invalida' }, { id: 'pokebola', ok: true }] })
    const r = await t.paraOJogo(pedido())
    expect(r.resultados).toEqual([{ grupo: 'compras', ok: false, motivo: 'recusado', desligou: false }, { grupo: 'captura', ok: true, desligou: true }])
    expect(t.guardado('hub_para_o_jogo')).toEqual({ captura: 777 })
    expect(t.guardado('hub_auto_hunt')).toMatchObject({ reporEstoque: true })
    expect(t.registrar).toHaveBeenCalledWith({ tipo: 'erro', perfilId: 'a', texto: 'Não passou para as Automações do jogo: Repor itens (o jogo recusou: rep.invalida)' })
  })
  it('treino com uma fila só confirmada não conta como passado', async () => {
    const t = deps({ modulos: { treinador: true }, enviar: [{ id: 'expShare', ok: true }, { id: 'casa', ok: false, motivo: 'sem_resposta' }] })
    const r = await t.paraOJogo(pedido({ grupos: ['treino'] }))
    expect(comandosDe(t.scripts[1]).map((c) => c.id)).toEqual(['expShare', 'casa'])
    expect(r.resultados).toEqual([{ grupo: 'treino', ok: false, motivo: 'sem_resposta', desligou: false }])
    expect(t.salvarModulos).not.toHaveBeenCalled()
  })
  it('o jogo já está igual: não manda nada, mas desliga no Hub', async () => {
    const t = deps({ ler: { ...FOTO, auto: { semParar: true, bolasMarcadas: [] } } })
    const r = await t.paraOJogo(pedido({ grupos: ['captura'] }))
    expect(t.scripts.length).toBe(1)
    expect(r.resultados).toEqual([{ grupo: 'captura', ok: true, desligou: true }])
  })
  it('depois de passar e desligar, o botão ainda serve: a regra mudada no Hub é passada de novo', async () => {
    const t = deps()
    await t.paraOJogo(pedido({ grupos: ['compras'] }))
    t.store.set('a', { hub_auto_hunt: { regras: { 'ball:1': { min: 50, alvo: 90 } } } })
    const r = await t.paraOJogo(pedido({ grupos: ['compras'] }))
    expect(comandosDe(t.scripts[3])[0].msg.itens).toEqual({ 'ball:1': { on: true, min: 50, max: 90 } })
    // Já estava desligada no Hub: não há o que desligar de novo.
    expect(r.resultados).toEqual([{ grupo: 'compras', ok: true, desligou: false }])
  })
  it('grupo sem o que passar (desligado, vazio, sem VIP) não vira resultado', async () => {
    const t = deps({ ler: { ...FOTO, vip: false }, storage: {} })
    const r = await t.paraOJogo(pedido({ grupos: ['compras', 'treino', 'captura'] }))
    expect([r.vip, r.resultados, t.scripts.length]).toEqual([false, [], 1])
    expect(t.gravar).not.toHaveBeenCalled()
  })
  it('a config é relida antes de desligar: uma regra criada durante o envio não se perde', async () => {
    const regra = { id: 'r1', active: true, targetType: 'item', targetId: 7, targetName: 'X', maxPriceGold: 5, maxQty: 1 }
    const t = deps({
      modulos: { rotomSniper: true }, storage: { rotom_sniper_rules: [regra] },
      enviar: () => { t.store.set('a', { rotom_sniper_rules: [regra, { ...regra, id: 'nova' }] }); return [{ id: 'radar', ok: true }] }
    })
    await t.paraOJogo(pedido({ grupos: ['radar'] }))
    expect((t.guardado('rotom_sniper_rules') as { id: string; active: boolean }[]).map((r) => [r.id, r.active])).toEqual([['r1', false], ['nova', true]])
  })
  it('conta desligada, sem página, sem módulos ou no desafio de humano: diz qual é o caso', async () => {
    const situacao = async (o: Parameters<typeof deps>[0]) => { const t = deps(o); const r = await t.paraOJogo(pedido()); expect(r.planos).toEqual([]); expect(t.registrar).not.toHaveBeenCalled(); return r.situacao }
    expect(await situacao({ estado: 'caiu' })).toBe('desconectada')
    expect(await situacao({ semPagina: true })).toBe('desconectada')
    expect(await situacao({ ler: { situacao: 'sem_modulos' } })).toBe('sem_modulos')
    expect(await situacao({ ler: { situacao: 'humano' } })).toBe('humano')
    for (const ler of [null, 'x', { situacao: 'outra' }, { situacao: 'ok' }, () => { throw new Error('recarregou') }]) expect(await situacao({ ler })).toBe('sem_resposta')
  })
  it('a página recarregou no meio: o limite de tempo solta a conta e nada é desligado', async () => {
    const t = deps({ enviar: () => new Promise(() => {}) })
    const p = t.paraOJogo(pedido())
    await vi.advanceTimersByTimeAsync(1)
    // Enquanto esta conta está no meio de um envio, outro pedido dela é recusado.
    expect((await t.paraOJogo(pedido())).situacao).toBe('ocupada')
    await vi.advanceTimersByTimeAsync(120_000)
    expect((await p).resultados).toEqual([{ grupo: 'compras', ok: false, motivo: 'sem_resposta', desligou: false }, { grupo: 'captura', ok: false, motivo: 'sem_resposta', desligou: false }])
    expect(t.salvarModulos).not.toHaveBeenCalled()
    const preso = deps({ ler: () => new Promise(() => {}) })
    const q = preso.paraOJogo(pedido())
    await vi.advanceTimersByTimeAsync(60_000)
    expect((await q).situacao).toBe('sem_resposta')
    expect((await deps().paraOJogo(pedido())).situacao).toBe('ok')
  })
  it('resposta estranha da página não vira sucesso nem texto no histórico', async () => {
    const t = deps({ enviar: [{ id: 'compras', ok: 'sim', motivo: '<b>', detalhe: '<script>' }, 5] })
    const r = await t.paraOJogo(pedido())
    expect(r.resultados.map((x) => [x.ok, x.motivo])).toEqual([[false, 'sem_resposta'], [false, 'sem_resposta']])
    expect(JSON.stringify(t.registrar.mock.calls)).not.toContain('<')
  })
})
