// Redeemer: troca automática de recompensas (§6.3; o TCPMv2 não faz). Uma instância por conta de streaming,
// com fila serial, intervalo aleatório de 3–10 s entre trocas e gatilho por mudança de saldo + varredura de 5 min.
import type { Relogio } from '../../shared/relogio'
import { aleatorio, diaLocal } from '../../shared/relogio'
import type { Recompensa, RegraTroca } from '../../shared/types'
import { evento, type Emitir } from '../log'
import { avaliar, regraDeBuff, TEXTO_MOTIVO, type Motivo } from './elegivel'
import { CANAL_TODOS, casarRecompensa } from '../../shared/recompensas'
import { restanteMs, type BuffsConta, type TipoBuff } from '../../shared/buffs'

/** Motivos que valem para a regra toda: numa regra de todos os canais, não adianta tentar o próximo canal. */
const MOTIVOS_DA_REGRA = new Set<Motivo>(['regra_inativa', 'sem_vinculo', 'limite_dia', 'buff_desconhecido', 'buff_cheio', 'fora_evento'])

/** `bruto`: resposta crua (sem tokens), mostrada no diagnóstico. `transitorio`: erro conhecido e passageiro
 *  (sessão, Cloudflare, limite de requisições, rede) que não conta para desativar a regra (§6.4: só erro desconhecido). */
export type ResultadoTroca =
  | { ok: true; bruto?: string }
  | { ok: false; erro: string; protocolo: boolean; bruto?: string; transitorio?: boolean }

export interface Trocador { trocar(canal: string, recompensa: Recompensa): Promise<ResultadoTroca> }

const DEBOUNCE_MS = 2_000
const VARREDURA_MS = 5 * 60_000
const INTERVALO_MIN_MS = 3_000
const INTERVALO_MAX_MS = 10_000
const FALHAS_PARA_DESATIVAR = 3
export const TEXTO_DESATIVADA = 'Regra desativada após 3 falhas'

/** Saldo lido antes de uma troca ok: enquanto a plataforma não atualizar o saldo, vale `estimado`. */
interface SaldoPendente { antes: number; estimado: number }

export class Redeemer {
  private readonly ac = new AbortController()
  private parado = false
  private iniciado = false
  private debounce: AbortController | null = null
  private naFila = false
  private cadeia: Promise<unknown> = Promise.resolve()
  private proximaTrocaEm = -Infinity
  /** Erro de protocolo: não tenta mais trocar nesta conta até chegar um molde. */
  private bloqueado = false
  private readonly hoje = new Map<string, { dia: string; n: number }>()
  private readonly ultimoMotivo = new Map<string, string>()
  private readonly falhas = new Map<string, number>()
  /** Regras que o Redeemer desativou e que o main ainda não gravou como inativas. */
  private readonly desativadas = new Set<string>()
  private readonly pendente = new Map<string, SaldoPendente>()
  /** Quando cada troca de regra com buff deu certo: soma no buff até a próxima leitura do jogo refletir. */
  private readonly trocasBuff = new Map<TipoBuff, number[]>()
  private readonly rnd: () => number

  constructor(private readonly d: {
    contaId: string; relogio: Relogio; emitir: Emitir
    /** `{ trocar: Function }` só para aceitar o vi.fn(any) dos testes (que o TS tipa sem assinatura de chamada). */
    // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
    trocador: Trocador | { trocar: Function }
    saldo: (canal: string) => number | undefined
    recompensas: (canal: string) => Recompensa[]
    atualizarRecompensas: (canal: string) => Promise<void>
    regras: () => RegraTroca[]
    podeTrocar: () => boolean
    /** Trocas ok de hoje por regra, informadas pelo main (EventLog): o contador não depende da vida desta instância. */
    trocasBase?: () => { dia: string; porRegra: Record<string, number> } | undefined
    /** Buffs do jogo lidos da conta de jogo vinculada (PokeIdle), para "manter no mínimo X horas". */
    buffs?: () => BuffsConta | undefined
    /** Canais da conta, na ordem de prioridade (regra para todos os canais). */
    canais?: () => string[]
    rnd?: () => number
  }) {
    this.rnd = d.rnd ?? Math.random
  }

