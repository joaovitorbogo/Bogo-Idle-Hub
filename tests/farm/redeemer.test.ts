import { describe, it, expect, vi } from 'vitest'
import { Redeemer } from '../../src/farm/redeem/redeemer'
import { RelogioFalso, diaLocal } from '../../src/shared/relogio'

const regra = { id: 'g', canal: 'c', rewardId: 'R', rewardTitulo: 'Pokébola', modo: 'sempre' as const, ativa: true }
const rec = { id: 'R', titulo: 'Pokébola', custo: 1000, ativa: true, pausada: false, emEstoque: true, pedeTexto: false }

function montar(o: { saldo?: number; trocar?: any } = {}) {
  const r = new RelogioFalso(); const msgs: any[] = []; let saldo = o.saldo ?? 3500
  const trocador = { trocar: vi.fn(o.trocar ?? (async () => { saldo -= 1000; return { ok: true } })) }
  const red = new Redeemer({ contaId: 'c1', relogio: r, emitir: (m) => msgs.push(m), trocador, saldo: () => saldo, recompensas: () => [rec], atualizarRecompensas: async () => {}, regras: () => [regra], podeTrocar: () => true, rnd: () => 0 })
  return { r, msgs, trocador, red }
}

describe('Redeemer', () => {
  it('troca enquanto houver saldo, com intervalo entre trocas', async () => {
    const { r, msgs, trocador, red } = montar()
    red.gatilho(); await r.avancar(2000 + 3000 * 3 + 100)
    expect(trocador.trocar).toHaveBeenCalledTimes(3)
    expect(msgs.filter((m) => m.evento?.tipo === 'troca_ok')).toHaveLength(3)
    expect(red.trocasHoje('g')).toBe(3)
  })
  it('erro de protocolo pede molde uma vez e para', async () => {
    const { r, msgs, trocador, red } = montar({ trocar: async () => ({ ok: false, erro: 'PersistedQueryNotFound', protocolo: true }) })
    red.gatilho(); await r.avancar(20000); red.gatilho(); await r.avancar(20000)
    expect(msgs.filter((m) => m.t === 'precisa_molde')).toHaveLength(1)
    expect(trocador.trocar).toHaveBeenCalledTimes(1)
  })
  it('3 falhas comuns seguidas desativam a regra', async () => {
    const { r, msgs, red } = montar({ trocar: async () => ({ ok: false, erro: 'TRANSACTION_IN_PROGRESS', protocolo: false }) })
    for (let i = 0; i < 3; i++) { red.gatilho(); await r.avancar(20000) }
    expect(msgs).toContainEqual({ t: 'regra:desativar', contaId: 'c1', regraId: 'g' })
  })
  it('pulo só é registrado quando o motivo muda', async () => {
    const { r, msgs, red } = montar({ saldo: 10 })
    red.gatilho(); await r.avancar(3000); red.gatilho(); await r.avancar(3000)
    expect(msgs.filter((m) => m.evento?.tipo === 'troca_pulada')).toHaveLength(1)
  })
})

