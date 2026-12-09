// Contador de "novidades" do item Atividade da barra lateral: avisos que chegaram depois da última visita.
import type { EventoHub, TipoEvento } from './types'

export const TIPOS_NOVIDADE: ReadonlySet<TipoEvento> = new Set<TipoEvento>(['caiu', 'precisa_atencao', 'troca_falhou', 'relogar', 'erro'])

export function contarNovidades(eventos: readonly Pick<EventoHub, 'tipo' | 'ts'>[], vistoEm: number): number {
  return eventos.reduce((n, e) => n + (e.ts > vistoEm && TIPOS_NOVIDADE.has(e.tipo) ? 1 : 0), 0)
}

/** Todos os tipos de evento, na ordem dos filtros da Atividade. */
export const TIPOS_EVENTO: readonly TipoEvento[] = ['conectada', 'caiu', 'recarregou', 'voltou', 'precisa_atencao', 'pontos', 'bonus',
  'raid', 'troca_ok', 'troca_falhou', 'troca_pulada', 'relogar', 'ext', 'info', 'erro']

/** Pontos ganhos por assistir na Twitch/Kick e bônus resgatados: muitos por hora, ficam numa aba só deles. */
export const TIPOS_PONTOS: ReadonlySet<TipoEvento> = new Set<TipoEvento>(['pontos', 'bonus'])

export type AbaAtividade = 'avisos' | 'pontos'

/** Os tipos que a aba mostra: todos os dela ou só o escolhido no filtro (se for dela). */
export function tiposDaAba(aba: AbaAtividade, tipo?: string): TipoEvento[] {
  const daAba = TIPOS_EVENTO.filter((x) => TIPOS_PONTOS.has(x) === (aba === 'pontos'))
  return daAba.includes(tipo as TipoEvento) ? [tipo as TipoEvento] : daAba
}