  /** Agenda uma passada (debounce de 2 s). Chamado quando o saldo muda. */
  gatilho(): void {
    if (this.parado) return
    this.debounce?.abort()
    const ac = new AbortController()
    this.debounce = ac
    this.d.relogio.esperar(DEBOUNCE_MS, AbortSignal.any([ac.signal, this.ac.signal])).then(() => {
      if (this.debounce === ac) this.debounce = null
      this.agendarPassada()
    }, () => { /* reagendado ou parado */ })
  }

  /** Liga a varredura a cada 5 min (e já agenda uma passada). */
  iniciar(): void {
    if (this.iniciado || this.parado) return
    this.iniciado = true
    this.gatilho()
    void (async () => {
      while (!this.parado) {
        try { await this.d.relogio.esperar(VARREDURA_MS, this.ac.signal) } catch { return }
        this.gatilho()
      }
    })()
  }

  parar(): void {
    if (this.parado) return
    this.parado = true
    this.ac.abort()
  }

  /** Trocas ok da regra hoje (zera na virada do dia local). */
  trocasHoje(regraId: string): number {
    const h = this.hoje.get(regraId)
    const local = h && h.dia === this.dia() ? h.n : 0
    const base = this.d.trocasBase?.()
    const doMain = base && base.dia === this.dia() ? (base.porRegra[regraId] ?? 0) : 0
    return Math.max(local, doMain)
  }

  /** Chegou um molde novo (modo aprender): volta a tentar depois de um erro de protocolo. */
  moldeChegou(): void {
    this.bloqueado = false
    this.gatilho()
  }

  /** Troca real ignorando as regras (respeita o resto do `avaliar`), com o detalhe bruto do resultado. */
  diagnosticar(canal: string, rewardId: string): Promise<{ ok: boolean; detalhe: string }> {
    return this.enfileirar(async () => {
      const c = norm(canal)
      let erroLista = ''
      try { await this.d.atualizarRecompensas(c) } catch (e) { erroLista = msg(e) }
      const lista = this.d.recompensas(c)
      const rec = lista.find((x) => x.id === rewardId)
      const saldo = this.d.saldo(c)
      const estado = { canal: c, saldo: saldo ?? null, recompensa: rec ?? null, ...(erroLista ? { erroAoListar: erroLista } : {}) }
      const regra: RegraTroca = { id: '__diagnostico', canal: c, rewardId, rewardTitulo: rec?.titulo ?? rewardId, modo: 'sempre', ativa: true }
      const av = avaliar({ regra, recompensa: rec, saldo: saldo ?? 0, trocasHoje: 0, podeTrocar: this.d.podeTrocar(), agora: this.d.relogio.agora() })
      if (!av.ok) {
        return { ok: false, detalhe: `Não trocou: ${TEXTO_MOTIVO[av.motivo]} (${av.motivo}).\n\n${json(estado)}` }
      }
      const r = await this.executar(c, rec!)
      const titulo = rec!.titulo
      if (r.ok) {
        this.bloqueado = false
        evento(this.d.emitir, { tipo: 'troca_ok', texto: `Diagnóstico: ${titulo} · −${rec!.custo}`, valor: rec!.custo, contaId: this.d.contaId, canal: c })
      } else {
        evento(this.d.emitir, { tipo: 'troca_falhou', texto: `Diagnóstico: ${titulo}: ${r.erro}`, contaId: this.d.contaId, canal: c, detalhe: detalheTroca(c, rec!, saldo ?? 0, r) })
      }
      const cab = r.ok ? 'Troca OK.' : `Troca falhou: ${r.erro}${r.protocolo ? ' (erro de protocolo: use o modo aprender)' : ''}`
      return { ok: r.ok, detalhe: `${cab}\n\nResposta bruta:\n${r.bruto ?? '(vazia)'}\n\nEstado antes da troca:\n${json(estado)}` }
    })
  }

  // ---------- internos ----------

  private buffRestante(regra: RegraTroca): number | undefined {
    if (!regraDeBuff(regra)) return undefined
    return restanteMs(this.d.buffs?.(), regra.buff!, this.d.relogio.agora(), this.trocasBuff.get(regra.buff!) ?? [])
  }

  /** Guarda a troca (só as das últimas 24 h: as mais velhas o jogo já refletiu). */
  private trocaDeBuff(tipo: TipoBuff): void {
    const agora = this.d.relogio.agora()
    this.trocasBuff.set(tipo, [...(this.trocasBuff.get(tipo) ?? []).filter((ts) => agora - ts < 86_400_000), agora])
  }

