<script lang="ts">
  // Regras de troca automática de UMA conta de streaming. Cada mudança é gravada na hora na conta
  // (aplicada sobre a conta mais recente da store), independente do botão Salvar do perfil.
  import type { Recompensa, RegraTroca, StreamAccount } from '../../shared/types'
  import { get } from 'svelte/store'
  import { onDestroy } from 'svelte'
  import { dados, plataformas } from '../lib/stores'
  import { buffDoTitulo, buffsDaConta, restanteMs, textoDuracao, TIPOS_BUFF, type TipoBuff } from '../../shared/buffs'
  import { listarRecompensas, salvarConta } from '../lib/api'
  import { t } from '../lib/i18n'
  import { CANAL_TODOS, porCustoCrescente } from '../../shared/recompensas'
  import { JOGO_POKEIDLE } from '../../shared/modulos'
  import Secao from './Secao.svelte'

  let { contaId }: { contaId: string } = $props()

  const conta = $derived($dados?.contas.find((c) => c.id === contaId))
  const regras = $derived(conta?.regras ?? [])
  // Buffs do jogo (PokeIdle) das contas de jogo ligadas que usam esta conta de stream.
  const buffs = $derived(conta && buffsDaConta(($dados?.perfis ?? [])
    .filter((p) => p.ligado && (conta.plataforma === 'twitch' ? p.twitchId : p.kickId) === conta.id)
    .map((p) => $plataformas[p.id]).filter((x) => x !== undefined), conta.plataforma))
  // Conta de stream usada por alguma conta do PokeIdle: mostra os atalhos de troca por tipo de buff.
  const doPokeIdle = $derived(!!conta && ($dados?.perfis ?? []).some((p) => p.gameId === JOGO_POKEIDLE
    && (conta.plataforma === 'twitch' ? p.twitchId : p.kickId) === conta.id))
  /** Regra só por tipo: não tem recompensa escolhida, acha a do tipo em cada canal. */
  const soTipo = (r: RegraTroca) => !r.rewardId && !!r.buff
  const temSoTipo = (b: TipoBuff) => regras.some((r) => soTipo(r) && r.buff === b)
  let agora = $state(Date.now())
  const relogio = setInterval(() => { agora = Date.now() }, 30_000)
  onDestroy(() => clearInterval(relogio))
  const textoBuff = (tipo: TipoBuff) => {
    const ms = restanteMs(buffs, tipo, agora, [])
    return ms === undefined ? $t('regras.buff_sem_leitura') : $t('regras.buff_agora', { t: textoDuracao(ms) })
  }
  /** Horas com meia hora de passo (0,5 h); vazio = sem mínimo. */
  const horas = (v: string): number | undefined => {
    const n = Math.round(Number(v.replace(',', '.')) * 2) / 2
    return v.trim() === '' || !Number.isFinite(n) || n <= 0 ? undefined : Math.min(72, n)
  }

  const resumo = $derived(regras.length ? $t('regras.resumo', { n: regras.length, ativas: regras.filter((r) => r.ativa).length }) : $t('regras.resumo_vazio'))
  let erro = $state('')
  let adicionando = $state(false)
  let canal = $state('')
  let todos = $state(false)
  let buscando = $state(false)
  let lista = $state<Recompensa[] | null>(null)

  async function gravar(muda: (r: RegraTroca[]) => RegraTroca[]) {
    const atual = get(dados)?.contas.find((c) => c.id === contaId)
    if (!atual) return
    erro = ''
    const nova: StreamAccount = { ...atual, regras: muda(atual.regras.map((r) => ({ ...r }))) }
    try { await salvarConta(nova) } catch (e) { erro = (e as Error).message }
  }
  const alterar = (id: string, campos: Partial<RegraTroca>) => gravar((rs) => rs.map((r) => (r.id === id ? { ...r, ...campos } : r)))
  const remover = (id: string) => gravar((rs) => rs.filter((r) => r.id !== id))
  /** Campo numérico vazio = sem limite (undefined); negativos viram 0. */
  const numero = (v: string): number | undefined => {
    const n = Math.round(Number(v))
    return v.trim() === '' || !Number.isFinite(n) ? undefined : Math.max(0, n)
  }

  /** Atalho "+ XP / Captura / Shiny": vale para todos os canais e mantém 2 h de buff (a pessoa ajusta). */
  function adicionarPorBuff(buff: TipoBuff) {
    void gravar((rs) => [...rs, { id: crypto.randomUUID(), canal: CANAL_TODOS, rewardId: '', rewardTitulo: $t('regras.auto_nome', { b: $t('buff.' + buff) }),
      modo: 'sempre', ativa: true, buff, manterHoras: 2 }])
  }
  /** Mudou o tipo: a regra só por tipo troca de nome junto (o nome aparece na Atividade). */
  function mudarBuff(r: RegraTroca, valor: string) {
    const buff = (valor || undefined) as TipoBuff | undefined
    void alterar(r.id, soTipo(r) && buff ? { buff, rewardTitulo: $t('regras.auto_nome', { b: $t('buff.' + buff) }) } : { buff })
  }

  async function buscar() {
    const c = canal.trim().toLowerCase()
    if (!c) return
    buscando = true; erro = ''; lista = null
    try { lista = porCustoCrescente(await listarRecompensas(contaId, c)) } catch (e) { erro = (e as Error).message } finally { buscando = false }
  }
  function escolher(r: Recompensa) {
    if (r.pedeTexto) return
    const c = todos ? CANAL_TODOS : canal.trim().toLowerCase()
    // O buff é só sugerido pelo nome: sem "manter no mínimo" ele não muda nada.
    const buff = buffDoTitulo(r.titulo)
    void gravar((rs) => [...rs, { id: crypto.randomUUID(), canal: c, rewardId: r.id, rewardTitulo: r.titulo, modo: 'sempre', ativa: true, ...(buff ? { buff } : {}) }])
    adicionando = false; lista = null
  }