describe('Redeemer — extras', () => {
  function montar2(o: { saldo?: number; trocar?: any; regras?: any[]; rec?: any; podeTrocar?: boolean; buffs?: () => any; base?: (dia: () => string) => { dia: string; porRegra: Record<string, number> } | undefined } = {}) {
    const r = new RelogioFalso(); const msgs: any[] = []; const st = { saldo: o.saldo ?? 3500, regras: o.regras ?? [regra] }
    const trocador = { trocar: vi.fn(o.trocar ?? (async () => { st.saldo -= 1000; return { ok: true, bruto: '{"ok":1}' } })) }
    const atualizar = vi.fn(async (_c: string) => {})
    const red = new Redeemer({ contaId: 'c1', relogio: r, emitir: (m) => msgs.push(m), trocador, saldo: () => st.saldo, recompensas: () => [o.rec ?? rec], atualizarRecompensas: atualizar, regras: () => st.regras, podeTrocar: () => o.podeTrocar ?? true, rnd: () => 0, buffs: o.buffs, trocasBase: o.base ? () => o.base!(() => diaLocal(r.agora())) : undefined })
    const eventos = () => msgs.filter((m) => m.t === 'evento').map((m) => m.evento)
    return { r, msgs, trocador, red, st, atualizar, eventos }
  }

  it('AutoBoost: regra só-evento troca até o buff cobrir o fim do evento (60 min por troca)', async () => {
    const H = 3_600_000
    const T0 = 1_700_000_000_000 // o início do RelogioFalso: a leitura precisa ser "fresca" (< 15 min)
    const t = montar2({ saldo: 10_000, regras: [{ ...regra, buff: 'xp', soEvento: true }],
      buffs: () => ({ fim: {}, minutos: 60, lidoEm: T0, xpAte: T0 + 2.5 * H }) })
    t.red.gatilho(); await t.r.avancar(60_000)
    expect(t.trocador.trocar).toHaveBeenCalledTimes(3) // 0 → 1 h → 2 h → 3 h ≥ 2,5 h
  })
  it('debounce: vários gatilhos seguidos viram uma passada só', async () => {
    const t = montar2({ saldo: 1500 })
    t.red.gatilho(); await t.r.avancar(1000); t.red.gatilho(); await t.r.avancar(1000); t.red.gatilho()
    await t.r.avancar(1900)
    expect(t.atualizar).not.toHaveBeenCalled()
    await t.r.avancar(200)
    expect(t.atualizar).toHaveBeenCalledTimes(1)
    expect(t.trocador.trocar).toHaveBeenCalledTimes(1)
  })
  it('troca que falha leva o detalhe (pedido e resposta bruta) para exportar', async () => {
    const t = montar2({ saldo: 1500, rec: { ...rec, prompt: 'Ganhe XP' }, trocar: async () => ({ ok: false, erro: 'PROPERTIES_MISMATCH', protocolo: false, bruto: 'HTTP 200\n{"error":"PROPERTIES_MISMATCH"}' }) })
    t.red.gatilho(); await t.r.avancar(3000)
    const ev = t.eventos().find((e) => e.tipo === 'troca_falhou')
    expect(ev.detalhe).toContain('Canal: c')
    expect(ev.detalhe).toContain('Recompensa: Pokébola (id R, custo 1000)')
    expect(ev.detalhe).toContain('Descrição: Ganhe XP')
    expect(ev.detalhe).toContain('Saldo antes: 1500')
    expect(ev.detalhe).toContain('{"error":"PROPERTIES_MISMATCH"}')
  })
  it('evento troca_ok com título, custo e valor', async () => {
    const t = montar2({ saldo: 1000 })
    t.red.gatilho(); await t.r.avancar(3000)
    expect(t.eventos()).toContainEqual(expect.objectContaining({ tipo: 'troca_ok', texto: 'Pokébola · −1000', valor: 1000, contaId: 'c1', canal: 'c' }))
  })
  it('manter_reserva não gasta abaixo da reserva', async () => {
    const t = montar2({ saldo: 3500, regras: [{ ...regra, modo: 'manter_reserva', reserva: 1500 }] })
    t.red.gatilho(); await t.r.avancar(30000)
    expect(t.trocador.trocar).toHaveBeenCalledTimes(2)
    expect(t.st.saldo).toBe(1500)
  })
  it('maxPorDia limita e zera na virada do dia', async () => {
    const t = montar2({ saldo: 100000, regras: [{ ...regra, maxPorDia: 2 }] })
    t.red.gatilho(); await t.r.avancar(30000)
    expect(t.trocador.trocar).toHaveBeenCalledTimes(2)
    await t.r.avancar(24 * 3600_000)
    expect(t.red.trocasHoje('g')).toBe(0)
    t.red.gatilho(); await t.r.avancar(30000)
    expect(t.trocador.trocar).toHaveBeenCalledTimes(4)
  })
  it('saldo que a plataforma ainda não atualizou não gera troca a mais', async () => {
    const t = montar2({ saldo: 1500, trocar: async () => ({ ok: true }) }) // saldo nunca muda
    t.red.gatilho(); await t.r.avancar(30000)
    expect(t.trocador.trocar).toHaveBeenCalledTimes(1)
  })
  it('trocas seguidas com saldo que a plataforma não atualiza respeitam a reserva (acumula o desconto)', async () => {
    const t = montar2({ saldo: 3500, trocar: async () => ({ ok: true }), regras: [{ ...regra, modo: 'manter_reserva', reserva: 1500 }] }) // saldo real nunca muda
    t.red.gatilho(); await t.r.avancar(60000)
    expect(t.trocador.trocar).toHaveBeenCalledTimes(2)
  })
  it('sem vínculo confirmado não troca', async () => {
    const t = montar2({ podeTrocar: false })
    t.red.gatilho(); await t.r.avancar(30000)
    expect(t.trocador.trocar).not.toHaveBeenCalled()
    expect(t.eventos()).toContainEqual(expect.objectContaining({ tipo: 'troca_pulada' }))
  })
  it('molde novo libera a conta depois do erro de protocolo', async () => {
    let n = 0
    const t = montar2({ saldo: 1000, trocar: async () => (++n === 1 ? { ok: false, erro: 'HTTP 400', protocolo: true } : { ok: true }) })
    t.red.gatilho(); await t.r.avancar(20000)
    expect(t.msgs).toContainEqual({ t: 'precisa_molde', contaId: 'c1', motivo: 'HTTP 400' })
    t.red.moldeChegou(); await t.r.avancar(20000)
    expect(t.trocador.trocar).toHaveBeenCalledTimes(2)
  })
  it('regra desativada só volta depois que o main grava ativa=false e o usuário religa', async () => {
    const t = montar2({ trocar: async () => ({ ok: false, erro: 'X', protocolo: false }) })
    for (let i = 0; i < 4; i++) { t.red.gatilho(); await t.r.avancar(20000) }
    expect(t.trocador.trocar).toHaveBeenCalledTimes(3)
    expect(t.eventos()).toContainEqual(expect.objectContaining({ tipo: 'troca_falhou', texto: expect.stringContaining('Regra desativada após 3 falhas') }))
    t.st.regras = [{ ...regra, ativa: false }]; t.red.gatilho(); await t.r.avancar(20000)
    t.st.regras = [regra]; t.red.gatilho(); await t.r.avancar(20000)
    expect(t.trocador.trocar).toHaveBeenCalledTimes(4)
  })
  it('erro transitório (sessão, Cloudflare, 429) não desativa a regra e não repete o evento', async () => {
    const t = montar2({ trocar: async () => ({ ok: false, erro: 'sessão da Kick expirada (401)', protocolo: false, transitorio: true }) })
    for (let i = 0; i < 5; i++) { t.red.gatilho(); await t.r.avancar(20000) }
    expect(t.trocador.trocar).toHaveBeenCalledTimes(5)
    expect(t.msgs.filter((m) => m.t === 'regra:desativar')).toHaveLength(0)
    expect(t.eventos().filter((e) => e.tipo === 'troca_falhou')).toHaveLength(1)
  })
  it('exceção do trocador conta como falha comum', async () => {
    const t = montar2({ trocar: async () => { throw new Error('rede caiu') } })
    t.red.gatilho(); await t.r.avancar(20000)
    expect(t.eventos()).toContainEqual(expect.objectContaining({ tipo: 'troca_falhou', texto: 'Pokébola: rede caiu' }))
  })
  it('varredura a cada 5 min depois de iniciar()', async () => {
    const t = montar2({ saldo: 0 })
    t.red.iniciar(); await t.r.avancar(3000)
    expect(t.atualizar).toHaveBeenCalledTimes(1)
    await t.r.avancar(5 * 60_000)
    expect(t.atualizar).toHaveBeenCalledTimes(2)
    t.red.parar(); await t.r.avancar(10 * 60_000)
    expect(t.atualizar).toHaveBeenCalledTimes(2)
  })
  it('diagnosticar troca ignorando a regra e devolve a resposta bruta', async () => {
    const t = montar2({ regras: [] })
    const r = await t.red.diagnosticar('C', 'R')
    expect(r.ok).toBe(true)
    expect(r.detalhe).toContain('{"ok":1}')
    expect(t.trocador.trocar).toHaveBeenCalledWith('c', rec)
  })
  it('diagnosticar explica por que não trocou', async () => {
    const t = montar2({ saldo: 5 })
    const r = await t.red.diagnosticar('c', 'R')
    expect(r).toMatchObject({ ok: false })
    expect(r.detalhe).toContain('saldo insuficiente')
    expect(t.trocador.trocar).not.toHaveBeenCalled()
  })
  it('troca_ok leva o regraId (o main conta as trocas do dia por regra)', async () => {
    const t = montar2({ saldo: 1000 })
    t.red.gatilho(); await t.r.avancar(3000)
    expect(t.eventos()).toContainEqual(expect.objectContaining({ tipo: 'troca_ok', regraId: 'g' }))
  })
  it('retomar (Redeemer novo) não zera o máx. por dia: o contador parte do que o main informou', async () => {
    const t = montar2({ saldo: 100000, regras: [{ ...regra, maxPorDia: 2 }], base: (dia) => ({ dia: dia(), porRegra: { g: 2 } }) })
    expect(t.red.trocasHoje('g')).toBe(2)
    t.red.gatilho(); await t.r.avancar(30000)
    expect(t.trocador.trocar).not.toHaveBeenCalled()
  })
  it('reiniciar com 1 de 2 trocas feitas hoje troca só mais uma', async () => {
    const t = montar2({ saldo: 100000, regras: [{ ...regra, maxPorDia: 2 }], base: (dia) => ({ dia: dia(), porRegra: { g: 1 } }) })
    t.red.gatilho(); await t.r.avancar(30000)
    expect(t.trocador.trocar).toHaveBeenCalledTimes(1)
  })
  it('a contagem informada de outro dia vale zero e a virada do dia zera', async () => {
    const t = montar2({ saldo: 100000, regras: [{ ...regra, maxPorDia: 2 }], base: () => ({ dia: '2000-01-01', porRegra: { g: 2 } }) })
    expect(t.red.trocasHoje('g')).toBe(0)
    t.red.gatilho(); await t.r.avancar(30000)
    expect(t.trocador.trocar).toHaveBeenCalledTimes(2)
  })
})

