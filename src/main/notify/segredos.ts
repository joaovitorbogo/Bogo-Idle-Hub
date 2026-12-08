import type { ProfileStore } from '../store/profile-store'
import type { Vault } from '../store/vault'
import type { HubData, RegrasNotificacao } from '../../shared/types'
import { canalDiscord, canalTelegram, canalWindows, type Canal } from './notifier'

/** Chaves do cofre (mesmo padrão `tipo:id` de `game:<id>` e `molde:<id>`). */
export const CHAVE_DISCORD = 'notif:discord'
export const CHAVE_TELEGRAM = 'notif:telegram'

export type CanalSegredo = 'discord' | 'telegram'
const chaveDe = (c: CanalSegredo) => (c === 'discord' ? CHAVE_DISCORD : CHAVE_TELEGRAM)

interface Legado { discordWebhook?: string; telegram?: { botToken?: string; chatId?: string } }

/** Instalação antiga: webhook/token estavam em texto puro no profiles.json. Move para o cofre e regrava sem eles. */
export function migrarSegredosNotificacao(store: ProfileStore, vault: Vault): void {
  const { discordWebhook, telegram, ...resto } = store.dados.config.notificacoes as RegrasNotificacao & Legado
  if (discordWebhook === undefined && telegram === undefined) return
  const n: RegrasNotificacao = { ...resto }
  const webhook = discordWebhook?.trim()
  if (webhook) { vault.set(CHAVE_DISCORD, webhook); n.discordConfigurado = true }
  const token = telegram?.botToken?.trim()
  if (token) { vault.set(CHAVE_TELEGRAM, token); n.telegramConfigurado = true }
  if (telegram?.chatId?.trim()) n.telegramChatId = telegram.chatId.trim()
  store.salvarConfig({ ...store.dados.config, notificacoes: n })
}

/** Grava (texto) ou remove (null) um segredo. Texto vazio/só espaços não faz nada: não apaga o que já está salvo. */
export function definirSegredoNotificacao(store: ProfileStore, vault: Vault, canal: CanalSegredo, valor: string | null): void {
  const chave = chaveDe(canal)
  const campo = canal === 'discord' ? 'discordConfigurado' : 'telegramConfigurado'
  if (valor === null) {
    if (vault.get(chave) !== undefined) vault.apagar(chave)
  } else {
    const v = valor.trim()
    if (!v) return
    vault.set(chave, v)
  }
  const cfg = store.dados.config
  store.salvarConfig({ ...cfg, notificacoes: { ...cfg.notificacoes, [campo]: valor !== null } })
}

/** Canais ligados; os segredos são lidos do cofre agora (nunca ficam em memória da config). */
export function montarCanais(
  n: RegrasNotificacao, vault: Vault | null, fetchFn: typeof fetch = fetch
): { nome: 'windows' | 'discord' | 'telegram'; canal: Canal }[] {
  const lista: { nome: 'windows' | 'discord' | 'telegram'; canal: Canal }[] = []
  if (n.windows) lista.push({ nome: 'windows', canal: canalWindows(n.som) })
  const webhook = vault?.get<string>(CHAVE_DISCORD)
  if (n.discordConfigurado && webhook?.startsWith('https://')) lista.push({ nome: 'discord', canal: canalDiscord(webhook, fetchFn) })
  const token = vault?.get<string>(CHAVE_TELEGRAM)
  if (n.telegramConfigurado && token && n.telegramChatId) lista.push({ nome: 'telegram', canal: canalTelegram(token, n.telegramChatId, fetchFn) })
  return lista
}

/** ÚNICA saída de dados para o painel: nunca leva segredo legado em texto puro e deriva os indicadores do cofre. */
export function dadosParaPainel(dados: HubData, vault: Vault | null): HubData {
  const { discordWebhook: _w, telegram: _t, ...n } = dados.config.notificacoes as RegrasNotificacao & Legado
  return {
    ...dados, cofreOk: !!vault,
    config: { ...dados.config, notificacoes: {
      ...n,
      discordConfigurado: vault?.get(CHAVE_DISCORD) !== undefined,
      telegramConfigurado: vault?.get(CHAVE_TELEGRAM) !== undefined
    } }
  }
}
