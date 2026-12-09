<script lang="ts">
  // Barra de status: CPU, RAM (abre o detalhe), a conta em foco, serviços/farm, contas abertas; relatório e versão.
  import { atualizacao, dados, destaqueId, focoId, modo, pagina, perf } from '../lib/stores'
  import { atualizacaoAcao } from '../lib/api'
  import { t } from '../lib/i18n'
  import MonitorRam from './MonitorRam.svelte'
  import Icone from './Icone.svelte'

  let { relatorioAberto, onrelatorio, monitorAberto = $bindable(false) }: { relatorioAberto: boolean; onrelatorio: () => void; monitorAberto?: boolean } = $props()

  const ram = (mb?: number) => (mb === undefined ? '—' : mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`)
  const ligadas = $derived(($dados?.perfis ?? []).filter((p) => p.ligado).length)
  const contaAtual = $derived($pagina !== 'jogo' ? undefined : $modo === 'foco' ? $focoId : $destaqueId)
  const usoConta = $derived(contaAtual ? $perf?.porPerfil[contaAtual] : undefined)
</script>

<footer>
  <span>{$t('topo.cpu')} <b>{$perf ? $perf.total.cpu.toFixed(1) + '%' : '—'}</b></span>
  <span class="sep">·</span>
  <MonitorRam bind:aberto={monitorAberto} />
  {#if usoConta}<span class="sep">·</span><span>{$t('rodape.esta_conta')} <b>{ram(usoConta.ramMB)}</b></span>{/if}
  {#if $perf?.partes}<span class="sep">·</span><span title={$t('ram.dica_servicos')}>{$t('ram.servicos')} <b>{ram($perf.partes.servicos)}</b></span>{/if}
  <span class="sep">·</span>
  <span>{$t('rel.contas_abertas', { n: ligadas })}</span>
  <span class="esp"></span>
  {#if $atualizacao?.fase === 'pronta'}
    <button class="atualizar" title={$t('atu.botao_dica')} onclick={() => void atualizacaoAcao('instalar').catch((e) => console.error(e))}>⬆ {$t('atu.botao', { v: $atualizacao.nova ?? '' })}</button>
  {/if}
  <button class="link" class:ligado={relatorioAberto} onclick={onrelatorio} title={$t('rel.botao_dica')}><Icone nome="relatorio" tamanho={13} /> {$t('rodape.relatorio')}</button>
  {#if $atualizacao?.versaoAtual}<span class="versao">Bogo Idle Hub {$atualizacao.versaoAtual}</span>{/if}
</footer>

<style>
  footer { height: 28px; flex: none; display: flex; align-items: center; gap: 6px; padding: 0 12px; border-top: 1px solid var(--borda); background: var(--painel); color: var(--texto2); font-size: 11.5px; white-space: nowrap; overflow: hidden; font-variant-numeric: tabular-nums; }
  b { color: var(--texto); font-weight: 500; }
  .sep { opacity: 0.5; }
  .esp { flex: 1; }
  footer :global(.uso) { font-size: 11.5px; padding: 0 !important; margin: 0 !important; }
  .link { display: inline-flex; align-items: center; gap: 5px; background: none !important; border: none !important; color: var(--texto2) !important; padding: 2px 6px !important; font-size: 11.5px; }
  .link:hover, .link.ligado { color: var(--texto) !important; }
  .link.ligado { color: var(--acento) !important; }
  .atualizar { background: none !important; border: 1px solid var(--ok) !important; color: var(--ok) !important; padding: 1px 8px !important; font-size: 11.5px; border-radius: 6px !important; }
  .versao { opacity: 0.8; }
</style>