describe('Redeemer — manter no mínimo X horas de buff', () => {
  const H = 3_600_000
  it('cada troca conta "minutos" no buff até o jogo refletir: para no mínimo pedido', async () => {
    const r = new RelogioFalso(); const msgs: any[] = []; let saldo = 10_000
    const lidoEm = r.agora()
    const buffs = { fim: { xp: lidoEm + 30 * 60_000 }, minutos: 60, lidoEm }
    const trocador = { trocar: vi.fn(async () => { saldo -= 1000; return { ok: true } }) }
    const red = new Redeemer({ contaId: 'c1', relogio: r, emitir: (m) => msgs.push(m), trocador, saldo: () => saldo, recompensas: () => [rec],
      atualizarRecompensas: async () => {}, regras: () => [{ ...regra, buff: 'xp', manterHoras: 3 }], podeTrocar: () => true, rnd: () => 0, buffs: () => buffs })
    red.gatilho(); await r.avancar(2000 + 3000 * 5)
    // 30 min + 3 trocas de 1 h = 3h30 ≥ 3 h: a 4ª não acontece, mesmo com saldo para 10.
    expect(trocador.trocar).toHaveBeenCalledTimes(3)
    expect(msgs.filter((m) => m.evento?.tipo === 'troca_pulada').map((m) => m.evento.texto)).toEqual(['Pokébola: buff já tem o mínimo pedido'])
  })
  it('sem leitura do jogo não troca', async () => {
    const r = new RelogioFalso(); const msgs: any[] = []
    const trocador = { trocar: vi.fn(async () => ({ ok: true })) }
    const red = new Redeemer({ contaId: 'c1', relogio: r, emitir: (m) => msgs.push(m), trocador, saldo: () => 10_000, recompensas: () => [rec],
      atualizarRecompensas: async () => {}, regras: () => [{ ...regra, buff: 'shiny', manterHoras: 2 }], podeTrocar: () => true, rnd: () => 0, buffs: () => undefined })
    red.gatilho(); await r.avancar(5000)
    expect(trocador.trocar).not.toHaveBeenCalled()
  })
})

