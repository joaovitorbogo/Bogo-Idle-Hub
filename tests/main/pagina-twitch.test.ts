import { describe, it, expect, vi } from 'vitest'
vi.mock('electron', () => ({}))
import { PaginaTwitch, scriptTroca } from '../../src/main/redeem/pagina-twitch'
import { RelogioFalso } from '../../src/shared/relogio'

const conta = { id: 'c1', plataforma: 'twitch' as const, partition: 'persist:twitch-x' }
function janelaFalsa(exec: any) {
  const ev: Record<string, () => void> = {}
  const w: any = {
    destruida: false, url: '',
    loadURL: vi.fn(async (u: string) => { w.url = u }),
    isDestroyed: () => w.destruida,
    close: vi.fn(() => { w.destruida = true; ev.closed?.() }),
    on: (e: string, f: () => void) => { ev[e] = f },
    webContents: { executeJavaScript: vi.fn(exec), setAudioMuted: vi.fn(), isDestroyed: () => w.destruida }
  }
  return w
}

describe('PaginaTwitch', () => {
  it('abre twitch.tv/<canal> oculta e mudo, executa o script e devolve status/corpo/nota', async () => {
    const w = janelaFalsa(async () => ({ status: 200, corpo: '{"ok":1}', integridade: 'token novo obtido' }))
    const relogio = new RelogioFalso()
    const p = new PaginaTwitch({ janela: () => w, esperaMs: 0, ociosaMs: 10, relogio })
    const pendente = p.executar(conta, 'pokeidle', { method: 'POST', url: 'https://gql.twitch.tv/gql', headers: {}, body: '{}' })
    await relogio.avancar(0); await relogio.avancar(0) // libera a espera pós-load (0 ms) no relógio falso
    const r = await pendente
    expect(w.url).toBe('https://www.twitch.tv/pokeidle')
    expect(w.webContents.setAudioMuted).toHaveBeenCalledWith(true)
    expect(r).toEqual({ ok: true, status: 200, corpo: '{"ok":1}', nota: 'página oculta; Client-Integrity: token novo obtido' })
    expect(w.close).not.toHaveBeenCalled()
    await relogio.avancar(10)
    expect(w.close).toHaveBeenCalled() // fecha sozinha quando fica ociosa
  })
  it('recusa URL fora de gql.twitch.tv e conta que não é Twitch', async () => {
    const p = new PaginaTwitch({ janela: () => janelaFalsa(async () => ({})), esperaMs: 0 })
    expect(await p.executar(conta, 'x', { method: 'POST', url: 'https://evil.example/gql', headers: {} })).toMatchObject({ ok: false, status: 0 })
    expect(await p.executar({ ...conta, plataforma: 'kick' as any }, 'x', { method: 'POST', url: 'https://gql.twitch.tv/gql', headers: {} })).toMatchObject({ ok: false, status: 0 })
  })
  it('erro no script fecha a página e não vaza valores de header', async () => {
    const w = janelaFalsa(async () => { throw new Error('falhou com OAuth SEGREDO123') })
    const p = new PaginaTwitch({ janela: () => w, esperaMs: 0 })
    const r = await p.executar(conta, 'c', { method: 'POST', url: 'https://gql.twitch.tv/gql', headers: { Authorization: 'OAuth SEGREDO123' } })
    expect(r.ok).toBe(false)
    expect(r.erro).not.toContain('SEGREDO123')
    expect(w.close).toHaveBeenCalled()
  })
  it('script embute o pedido como JSON e pede integridade antes da troca', () => {
    const s = scriptTroca({ method: 'POST', url: 'https://gql.twitch.tv/gql', headers: { 'Client-Id': 'web' }, body: '{"a":"</script>"}' })
    expect(s).toContain('https://gql.twitch.tv/integrity')
    expect(s).toContain(JSON.stringify({ method: 'POST', url: 'https://gql.twitch.tv/gql', headers: { 'Client-Id': 'web' }, body: '{"a":"</script>"}' }))
  })
})
