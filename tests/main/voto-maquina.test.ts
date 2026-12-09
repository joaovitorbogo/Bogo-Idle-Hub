import { describe, expect, it } from 'vitest'
import { MaquinaVoto, sessaoIdlehub } from '../../src/main/modulos/voto-maquina'

const MIN = 60_000
function criar(inicial?: ConstructorParameters<typeof MaquinaVoto>[1]) {
  let t = 1_000_000
  const m = new MaquinaVoto(() => t, inicial)
  return { m, avancar: (ms: number) => { t += ms }, agora: () => t }
}

describe('MaquinaVoto', () => {
  it('só abre se ligado, no horário e sem janela aberta (URL com o nick codificado)', () => {
    const { m, avancar } = criar({ p1: { proxima: 1_000_000 + 5 * MIN } })
    expect(m.disponivel('p1', 'Ash Ketchum', false)).toBeNull()
    expect(m.disponivel('p1', 'Ash Ketchum', true)).toBeNull() // ainda não é a hora
    avancar(5 * MIN)
    const r = m.disponivel('p1', 'Ash Ketchum', true)
    expect(r).toEqual({ abrir: 'https://idlehub.io/jogo/pokeidle-io?votar=1&jogador=Ash%20Ketchum#votar' })
    expect(m.estado('p1').aberto).toBe(true)
    expect(m.estado('p1').proxima).toBe(1_000_000 + 5 * MIN + 30 * MIN)
    avancar(40 * MIN)
    expect(m.disponivel('p1', 'Ash Ketchum', true)).toBeNull() // janela ainda aberta
  })

  it('sucesso fecha a janela e espera 1 h', () => {
    const { m, avancar, agora } = criar()
    m.disponivel('p1', 'ash', true)
    const f = m.fim('p1', true, 'Voto registrado')
    expect(f).toEqual({ fechar: true, mostrar: false })
    expect(m.estado('p1')).toMatchObject({ aberto: false, proxima: agora() + 60 * MIN, ultimo: { quando: agora(), ok: true, texto: 'Voto registrado' } })
    avancar(59 * MIN)
    expect(m.disponivel('p1', 'ash', true)).toBeNull()
    avancar(MIN + 1)
    expect(m.disponivel('p1', 'ash', true)).not.toBeNull()
  })

  it('falha mostra a janela, espera 30 min e grava o último', () => {
    const { m, avancar, agora } = criar()
    m.disponivel('p1', 'ash', true)
    expect(m.fim('p1', false, 'Desafio da Cloudflare não passou sozinho')).toEqual({ fechar: false, mostrar: true })
    expect(m.estado('p1').ultimo).toEqual({ quando: agora(), ok: false, texto: 'Desafio da Cloudflare não passou sozinho' })
    expect(m.estado('p1').proxima).toBe(agora() + 30 * MIN)
    avancar(29 * MIN)
    expect(m.disponivel('p1', 'ash', true)).toBeNull()
    avancar(MIN)
    expect(m.disponivel('p1', 'ash', true)).not.toBeNull()
  })

  it('perfis são independentes', () => {
    const { m } = criar()
    expect(m.disponivel('a', 'x', true)).not.toBeNull()
    expect(m.estado('b')).toEqual({ proxima: 0, aberto: false })
    expect(m.disponivel('b', 'y', true)).not.toBeNull()
    m.fim('a', true, 'ok')
    expect(m.estado('b').aberto).toBe(true)
    expect(m.estado('a').aberto).toBe(false)
  })

  it('janela fechada pelo usuário libera o perfil sem mudar o horário; zerar libera o voto na hora', () => {
    const { m, agora } = criar()
    m.disponivel('p1', 'ash', true)
    m.janelaFechada('p1')
    expect(m.estado('p1').aberto).toBe(false)
    expect(m.estado('p1').proxima).toBe(agora() + 30 * MIN)
    m.zerar('p1')
    expect(m.estado('p1').proxima).toBe(0)
  })
})

describe('sessaoIdlehub (login no idlehub.io desta conta)', () => {
  const agora = 1_800_000_000_000
  it('o cookie de sessão __Host-idlehub válido conta como logado', () => {
    expect(sessaoIdlehub([{ name: '__Host-idlehub', expirationDate: agora / 1000 + 3600 }], agora)).toBe(true)
    expect(sessaoIdlehub([{ name: '__Host-idlehub' }], agora)).toBe(true) // cookie de sessão (sem validade)
  })
  it('sem o cookie, vencido ou só o do login em andamento: não está logado', () => {
    expect(sessaoIdlehub([], agora)).toBe(false)
    expect(sessaoIdlehub([{ name: '__Host-idlehub', expirationDate: agora / 1000 - 1 }], agora)).toBe(false)
    expect(sessaoIdlehub([{ name: '__Host-idlehub-login', expirationDate: agora / 1000 + 600 }], agora)).toBe(false)
  })
})
