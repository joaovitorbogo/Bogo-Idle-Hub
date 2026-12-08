import type { EventoHub } from '../../shared/types'
import type { FiltroNotificacao } from './regras'

export interface Canal { enviar(titulo: string, texto: string): Promise<void> }

async function postar(fetchFn: typeof fetch, url: string, corpo: unknown): Promise<void> {
  const r = await fetchFn(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  })
  if (!r.ok) throw new Error(`HTTP ${r.status} ao notificar`)
}

export function canalDiscord(webhook: string, fetchFn: typeof fetch = fetch): Canal {
  return { enviar: (titulo, texto) => postar(fetchFn, webhook, { content: `**${titulo}**\n${texto}` }) }
}

export function canalTelegram(botToken: string, chatId: string, fetchFn: typeof fetch = fetch): Canal {
  return {
    enviar: (titulo, texto) =>
      postar(fetchFn, `https://api.telegram.org/bot${botToken}/sendMessage`, { chat_id: chatId, text: `${titulo}\n${texto}` }),
  }
}

export function canalWindows(som: boolean): Canal {
  return {
    async enviar(titulo, texto) {
      const { Notification } = await import('electron')
      new Notification({ title: titulo, body: texto, silent: !som }).show()
    },
  }
}

export class Notifier {
  constructor(private filtro: FiltroNotificacao, private canais: () => Canal[]) {}

  async aoEvento(e: EventoHub, nomePerfil?: string): Promise<void> {
    const texto = this.filtro.deveNotificar(e)
    if (texto === null) return
    const titulo = nomePerfil ? `Bogo-Idle-Hub · ${nomePerfil}` : 'Bogo-Idle-Hub'
    await Promise.all(this.canais().map(async (c) => {
      try { await c.enviar(titulo, texto) } catch (err) { console.warn('Falha ao enviar notificação:', err) }
    }))
  }
}
