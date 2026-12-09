// Contador de "novidades" do item Atividade da barra lateral: avisos que chegaram depois da última visita.
import type { EventoHub, TipoEvento } from './types'

export const TIPOS_NOVIDADE: ReadonlySet<TipoEvento> = new Set<TipoEvento>(['caiu', 'precisa_atencao', 'troca_falhou', 'relogar', 'erro'])

export function contarNovidades(eventos: readonly Pick<EventoHub, 'tipo' | 'ts'>[], vistoEm: number): number {
  return eventos.reduce((n, e) => n + (e.ts > vistoEm && TIPOS_NOVIDADE.has(e.tipo) ? 1 : 0), 0)
}
