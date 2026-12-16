import type { EstadoConta, EstadoStream } from '../../shared/types'
import type { Ret } from '../../shared/ipc'

export const corEstadoConta: Record<EstadoConta, string> = {
  conectada: 'var(--ok)',
  voltou_sozinha: 'var(--ok)',
  sem_conexao: 'var(--aviso)',
  recarregando: 'var(--aviso)',
  precisa_atencao: 'var(--erro)',
  desligada: 'var(--cinza)'
}

export const corEstadoStream: Record<EstadoStream, string> = {
  farmando: 'var(--ok)',
  sem_live: 'var(--info)',
  relogar: 'var(--aviso)',
  precisa_atencao: 'var(--erro)',
  parado: 'var(--cinza)'
}

export function duracao(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60_000))
  const h = Math.floor(min / 60)
  return h > 0 ? `${h}h${String(min % 60).padStart(2, '0')}` : `${min}min`
}

export function horas(ms: number): string {
  return (Math.max(0, ms) / 3_600_000).toFixed(1)
}

export function horaLocal(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

export function numero(n: number | undefined): string {
  return n === undefined ? '—' : n.toLocaleString()
}

const COMPACTO = new Map<string, Intl.NumberFormat>()
/** Número curto para cartões: 9.876, 20,6 mil, 3,4 bi (abaixo de 100 mil, o número inteiro). */
export function compacto(n: number | null | undefined, idioma = 'pt-BR'): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—'
  if (Math.abs(n) < 100_000) return Math.round(n).toLocaleString(idioma)
  let f = COMPACTO.get(idioma)
  if (!f) { f = new Intl.NumberFormat(idioma, { notation: 'compact', maximumFractionDigits: 1 }); COMPACTO.set(idioma, f) }
  return f.format(n)
}

/** Valor em dólar (a cotação de saque das gemas do PokeIdle é em USDT): 2 casas; abaixo de US$ 1, até 3. */
export function dolar(n: number | null | undefined, idioma = 'pt-BR'): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—'
  return new Intl.NumberFormat(idioma, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: Math.abs(n) < 1 ? 3 : 2 }).format(n)
}

/** Action Svelte: chama `cb` com o retângulo do nó (pixels da janela) a cada mudança de tamanho/posição. */
export function medirArea(no: HTMLElement, cb: (r: Ret) => void): { update(c: (r: Ret) => void): void; destroy(): void } {
  let atual = cb
  let ultimo = ''
  const medir = () => {
    const b = no.getBoundingClientRect()
    const r = { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }
    const chave = `${r.x},${r.y},${r.width},${r.height}`
    if (chave === ultimo) return
    ultimo = chave
    atual(r)
  }
  const obs = new ResizeObserver(medir)
  obs.observe(no)
  window.addEventListener('resize', medir)
  medir()
  return {
    update(c) { atual = c; ultimo = ''; medir() },
    destroy() { obs.disconnect(); window.removeEventListener('resize', medir) }
  }
}
