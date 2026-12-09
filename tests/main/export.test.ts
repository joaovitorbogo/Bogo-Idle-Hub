import { describe, it, expect } from 'vitest'
import { exportar, importar } from '../../src/main/store/export'
import { CONFIG_PADRAO, type HubData } from '../../src/shared/types'

const base: HubData = {
  versao: 1, extensoes: [], config: CONFIG_PADRAO, jogosExtras: [],
  contas: [{ id: 'c1', plataforma: 'twitch', usuario: 'fulano', partition: 'persist:twitch-x', canais: [{ slug: 'pokeidle', ativo: true }], regras: [] }],
  perfis: [{ id: 'p1', gameId: 'pokeidle', apelido: 'A', cor: '#f00', partition: 'persist:game-x', twitchId: 'c1', extensoes: [], abasExtras: [], vinculoConfirmado: { twitch: true, kick: false }, autoRelogin: false, ligado: true }]
}

describe('exportar/importar', () => {
  it('export não tem partitions nem segredos e tem formato', () => {
    const j = JSON.parse(exportar(base))
    expect(j.formato).toBe('bogo-idle-hub')
    expect(JSON.stringify(j)).not.toContain('persist:')
  })
  it('import gera ids novos, remapeia vínculos e zera vinculoConfirmado', () => {
    const vazio: HubData = { ...base, perfis: [], contas: [] }
    const r = importar(exportar(base), vazio)
    expect(r.perfis).toHaveLength(1); expect(r.contas).toHaveLength(1)
    expect(r.perfis[0].id).not.toBe('p1')
    expect(r.perfis[0].twitchId).toBe(r.contas[0].id)
    expect(r.perfis[0].partition).toMatch(/^persist:game-/)
    expect(r.perfis[0].vinculoConfirmado).toEqual({ twitch: false, kick: false })
  })
  it('rejeita arquivo de outro formato', () => {
    expect(() => importar('{"formato":"outro"}', base)).toThrow(/formato/i)
  })
  it('rejeita versão diferente de 1', () => {
    const j = JSON.stringify({ formato: 'bogo-idle-hub', versao: 2, perfis: [], contas: [] })
    expect(() => importar(j, base)).toThrow(/versão/i)
  })
  it('rejeita contas que não são lista', () => {
    const j = JSON.stringify({ formato: 'bogo-idle-hub', versao: 1, perfis: [], contas: 'x' })
    expect(() => importar(j, base)).toThrow(/formato/i)
  })
  it('rejeita perfis que não são lista', () => {
    const j = JSON.stringify({ formato: 'bogo-idle-hub', versao: 1, perfis: {}, contas: [] })
    expect(() => importar(j, base)).toThrow(/formato/i)
  })
  it('jogos colados ("Outros") vão no arquivo e voltam na importação sem duplicar', () => {
    const g = { id: 'link-meujogo-com', nome: 'meujogo.com', url: 'https://meujogo.com/', icone: '' }
    const json = exportar({ ...base, jogosExtras: [g] })
    expect(JSON.parse(json).jogosExtras).toEqual([g])
    expect(importar(json, base).jogosExtras).toEqual([g])
    expect(importar(json, { ...base, jogosExtras: [g] }).jogosExtras).toEqual([g])
  })
})
