import { describe, expect, it } from 'vitest'
import { scriptUltra, type EstadoUltra } from '../../src/shared/ultra-pokeidle'

/** Imita o pedaço do PokeIdle que o script usa: engrenagem, modal de Configurações, #cfg-ultra e "Voltar ao jogo". */
function jogoFalso(o: { pref?: boolean; pronto?: boolean; semEngrenagem?: boolean; configNaoAbre?: boolean; semStorage?: boolean } = {}) {
  const ls = new Map<string, string>(o.pref ? [['cfg-ultra', '1']] : [])
  const classes = new Set<string>(o.pref && o.pronto !== false ? ['modo-ultra'] : [])
  const els = new Map<string, { click: () => void }>()
  const cliques: string[] = []
  let modalAberto = false
  const el = (id: string, fn: () => void) => els.set(id, { click: () => { cliques.push(id); fn() } })
  const pronto = o.pronto !== false
  const sincronizar = () => {
    if (ls.get('cfg-ultra') === '1' && pronto) { classes.add('modo-ultra'); el('ultra-sair', () => { ls.set('cfg-ultra', '0'); sincronizar() }) }
    else { classes.delete('modo-ultra'); els.delete('ultra-sair') }
  }
  sincronizar()
  if (!o.semEngrenagem) {
    el('btn-config', () => {
      if (o.configNaoAbre) return
      modalAberto = true
      el('cfg-ultra', () => {
        const ligando = ls.get('cfg-ultra') !== '1'
        ls.set('cfg-ultra', ligando ? '1' : '0')
        sincronizar()
        if (ligando) fechar() // o jogo fecha o modal sozinho ao ligar
      })
    })
  }
  function fechar() { modalAberto = false; els.delete('cfg-ultra') }
  el('modal-fechar', fechar)
  const document = {
    getElementById: (id: string) => els.get(id) ?? null,
    documentElement: { classList: { contains: (c: string) => classes.has(c) } }
  }
  const localStorage = o.semStorage
    ? { getItem: () => { throw new Error('SecurityError') } }
    : { getItem: (k: string) => ls.get(k) ?? null }
  const rodar = (s: string) =>
    new Function('document', 'localStorage', 'setTimeout', `return ${s}`)(document, localStorage, (f: () => void) => setTimeout(f, 0)) as Promise<EstadoUltra>
  return { rodar, cliques, modal: () => modalAberto }
}

describe('scriptUltra (Modo ULTRA Economia do PokeIdle)', () => {
  it('estado: lê a preferência do jogo e se o modo está na tela', async () => {
    expect(await jogoFalso().rodar(scriptUltra('estado'))).toEqual({ ligado: false, naTela: false })
    expect(await jogoFalso({ pref: true }).rodar(scriptUltra('estado'))).toEqual({ ligado: true, naTela: true })
    expect(await jogoFalso({ pref: true, pronto: false }).rodar(scriptUltra('estado'))).toEqual({ ligado: true, naTela: false })
  })

  it('alternar desligado: abre a engrenagem, clica no Modo ULTRA e o jogo fecha o modal', async () => {
    const j = jogoFalso()
    expect(await j.rodar(scriptUltra('alternar'))).toEqual({ ligado: true, naTela: true })
    expect(j.cliques).toEqual(['btn-config', 'cfg-ultra'])
    expect(j.modal()).toBe(false)
  })

  it('alternar ligado: usa o "Voltar ao jogo" da própria caixa do modo', async () => {
    const j = jogoFalso({ pref: true })
    expect(await j.rodar(scriptUltra('alternar'))).toEqual({ ligado: false, naTela: false })
    expect(j.cliques).toEqual(['ultra-sair'])
  })

  it('ligado mas fora da tela (conta ainda carregando): desliga pelas Configurações e fecha o modal', async () => {
    const j = jogoFalso({ pref: true, pronto: false })
    expect(await j.rodar(scriptUltra('alternar'))).toEqual({ ligado: false, naTela: false })
    expect(j.cliques).toEqual(['btn-config', 'cfg-ultra', 'modal-fechar'])
    expect(j.modal()).toBe(false)
  })

  it('jogo sem a engrenagem (não carregou ou sem login) ou Configurações que não abrem: erro claro', async () => {
    await expect(jogoFalso({ semEngrenagem: true }).rodar(scriptUltra('alternar'))).rejects.toThrow(/carregou/)
    await expect(jogoFalso({ configNaoAbre: true }).rodar(scriptUltra('alternar'))).rejects.toThrow(/Configurações/)
  })

  it('página sem localStorage não quebra a leitura do estado', async () => {
    expect(await jogoFalso({ semStorage: true }).rodar(scriptUltra('estado'))).toEqual({ ligado: false, naTela: false })
  })
})
