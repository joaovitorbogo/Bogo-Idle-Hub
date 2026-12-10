import { describe, expect, it } from 'vitest'
import { scriptZerarSessao, type ResultadoZerar } from '../../src/shared/zerar-sessao'

const SEL = { abrir: '#cena-sessao', painel: '#sessao-painel', botao: '#sessao-reset', eco: '.eco-reset' }

/** Imita o painel de sessão do PokeIdle: o botão de reset só existe com o painel montado (pintarSessao). */
function jogoFalso(o: { aberto?: boolean; bloqueado?: boolean; semCena?: boolean; eco?: boolean } = {}) {
  const cliques: string[] = []
  let aberto = !!o.aberto
  let montado = aberto
  const painel = { classList: { contains: (c: string) => c === 'hidden' && !aberto } }
  const botao = { get disabled() { return !!o.bloqueado }, click: () => { cliques.push('reset') } }
  const cena = { click: () => { cliques.push('cena'); aberto = !aberto; if (aberto) montado = true } }
  const eco = { get disabled() { return !!o.bloqueado }, click: () => { cliques.push('eco') } }
  const document = {
    querySelector: (s: string) =>
      s === SEL.abrir ? (o.semCena ? null : cena)
      : s === SEL.painel ? (o.semCena ? null : painel)
      : s === SEL.botao ? (montado ? botao : null)
      : s === SEL.eco ? (o.eco ? eco : null) : null
  }
  const rodar = () => new Function('document', `return ${scriptZerarSessao(SEL)}`)(document) as Promise<ResultadoZerar>
  return { rodar, cliques, aberto: () => aberto }
}

describe('scriptZerarSessao', () => {
  it('painel fechado: abre, zera e fecha de novo', async () => {
    const j = jogoFalso()
    expect(await j.rodar()).toBe('ok')
    expect(j.cliques).toEqual(['cena', 'reset', 'cena'])
    expect(j.aberto()).toBe(false)
  })
  it('painel aberto: só zera e deixa aberto', async () => {
    const j = jogoFalso({ aberto: true })
    expect(await j.rodar()).toBe('ok')
    expect(j.cliques).toEqual(['reset'])
  })
  it('reset bloqueado (5 s do jogo): espera, sem clicar, e fecha o que abriu', async () => {
    const j = jogoFalso({ bloqueado: true })
    expect(await j.rodar()).toBe('espera')
    expect(j.cliques).toEqual(['cena', 'cena'])
  })
  it('Modo Economia (sem a cena): usa o reset do placar', async () => {
    const j = jogoFalso({ semCena: true, eco: true })
    expect(await j.rodar()).toBe('ok')
    expect(j.cliques).toEqual(['eco'])
  })
  it('Modo Economia com o reset do placar bloqueado: espera, sem clicar', async () => {
    const j = jogoFalso({ semCena: true, eco: true, bloqueado: true })
    expect(await j.rodar()).toBe('espera')
    expect(j.cliques).toEqual([])
  })
  it('jogo sem nada disso: sem_botao', async () => {
    expect(await jogoFalso({ semCena: true }).rodar()).toBe('sem_botao')
  })
})
