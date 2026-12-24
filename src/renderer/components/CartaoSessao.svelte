<script lang="ts">
  // Estatísticas da sessão de hunt de uma conta: chips de shiny/drops e linhas "total · média/h · última h".
  // Usado no relatório flutuante e na tela Início.
  import { METRICAS_SESSAO, metricasVisiveis, type ConfigRelatorio, type FormatoSessao, type ResumoSessao } from '../../shared/sessao-jogo'
  import { idioma, t } from '../lib/i18n'
  import { compacto, dolar, horaLocal } from '../lib/visual'

  let { resumo, cfg }: { resumo: ResumoSessao | undefined; cfg: ConfigRelatorio } = $props()

  const grupo = (k: string) => METRICAS_SESSAO.find((m) => m.chave === k)?.grupo
  const op = $derived(resumo?.formato === 'onepiece')
  const visiveis = $derived(resumo ? metricasVisiveis(cfg.metricas, resumo.ritmos, resumo.formato) : [])
  const chips = $derived(visiveis.filter((k) => grupo(k) === 'shiny' || grupo(k) === 'drop'))
  const estrelas = $derived(visiveis.filter((k) => grupo(k) === 'estrela'))
  const linhas = $derived(visiveis.filter((k) => grupo(k) === 'principal'))
  const n = (v: number | null | undefined) => compacto(v, $idioma)
  // As mesmas métricas têm outro nome em cada jogo (berries, sombras seladas, cromas, XP dos heróis, Legendary).
  const ROTULOS: Partial<Record<FormatoSessao, { prefixo: string; chaves: string[] }>> = {
    onepiece: { prefixo: 'met.op.', chaves: ['xpTreinador', 'xpPokemon', 'gold', 'capturas', 'shiniesVistos', 'shinies'] },
    rubinidle: { prefixo: 'met.ri.', chaves: ['xpTreinador', 'gold', 'shinies'] }
  }
  const rotulos = $derived(resumo?.formato ? ROTULOS[resumo.formato] : undefined)
  const rotulo = (k: string) => $t((rotulos?.chaves.includes(k) ? rotulos.prefixo : 'met.') + k)
  /** Fora do PokeIdle, o achado raro (croma selado, item Legendary) ganha destaque no cartão. */
  const pegou = (k: string) => k === 'shinies' && !!rotulos && !!resumo?.ritmos[k]?.total
  // Valor dos drops (PokeIdle): gemas/h pelo menor anúncio em gemas do Mercado e US$/h pela cotação de saque.
  const valor = $derived(!op && cfg.metricas.includes('drops') ? resumo?.valor : undefined)
  const dicaValor = $derived.by(() => {
    const v = valor
    if (!v) return ''
    const l = [$t('val.sessao', { g: n(v.gemasTotal), v: dolar(v.usdTotal, $idioma) })]
    for (const i of v.porItem) {
      l.push(i.preco !== null ? $t('val.item', { nome: rotulo(i.chave), n: n(i.total), p: n(i.preco) }) : $t('val.sem_preco', { nome: rotulo(i.chave), n: n(i.total) }))
    }
    if (v.precosEm) l.push($t('val.precos_em', { h: horaLocal(v.precosEm) }))
    l.push(v.usdPorGema !== null ? $t('val.cotacao', { v: dolar(v.usdPorGema * 1000, $idioma) }) : $t('val.sem_cotacao'))
    return l.join('\n')
  })
</script>

