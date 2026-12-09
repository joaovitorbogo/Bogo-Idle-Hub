<script lang="ts">
  import { perfisVisiveis } from '../lib/stores'
  import { t } from '../lib/i18n'
  import ResumoDia from './ResumoDia.svelte'
  import CartaoPerfil from './CartaoPerfil.svelte'
</script>

<div class="painel">
  <ResumoDia />
  <div class="cartoes">
    {#each $perfisVisiveis as p (p.id)}
      <CartaoPerfil perfil={p} />
    {:else}
      <p class="vazio">{$t('painel.vazio')}</p>
    {/each}
  </div>
</div>

<style>
  .painel { padding: 16px; overflow-y: auto; height: 100%; box-sizing: border-box; }
  .cartoes { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 12px; align-items: start; }
  .vazio { color: var(--texto2); }
</style>
