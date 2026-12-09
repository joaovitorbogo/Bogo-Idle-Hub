<script lang="ts">
  // Seção "Atualizações" das Configurações: versão instalada, estado da atualização automática e "Verificar agora".
  import { atualizacao } from '../lib/stores'
  import { atualizacaoAcao } from '../lib/api'
  import { t } from '../lib/i18n'

  let ocupado = $state(false)
  async function acao(a: 'verificar' | 'instalar') {
    ocupado = true
    try { atualizacao.set(await atualizacaoAcao(a)) } catch { /* o estado continua o último recebido */ } finally { ocupado = false }
  }
  const e = $derived($atualizacao)
  const quando = (ms?: number) => (ms ? new Date(ms).toLocaleString() : '')
</script>

<div class="atu">
  <p>{$t('atu.versao', { v: e?.versaoAtual ?? '—' })}</p>
  {#if !e || e.fase === 'desligada'}
    <p class="mudo">{$t('atu.desligada')}</p>
  {:else}
    <p class:ok={e.fase === 'pronta' || e.fase === 'sem_novidade'} class:erro={e.fase === 'erro'}>
      {#if e.fase === 'parada'}{$t('atu.parada')}
      {:else if e.fase === 'verificando'}{$t('atu.verificando')}
      {:else if e.fase === 'sem_novidade'}{$t('atu.sem_novidade', { quando: quando(e.verificadoEm) })}
      {:else if e.fase === 'baixando'}{$t('atu.baixando', { v: e.nova ?? '', p: e.progresso ?? 0 })}
      {:else if e.fase === 'pronta'}{$t('atu.pronta', { v: e.nova ?? '' })}
      {:else}{$t('atu.erro', { erro: e.erro ?? '' })}{/if}
    </p>
    <div class="botoes">
      {#if e.fase === 'pronta'}
        <button class="primario" disabled={ocupado} onclick={() => acao('instalar')}>{$t('atu.instalar')}</button>
      {:else}
        <button disabled={ocupado || e.fase === 'verificando' || e.fase === 'baixando'} onclick={() => acao('verificar')}>{$t('atu.verificar')}</button>
      {/if}
    </div>
    <span class="mudo">{$t('atu.dica')}</span>
  {/if}
</div>

<style>
  .atu { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
  p { margin: 0; }
  .mudo { color: var(--texto2); font-size: 12px; }
  .ok { color: var(--ok); }
  .erro { color: var(--erro); overflow-wrap: anywhere; }
  .botoes { display: flex; gap: 8px; }
</style>
