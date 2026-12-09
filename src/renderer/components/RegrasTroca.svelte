<script lang="ts">
  // Regras de troca automática de UMA conta de streaming. Cada mudança é gravada na hora na conta
  // (aplicada sobre a conta mais recente da store), independente do botão Salvar do perfil.
  import type { Recompensa, RegraTroca, StreamAccount } from '../../shared/types'
  import { get } from 'svelte/store'
  import { dados } from '../lib/stores'
  import { listarRecompensas, salvarConta } from '../lib/api'
  import { t } from '../lib/i18n'
  import { porCustoCrescente } from '../../shared/recompensas'
  import Secao from './Secao.svelte'

  let { contaId }: { contaId: string } = $props()

  const conta = $derived($dados?.contas.find((c) => c.id === contaId))
  const regras = $derived(conta?.regras ?? [])

  const resumo = $derived(regras.length ? $t('regras.resumo', { n: regras.length, ativas: regras.filter((r) => r.ativa).length }) : $t('regras.resumo_vazio'))
  let erro = $state('')
  let adicionando = $state(false)
  let canal = $state('')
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

  async function buscar() {
    const c = canal.trim().toLowerCase()
    if (!c) return
    buscando = true; erro = ''; lista = null
    try { lista = porCustoCrescente(await listarRecompensas(contaId, c)) } catch (e) { erro = (e as Error).message } finally { buscando = false }
  }
  function escolher(r: Recompensa) {
    if (r.pedeTexto) return
    const c = canal.trim().toLowerCase()
    void gravar((rs) => [...rs, { id: crypto.randomUUID(), canal: c, rewardId: r.id, rewardTitulo: r.titulo, modo: 'sempre', ativa: true }])
    adicionando = false; lista = null
  }
</script>

<Secao titulo={$t('regras.titulo')} chave="regras" {resumo} nivel={2}>
<div class="regras">
  <div class="topo">
    <span class="mudo">{$t('regras.dica_curta')}</span>
    {#if !adicionando}<button type="button" onclick={() => { adicionando = true; canal = canal || conta?.canais[0]?.slug || '' }}>{$t('regras.adicionar')}</button>{/if}
  </div>

  {#each regras as r (r.id)}
    <div class="regra" class:off={!r.ativa}>
      <div class="linha">
        <label class="check"><input type="checkbox" checked={r.ativa} onchange={(e) => alterar(r.id, { ativa: e.currentTarget.checked })} /> {$t('regras.ativa')}</label>
        <strong class="nome" title={r.rewardId}>{r.rewardTitulo}</strong>
        <span class="mudo">{r.canal}</span>
        <button type="button" class="x" onclick={() => remover(r.id)} title={$t('regras.remover')} aria-label={$t('regras.remover')}>×</button>
      </div>
      <div class="linha">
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
</style>
