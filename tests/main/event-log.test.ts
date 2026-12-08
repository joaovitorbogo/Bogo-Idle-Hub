// tests/main/event-log.test.ts
import { describe, it, expect, beforeEach } from 'vitest'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventLog } from '../../src/main/store/event-log'
import { RelogioFalso } from '../../src/shared/relogio'

describe('EventLog', () => {
  let dir: string; let r: RelogioFalso
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ev-')); r = new RelogioFalso(new Date(2026, 11, 8, 10, 0).getTime()) })

  it('grava JSONL do dia', () => {
    const log = new EventLog(dir, r)
    log.registrar({ tipo: 'caiu', texto: 'sem conexão', perfilId: 'p1' })
    expect(readdirSync(dir)).toEqual(['2026-12-08.jsonl'])
    expect(JSON.parse(readFileSync(join(dir, '2026-12-08.jsonl'), 'utf8').trim()).tipo).toBe('caiu')
  })
  it('resumo soma pontos, quedas e trocas', () => {
    const log = new EventLog(dir, r)
    log.registrar({ tipo: 'pontos', texto: '+10', contaId: 'c1', valor: 10 })
    log.registrar({ tipo: 'bonus', texto: '+50', contaId: 'c1', valor: 50 })
    log.registrar({ tipo: 'caiu', texto: 'x', perfilId: 'p1' })
    log.registrar({ tipo: 'troca_ok', texto: 'Pokébola', contaId: 'c1' })
    const s = log.resumoDoDia()
    expect(s).toMatchObject({ data: '2026-12-08', pontos: 60, bonus: 1, quedas: 1, trocasOk: 1 })
    expect(s.porPerfil.p1.quedas).toBe(1); expect(s.porConta.c1.pontos).toBe(60)
  })
  it('recentes filtra e vem do mais novo para o mais velho', () => {
    const log = new EventLog(dir, r)
    log.registrar({ tipo: 'info', texto: '1', perfilId: 'p1' })
    log.registrar({ tipo: 'info', texto: '2', perfilId: 'p2' })
    log.registrar({ tipo: 'info', texto: '3', perfilId: 'p1' })
    expect(log.recentes({ perfilId: 'p1' }).map((e) => e.texto)).toEqual(['3', '1'])
  })
  it('relê o dia atual ao reiniciar', () => {
    new EventLog(dir, r).registrar({ tipo: 'info', texto: 'a' })
    expect(new EventLog(dir, r).recentes()).toHaveLength(1)
  })
  it('limparAntigos apaga só arquivos com mais de N dias', () => {
    const log = new EventLog(dir, r)
    log.registrar({ tipo: 'info', texto: 'hoje' })
    writeFileSync(join(dir, '2026-10-01.jsonl'), '')
    writeFileSync(join(dir, '2026-11-07.jsonl'), '')
    writeFileSync(join(dir, '2026-11-08.jsonl'), '')
    log.limparAntigos(30)
    expect(readdirSync(dir).sort()).toEqual(['2026-11-08.jsonl', '2026-12-08.jsonl'])
  })
  it('ao reler, pula linhas corrompidas', () => {
    const arq = join(dir, '2026-12-08.jsonl')
    writeFileSync(arq,
      JSON.stringify({ ts: 1, tipo: 'info', texto: 'ok1' }) + '\n' +
      '{linha quebrada\n' +
      JSON.stringify({ ts: 2, tipo: 'info', texto: 'ok2' }) + '\n')
    expect(new EventLog(dir, r).recentes().map((e) => e.texto)).toEqual(['ok2', 'ok1'])
  })
  it('trocasHojePorRegra conta troca_ok por conta e regra, só do dia (e sobrevive ao reinício)', () => {
    const log = new EventLog(dir, r)
    log.registrar({ tipo: 'troca_ok', texto: 'a', contaId: 'c1', regraId: 'g' })
    log.registrar({ tipo: 'troca_ok', texto: 'b', contaId: 'c1', regraId: 'g' })
    log.registrar({ tipo: 'troca_ok', texto: 'diag', contaId: 'c1' }) // diagnóstico: sem regra
    log.registrar({ tipo: 'troca_ok', texto: 'c', contaId: 'c2', regraId: 'g' })
    log.registrar({ tipo: 'troca_falhou', texto: 'x', contaId: 'c1', regraId: 'g' })
    expect(log.trocasHoje('c1')).toEqual({ dia: '2026-12-08', porRegra: { g: 2 } })
    expect(new EventLog(dir, r).trocasHoje('c1').porRegra).toEqual({ g: 2 })
    r.avancar(24 * 3600_000)
    expect(log.trocasHoje('c1')).toEqual({ dia: '2026-12-09', porRegra: {} })
  })
  it('falha ao gravar o arquivo não lança: o evento segue em memória e é emitido', () => {
    const log = new EventLog(dir, r)
    mkdirSync(join(dir, '2026-12-08.jsonl')) // um diretório no lugar do arquivo: appendFileSync dá EISDIR
    const vistos: string[] = []
    log.on('evento', (e) => vistos.push(e.texto))
    expect(() => log.registrar({ tipo: 'caiu', texto: 'sem disco', perfilId: 'p1' })).not.toThrow()
    expect(vistos).toEqual(['sem disco'])
    expect(log.recentes().map((e) => e.texto)).toEqual(['sem disco'])
  })
})
