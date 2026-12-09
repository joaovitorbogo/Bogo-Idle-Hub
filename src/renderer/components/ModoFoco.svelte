<script lang="ts">
  import type { Ret } from '../../shared/ipc'
  import { focoId, perfisVisiveis } from '../lib/stores'
  import { t } from '../lib/i18n'
  import { medirArea } from '../lib/visual'
  import BarraConta from './BarraConta.svelte'

  let { onarea }: { onarea: (r: Ret) => void } = $props()
  const perfil = $derived($perfisVisiveis.find((p) => p.id === $focoId) ?? $perfisVisiveis[0])
</script>

<div class="foco">
  {#if perfil}<BarraConta {perfil} />{/if}
  <div class="area" use:medirArea={onarea}>
    {#if !perfil}<p>{$t('foco.vazio')}</p>{/if}
  </div>
</div>

<style>
  .foco { display: flex; flex-direction: column; height: 100%; }
  .area { flex: 1; min-height: 0; display: flex; }
  p { margin: auto; color: var(--texto2); }
</style>
