<script lang="ts">
  // Zerar a sessão de hunt: sem `perfilIds`, o "Zerar todas" (com confirmação na própria tela); com uma conta, o ↺
  // pequeno do cartão. O main clica no reset do próprio jogo (ver shared/zerar-sessao.ts).
  import { onDestroy } from 'svelte'
  import { dados, jogos } from '../lib/stores'
  import { zerarSessao } from '../lib/api'
  import { t } from '../lib/i18n'
  import type { ResultadoZerar } from '../../shared/zerar-sessao'

  let { perfilIds }: { perfilIds?: string[] } = $props()

  const umaConta = $derived(perfilIds?.length === 1)
  // Contas que o "Zerar todas" alcança: ligadas e de jogo com reset no catálogo.
  const alvos = $derived(($dados?.perfis ?? []).filter((p) => p.ligado && $jogos.find((j) => j.id === p.gameId)?.sessao?.reset && (!perfilIds || perfilIds.includes(p.id))))
  let confirmando = $state(false)
  let ocupado = $state(false)
  let aviso = $state('')
  let limpar: ReturnType<typeof setTimeout> | undefined

  onDestroy(() => clearTimeout(limpar))
  function avisar(texto: string) {
    aviso = texto
    clearTimeout(limpar)
    limpar = setTimeout(() => { aviso = '' }, 4000)
  }
  function mostrar(r: Record<string, ResultadoZerar>) {
    const v = Object.values(r)
    const ok = v.filter((x) => x === 'ok').length
    avisar(ok ? (umaConta ? $t('zerar.ok') : $t('zerar.ok_n', { n: ok }))
      : v.includes('espera') ? $t('zerar.espera') : v.includes('sem_botao') ? $t('zerar.sem_botao') : $t('zerar.pulada'))
  }
  async function zerar() {
    confirmando = false
    ocupado = true
    try { mostrar(await zerarSessao(perfilIds)) } catch (e) { avisar((e as Error).message) } finally { ocupado = false }
  }
</script>

{#if alvos.length}
  <span class="zerar" class:uma={umaConta}>
    {#if umaConta}
      <button type="button" class="ic" disabled={ocupado} onclick={(e) => { e.stopPropagation(); void zerar() }} title={$t('zerar.uma')} aria-label={$t('zerar.uma')}>↺</button>
    {:else if confirmando}
      <span class="pergunta">{$t('zerar.confirmar', { n: alvos.length })}</span>
      <button type="button" class="acao" onclick={zerar}>{$t('zerar.sim')}</button>
      <button type="button" class="acao" onclick={() => { confirmando = false }}>{$t('zerar.nao')}</button>
    {:else}
      <button type="button" class="acao" disabled={ocupado} onclick={() => { confirmando = true }}>↺ {$t('zerar.todas')}</button>
    {/if}
    {#if aviso}<span class="aviso" role="status">{aviso}</span>{/if}
  </span>
{/if}

<style>
  .zerar { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--texto2); -webkit-app-region: no-drag; }
  .pergunta { white-space: nowrap; }
  .aviso { white-space: nowrap; color: var(--texto); }
  .ic { background: none !important; border: none !important; color: var(--texto2) !important; padding: 2px 6px !important; font-size: 14px; line-height: 1; border-radius: 6px !important; }
  .ic:hover { color: var(--texto) !important; background: var(--hover) !important; }
  .uma .aviso { position: absolute; right: 8px; top: 30px; background: var(--cartao); border: 1px solid var(--borda); border-radius: 6px; padding: 2px 6px; z-index: 1; }
</style>
