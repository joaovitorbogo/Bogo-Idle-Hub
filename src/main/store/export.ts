import { randomUUID } from 'node:crypto'
import type { HubData, Profile, StreamAccount } from '../../shared/types'
import { jogoExtraValido } from '../../shared/jogo-link'

type PerfilExp = Omit<Profile, 'partition'>
type ContaExp = Omit<StreamAccount, 'partition'>

/** Exporta perfis, contas e config — sem partitions e sem segredos (webhook/token de notificação). */
export function exportar(d: HubData): string {
  const perfis: PerfilExp[] = d.perfis.map(({ partition: _p, ...resto }) => resto)
  const contas: ContaExp[] = d.contas.map(({ partition: _p, ...resto }) => resto)
  const { discordConfigurado: _d, telegramConfigurado: _t, telegramChatId: _c, ...legado } = d.config.notificacoes
  // Defesa: mesmo um resto de config antiga em texto puro nunca sai no arquivo.
  const { discordWebhook: _w, telegram: _tg, ...notif } = legado as typeof legado & { discordWebhook?: unknown; telegram?: unknown }
  const config = { ...d.config, notificacoes: notif }
  return JSON.stringify({ formato: 'bogo-idle-hub', versao: 1, perfis, contas, config, jogosExtras: d.jogosExtras }, null, 2)
}

/** Importa perfis e contas do arquivo: os itens importados são ACRESCENTADOS aos existentes
 *  (importar duas vezes duplica). A config atual é mantida — a do arquivo é só informativa.
 *  Cria ids e partitions novos; não toca no cofre. */
export function importar(json: string, atual: HubData): HubData {
  let bruto: { formato?: unknown; versao?: unknown; perfis?: unknown; contas?: unknown; jogosExtras?: unknown }
  try { bruto = JSON.parse(json) } catch { throw new Error('Arquivo inválido: formato não reconhecido (JSON quebrado).') }
  if (bruto?.formato !== 'bogo-idle-hub') throw new Error('Arquivo inválido: formato diferente de bogo-idle-hub.')
  if (bruto.versao !== 1) throw new Error('Arquivo inválido: versão não suportada (esperada 1).')
  if (!Array.isArray(bruto.perfis) || !Array.isArray(bruto.contas)) {
    throw new Error('Arquivo inválido: formato incorreto, perfis e contas devem ser listas.')
  }
  const perfisIn = bruto.perfis as PerfilExp[]
  const contasIn = bruto.contas as ContaExp[]

  const mapa = new Map<string, string>()
  const contas: StreamAccount[] = contasIn.map((c) => {
    const id = randomUUID(); mapa.set(c.id, id)
    return { ...c, id, partition: `persist:${c.plataforma}-${randomUUID()}` }
  })
  const perfis: Profile[] = perfisIn.map((p) => {
    const novo: Profile = {
      ...p, id: randomUUID(), partition: `persist:game-${randomUUID()}`,
      vinculoConfirmado: { twitch: false, kick: false }
    }
    delete novo.twitchId; delete novo.kickId
    if (p.twitchId && mapa.has(p.twitchId)) novo.twitchId = mapa.get(p.twitchId)
    if (p.kickId && mapa.has(p.kickId)) novo.kickId = mapa.get(p.kickId)
    return novo
  })
  // Jogos colados ("Outros") que os perfis do arquivo usam e ainda não existem aqui.
  const extras = (Array.isArray(bruto.jogosExtras) ? bruto.jogosExtras : []).filter(jogoExtraValido)
    .filter((g, i, l) => !atual.jogosExtras.some((x) => x.id === g.id) && l.findIndex((x) => x.id === g.id) === i)
  return { ...atual, perfis: [...atual.perfis, ...perfis], contas: [...atual.contas, ...contas], jogosExtras: [...atual.jogosExtras, ...extras] }
}