describe('Redeemer — regra para todos os canais', () => {
  it('percorre os canais da conta, acha a recompensa pelo nome e usa o saldo de cada um', async () => {
    const r = new RelogioFalso(); const msgs: any[] = []
    const saldos: Record<string, number> = { a: 1000, b: 0, c: 2000 }
    const recs: Record<string, any[]> = {
      a: [{ ...rec, id: 'RA' }], b: [{ ...rec, id: 'RB' }], c: [{ ...rec, id: 'RC', titulo: 'POKÉBOLA' }]
    }
    const trocador = { trocar: vi.fn(async (canal: string) => { saldos[canal] -= 1000; return { ok: true } }) }
    const atualizar = vi.fn(async (_c: string) => {})
    const red = new Redeemer({ contaId: 'c1', relogio: r, emitir: (m) => msgs.push(m), trocador, saldo: (c) => saldos[c],
      recompensas: (c) => recs[c] ?? [], atualizarRecompensas: atualizar, regras: () => [{ ...regra, canal: '*', rewardId: 'RA' }],
      podeTrocar: () => true, rnd: () => 0, canais: () => ['a', 'b', 'c'] })
    red.gatilho(); await r.avancar(60_000)
    expect(trocador.trocar.mock.calls.map((c) => c[0])).toEqual(['a', 'c', 'c'])
    expect(atualizar.mock.calls.map((c) => c[0])).toEqual(['a', 'c']) // b sem saldo para o custo conhecido: nem atualiza
    expect(msgs.filter((m) => m.evento?.tipo === 'troca_ok').map((m) => m.evento.canal)).toEqual(['a', 'c', 'c'])
  })
  it('para nos outros canais quando o motivo é da regra (buff cheio)', async () => {
    const r = new RelogioFalso()
    const trocador = { trocar: vi.fn(async () => ({ ok: true })) }
    const red = new Redeemer({ contaId: 'c1', relogio: r, emitir: () => {}, trocador, saldo: () => 9999,
      recompensas: () => [rec], atualizarRecompensas: async () => {}, podeTrocar: () => true, rnd: () => 0,
      regras: () => [{ ...regra, canal: '*', buff: 'xp', manterHoras: 1 }], canais: () => ['a', 'b'],
      buffs: () => ({ fim: {}, minutos: 60, lidoEm: 1_700_000_000_000 }) }) // início do RelogioFalso
    red.gatilho(); await r.avancar(60_000)
    expect(trocador.trocar).toHaveBeenCalledTimes(1) // a troca em "a" encheu o buff: "b" não troca
  })
  it('regra só por tipo de buff: em cada canal troca a recompensa daquele tipo, até o mínimo pedido', async () => {
    const r = new RelogioFalso(); const msgs: any[] = []
    const saldos: Record<string, number> = { a: 5000, b: 5000 }
    const R = (id: string, titulo: string, custo: number, extra = {}) => ({ id, titulo, custo, ativa: true, pausada: false, emEstoque: true, pedeTexto: false, ...extra })
    const recs: Record<string, any[]> = {
      // "a": o XP já foi trocado por mim nesta live (1 por usuário); "b": XP com outro nome, e um Shiny mais barato
      a: [R('a-shiny', 'Shiny Boost', 100), R('a-xp', 'Boost de XP', 1000, { maxPorUsuarioPorStream: 1, resgatadasPorMimNoStream: 1 })],
      b: [R('b-shiny', 'Shiny Boost', 100), R('b-xp', 'PokeIdle +XP', 1500)]
    }
    const trocador = { trocar: vi.fn(async (canal: string, rc: any) => { saldos[canal] -= rc.custo; return { ok: true } }) }
    const lidoEm = r.agora()
    const red = new Redeemer({ contaId: 'c1', relogio: r, emitir: (m) => msgs.push(m), trocador, saldo: (c) => saldos[c],
      recompensas: (c) => recs[c] ?? [], atualizarRecompensas: async () => {}, podeTrocar: () => true, rnd: () => 0,
      regras: () => [{ id: 'g', canal: '*', rewardId: '', rewardTitulo: 'XP · automático', modo: 'sempre', ativa: true, buff: 'xp', manterHoras: 10 }],
      canais: () => ['a', 'b'], buffs: () => ({ fim: { xp: lidoEm + 8.5 * 3_600_000 }, minutos: 60, lidoEm }) })
    red.gatilho(); await r.avancar(60_000)
    // 8 h 30 → 10 h 30: 2 trocas de 1 h, só de XP, no canal onde ainda dá (b); nunca o Shiny mais barato.
    expect(trocador.trocar.mock.calls.map((c) => `${c[0]}:${c[1].id}`)).toEqual(['b:b-xp', 'b:b-xp'])
    expect(msgs.filter((m) => m.evento?.tipo === 'troca_pulada').map((m) => m.evento.texto)).toContain('XP · automático: limite por usuário atingido')
  })
  it('regra desativada por falhas no meio da passada não segue para os próximos canais', async () => {
    const r = new RelogioFalso(); const msgs: any[] = []
    const trocador = { trocar: vi.fn(async (_canal: string) => ({ ok: false, erro: 'TRANSACTION_IN_PROGRESS', protocolo: false })) }
    const red = new Redeemer({ contaId: 'c1', relogio: r, emitir: (m) => msgs.push(m), trocador, saldo: () => 9999,
      recompensas: () => [rec], atualizarRecompensas: async () => {}, podeTrocar: () => true, rnd: () => 0,
      regras: () => [{ ...regra, canal: '*' }], canais: () => ['a', 'b'] })
    for (let i = 0; i < 2; i++) { red.gatilho(); await r.avancar(60_000) }
    // passada 1: a (falha 1), b (falha 2); passada 2: a (falha 3 → desativa) e para: b não é tentado
    expect(trocador.trocar.mock.calls.map((c) => c[0])).toEqual(['a', 'b', 'a'])
    expect(msgs).toContainEqual({ t: 'regra:desativar', contaId: 'c1', regraId: 'g' })
  })
})
