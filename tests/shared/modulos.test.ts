import { describe, it, expect } from 'vitest'
import { MODULOS_POKEIDLE, jogosNaOrdem, flagsDoPerfil, flagsEfetivas, planoDeMudanca, type ModuloPokeIdle } from '../../src/shared/modulos'
import type { ExtensaoInfo, Profile } from '../../src/shared/types'

const nenhum = () => Object.fromEntries(MODULOS_POKEIDLE.map((m) => [m.id, false])) as Record<ModuloPokeIdle, boolean>

describe('flagsEfetivas', () => {
  it('sem nada salvo usa o padrão de cada módulo', () => {
    expect(flagsEfetivas(undefined)).toEqual({
      autoCaptura: false, ondeCacar: true, comparador: true, rotomSniper: false, potencial: true,
      rate: true, passe: false, voto: false, antiThrottle: true, treinador: false, chocadeira: false, pvpQuests: false
    })
  })
  it('valor salvo que não é booleano usa o padrão', () => {
    const f = flagsEfetivas({ autoCaptura: 'true', rate: 'false', ondeCacar: 0 } as never)
    expect(f.autoCaptura).toBe(false)
    expect(f.rate).toBe(true)
    expect(f.ondeCacar).toBe(true)
  })
  it('o que foi salvo vence o padrão', () => {
    const f = flagsEfetivas({ ondeCacar: false, autoCaptura: true })
    expect(f.ondeCacar).toBe(false)
    expect(f.autoCaptura).toBe(true)
    expect(f.rate).toBe(true)
  })
})

describe('planoDeMudanca', () => {
  it('ligar/desligar módulo com chaveAoVivo grava a chave', () => {
    const antes = nenhum(); const depois = { ...nenhum(), autoCaptura: true }
    expect(planoDeMudanca(antes, depois, null).gravar).toEqual({ enabled: true })
    expect(planoDeMudanca(depois, antes, null).gravar).toEqual({ enabled: false })
    // Módulo sem chave (ondeCacar) não grava nada.
    expect(planoDeMudanca(antes, { ...antes, ondeCacar: true }, null).gravar).toEqual({})
  })

  it('desligar módulo com chaveAoVivo não recarrega: a injeção sai no próximo carregamento', () => {
    const injetado = { ...nenhum(), rotomSniper: true }
    expect(planoDeMudanca(injetado, nenhum(), injetado)).toEqual({ gravar: { rotom_sniper_enabled: false }, recarregar: false })
  })

  it('desligar módulo sem chaveAoVivo recarrega', () => {
    const injetado = { ...nenhum(), rate: true }
    expect(planoDeMudanca(injetado, nenhum(), injetado).recarregar).toBe(true)
  })

  it('ligar qualquer módulo que não está injetado recarrega; já injetado não', () => {
    expect(planoDeMudanca(nenhum(), { ...nenhum(), passe: true }, nenhum())).toEqual({ gravar: { hub_passe_auto: true }, recarregar: true })
    const injetado = { ...nenhum(), passe: true }
    // Desligou e religou antes do próximo carregamento: os scripts ainda estão na página.
    expect(planoDeMudanca(nenhum(), injetado, injetado)).toEqual({ gravar: { hub_passe_auto: true }, recarregar: false })
  })

  it('flags do perfil iguais: nunca recarrega, mesmo com a página diferente', () => {
    const f = { ...nenhum(), rate: true, ondeCacar: true }
    expect(planoDeMudanca(f, f, nenhum())).toEqual({ gravar: {}, recarregar: false })
  })

  it('sem página com módulos (injetado = null) nunca recarrega', () => {
    expect(planoDeMudanca(nenhum(), { ...nenhum(), rate: true }, null).recarregar).toBe(false)
  })
})

describe('flagsDoPerfil', () => {
  const perfil = (p: Partial<Profile>): Profile => ({
    id: 'a', gameId: 'pokeidle', apelido: 'A', cor: '#000', partition: 'persist:game-a', extensoes: [], abasExtras: [],
    vinculoConfirmado: { twitch: false, kick: false }, autoRelogin: false, ligado: true, ...p
  })
  const ext: ExtensaoInfo[] = [
    { id: 'pokeidle-hub-1a2b3c4d', nome: 'PokeIdle Hub', versao: '1.0.4', pasta: 'x' },
    { id: 'outra-00000000', nome: 'Outra', versao: '1', pasta: 'y' }
  ]
  it('perfil PokeIdle sem a extensão: as flags efetivas', () => {
    expect(flagsDoPerfil(perfil({ modulos: { rate: false } }), ext)).toEqual({ ...flagsEfetivas({ rate: false }) })
    expect(flagsDoPerfil(perfil({ extensoes: ['outra-00000000'] }), ext)).toEqual(flagsEfetivas(undefined))
  })
  it('extensão PokeIdle Hub ligada no perfil (achada pelo nome): nenhum módulo', () => {
    expect(Object.values(flagsDoPerfil(perfil({ extensoes: ['pokeidle-hub-1a2b3c4d'] }), ext)).some(Boolean)).toBe(false)
  })
  it('outro jogo: nenhum módulo', () => {
    expect(Object.values(flagsDoPerfil(perfil({ gameId: 'oneidlepiece', modulos: { rate: true } }), ext)).some(Boolean)).toBe(false)
  })
})

describe('jogosNaOrdem (PokeIdle é o jogo padrão)', () => {
  const j = (id: string) => ({ id, nome: id })
  it('põe o PokeIdle primeiro e mantém a ordem dos outros', () => {
    expect(jogosNaOrdem([j('oneidlepiece'), j('pokeidle'), j('zeta')]).map((x) => x.id)).toEqual(['pokeidle', 'oneidlepiece', 'zeta'])
  })
  it('sem PokeIdle no catálogo, devolve a mesma ordem', () => {
    expect(jogosNaOrdem([j('b'), j('a')]).map((x) => x.id)).toEqual(['b', 'a'])
  })
  it('não muta a lista recebida', () => {
    const l = [j('oneidlepiece'), j('pokeidle')]
    jogosNaOrdem(l)
    expect(l.map((x) => x.id)).toEqual(['oneidlepiece', 'pokeidle'])
  })
})