  private dia(): string {
    return diaLocal(this.d.relogio.agora())
  }

  private enfileirar<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.cadeia.then(fn)
    this.cadeia = p.catch(() => {})
    return p
  }

  private agendarPassada(): void {
    if (this.parado || this.naFila) return
    this.naFila = true
    void this.enfileirar(async () => {
      this.naFila = false
      try { await this.passada() } catch (e) {
        if (!this.parado) evento(this.d.emitir, { tipo: 'erro', texto: `Troca automática: ${msg(e)}`, contaId: this.d.contaId })
      }
    })
  }

  private async passada(): Promise<void> {
    if (this.parado || this.bloqueado) return
    const regras = this.d.regras()
    // Regra que o main já gravou como inativa sai da lista de desativadas (religá-la depois volta a valer).
    for (const r of regras) {
      if (!r.ativa && this.desativadas.delete(r.id)) this.falhas.delete(r.id)
    }
    const atualizados = new Set<string>()
    for (const regra of regras) {
      if (this.parado || this.bloqueado) return
      if (!regra.ativa || this.desativadas.has(regra.id)) continue
      const todos = regra.canal === CANAL_TODOS
      const canais = todos ? (this.d.canais?.() ?? []).map(norm) : [norm(regra.canal)]
      for (const canal of canais) {
        if (todos) {
          // Canal sem saldo para o custo já conhecido da recompensa: nem busca a lista (10 canais = 10 buscas).
          const conhecida = casarRecompensa(this.d.recompensas(canal), regra)
          const s = this.d.saldo(canal)
          if (conhecida && s !== undefined && s < conhecida.custo) continue
        }
        if (!atualizados.has(canal)) {
          atualizados.add(canal)
          try {
            await this.d.atualizarRecompensas(canal)
            this.pendente.delete(canal) // saldo fresco da plataforma: a estimativa não vale mais
          } catch { /* usa o que já tem */ }
          if (this.parado) return
        }
        const motivo = await this.trocarEnquantoElegivel(regra, canal)
        if (todos && motivo && MOTIVOS_DA_REGRA.has(motivo)) break
        if (this.desativadas.has(regra.id) || this.bloqueado) break // desativada/bloqueada no meio: nada de próximos canais
      }
    }
  }

  /** Repete a mesma regra enquanto continuar elegível (saldo para 3 trocas → 3 trocas). */
  private async trocarEnquantoElegivel(regra: RegraTroca, canal: string): Promise<Motivo | undefined> {
    for (;;) {
      if (this.parado || this.bloqueado) return
      const rec = casarRecompensa(this.d.recompensas(canal), regra, this.d.relogio.agora())
      const av = avaliar({
        regra, recompensa: rec, saldo: this.saldo(canal), trocasHoje: this.trocasHoje(regra.id),
        podeTrocar: this.d.podeTrocar(), agora: this.d.relogio.agora(), buffRestanteMs: this.buffRestante(regra),
        eventoXpAte: this.d.buffs?.()?.xpAte
      })
      if (!av.ok) { this.pulo(regra, canal, av.motivo); return av.motivo }
      // Intervalo entre trocas da conta: espera e reavalia (o estado pode ter mudado).
      const falta = this.proximaTrocaEm - this.d.relogio.agora()
      if (falta > 0) {
        try { await this.d.relogio.esperar(falta, this.ac.signal) } catch { return }
        continue
      }
      const antesEstimado = this.saldo(canal)
      const antesReal = this.d.saldo(canal)
      const r = await this.executar(canal, rec!)
      if (this.parado) return
      if (r.ok) {
        this.falhas.delete(regra.id)
        this.ultimoMotivo.set(regra.id, 'ok')
        const dia = this.dia()
        this.hoje.set(regra.id, { dia, n: this.trocasHoje(regra.id) + 1 })
        if (regraDeBuff(regra)) this.trocaDeBuff(regra.buff!)
        const real = this.d.saldo(canal)
        // Compara real com real: se a plataforma ainda não refletiu, acumula o desconto na estimativa; senão a descarta.
        if (real !== undefined) {
          if (real === antesReal) this.pendente.set(canal, { antes: real, estimado: antesEstimado - rec!.custo })
          else this.pendente.delete(canal)
        }
        evento(this.d.emitir, { tipo: 'troca_ok', texto: `${rec!.titulo} · −${rec!.custo}`, valor: rec!.custo, contaId: this.d.contaId, canal, regraId: regra.id })
        continue
      }
      if (r.transitorio && !r.protocolo) {
        // Sessão/Cloudflare/429: avisa uma vez por erro e tenta de novo no próximo gatilho, sem contar falha.
        const chave = 'transitorio:' + r.erro
        if (this.ultimoMotivo.get(regra.id) !== chave) {
          this.ultimoMotivo.set(regra.id, chave)
          evento(this.d.emitir, { tipo: 'troca_falhou', texto: `${rec!.titulo}: ${r.erro}`, contaId: this.d.contaId, canal, detalhe: detalheTroca(canal, rec!, antesEstimado, r) })
        }
        return
      }
      this.ultimoMotivo.set(regra.id, 'falhou')
      evento(this.d.emitir, { tipo: 'troca_falhou', texto: `${rec!.titulo}: ${r.erro}`, contaId: this.d.contaId, canal, detalhe: detalheTroca(canal, rec!, antesEstimado, r) })
      if (r.protocolo) {
        this.bloqueado = true
        this.d.emitir({ t: 'precisa_molde', contaId: this.d.contaId, motivo: r.erro })
        return
      }
      const n = (this.falhas.get(regra.id) ?? 0) + 1
      this.falhas.set(regra.id, n)
      if (n >= FALHAS_PARA_DESATIVAR) {
        this.falhas.delete(regra.id)
        this.desativadas.add(regra.id)
        evento(this.d.emitir, { tipo: 'troca_falhou', texto: `${TEXTO_DESATIVADA} (${regra.rewardTitulo})`, contaId: this.d.contaId, canal })
        this.d.emitir({ t: 'regra:desativar', contaId: this.d.contaId, regraId: regra.id })
      }
      return // falha comum: tenta de novo no próximo gatilho
    }
  }

  /** Executa a troca e marca o próximo horário permitido (3–10 s). Exceção vira falha comum. */
  private async executar(canal: string, rec: Recompensa): Promise<ResultadoTroca> {
    let r: ResultadoTroca
    try { r = await (this.d.trocador as Trocador).trocar(canal, rec) } catch (e) { r = { ok: false, erro: msg(e), protocolo: false } }
    this.proximaTrocaEm = this.d.relogio.agora() + aleatorio(INTERVALO_MIN_MS, INTERVALO_MAX_MS, this.rnd)
    return r
  }

  /** Saldo do canal, descontando trocas ok que a plataforma ainda não refletiu. Desconhecido = 0. */
  private saldo(canal: string): number {
    const real = this.d.saldo(canal)
    const p = this.pendente.get(canal)
    if (p && real === p.antes) return p.estimado
    this.pendente.delete(canal)
    return real ?? 0
  }

  /** Evento 'troca_pulada' só quando o motivo muda para a regra (sem spam). */
  private pulo(regra: RegraTroca, canal: string, motivo: Motivo): void {
    const chave = regra.canal === CANAL_TODOS ? `${regra.id}|${canal}` : regra.id
    if (this.ultimoMotivo.get(chave) === motivo) return
    this.ultimoMotivo.set(chave, motivo)
    evento(this.d.emitir, { tipo: 'troca_pulada', texto: `${regra.rewardTitulo}: ${TEXTO_MOTIVO[motivo]}`, contaId: this.d.contaId, canal })
  }
}

function norm(s: string): string { return s.toLowerCase().trim() }

/** Detalhe da troca que falhou (o que foi pedido e a resposta bruta, sem tokens), para o "Exportar .txt". */
export function detalheTroca(canal: string, rec: Recompensa, saldoAntes: number, r: ResultadoTroca): string {
  const linhas = [
    `Canal: ${canal}`,
    `Recompensa: ${rec.titulo} (id ${rec.id}, custo ${rec.custo})`,
    ...(rec.prompt ? [`Descrição: ${rec.prompt}`] : []),
    `Saldo antes: ${saldoAntes}`
  ]
  if (!r.ok) linhas.push(`Erro: ${r.erro}${r.protocolo ? ' (formato do pedido: use "Ensinar a troca")' : ''}${r.transitorio ? ' (passageiro)' : ''}`)
  linhas.push('Resposta bruta:', r.bruto ?? '(vazia)')
  return linhas.join('\n')
}
function msg(e: unknown): string { return (e as Error)?.message ?? String(e) }
function json(v: unknown): string { return JSON.stringify(v, null, 2) }
