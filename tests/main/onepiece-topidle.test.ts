import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

const CODIGO = readFileSync(join(__dirname, '../../modulos/onepiece/topidle.js'), 'utf8')
const URL_VOTO = 'https://topidle.com/jogo/one-idle-piece-5c4f74?votar=1&playerIdentifier=luffy'

interface El { open: boolean; classes: Set<string>; textContent: string }

/** Página do TopIdle de mentira: só os diálogos, o aviso (#toast) e o /api/me que o script olha. */
function pagina(opts: { logado?: boolean | (() => boolean); veioDe?: string; auto?: boolean } = {}) {
  const els = new Map<string, El>()
  const el = (id: string): El => {
    let e = els.get(id)
    if (!e) { e = { open: false, classes: new Set(), textContent: '' }; els.set(id, e) }
    return e
  }
  const document = {
    querySelector: (sel: string) => {
      const m = /^#([\w-]+)(\[open\])?$/.exec(sel)
      if (!m) throw new Error('seletor não suportado no teste: ' + sel)
      const e = els.get(m[1])
      if (!e || (m[2] && !e.open)) return null
      return { textContent: e.textContent, classList: { contains: (c: string) => e.classes.has(c) } }
    }
  }
  const mensagens: Record<string, unknown>[] = []
  const navegou: string[] = []
  const logado = () => (typeof opts.logado === 'function' ? opts.logado() : opts.logado ?? true)
  const chrome = {
    runtime: {
      sendMessage: (m: Record<string, unknown>) => {
        mensagens.push(m)
        return Promise.resolve(m.action === 'VOTO_AUTO_PERGUNTA' ? (opts.auto === false ? { auto: false } : { auto: true, url: URL_VOTO }) : undefined)
      }
    }
  }
  const ctx: Record<string, unknown> = {
    document, chrome, setTimeout, clearTimeout, Date, Promise, JSON, String, RegExp, Math, console,
    fetch: (url: string) => (url === '/api/me'
      ? Promise.resolve({ ok: true, json: () => Promise.resolve({ user: logado() ? { nome: 'x' } : null }) })
      : Promise.reject(new Error('rota inesperada: ' + url))),
    performance: { getEntriesByType: () => [{ name: opts.veioDe ?? URL_VOTO }] },
    location: { set href(u: string) { navegou.push(u) }, get href() { return opts.veioDe ?? URL_VOTO }, reload: () => navegou.push('reload') }
  }
  ctx.window = ctx
  vm.createContext(ctx)
  vm.runInContext(`(function(chrome){\n${CODIGO}\n})(chrome)`, ctx)
  const fins = () => mensagens.filter((m) => m.action === 'VOTO_AUTO_FIM')
  const atencoes = () => mensagens.filter((m) => m.action === 'VOTO_AUTO_ATENCAO').length
  return { el, mensagens, navegou, fins, atencoes }
}
const passar = (ms: number) => vi.advanceTimersByTimeAsync(ms)

