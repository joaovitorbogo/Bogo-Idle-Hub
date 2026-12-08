import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Vault, type Cifra } from '../../src/main/store/vault'
import { ProfileStore } from '../../src/main/store/profile-store'
import { exportar } from '../../src/main/store/export'
import {
  CHAVE_DISCORD, CHAVE_TELEGRAM, migrarSegredosNotificacao, definirSegredoNotificacao, dadosParaPainel, montarCanais
} from '../../src/main/notify/segredos'

const cifra: Cifra = {
  cifrar: (t) => Buffer.from([...Buffer.from(t)].map((b) => b ^ 0x5a)),
  decifrar: (b) => Buffer.from([...b].map((x) => x ^ 0x5a)).toString()
}

describe('segredos de notificação no cofre', () => {
  let dir: string; let arq: string; let vault: Vault
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sn-')); arq = join(dir, 'profiles.json')
    vault = new Vault(join(dir, 'vault.bin'), cifra); vault.carregar()
  })

  it('migra webhook/token em texto puro para o cofre e regrava o profiles.json sem eles', () => {
    writeFileSync(arq, JSON.stringify({
      versao: 1, perfis: [], contas: [], extensoes: [],
      config: { notificacoes: { windows: true, som: false, tipos: {}, quedasPorHora: 3,
        discordWebhook: 'https://discord.com/api/webhooks/1/SEGREDO', telegram: { botToken: 'TOKEN123', chatId: '42' } } }
    }))
    const s = new ProfileStore(arq); s.carregar()
    migrarSegredosNotificacao(s, vault)
    expect(vault.get(CHAVE_DISCORD)).toBe('https://discord.com/api/webhooks/1/SEGREDO')
    expect(vault.get(CHAVE_TELEGRAM)).toBe('TOKEN123')
    const disco = readFileSync(arq, 'utf8')
    expect(disco).not.toContain('SEGREDO'); expect(disco).not.toContain('TOKEN123')
    const n = new ProfileStore(arq).carregar().config.notificacoes
    expect(n.discordConfigurado).toBe(true); expect(n.telegramConfigurado).toBe(true); expect(n.telegramChatId).toBe('42')
  })

  it('definir e remover segredo mexem só no cofre e no indicador', () => {
    const s = new ProfileStore(arq); s.carregar()
    definirSegredoNotificacao(s, vault, 'discord', 'https://discord.com/api/webhooks/9/X')
    expect(vault.get(CHAVE_DISCORD)).toBe('https://discord.com/api/webhooks/9/X')
    expect(s.dados.config.notificacoes.discordConfigurado).toBe(true)
    expect(readFileSync(arq, 'utf8')).not.toContain('webhooks/9')
    definirSegredoNotificacao(s, vault, 'discord', null)
    expect(vault.get(CHAVE_DISCORD)).toBeUndefined()
    expect(s.dados.config.notificacoes.discordConfigurado).toBe(false)
  })

  it('valor vazio não apaga o segredo salvo', () => {
    const s = new ProfileStore(arq); s.carregar()
    definirSegredoNotificacao(s, vault, 'telegram', 'TOK')
    definirSegredoNotificacao(s, vault, 'telegram', '  ')
    expect(vault.get(CHAVE_TELEGRAM)).toBe('TOK')
    expect(s.dados.config.notificacoes.telegramConfigurado).toBe(true)
  })

  it('montarCanais lê o segredo do cofre na hora de enviar', async () => {
    vault.set(CHAVE_DISCORD, 'https://discord.com/api/webhooks/1/a'); vault.set(CHAVE_TELEGRAM, 'TOK')
    const f = vi.fn(async () => new Response(null, { status: 204 }))
    const regras = { windows: false, som: false, tipos: {}, quedasPorHora: 3, discordConfigurado: true, telegramConfigurado: true, telegramChatId: '42' }
    const canais = montarCanais(regras, vault, f as any)
    expect(canais.map((c) => c.nome)).toEqual(['discord', 'telegram'])
    await canais[1].canal.enviar('T', 'x')
    expect((f.mock.calls[0] as any)[0]).toBe('https://api.telegram.org/botTOK/sendMessage')
  })

  it('sem segredo no cofre não há canal, mesmo com indicador ligado', () => {
    const regras = { windows: false, som: false, tipos: {}, quedasPorHora: 3, discordConfigurado: true }
    expect(montarCanais(regras, vault)).toEqual([])
  })

  it('export não leva segredo nem webhook', () => {
    const s = new ProfileStore(arq); s.carregar()
    definirSegredoNotificacao(s, vault, 'discord', 'https://discord.com/api/webhooks/1/SEGREDO')
    const j = exportar(s.dados)
    expect(j).not.toContain('SEGREDO'); expect(j).not.toContain('discordConfigurado')
  })

  it('dadosParaPainel nunca leva segredo legado (sem cofre) e sinaliza cofre ausente', () => {
    writeFileSync(arq, JSON.stringify({ versao: 1, perfis: [], contas: [], extensoes: [], config: { notificacoes: {
      windows: true, som: false, tipos: {}, quedasPorHora: 3, discordConfigurado: true,
      discordWebhook: 'https://discord.com/api/webhooks/1/SEGREDO', telegram: { botToken: 'TOKEN123', chatId: '42' } } } }))
    const s = new ProfileStore(arq); s.carregar()
    const j = JSON.stringify(dadosParaPainel(s.dados, null))
    expect(j).not.toContain('SEGREDO'); expect(j).not.toContain('TOKEN123')
    expect(JSON.parse(j).cofreOk).toBe(false); expect(JSON.parse(j).config.notificacoes.discordConfigurado).toBe(false)
  })

  it('indicador deriva do cofre: item ausente => não configurado', () => {
    const s = new ProfileStore(arq); s.carregar()
    s.salvarConfig({ ...s.dados.config, notificacoes: { ...s.dados.config.notificacoes, telegramConfigurado: true } })
    expect(dadosParaPainel(s.dados, vault).config.notificacoes.telegramConfigurado).toBe(false)
    vault.set(CHAVE_TELEGRAM, 'T')
    expect(dadosParaPainel(s.dados, vault).config.notificacoes.telegramConfigurado).toBe(true)
  })
})
