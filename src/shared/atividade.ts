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

const dois = (n: number) => String(n).padStart(2, '0')
/** dd/mm/aaaa hh:mm:ss no fuso local. */
function dataHora(ts: number): string {
  const d = new Date(ts)
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()} ${dois(d.getHours())}:${dois(d.getMinutes())}:${dois(d.getSeconds())}`
}

/** Texto do "Exportar .txt" da Atividade: do mais velho para o mais novo, com o detalhe técnico (pedido e resposta
 *  bruta das trocas que falharam) recuado embaixo de cada evento. `eventos` vem como o recentes() devolve. */
export function textoAtividade(eventos: readonly EventoHub[], o: {
  perfil: (id?: string) => string | undefined; conta: (id?: string) => string | undefined
  rotulo: (tipo: TipoEvento) => string; geradoEm: number; versao: string
}): string {
  const linhas = [`Bogo-Idle-Hub ${o.versao} · atividade exportada em ${dataHora(o.geradoEm)}`, `${eventos.length} evento${eventos.length === 1 ? '' : 's'}`, '']
  for (const e of [...eventos].sort((a, b) => a.ts - b.ts)) {
    const quem = [o.perfil(e.perfilId), o.conta(e.contaId), e.canal ? `canal ${e.canal}` : undefined].filter(Boolean)
    linhas.push(`[${dataHora(e.ts)}] ${[o.rotulo(e.tipo), ...quem].join(' · ')}`, `  ${e.texto}`)
    if (e.detalhe) for (const l of e.detalhe.split('\n')) linhas.push(`    ${l}`)
    linhas.push('')
  }
  return linhas.join('\n')
}
