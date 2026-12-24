import { describe, it, expect } from 'vitest'
import { chavesModulosReplicadas, planoReplicacao } from '../../src/shared/replicar'
import type { Profile, StreamAccount } from '../../src/shared/types'

const perfil = (id: string, extra: Partial<Profile> = {}): Profile => ({
  id, gameId: 'poke', apelido: id, cor: '#fff', partition: `persist:game-${id}`, extensoes: [], abasExtras: [],
  vinculoConfirmado: { twitch: false, kick: false }, autoRelogin: false, ligado: true, ...extra
})
const conta = (id: string, plataforma: 'twitch' | 'kick', extra: Partial<StreamAccount> = {}): StreamAccount => ({
  id, plataforma, usuario: id, partition: `persist:${plataforma}-${id}`, canais: [], regras: [], ...extra
})
const regra = { id: 'r1', canal: 'gaules', rewardId: 'x', rewardTitulo: 'Hidratar', modo: 'sempre' as const, ativa: true }

describe('planoReplicacao ("Replicar para todas as outras contas")', () => {
  const origem = perfil('p1', { twitchId: 't1', kickId: 'k1', modulos: { autoCaptura: true }, extensoes: ['e1'], abasExtras: [{ titulo: 'Wiki', url: 'https://w' }] })
  const contas = [
    conta('t1', 'twitch', { canais: [{ slug: 'gaules', ativo: true }], regras: [regra] }),
    conta('k1', 'kick', { canais: [{ slug: 'x', ativo: false }] }),
    conta('t2', 'twitch', { usuario: 'outra', userId: 'u2', canais: [{ slug: 'velho', ativo: true }] }),
    conta('t3', 'twitch')
  ]
  const perfis = [origem, perfil('p2', { twitchId: 't2' }), perfil('p3', { gameId: 'op', twitchId: 't3' }), perfil('p4', { twitchId: 't1' })]
  let n = 0
  const r = planoReplicacao({ perfis, contas }, origem, () => `novo${++n}`)

  it('copia canais e regras para a conta vinculada de cada outra conta, sem trocar o vínculo nem o login', () => {
    const t2 = r.contas.find((c) => c.id === 't2')!
    expect(t2.canais).toEqual([{ slug: 'gaules', ativo: true }])
    expect(t2.regras).toEqual([{ ...regra, id: 'novo1' }])
    expect([t2.usuario, t2.userId, t2.partition]).toEqual(['outra', 'u2', 'persist:twitch-t2'])
    expect(r.perfis.find((p) => p.id === 'p2')?.twitchId).toBe('t2')
  })
  it('jogo diferente recebe só canais e regras; mesmo jogo recebe também módulos, extensões e abas', () => {
    expect(r.contas.some((c) => c.id === 't3')).toBe(true)
    expect(r.perfis.some((p) => p.id === 'p3')).toBe(false)
    const p2 = r.perfis.find((p) => p.id === 'p2')!
    expect([p2.modulos, p2.extensoes, p2.abasExtras]).toEqual([{ autoCaptura: true }, ['e1'], [{ titulo: 'Wiki', url: 'https://w' }]])
    expect(p2.abasExtras).not.toBe(origem.abasExtras)
  })
  it('conta de stream compartilhada com a origem não é tocada; sem conta da plataforma vai para o aviso', () => {
    expect(r.contas.some((c) => c.id === 't1')).toBe(false)
    expect(r.semConta).toEqual([{ perfilId: 'p2', plataforma: 'kick' }, { perfilId: 'p3', plataforma: 'kick' }, { perfilId: 'p4', plataforma: 'kick' }])
    expect(r.perfisMesmoJogo).toEqual(['p2', 'p4'])
  })
})

describe('chavesModulosReplicadas (config que vive no storage dos módulos)', () => {
  it('PokeIdle: Auto Hunt, Treinador de XP (com a rotação da equipe) e os ovos da Chocadeira automática', () => {
    expect(chavesModulosReplicadas('pokeidle')).toEqual(['hub_auto_hunt', 'hub_treinador', 'hub_chocadeira'])
  })
  it('One Piece: a automação', () => {
    expect(chavesModulosReplicadas('oneidlepiece')).toEqual(['hub_op_auto'])
  })
  it('Rubinidle: a automação', () => {
    expect(chavesModulosReplicadas('rubinidle')).toEqual(['hub_ri_auto'])
  })
  it('outro jogo: nada', () => {
    expect(chavesModulosReplicadas('outro')).toEqual([])
  })
  it('nunca leva o estado publicado pela página nem o liga/desliga do módulo', () => {
    const todas = [...chavesModulosReplicadas('pokeidle'), ...chavesModulosReplicadas('oneidlepiece'), ...chavesModulosReplicadas('rubinidle')]
    expect(todas.some((c) => /estado|ativo|viagem|loja|pulso/.test(c))).toBe(false)
  })
})
