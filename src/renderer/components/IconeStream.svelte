<script lang="ts">
  let { plataforma, cor, titulo, apagado = false }: { plataforma: 'twitch' | 'kick'; cor: string; titulo: string; apagado?: boolean } = $props()
</script>

<svg class="ico" class:apagado viewBox="0 0 16 16" width="14" height="14" role="img" aria-label={titulo} style:color={cor}>
  <title>{titulo}</title>
  {#if plataforma === 'twitch'}
    <path fill="currentColor" d="M2 1h13v9l-3.5 3.5H8L6 15.5V13.5H2zM4 3v8h3v1.6L8.6 11H11.2L13 9.2V3z" />
    <rect fill="currentColor" x="7" y="5" width="1.4" height="3.4" /><rect fill="currentColor" x="10" y="5" width="1.4" height="3.4" />
  {:else}
    <path fill="currentColor" d="M2 1h4v4.2L9 1h4.6L9.6 6.4 14 15H9.2L6.8 9.8 6 10.8V15H2z" />
  {/if}
</svg>

<style>
  .ico { flex: none; display: block; }
  .apagado { opacity: 0.3; }
</style>
