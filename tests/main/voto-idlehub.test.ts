import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

const CODIGO = readFileSync(join(__dirname, '../../modulos/pokeidle-hub/voto/idlehub.js'), 'utf8')

interface Texto { textContent: string; classes: Set<string> }

/**
 * Página de voto do idlehub.io de mentira, com o comportamento do site.js do próprio site: o "Votar" mostra
 * "Registrando o voto…"; no sucesso a caixa inteira (com o formulário) vira o quadro `.voto-feito` ("Voto
 * registrado ✓"); no erro o resultado ganha a classe `erro`.
 */
function pagina(opts: { token?: string; auto?: boolean; semForm?: boolean } = {}) {
  const resultado: Texto = { textContent: '', classes: new Set() }
  const pg = {
    form: !opts.semForm,
    token: opts.token ?? 'tok',
    feito: null as null | { titulo: string; msg: string },
    cliques: 0,
    aoVotar: null as null | (() => void)
  }
  const classList = (t: Texto) => ({ contains: (c: string) => t.classes.has(c) })
  const form = {
    querySelector: (sel: string) => {
      if (sel === 'input[name="jogador"]') return { value: 'ash', dispatchEvent: () => true }
      if (sel === 'input[name="cf-turnstile-response"]') return { value: pg.token }
      if (sel === '.resultado-voto') return { get textContent() { return resultado.textContent }, classList: classList(resultado) }
      if (sel === 'button[type="submit"]') return { click: () => { pg.cliques++; if (pg.form) { resultado.textContent = 'Registrando o voto…'; pg.aoVotar?.() } } }
      throw new Error('seletor não suportado no teste: ' + sel)
    }
  }
  const feitoEl = () => pg.feito && {
    querySelector: (sel: string) => {
      if (sel === 'h2') return { textContent: pg.feito!.titulo }
      if (sel === 'p:not([class])') return { textContent: pg.feito!.msg }
      return null
    }
  }
  const document = {
    querySelector: (sel: string) => {
      if (sel === 'form.form-voto') return pg.form ? form : null
      if (sel === '.voto-feito') return feitoEl()
      throw new Error('seletor não suportado no teste: ' + sel)
    }
  }
  const mensagens: Record<string, unknown>[] = []
  const chrome = {
    runtime: {
      sendMessage: (m: Record<string, unknown>) => {
        mensagens.push(m)
        return Promise.resolve(m.action === 'VOTO_AUTO_PERGUNTA' ? { auto: opts.auto !== false } : undefined)
      }
    }
  }
  const ctx: Record<string, unknown> = {
    document, chrome, setTimeout, clearTimeout, Date, Promise, URLSearchParams, Event: class { constructor(public type: string) {} },
    location: { search: '?votar=1&jogador=ash' }, console
  }
  ctx.window = ctx
  vm.createContext(ctx)
  vm.runInContext(`(function(chrome){\n${CODIGO}\n})(chrome)`, ctx)
  /** O site registrou o voto: some o formulário, aparece o quadro. */
  const votou = (msg = 'Voto registrado!') => { pg.form = false; pg.feito = { titulo: 'Voto registrado ✓', msg } }
  const erro = (texto: string) => { resultado.textContent = texto; resultado.classes.add('erro') }
  const fins = () => mensagens.filter((m) => m.action === 'VOTO_AUTO_FIM')
  const atencoes = () => mensagens.filter((m) => m.action === 'VOTO_AUTO_ATENCAO').length
  return { pg, resultado, votou, erro, fins, atencoes, mensagens }
}
const passar = (ms: number) => vi.advanceTimersByTimeAsync(ms)

describe('voto/idlehub.js: voto no idlehub.io aberto pelo Hub', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('voto certo: o site troca o formulário pelo "Voto registrado ✓" e o fim é sucesso (a janela fecha)', async () => {
    const p = pagina()
    p.pg.aoVotar = () => { setTimeout(() => p.votou(), 1_500) }
    await passar(3_000)
    expect(p.pg.cliques).toBe(1)
    expect(p.fins()).toEqual([{ action: 'VOTO_AUTO_FIM', ok: true, texto: 'Voto registrado ✓ — Voto registrado!' }])
    expect(p.atencoes()).toBe(0)
  })

  it('erro do site (classe "erro"): falha com o texto do site', async () => {
    const p = pagina()
    p.pg.aoVotar = () => { setTimeout(() => p.erro('Você já votou hoje.'), 1_000) }
    await passar(3_000)
    expect(p.fins()).toEqual([{ action: 'VOTO_AUTO_FIM', ok: false, texto: 'Você já votou hoje.' }])
  })

  it('texto novo sem a classe de erro continua valendo como sucesso (página do smoke)', async () => {
    const p = pagina()
    p.pg.aoVotar = () => { setTimeout(() => { p.resultado.textContent = 'Voto registrado!' }, 1_000) }
    await passar(3_000)
    expect(p.fins()).toEqual([{ action: 'VOTO_AUTO_FIM', ok: true, texto: 'Voto registrado!' }])
  })

  it('depois de uma falha com a janela à vista, o voto feito à mão fecha a janela (sucesso)', async () => {
    const p = pagina({ token: '' })
    await passar(46_000)
    expect(p.atencoes()).toBe(1)
    await passar(180_000)
    expect(p.fins()).toEqual([{ action: 'VOTO_AUTO_FIM', ok: false, texto: 'Desafio da Cloudflare não passou sozinho' }])
    await passar(60_000)
    p.votou()
    await passar(1_000)
    expect(p.fins().at(-1)).toEqual({ action: 'VOTO_AUTO_FIM', ok: true, texto: 'Voto registrado ✓ — Voto registrado!' })
  })

  it('a pessoa vota à mão enquanto o script espera o desafio: sucesso sem clicar de novo', async () => {
    const p = pagina({ token: '' })
    await passar(50_000)
    p.votou()
    await passar(1_000)
    expect(p.pg.cliques).toBe(0)
    expect(p.fins()).toEqual([{ action: 'VOTO_AUTO_FIM', ok: true, texto: 'Voto registrado ✓ — Voto registrado!' }])
  })

  it('só age na janela que o Hub abriu', async () => {
    const p = pagina({ auto: false })
    await passar(60_000)
    expect(p.mensagens.map((m) => m.action)).toEqual(['VOTO_AUTO_PERGUNTA'])
  })
})
