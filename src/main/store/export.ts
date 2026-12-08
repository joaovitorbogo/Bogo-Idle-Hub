import { randomUUID } from 'node:crypto'
import type { HubData, Profile, StreamAccount } from '../../shared/types'

type PerfilExp = Omit<Profile, 'partition'>
type ContaExp = Omit<StreamAccount, 'partition'>

/** Exporta perfis, contas e config — sem partitions e sem segredos (webhook/token de notificação). */
export function exportar(d: HubData): string {
  const perfis: PerfilExp[] = d.perfis.map(({ partition: _p, ...resto }) => resto)
  const contas: ContaExp[] = d.contas.map(({ partition: _p, ...resto }) => resto)
  const { discordWebhook: _w, telegram: _t, ...notif } = d.config.notificacoes
  const config = { ...d.config, notificacoes: notif }
  return JSON.stringify({ formato: 'bogo-idle-hub', versao: 1, perfis, contas, config }, null, 2)
}

/** Importa criando ids e partitions novos; não toca no cofre. Mantém a config atual. */
export function importar(json: string, atual: HubData): HubData {
  let bruto: { formato?: string; perfis?: PerfilExp[]; contas?: ContaExp[] }
  try { bruto = JSON.parse(json) } catch { throw new Error('Arquivo inválido: formato não reconhecido (JSON quebrado).') }
  if (bruto?.formato !== 'bogo-idle-hub') throw new Error('Arquivo inválido: formato diferente de bogo-idle-hub.')

  const mapa = new Map<string, string>()
  const contas: StreamAccount[] = (bruto.contas ?? []).map((c) => {
    const id = randomUUID(); mapa.set(c.id, id)
    return { ...c, id, partition: `persist:${c.plataforma}-${randomUUID()}` }
  })
  const perfis: Profile[] = (bruto.perfis ?? []).map((p) => {
    const novo: Profile = {
      ...p, id: randomUUID(), partition: `persist:game-${randomUUID()}`,
      vinculoConfirmado: { twitch: false, kick: false }
    }
    delete novo.twitchId; delete novo.kickId
    if (p.twitchId && mapa.has(p.twitchId)) novo.twitchId = mapa.get(p.twitchId)
    if (p.kickId && mapa.has(p.kickId)) novo.kickId = mapa.get(p.kickId)
    return novo
  })
  return { ...atual, perfis: [...atual.perfis, ...perfis], contas: [...atual.contas, ...contas] }
}
