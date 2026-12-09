<script lang="ts">
  // Seção recolhível do editor: cabeçalho clicável com um resumo do conteúdo. Aberta/fechada fica lembrada
  // neste computador por `chave` (localStorage), para cada seção voltar como a pessoa deixou.
  import { untrack, type Snippet } from 'svelte'

  let { titulo, chave, resumo = '', aberta = true, nivel = 1, children }: {
    titulo: string; chave: string; resumo?: string; aberta?: boolean; nivel?: 1 | 2; children: Snippet
  } = $props()

  // Chave e estado inicial valem na montagem (de propósito: abrir/fechar depois é da pessoa).
  const K = untrack(() => `hub.secao.${chave}`)
  function lida(): boolean | undefined {
    try { const v = localStorage.getItem(K); return v === null ? undefined : v === '1' } catch { return undefined }
  }
  let aberto = $state(lida() ?? untrack(() => aberta))
  function alternar() {
    aberto = !aberto
    try { localStorage.setItem(K, aberto ? '1' : '0') } catch { /* sem storage: só nesta abertura */ }
  }
</script>

<section class="secao n{nivel}" class:aberto>
  <button type="button" class="cab" onclick={alternar} aria-expanded={aberto}>
    <span class="seta" aria-hidden="true">▸</span>
    <span class="tit">{titulo}</span>
    {#if resumo}<span class="res">{resumo}</span>{/if}
  </button>
  {#if aberto}<div class="conteudo">{@render children()}</div>{/if}
</section>

<style>
  .secao { display: flex; flex-direction: column; min-width: 0; }
  .secao.n1 { border: 1px solid var(--borda); border-radius: 8px; background: color-mix(in srgb, var(--painel) 70%, var(--fundo)); }
  .secao.n2 { border-top: 1px dashed var(--borda); padding-top: 4px; }
  .cab { display: flex; align-items: center; gap: 8px; width: 100%; text-align: left; background: none !important; border: none !important; border-radius: 8px !important; color: var(--texto) !important; cursor: pointer; }
  .n1 > .cab { padding: 9px 12px !important; font-size: 13px; font-weight: 600; }
  .n2 > .cab { padding: 4px 0 !important; font-size: 12px; color: var(--texto2) !important; }
  .cab:hover .tit { color: var(--acento); }
  .seta { display: inline-block; width: 10px; font-size: 10px; color: var(--texto2); transition: transform 0.12s; }
  .aberto > .cab .seta { transform: rotate(90deg); }
  .tit { flex: none; }
  .res { flex: 1; min-width: 0; text-align: right; font-size: 11px; font-weight: 400; color: var(--texto2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .n1 > .conteudo { padding: 2px 12px 12px; display: flex; flex-direction: column; gap: 8px; }
  .n2 > .conteudo { padding: 2px 0 4px; display: flex; flex-direction: column; gap: 6px; }
</style>
