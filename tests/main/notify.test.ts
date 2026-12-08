import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { FiltroNotificacao } from '../../src/main/notify/regras'
import { canalDiscord, canalTelegram, Notifier } from '../../src/main/notify/notifier'
import { CONFIG_PADRAO } from '../../src/shared/types'

const regras = { ...CONFIG_PADRAO.notificacoes, tipos: { troca_falhou: true, caiu: false }, quedasPorHora: 3 }

describe('FiltroNotificacao', () => {
  it('respeita tipos ligados', () => {
    const f = new FiltroNotificacao(regras, () => 0)
    expect(f.deveNotificar({ ts: 0, tipo: 'troca_falhou', texto: 'x' })).toBe('x')
    expect(f.deveNotificar({ ts: 0, tipo: 'pontos', texto: 'y' })).toBeNull()
  })
  it('quedas: avisa ao atingir N na hora, uma vez só', () => {
    let t = 0; const f = new FiltroNotificacao(regras, () => t)
    const caiu = () => f.deveNotificar({ ts: t, tipo: 'caiu', texto: 'sem conexão', perfilId: 'p1' })
    expect(caiu()).toBeNull(); t += 1000; expect(caiu()).toBeNull(); t += 1000
    expect(caiu()).toBe('Caiu 3 vezes na última hora'); t += 1000; expect(caiu()).toBeNull()
  })
  it('não repete o mesmo evento em 10 min', () => {
    let t = 0; const f = new FiltroNotificacao(regras, () => t)
    const e = { ts: 0, tipo: 'troca_falhou' as const, texto: 'x', contaId: 'c' }
    expect(f.deveNotificar(e)).toBe('x'); t += 5 * 60000; expect(f.deveNotificar(e)).toBeNull()
    t += 6 * 60000; expect(f.deveNotificar(e)).toBe('x')
  })
})

describe('canais', () => {
  let warn: ReturnType<typeof vi.spyOn>
  beforeEach(() => { warn = vi.spyOn(console, 'warn').mockImplementation(() => {}) })
  afterEach(() => warn.mockRestore())

  it('discord manda content', async () => {
    const f = vi.fn(async () => new Response(null, { status: 204 }))
    await canalDiscord('https://discord.com/api/webhooks/1/a', f as any).enviar('T', 'texto')
    expect(JSON.parse((f.mock.calls[0] as any)[1].body)).toEqual({ content: '**T**\ntexto' })
  })
  it('telegram manda chat_id e text', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 200 }))
    await canalTelegram('TOK', '42', f as any).enviar('T', 'texto')
    expect((f.mock.calls[0] as any)[0]).toBe('https://api.telegram.org/botTOK/sendMessage')
    expect(JSON.parse((f.mock.calls[0] as any)[1].body)).toEqual({ chat_id: '42', text: 'T\ntexto' })
  })
  it('resposta não-2xx lança erro', async () => {
    const f = vi.fn(async () => new Response('no', { status: 500 }))
    await expect(canalDiscord('https://d/1', f as any).enviar('T', 'x')).rejects.toThrow()
    await expect(canalTelegram('TOK', '1', f as any).enviar('T', 'x')).rejects.toThrow()
  })
  it('um canal falhando não derruba os outros', async () => {
    const ok = { enviar: vi.fn(async () => {}) }
    const ruim = { enviar: vi.fn(async () => { throw new Error('x') }) }
    const n = new Notifier(new FiltroNotificacao(regras, () => 0), () => [ruim, ok])
    await n.aoEvento({ ts: 0, tipo: 'troca_falhou', texto: 'x' }, 'Principal')
    expect(ok.enviar).toHaveBeenCalledWith('Bogo-Idle-Hub · Principal', 'x')
    expect(warn).toHaveBeenCalled()
  })
})
