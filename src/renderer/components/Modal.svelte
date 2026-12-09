<script lang="ts">
  import type { Snippet } from 'svelte'
  // fecharNoFundo=false: formulários longos (editor de conta) só fecham pelo ×, Esc ou pelos botões; um clique
  // perdido no fundo escuro (ex.: voltando do navegador no meio do login da Twitch) não joga a edição fora.
  // embutido: o mesmo conteúdo como página do painel (Atividade, Configurações), sem fundo escuro nem ×.
  let { titulo, onfechar, largura = 560, fecharNoFundo = true, embutido = false, children }: { titulo: string; onfechar: () => void; largura?: number; fecharNoFundo?: boolean; embutido?: boolean; children: Snippet } = $props()
</script>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape' && !embutido) onfechar() }} />

{#if embutido}
<section class="pagina">
  <div class="largura" style:max-width="{Math.max(largura, 720)}px">
    <h1>{titulo}</h1>
    {@render children()}
  </div>
</section>
{:else}
<div class="fundo" role="presentation" onmousedown={(e) => { if (fecharNoFundo && e.target === e.currentTarget) onfechar() }}>
  <div class="caixa" role="dialog" aria-modal="true" aria-label={titulo} style:width="{largura}px">
    <header>
      <h2>{titulo}</h2>
      <button class="icone" onclick={onfechar} aria-label="×">×</button>
    </header>
    <div class="corpo">{@render children()}</div>
  </div>
</div>
{/if}

<style>
  .fundo { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.6); display: flex; align-items: center; justify-content: center; z-index: 10; }
  .caixa { max-width: calc(100vw - 32px); max-height: calc(100vh - 48px); display: flex; flex-direction: column; background: var(--painel); border: 1px solid var(--borda); border-radius: 10px; box-shadow: 0 12px 40px rgba(0, 0, 0, 0.6); }
  header { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; border-bottom: 1px solid var(--borda); }
  h2 { margin: 0; font-size: 15px; font-weight: 600; }
  .icone { font-size: 20px; line-height: 1; padding: 0 8px; background: none; border: none; color: var(--texto2); }
  .corpo { padding: 16px; overflow: auto; }
  .pagina { height: 100%; overflow-y: auto; padding: 28px 32px; box-sizing: border-box; }
  .largura { margin: 0 auto; }
  h1 { margin: 0 0 18px; font-size: 22px; font-weight: 650; }
</style>