</script>

<Secao titulo={$t('regras.titulo')} chave="regras" {resumo} nivel={2}>
<div class="regras">
  <div class="topo">
    <span class="mudo">{$t('regras.dica_curta')}</span>
    {#if !adicionando}<button type="button" onclick={() => { adicionando = true; canal = canal || conta?.canais[0]?.slug || '' }}>{$t('regras.adicionar')}</button>{/if}
  </div>
  {#if doPokeIdle}
    <div class="atalhos" title={$t('regras.por_buff_dica')}>
      <span class="mudo">{$t('regras.por_buff')}</span>
      {#each TIPOS_BUFF as b (b)}
        <button type="button" disabled={temSoTipo(b)} onclick={() => adicionarPorBuff(b)}>+ {$t('buff.' + b)}</button>
      {/each}
    </div>
  {/if}

  {#each regras as r (r.id)}
    <div class="regra" class:off={!r.ativa}>
      <div class="linha">
        <label class="check"><input type="checkbox" checked={r.ativa} onchange={(e) => alterar(r.id, { ativa: e.currentTarget.checked })} /> {$t('regras.ativa')}</label>
        <strong class="nome" title={r.rewardId}>{r.rewardTitulo}</strong>
        <span class="mudo">{r.canal === CANAL_TODOS ? $t('regras.todos_canais') : r.canal}{r.buff ? ` · ${$t(soTipo(r) ? 'regras.acha_tipo' : 'regras.so_tipo', { b: $t('buff.' + r.buff) })}` : ''}</span>
        <button type="button" class="x" onclick={() => remover(r.id)} title={$t('regras.remover')} aria-label={$t('regras.remover')}>×</button>
      </div>
      <div class="linha">
        <label class="check" title={$t('regras.todos_dica')}><input type="checkbox" checked={r.canal === CANAL_TODOS}
          onchange={(e) => alterar(r.id, { canal: e.currentTarget.checked ? CANAL_TODOS : (conta?.canais[0]?.slug ?? r.canal) })} /> {$t('regras.todos_canais')}</label>
        <label>{$t('regras.modo')}
          <select value={r.modo} onchange={(e) => alterar(r.id, { modo: e.currentTarget.value as RegraTroca['modo'] })}>
            <option value="sempre">{$t('regras.sempre')}</option>
            <option value="manter_reserva">{$t('regras.manter_reserva')}</option>
          </select>
        </label>
        {#if r.modo === 'manter_reserva'}
          <label>{$t('regras.reserva')}
            <input type="number" min="0" step="100" value={r.reserva ?? ''} onchange={(e) => alterar(r.id, { reserva: numero(e.currentTarget.value) })} />
          </label>
        {/if}
        <label>{$t('regras.max_dia')}
          <input type="number" min="0" placeholder={$t('regras.sem_limite')} value={r.maxPorDia ?? ''} onchange={(e) => alterar(r.id, { maxPorDia: numero(e.currentTarget.value) })} />
        </label>
      </div>
      <div class="linha" title={$t('regras.buff_dica')}>
        <label>{$t('regras.buff')}
          <select value={r.buff ?? ''} onchange={(e) => mudarBuff(r, e.currentTarget.value)}>
            {#if !soTipo(r)}<option value="">{$t('regras.buff_nenhum')}</option>{/if}
            {#each TIPOS_BUFF as b (b)}<option value={b}>{$t('buff.' + b)}</option>{/each}
          </select>
        </label>
        {#if r.buff}
          <label>{$t('regras.manter_horas')}
            <input type="number" min="0" max="72" step="0.5" placeholder={$t('regras.sem_minimo')} value={r.manterHoras ?? ''}
              onchange={(e) => alterar(r.id, { manterHoras: horas(e.currentTarget.value) })} />
          </label>
          {#if r.buff === 'xp'}
            <label class="check" title={$t('regras.so_evento_dica')}><input type="checkbox" checked={!!r.soEvento} onchange={(e) => alterar(r.id, { soEvento: e.currentTarget.checked || undefined })} /> {$t('regras.so_evento')}</label>
          {/if}
          <span class="mudo buff-agora">{textoBuff(r.buff)}</span>
        {/if}
      </div>
    </div>
  {:else}
    {#if !adicionando}<span class="mudo">{$t('regras.vazio')}</span>{/if}
  {/each}

  {#if adicionando}
    <div class="regra">
      <div class="linha">
        <label>{$t('regras.canal')}
          <input list="canais-{contaId}" bind:value={canal} maxlength="40" onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void buscar() } }} />
        </label>
        <datalist id="canais-{contaId}">{#each conta?.canais ?? [] as c (c.slug)}<option value={c.slug}></option>{/each}</datalist>
        <label class="check" title={$t('regras.todos_dica')}><input type="checkbox" bind:checked={todos} /> {$t('regras.todos_canais')}</label>
        <button type="button" disabled={buscando || !canal.trim()} onclick={buscar}>{buscando ? $t('regras.buscando') : $t('regras.buscar')}</button>
        <button type="button" onclick={() => { adicionando = false; lista = null }}>{$t('regras.cancelar')}</button>
      </div>
      {#if lista}
        {#if lista.length === 0}<span class="mudo">{$t('regras.nenhuma_rec')}</span>{/if}
        <ul>
          {#each lista as r (r.id)}
            <li>
              <button type="button" class="rec" disabled={r.pedeTexto} onclick={() => escolher(r)} title={r.pedeTexto ? $t('regras.pede_texto') : ''}>
                <span>{r.titulo}</span>
                <span class="mudo">{r.custo.toLocaleString()} {$t('regras.pts')}{r.pedeTexto ? ` · ${$t('regras.pede_texto')}` : ''}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}
  {#if erro}<span class="erro">{erro}</span>{/if}
</div>
</Secao>

<style>
  .regras { display: flex; flex-direction: column; gap: 6px; }
  .topo { display: flex; justify-content: space-between; align-items: center; }
  .atalhos { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .regra { border: 1px solid var(--borda); border-radius: 6px; padding: 6px 8px; display: flex; flex-direction: column; gap: 6px; }
  .regra.off { opacity: 0.6; }
  .linha { display: flex; gap: 8px; align-items: flex-end; flex-wrap: wrap; }
  label { display: flex; flex-direction: column; gap: 2px; font-size: 11px; color: var(--texto2); flex: 1; min-width: 110px; }
  label.check { flex-direction: row; align-items: center; gap: 4px; flex: none; min-width: 0; color: var(--texto); font-size: 12px; }
  .nome { flex: 1; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; align-self: center; }
  .x { padding: 0 8px; }
  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; max-height: 220px; overflow: auto; }
  .rec { width: 100%; display: flex; justify-content: space-between; gap: 8px; text-align: left; }
  .rec:disabled { opacity: 0.45; cursor: not-allowed; }
  .mudo { color: var(--texto2); font-size: 12px; }
  .erro { color: var(--erro); font-size: 12px; }
  .buff-agora { flex: 1.4; align-self: center; font-size: 11.5px; }
</style>
