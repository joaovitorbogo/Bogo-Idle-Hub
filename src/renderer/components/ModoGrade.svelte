<script lang="ts">
  import type { Ret } from '../../shared/ipc'
  import { perfisVisiveis } from '../lib/stores'
  import { t } from '../lib/i18n'
  import { medirArea } from '../lib/visual'

  let { onarea }: { onarea: (r: Ret) => void } = $props()
</script>

<!-- As views dos jogos ficam por cima deste div (o main posiciona via IPC.areaViews).
     Passar o mouse sobre uma célula não chega ao painel: o destaque (hoverId) vem do clique na barra lateral. -->
<div class="area" use:medirArea={onarea}>
  {#if !$perfisVisiveis.length}<p>{$t('painel.vazio')}</p>{:else}<p class="dica">{$t('grade.dica')}</p>{/if}
</div>

<style>
  .area { width: 100%; height: 100%; display: flex; align-items: flex-end; justify-content: center; }
  p { margin: auto; color: var(--texto2); }
  .dica { margin: 0 0 6px; font-size: 11px; opacity: 0.5; }
</style>
