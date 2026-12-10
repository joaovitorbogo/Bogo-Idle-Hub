// Aplica um MoldeTroca (capturado no modo aprender) trocando os marcadores pelos valores da troca.
import type { MoldeTroca } from '../../shared/types'

export interface ValoresMolde { rewardId: string; cost: number; transactionId: string; channelId?: string; title?: string; prompt?: string | null }

/** Conteúdo de string JSON (sem as aspas) para pôr no lugar de um marcador dentro de "…". */
const emString = (v: string) => JSON.stringify(v).slice(1, -1)

/** `"{{cost}}"` (com aspas) vira número no corpo e `"{{prompt}}"` vira texto JSON ou null (a descrição da recompensa,
 *  que a Twitch confere); os outros marcadores viram texto (escapado para JSON no corpo, codificado para URL na URL). */
export function aplicarMolde(m: MoldeTroca, v: ValoresMolde): { method: string; url: string; headers: Record<string, string>; body: string } {
  const textos: Record<string, string> = {
    rewardId: v.rewardId, transactionId: v.transactionId, channelId: v.channelId ?? '', title: v.title ?? '', cost: String(v.cost)
  }
  const body = (m.body ?? '')
    .split('"{{cost}}"').join(String(Number(v.cost)))
    .split('"{{prompt}}"').join(JSON.stringify(v.prompt ?? null))
    .replace(/\{\{(rewardId|transactionId|channelId|title|cost)\}\}/g, (_x, k: string) => emString(textos[k]))
  const url = m.url.replace(/\{\{(rewardId|transactionId|channelId|title|cost)\}\}/g, (_x, k: string) => encodeURIComponent(textos[k]))
  return { method: m.method, url, headers: { ...m.headers }, body }
}

/** Nome de header presente, sem diferenciar maiúsculas. */
export function temHeader(h: Record<string, string>, nome: string): boolean {
  const n = nome.toLowerCase()
  return Object.keys(h).some((k) => k.toLowerCase() === n)
}

export function semHeader(h: Record<string, string>, nome: string): Record<string, string> {
  const n = nome.toLowerCase()
  return Object.fromEntries(Object.entries(h).filter(([k]) => k.toLowerCase() !== n))
}
