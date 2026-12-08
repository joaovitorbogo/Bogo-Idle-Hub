import { describe, it, expect } from 'vitest'
import { MaquinaWatchdog } from '../../src/main/watchdog/maquina'

function nova(maxSilencioMin?: number) {
  let t = 0
  const m = new MaquinaWatchdog({ maxSilencioMin, agora: () => t })
  return { m, andar: (ms: number) => { t += ms } }
}

describe('MaquinaWatchdog', () => {
  it('carregou → conectada', () => {
    const { m } = nova(); expect(m.receber({ tipo: 'carregou' }).estado).toBe('conectada')
  })
  it('falha → sem_conexao com backoff crescente', () => {
    const { m } = nova(); m.receber({ tipo: 'carregou' })
    const a = m.receber({ tipo: 'falhou_carga', erro: 'ERR_INTERNET_DISCONNECTED' })
    expect(a.estado).toBe('sem_conexao'); expect(a.acoes).toContainEqual({ tipo: 'recarregar', emMs: 5000 })
    expect(m.receber({ tipo: 'falhou_carga', erro: 'x' }).acoes).toContainEqual({ tipo: 'recarregar', emMs: 15000 })
    expect(a.evento?.tipo).toBe('caiu')
  })
  it('volta sozinha e informa o tempo', () => {
    const { m, andar } = nova(); m.receber({ tipo: 'carregou' })
    m.receber({ tipo: 'falhou_carga', erro: 'x' }); andar(4000)
    const r = m.receber({ tipo: 'carregou' })
    expect(r.estado).toBe('voltou_sozinha'); expect(r.evento).toEqual({ tipo: 'voltou', texto: 'Voltou em 4 s' })
    expect(m.tentativas).toBe(0)
  })
  it('voltou_sozinha vira conectada após 5 min no tick', () => {
    const { m, andar } = nova(); m.receber({ tipo: 'carregou' })
    m.receber({ tipo: 'falhou_carga', erro: 'x' }); andar(1000)
    m.receber({ tipo: 'carregou' })
    andar(299_000); expect(m.receber({ tipo: 'tick' }).estado).toBe('voltou_sozinha')
    andar(1000); expect(m.receber({ tipo: 'tick' }).estado).toBe('conectada')
  })
  it('processo morto recarrega na hora', () => {
    const { m } = nova(); m.receber({ tipo: 'carregou' })
    expect(m.receber({ tipo: 'processo_morreu', motivo: 'crashed' }).acoes).toContainEqual({ tipo: 'recarregar', emMs: 0 })
  })
  it('silêncio além do limite = travada', () => {
    const { m, andar } = nova(10); m.receber({ tipo: 'carregou' })
    andar(9 * 60000); expect(m.receber({ tipo: 'tick' }).acoes).toEqual([])
    m.receber({ tipo: 'heartbeat' }); andar(10 * 60000 + 1)
    const r = m.receber({ tipo: 'tick' })
    expect(r.estado).toBe('recarregando'); expect(r.acoes).toContainEqual({ tipo: 'recarregar', emMs: 0 })
  })
  it('sem heartbeat configurado nunca trava por silêncio', () => {
    const { m, andar } = nova(); m.receber({ tipo: 'carregou' }); andar(10 ** 9)
    expect(m.receber({ tipo: 'tick' }).estado).toBe('conectada')
  })
  it('6 falhas seguidas → precisa_atencao e continua recarregando a cada 5 min', () => {
    const { m } = nova(); let r
    for (let i = 0; i < 6; i++) r = m.receber({ tipo: 'falhou_carga', erro: 'x' })
    expect(r!.estado).toBe('precisa_atencao')
    expect(r!.evento?.tipo).toBe('precisa_atencao')
    expect(r!.acoes).toContainEqual({ tipo: 'recarregar', emMs: 300000 })
  })
  it('login expirado notifica', () => {
    const { m } = nova(); m.receber({ tipo: 'carregou' })
    const r = m.receber({ tipo: 'login_expirado' })
    expect(r.estado).toBe('precisa_atencao'); expect(r.acoes[0].tipo).toBe('notificar')
  })
})