describe('onepiece/topidle.js: voto no TopIdle aberto pelo Hub', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('só age na janela que o Hub abriu', async () => {
    const p = pagina({ auto: false })
    await passar(60_000)
    expect(p.mensagens.map((m) => m.action)).toEqual(['VOTO_AUTO_PERGUNTA'])
  })

  it('o site vota sozinho: verificação, conferência e "Voto confirmado" com o comprovante', async () => {
    const p = pagina()
    await passar(1_000)
    p.el('security-dialog').open = true
    await passar(5_000)
    p.el('security-dialog').open = false
    p.el('vote-wait-dialog').open = true
    await passar(20_000)
    expect(p.fins()).toHaveLength(0)
    p.el('vote-wait-dialog').open = false
    Object.assign(p.el('action-success-dialog'), { open: true })
    p.el('action-success-title').textContent = 'Voto confirmado'
    p.el('vote-receipt-code').textContent = 'TI-7K3M2Q8A'
    await passar(1_000)
    expect(p.fins()).toEqual([{ action: 'VOTO_AUTO_FIM', ok: true, texto: 'Voto confirmado (TI-7K3M2Q8A)' }])
    expect(p.atencoes()).toBe(0)
  })

  it('aviso de erro depois que o voto começou: falha com o texto do site', async () => {
    const p = pagina()
    await passar(1_000)
    p.el('security-dialog').open = true
    await passar(1_000)
    p.el('security-dialog').open = false
    p.el('toast').textContent = 'Não foi possível concluir a verificação de segurança.'
    await passar(1_000)
    expect(p.fins()).toEqual([{ action: 'VOTO_AUTO_FIM', ok: false, texto: 'Não foi possível concluir a verificação de segurança.' }])
  })

  it('aviso antes do voto começar (novidades do site) não conta como resultado', async () => {
    const p = pagina()
    await passar(1_000)
    p.el('toast').textContent = 'Há 4 novidades para fortalecer seu jogo no TopIdle.'
    await passar(2_000)
    expect(p.fins()).toHaveLength(0)
  })

  it('o site não abriu o voto (já votou hoje): falha sem trazer a janela à frente', async () => {
    const p = pagina()
    await passar(31_000)
    expect(p.fins()).toEqual([{ action: 'VOTO_AUTO_FIM', ok: false, texto: expect.stringMatching(/não abriu/), mostrar: false }])
    expect(p.atencoes()).toBe(0)
  })

  it('Turnstile que não passa sozinho, hCaptcha ou pergunta anti-robô: mostra a janela e espera a pessoa', async () => {
    const p = pagina()
    await passar(1_000)
    p.el('security-dialog').open = true
    await passar(50_000)
    expect(p.atencoes()).toBe(1)
    await passar(60_000) // a pessoa resolvendo
    p.el('security-dialog').open = false
    p.el('toast').textContent = 'Voto registrado. A recompensa vai para "luffy".'
    await passar(1_000)
    expect(p.fins()).toEqual([{ action: 'VOTO_AUTO_FIM', ok: true, texto: 'Voto registrado. A recompensa vai para "luffy".' }])

    const h = pagina()
    await passar(1_000)
    h.el('captcha-dialog').open = true
    await passar(1_000)
    expect(h.atencoes()).toBe(1)
  })

  it('defesa contra várias contas na mesma rede: falha com a janela à vista (não tenta passar por cima)', async () => {
    const p = pagina()
    await passar(1_000)
    p.el('bot-defense-dialog').open = true
    await passar(1_000)
    expect(p.fins()).toEqual([{ action: 'VOTO_AUTO_FIM', ok: false, texto: expect.stringMatching(/rede/) }])
  })

  it('depois de uma falha com a janela à vista, o voto confirmado à mão fecha a janela (sucesso)', async () => {
    const p = pagina()
    await passar(1_000)
    p.el('bot-defense-dialog').open = true
    await passar(1_000)
    expect(p.fins()).toHaveLength(1)
    p.el('bot-defense-dialog').open = false
    await passar(120_000) // a pessoa pedindo a liberação e votando de novo
    Object.assign(p.el('action-success-dialog'), { open: true })
    p.el('action-success-title').textContent = 'Voto confirmado'
    await passar(1_000)
    expect(p.fins().at(-1)).toEqual({ action: 'VOTO_AUTO_FIM', ok: true, texto: 'Voto confirmado' })
    expect(p.fins()).toHaveLength(2)
  })

  it('falha sem a janela à vista (já votou hoje) não fica vigiando', async () => {
    const p = pagina()
    await passar(31_000)
    Object.assign(p.el('action-success-dialog'), { open: true })
    p.el('action-success-title').textContent = 'Voto confirmado'
    await passar(5_000)
    expect(p.fins()).toHaveLength(1)
  })

  it('sem login no TopIdle: mostra a janela, espera entrar e abre o link do voto de novo', async () => {
    let entrou = false
    const p = pagina({ logado: () => entrou })
    await passar(1_000)
    expect(p.atencoes()).toBe(1)
    entrou = true
    await passar(5_000)
    expect(p.navegou).toEqual([URL_VOTO])
    expect(p.fins()).toHaveLength(0)
  })

  it('sem login e ninguém entrou em 3 min: falha pedindo o login', async () => {
    const p = pagina({ logado: false })
    await passar(4 * 60_000)
    expect(p.fins()).toEqual([{ action: 'VOTO_AUTO_FIM', ok: false, texto: expect.stringMatching(/Entre no TopIdle/) }])
  })

  it('logado, mas a página não veio do link de voto (volta do login do Discord): abre o link', async () => {
    const p = pagina({ veioDe: 'https://topidle.com/?login=discord' })
    await passar(1_000)
    expect(p.navegou).toEqual([URL_VOTO])
  })
})