{#if !resumo}
  <p class="vazio">{$t('rel.sem_sessao')}</p>
{:else}
  {#if resumo.nivel !== undefined}
    <div class="nivel">
      <b>{$t('rel.nivel', { n: resumo.nivel })}</b>
      <span class="subiu" class:zero={!resumo.niveisSessao} title={$t('rel.niveis_dica')}>{$t('rel.niveis_sessao', { n: resumo.niveisSessao ?? 0 })}</span>
    </div>
  {/if}
  {#if chips.length}
    <div class="chips">
      {#each chips as k (k)}
        {@const r = resumo.ritmos[k]}
        <span class="chip" class:shiny={grupo(k) === 'shiny'} class:zero={!r?.total} class:pegou={pegou(k)}
          title={r?.mediaH != null ? `${n(r.mediaH)}${$t('rel.por_hora')}` : undefined}>
          {#if pegou(k)}✨ {/if}<b>{n(r?.total)}</b> {rotulo(k)}
        </span>
      {/each}
    </div>
  {/if}
  {#if valor}
    <div class="valor" title={dicaValor}>
      💎 {$t('val.drops')} <b>≈ {valor.gemasH !== null ? `${n(valor.gemasH)} ${$t('val.gemas')}${$t('rel.por_hora')}` : '—'}</b>
      {#if valor.usdH !== null}<span class="usd">≈ {dolar(valor.usdH, $idioma)}{$t('rel.por_hora')}</span>{/if}
      {#if valor.semPreco.length}<span class="sem">· {$t('val.n_sem_preco', { n: valor.semPreco.length })}</span>{/if}
    </div>
  {/if}
  {#if estrelas.length}
    <div class="chips estrelas" title={$t('met.op.estrelas_dica')}>
      <span class="rot">{$t('met.op.estrelas')}</span>
      {#each estrelas as k, i (k)}
        {@const r = resumo.ritmos[k]}
        <span class="chip" class:zero={!r?.total}>{$t('met.op.estrela', { n: i + 1 })} <b>{n(r?.total)}</b></span>
      {/each}
    </div>
  {/if}
  {#if linhas.length}
    <div class="linhas">
      {#each linhas as k (k)}
        {@const r = resumo.ritmos[k]}
        <span class="rot">{rotulo(k)}</span>
        <span class="tot">{n(r?.total)}</span>
        {#if cfg.ritmo !== 'recente'}<span class="h">{r?.mediaH != null ? `+${n(r.mediaH)}${$t('rel.por_hora')}` : '—'}</span>{/if}
        {#if cfg.ritmo !== 'media'}<span class="h rec" title={$t('rel.ultima_h')}>{r?.recenteH != null ? `${n(r.recenteH)}${$t('rel.por_hora')}` : '—'}</span>{/if}
      {/each}
    </div>
  {/if}
{/if}

<style>
  .vazio { margin: 2px 0; color: var(--texto2); font-size: 12px; }
  .nivel { display: flex; align-items: baseline; gap: 8px; font-size: 12.5px; margin-bottom: 5px; }
  .nivel b { font-variant-numeric: tabular-nums; }
  .subiu { color: var(--ok); font-variant-numeric: tabular-nums; }
  .subiu.zero { color: var(--texto2); }
  .chips { display: flex; flex-wrap: wrap; gap: 5px; }
  .chip { display: inline-flex; align-items: baseline; gap: 4px; padding: 3px 8px; border-radius: 7px; background: var(--campo); border: 1px solid var(--borda); font-size: 12px; color: var(--texto2); white-space: nowrap; }
  .chip b { color: var(--texto); font-variant-numeric: tabular-nums; }
  .chip.shiny b { color: #f5c542; }
  .chip.zero { opacity: 0.55; }
  .chip.pegou { border-color: #f5c542; background: color-mix(in srgb, #f5c542 14%, var(--campo)); }
  .valor { margin-top: 4px; font-size: 12px; color: var(--texto2); font-variant-numeric: tabular-nums; cursor: help; }
  .valor b { color: #e879f9; font-weight: 600; }
  .valor .usd { color: var(--ok); margin-left: 4px; }
  .valor .sem { margin-left: 4px; color: var(--aviso); }
  .estrelas { margin-top: 4px; align-items: center; }
  .estrelas .rot { font-size: 12px; margin-right: 2px; }
  .linhas { display: grid; grid-template-columns: 1fr auto auto auto; gap: 2px 10px; align-items: baseline; font-size: 12px; margin-top: 4px; }
  .rot { color: var(--texto2); }
  .tot { text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; }
  .h { text-align: right; color: var(--ok); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .h.rec { color: var(--info); }
</style>
