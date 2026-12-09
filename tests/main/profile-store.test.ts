import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ProfileStore } from '../../src/main/store/profile-store'

describe('ProfileStore', () => {
  let arq: string
  beforeEach(() => { arq = join(mkdtempSync(join(tmpdir(), 'ps-')), 'profiles.json') })

  it('jogos colados ("Outros") ficam salvos; um inválido no arquivo é descartado ao carregar', () => {
    const s = new ProfileStore(arq); s.carregar()
    expect(s.dados.jogosExtras).toEqual([])
    const g = { id: 'link-meujogo-com', nome: 'meujogo.com', url: 'https://meujogo.com/', icone: '' }
    s.adicionarJogo(g); s.adicionarJogo(g) // de novo: não duplica
    expect(new ProfileStore(arq).carregar().jogosExtras).toEqual([g])
    writeFileSync(arq, JSON.stringify({ jogosExtras: [g, { id: 'pokeidle', nome: 'x', url: 'https://a.com/' }, { id: 'link-x', nome: 'x', url: 'javascript:1' }] }))
    expect(new ProfileStore(arq).carregar().jogosExtras).toEqual([g])
  })
  it('começa vazio com config padrão', () => {
    const s = new ProfileStore(arq); const d = s.carregar()
    expect(d.perfis).toEqual([]); expect(d.config.modo).toBe('painel')
  })
  it('novoPerfil gera partition persist:game-<uuid> e persiste', () => {
    const s = new ProfileStore(arq); s.carregar()
    const p = s.novoPerfil('pokeidle', 'Principal'); s.salvarPerfil(p)
    expect(p.partition).toMatch(/^persist:game-[0-9a-f-]{36}$/)
    expect(new ProfileStore(arq).carregar().perfis[0].apelido).toBe('Principal')
  })
  it('removerConta desvincula dos perfis', () => {
    const s = new ProfileStore(arq); s.carregar()
    const c = s.novaConta('twitch', 'fulano'); s.salvarConta(c)
    const p = { ...s.novoPerfil('pokeidle', 'A'), twitchId: c.id }; s.salvarPerfil(p)
    s.removerConta(c.id)
    expect(s.dados.perfis[0].twitchId).toBeUndefined()
  })
  it('emite mudou', () => {
    const s = new ProfileStore(arq); s.carregar(); let n = 0; s.on('mudou', () => n++)
    s.salvarPerfil(s.novoPerfil('pokeidle', 'A')); expect(n).toBe(1)
  })
  it('profiles.json corrompido vira backup e recomeça', () => {
    writeFileSync(arq, '{quebrado')
    const s = new ProfileStore(arq); expect(s.carregar().perfis).toEqual([])
    expect(existsSync(arq + '.corrompido')).toBe(true)
  })
})
