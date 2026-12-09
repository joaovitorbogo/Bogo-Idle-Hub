import { derived, get, writable } from 'svelte/store'
import type { EstadoAtualizacao } from '../../shared/atualizacao'
import { abaValida, abasDeJogo, perfisDaAba } from '../../shared/abas'
import { IPC, type AmostraPerf } from '../../shared/ipc'
import type { CanalStatus, Configuracoes, EstadoConta, EstadoStream, EventoHub, Game, HubData, ModoVisual } from '../../shared/types'
import type { ResumoDia } from './tipos'
import type { ResumoSessao } from '../../shared/sessao-jogo'
import * as api from './api'
import { idioma } from './i18n'

export type EstadosStream = Record<string, { estado: EstadoStream; canais: CanalStatus[] }>

export const dados = writable<HubData | null>(null)
export const jogos = writable<Game[]>([])
/** Atualização automática (undefined até o main responder). */
export const atualizacao = writable<EstadoAtualizacao | undefined>()
export const estados = writable<Record<string, EstadoConta>>({})
export const estadosStream = writable<EstadosStream>({})
export const eventos = writable<EventoHub[]>([]) // mais novo primeiro, no máximo 200
export const resumo = writable<ResumoDia | null>(null)
export const perf = writable<AmostraPerf | null>(null)
/** Estatísticas da sessão de hunt por perfil (ver shared/sessao-jogo.ts). */
export const estatisticas = writable<Record<string, ResumoSessao>>({})
export const modo = writable<ModoVisual>('painel')
/** Perfil mostrado no modo Foco. */
export const focoId = writable<string | undefined>(undefined)
/** Perfil destacado na Grade (clique na barra lateral): ganha som e fps cheio. */
export const destaqueId = writable<string | undefined>(undefined)
/** Quando o main ligou cada perfil (ms epoch); fonte de "ligada há X" (sobrevive ao reload do painel). */
export const ligadoDesde = writable<Record<string, number>>({})

/** Aba de jogo do topo: id do jogo, ou undefined = todos. Lembrada neste computador (localStorage). */
const CHAVE_ABA = 'hub.abaJogo'
function abaSalva(): string | undefined { try { return localStorage.getItem(CHAVE_ABA) ?? undefined } catch { return undefined } }
export const abaJogo = writable<string | undefined>(abaSalva())
abaJogo.subscribe((v) => { try { if (v) localStorage.setItem(CHAVE_ABA, v); else localStorage.removeItem(CHAVE_ABA) } catch { /* sem storage */ } })

/** As abas do topo (uma por jogo com conta). */
export const abas = derived([dados, jogos], ([$d, $j]) => abasDeJogo($d?.perfis ?? [], (id) => $j.find((x) => x.id === id)?.nome ?? id))
/** A aba em vigor (a salva, se o jogo ainda tem conta). */
export const abaAtual = derived([abaJogo, abas], ([$a, $abas]) => abaValida($a, $abas))
/** As contas da aba em vigor: o que a barra lateral, o Painel, a Grade e o Foco mostram. */
export const perfisVisiveis = derived([dados, abaAtual], ([$d, $a]) => perfisDaAba($d?.perfis ?? [], $a))

/** Modais: 'novo' | id do perfil | undefined. */
export const editor = writable<string | undefined>(undefined)
export const historicoAberto = writable(false)
export const configAberta = writable(false)

const MAX_EVENTOS = 200

let atualizarResumoPendente = false
function atualizarResumo(): void {
  if (atualizarResumoPendente) return
  atualizarResumoPendente = true
  setTimeout(() => {
    atualizarResumoPendente = false
    api.resumo().then((r) => resumo.set(r)).catch(() => {})
  }, 500)
}

function aplicarDados(d: HubData): void {
  dados.set(d)
  idioma.set(d.config.idioma)
}

/** Assina os eventos do main PRIMEIRO e só então busca o estado inicial (dados, estados, "ligada desde"…):
 *  um evento emitido durante o carregamento não se perde, e o painel recarregado (F5) já nasce com o estado atual.
 *  Devolve a função que cancela tudo. */
export async function iniciarStores(): Promise<() => void> {
  const cancelar = [
    api.ouvir(IPC.dados, (novo: HubData) => aplicarDados(novo)),
    api.ouvir(IPC.estados, (e: Record<string, EstadoConta>) => estados.set(e)),
    api.ouvir(IPC.estadosStream, (e: EstadosStream) => estadosStream.set(e)),
    api.ouvir(IPC.ligadoDesde, (e: Record<string, number>) => ligadoDesde.set(e)),
    api.ouvir(IPC.evento, (e: EventoHub) => {
      eventos.update((l) => [e, ...l].slice(0, MAX_EVENTOS))
      atualizarResumo()
    }),
    api.ouvir(IPC.perf, (a: AmostraPerf) => perf.set(a)),
    api.ouvir(IPC.estatisticas, (e: Record<string, ResumoSessao>) => estatisticas.set(e)),
    api.ouvir(IPC.atualizacao, (e: EstadoAtualizacao) => atualizacao.set(e))
  ]
  const timer = setInterval(atualizarResumo, 30_000)
  const parar = () => { cancelar.forEach((f) => f()); clearInterval(timer) }
  try {
    const [d, j, ev, est, estStream, desde] = await Promise.all([
      api.dados(), api.jogos(), api.recentes({ limite: MAX_EVENTOS }),
      api.estadosAtuais(), api.estadosStreamAtuais(), api.ligadoDesdeAtual()
    ])
    aplicarDados(d)
    jogos.set(j)
    eventos.set(ev)
    estados.set(est)
    estadosStream.set(estStream)
    ligadoDesde.set(desde)
    modo.set(d.config.modo)
    focoId.set(d.config.focoPerfilId)
    atualizarResumo()
    // Fora do main (relatório antigo, testes) o estado da atualização simplesmente não aparece.
    void api.estatisticas().then((e) => estatisticas.set(e)).catch(() => {})
    if (location.hash !== '#relatorio') void api.atualizacaoAcao('estado').then((e) => atualizacao.set(e)).catch(() => {})
  } catch (e) {
    parar()
    throw e
  }
  return parar
}

/** Grava modo/foco na configuração (sem esperar a resposta). */
export function persistirModo(m: ModoVisual, foco?: string): void {
  const d = get(dados)
  if (!d) return
  const config: Configuracoes = { ...d.config, modo: m, focoPerfilId: foco ?? d.config.focoPerfilId }
  void api.salvarConfig(config).catch(() => {})
}

export function mudarModo(m: ModoVisual): void {
  modo.set(m)
  persistirModo(m, get(focoId))
}

/** Foca um perfil no modo Foco. */
export function focar(perfilId: string): void {
  focoId.set(perfilId)
  modo.set('foco')
  persistirModo('foco', perfilId)
}
