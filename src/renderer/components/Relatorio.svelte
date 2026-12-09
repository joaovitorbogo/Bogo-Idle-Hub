<script lang="ts">
  // Relatório flutuante (janela própria, sempre por cima): resumo de cada conta e do dia. Clicar numa conta
  // abre o Hub nela. Mini: só a faixa dos totais.
  import { dados, estados, estadosStream, perf, resumo } from '../lib/stores'
  import { relatorioAcao } from '../lib/api'
  import { t } from '../lib/i18n'
  import { corEstadoConta, corEstadoStream, numero } from '../lib/visual'
  import IconeStream from './IconeStream.svelte'

  let mini = $state(false)
  void relatorioAcao({ acao: 'estado' }).then((e) => { mini = e.mini }).catch(() => {})
  const alternarMini = () => void relatorioAcao({ acao: 'mini' }).then((e) => { mini = e.mini }).catch(() => {})
  const fechar = () => void relatorioAcao({ acao: 'fechar' }).catch(() => {})
  const focar = (perfilId: string) => void relatorioAcao({ acao: 'focar', perfilId }).catch(() => {})

  const ram = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`)
  const ligadas = $derived(Object.values($estados).filter((e) => e !== 'desligada').length)
  const linhas = $derived(($dados?.perfis ?? []).filter((p) => p.ligado).map((p) => {
    const stream = (['twitch', 'kick'] as const).map((plat) => {
      const cid = plat === 'twitch' ? p.twitchId : p.kickId
      const st = cid ? $estadosStream[cid] : undefined
      return {
        plat, cid, estado: cid ? st?.estado ?? 'parado' : undefined,
        pontos: cid ? $resumo?.porConta[cid]?.pontos ?? 0 : 0,
        assistindo: st?.canais.filter((c) => c.assistindo).map((c) => c.slug) ?? []
      }
    })
    return { p, estado: $estados[p.id] ?? 'desligada', uso: $perf?.porPerfil[p.id], stream, quedas: $resumo?.porPerfil[p.id]?.quedas ?? 0 }
  }))
</script>

<div class="rel" class:mini>
  <header>
    <strong>{$t('rel.titulo')}</strong>
    <span class="totais">{ligadas} {$t('rel.contas')} · {numero($resumo?.pontos ?? 0)} {$t('rel.pts')} · {$perf ? ram($perf.total.ramMB) : '—'}</span>
    <button class="ic" onclick={alternarMini} title={mini ? $t('rel.expandir') : $t('rel.mini')} aria-label={mini ? $t('rel.expandir') : $t('rel.mini')}>{mini ? '▴' : '▾'}</button>
    <button class="ic" onclick={fechar} title={$t('rel.fechar')} aria-label={$t('rel.fechar')}>×</button>
  </header>
  {#if !mini}
    <div class="lista">
      {#each linhas as l (l.p.id)}
        <button class="conta" onclick={() => focar(l.p.id)} title={$t('rel.abrir')}>
          <div class="topo">
            <i class="dot" style:background={corEstadoConta[l.estado]} title={$t('estado.' + l.estado)}></i>
            <i class="cor" style:background={l.p.cor}></i>
            <span class="nome">{l.p.apelido}</span>
            {#if l.quedas}<span class="quedas" title={$t('rel.quedas')}>⚠ {l.quedas}</span>{/if}
            <span class="ram">{l.uso ? ram(l.uso.ramMB) : ''}</span>
          </div>
          {#each l.stream.filter((s) => s.cid) as s (s.plat)}
            <div class="stream">
              <IconeStream plataforma={s.plat} cor={s.estado ? corEstadoStream[s.estado] : 'var(--cinza)'} titulo={s.estado ? $t('stream.' + s.estado) : ''} />
              <span class="canais">{s.assistindo.length ? s.assistindo.join(', ') : s.estado ? $t('stream.' + s.estado) : ''}</span>
              <span class="pts">+{numero(s.pontos)} {$t('rel.pts')}</span>
            </div>
          {/each}
        </button>
      {:else}
        <p class="vazio">{$t('rel.vazio')}</p>
      {/each}
    </div>
    <footer>{$t('rel.rodape', { trocas: $resumo?.trocasOk ?? 0, quedas: $resumo?.quedas ?? 0 })}</footer>
  {/if}
</div>

<style>
  .rel { height: 100vh; display: flex; flex-direction: column; background: var(--fundo); border: 1px solid var(--borda2); box-sizing: border-box; }
  header { flex: none; display: flex; align-items: center; gap: 6px; padding: 6px 6px 6px 10px; background: var(--painel); border-bottom: 1px solid var(--borda); -webkit-app-region: drag; user-select: none; }
  .mini header { border-bottom: none; height: 100%; }
  header strong { font-size: 12px; }
  .totais { flex: 1; min-width: 0; color: var(--texto2); font-size: 12px; font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ic { -webkit-app-region: no-drag; background: none !important; border: none !important; color: var(--texto2) !important; padding: 0 6px !important; font-size: 15px; line-height: 1; }
  .ic:hover { color: var(--texto) !important; }
  .lista { flex: 1; overflow-y: auto; padding: 6px; display: flex; flex-direction: column; gap: 4px; }
  .conta { display: flex; flex-direction: column; gap: 3px; text-align: left; width: 100%; background: var(--painel) !important; border: 1px solid var(--borda) !important; border-radius: 6px !important; padding: 6px 8px !important; color: var(--texto) !important; }
  .conta:hover { border-color: var(--acento) !important; }
  .topo, .stream { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
  .cor { width: 3px; height: 14px; border-radius: 2px; flex: none; }
  .nome { flex: 1; min-width: 0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ram, .pts { color: var(--texto2); font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .quedas { color: var(--aviso); font-size: 11px; }
  .stream { padding-left: 14px; font-size: 12px; }
  .canais { flex: 1; min-width: 0; color: var(--texto2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .vazio { color: var(--texto2); margin: 12px 4px; }
  footer { flex: none; padding: 5px 10px; font-size: 11px; color: var(--texto2); border-top: 1px solid var(--borda); }
</style>
