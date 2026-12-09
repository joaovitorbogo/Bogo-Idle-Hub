<script lang="ts">
  // Estatísticas da sessão de hunt de uma conta: chips de shiny/drops e linhas "total · média/h · última h".
  // Usado no relatório flutuante e na tela Início.
  import { METRICAS_SESSAO, metricasVisiveis, type ConfigRelatorio, type ResumoSessao } from '../../shared/sessao-jogo'
  import { idioma, t } from '../lib/i18n'
  import { compacto } from '../lib/visual'

  let { resumo, cfg }: { resumo: ResumoSessao | undefined; cfg: ConfigRelatorio } = $props()

  const grupo = (k: string) => METRICAS_SESSAO.find((m) => m.chave === k)?.grupo
  const visiveis = $derived(resumo ? metricasVisiveis(cfg.metricas, resumo.ritmos) : [])
  const chips = $derived(visiveis.filter((k) => grupo(k) !== 'principal'))
  const linhas = $derived(visiveis.filter((k) => grupo(k) === 'principal'))
  const n = (v: number | null | undefined) => compacto(v, $idioma)
</script>

{#if !resumo}
  <p class="vazio">{$t('rel.sem_sessao')}</p>
{:else}
  {#if chips.length}
    <div class="chips">
      {#each chips as k (k)}
        {@const r = resumo.ritmos[k]}
        <span class="chip" class:shiny={grupo(k) === 'shiny'} class:zero={!r?.total}
          title={r?.mediaH != null ? `${n(r.mediaH)}${$t('rel.por_hora')}` : undefined}>
          <b>{n(r?.total)}</b> {$t('met.' + k)}
        </span>
      {/each}
    </div>
  {/if}
  {#if linhas.length}
    <div class="linhas">
      {#each linhas as k (k)}
        {@const r = resumo.ritmos[k]}
        <span class="rot">{$t('met.' + k)}</span>
        <span class="tot">{n(r?.total)}</span>
        {#if cfg.ritmo !== 'recente'}<span class="h">{r?.mediaH != null ? `+${n(r.mediaH)}${$t('rel.por_hora')}` : '—'}</span>{/if}
        {#if cfg.ritmo !== 'media'}<span class="h rec" title={$t('rel.ultima_h')}>{r?.recenteH != null ? `${n(r.recenteH)}${$t('rel.por_hora')}` : '—'}</span>{/if}
      {/each}
    </div>
  {/if}
{/if}

<style>
  .vazio { margin: 2px 0; color: var(--texto2); font-size: 12px; }
  .chips { display: flex; flex-wrap: wrap; gap: 5px; }
  .chip { display: inline-flex; align-items: baseline; gap: 4px; padding: 3px 8px; border-radius: 7px; background: var(--campo); border: 1px solid var(--borda); font-size: 12px; color: var(--texto2); white-space: nowrap; }
  .chip b { color: var(--texto); font-variant-numeric: tabular-nums; }
  .chip.shiny b { color: #f5c542; }
  .chip.zero { opacity: 0.55; }
  .linhas { display: grid; grid-template-columns: 1fr auto auto auto; gap: 2px 10px; align-items: baseline; font-size: 12px; margin-top: 4px; }
  .rot { color: var(--texto2); }
  .tot { text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; }
  .h { text-align: right; color: var(--ok); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .h.rec { color: var(--info); }
</style>
