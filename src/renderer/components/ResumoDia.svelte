<script lang="ts">
  import { dados, estados, ligadoDesde, resumo, perf } from '../lib/stores'
  import { t } from '../lib/i18n'
  import { horas, numero } from '../lib/visual'

  let agora = $state(Date.now())
  $effect(() => { const i = setInterval(() => { agora = Date.now() }, 30_000); return () => clearInterval(i) })

  const ligadas = $derived(Object.values($estados).filter((e) => e !== 'desligada').length)
  const total = $derived($dados?.perfis.length ?? 0)
  // Aproximação no painel: soma de (agora − ligadoDesde) dos perfis ligados agora (o main só guarda o instante em que
  // cada um foi ligado, não o histórico do dia). Perfis desligados e religados no mesmo dia contam só desde a última vez.
  const tempo = $derived(Object.values($ligadoDesde).reduce((s, desde) => s + (agora - desde), 0))
  const itens = $derived([
    { rot: 'resumo.ligadas', val: `${ligadas}/${total}` },
    { rot: 'resumo.horas', val: `${horas(tempo)} h` },
    { rot: 'resumo.quedas', val: numero($resumo?.quedas ?? 0), alerta: ($resumo?.quedas ?? 0) > 0 },
    { rot: 'resumo.memoria', val: $perf ? `${($perf.total.ramMB / 1024).toFixed(1)} GB` : '—' },
    { rot: 'resumo.pontos', val: numero($resumo?.pontos ?? 0) },
    { rot: 'resumo.trocas', val: `${$resumo?.trocasOk ?? 0}${$resumo?.trocasFalhas ? ` (−${$resumo.trocasFalhas})` : ''}` }
  ])
</script>

<section aria-label={$t('resumo.titulo')}>
  {#each itens as i (i.rot)}
    <div class="item">
      <span class="rot">{$t(i.rot)}</span>
      <span class="val" class:alerta={i.alerta}>{i.val}</span>
    </div>
  {/each}
</section>

<style>
  section { display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px; margin-bottom: 14px; }
  .item { background: var(--painel); border: 1px solid var(--borda); border-radius: 8px; padding: 10px 12px; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .rot { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--texto2); }
  .val { font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .val.alerta { color: var(--aviso); }
</style>
