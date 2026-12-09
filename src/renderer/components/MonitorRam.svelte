<script lang="ts">
  // RAM/CPU do topo; clicar abre o detalhe por parte do Hub e por conta.
  import { dados, perf } from '../lib/stores'
  import { t } from '../lib/i18n'
  import Modal from './Modal.svelte'
  import type { PartesMemoria } from '../../shared/ipc'

  let { aberto = $bindable(false) }: { aberto?: boolean } = $props()
  const PARTES: (keyof PartesMemoria)[] = ['jogos', 'gpu', 'principal', 'painel', 'servicos', 'outros']
  const gb = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${Math.round(mb)} MB`)
  const maior = $derived(Math.max(1, ...PARTES.map((k) => $perf?.partes?.[k] ?? 0)))
  const contas = $derived(($dados?.perfis ?? []).map((p) => ({ p, uso: $perf?.porPerfil[p.id] })).filter((x) => x.uso))
</script>

<button class="uso" onclick={() => { aberto = true }} title={$t('ram.abrir')}>
  {$t('topo.ram')} {$perf ? gb($perf.total.ramMB) : '—'} · {$t('topo.cpu')} {$perf ? $perf.total.cpu.toFixed(0) + '%' : '—'}
</button>

{#if aberto}
  <Modal titulo={$t('ram.titulo')} onfechar={() => { aberto = false }} largura={460}>
    {#if !$perf}<p class="mudo">{$t('ram.medindo')}</p>
    {:else}
      <p class="total">{$t('ram.total', { ram: gb($perf.total.ramMB), cpu: $perf.total.cpu.toFixed(1) })}</p>
      {#if $perf.partes}
        <h3>{$t('ram.por_parte')}</h3>
        {#each PARTES as k (k)}
          {@const v = $perf.partes[k]}
          <div class="linha" title={$t('ram.dica_' + k)}>
            <span class="nome">{$t('ram.' + k)}</span>
            <span class="barra"><i style:width="{(v / maior) * 100}%"></i></span>
            <span class="valor">{gb(v)}</span>
          </div>
        {/each}
      {/if}
      {#if contas.length}
        <h3>{$t('ram.por_conta')}</h3>
        {#each contas as { p, uso } (p.id)}
          <div class="linha"><span class="nome"><i class="cor" style:background={p.cor}></i>{p.apelido}</span>
            <span class="valor">{gb(uso!.ramMB)} · {uso!.cpu.toFixed(1)}%</span></div>
        {/each}
      {/if}
      <p class="mudo">{$t('ram.rodape')}</p>
    {/if}
  </Modal>
{/if}

<style>
  .uso { background: none !important; border: none !important; color: var(--texto2) !important; font-variant-numeric: tabular-nums; margin-right: 6px; padding: 4px 6px !important; }
  .uso:hover { color: var(--texto) !important; }
  .total { margin: 0 0 8px; font-size: 14px; }
  h3 { margin: 12px 0 6px; font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase; color: var(--texto2); }
  .linha { display: flex; align-items: center; gap: 8px; padding: 3px 0; }
  .nome { width: 150px; flex: none; display: flex; align-items: center; gap: 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .barra { flex: 1; height: 6px; background: var(--campo); border-radius: 3px; overflow: hidden; }
  .barra i { display: block; height: 100%; background: var(--acento); }
  .valor { margin-left: auto; font-variant-numeric: tabular-nums; color: var(--texto2); white-space: nowrap; }
  .cor { width: 8px; height: 8px; border-radius: 50%; display: inline-block; flex: none; }
  .mudo { color: var(--texto2); font-size: 12px; margin: 10px 0 0; }
</style>
