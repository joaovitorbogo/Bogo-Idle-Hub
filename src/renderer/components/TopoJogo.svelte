<script lang="ts">
  // Topo da página do jogo: jogo, modos (Grade, Colunas, Foco, Resumo), Passar para o jogo (PokeIdle), Relatório,
  // Objetivos e "N de M contas".
  import type { ModoVisual } from '../../shared/types'
  import { JOGO_POKEIDLE } from '../../shared/modulos'
  import { abas, abaAtual, abaJogo, jogos, modo, mudarModo, objetivosAberto, perfisVisiveis } from '../lib/stores'
  import { t } from '../lib/i18n'
  import Icone, { type NomeIcone } from './Icone.svelte'

  let { relatorioAberto, onrelatorio, onpassar }: { relatorioAberto: boolean; onrelatorio: () => void; onpassar: () => void } = $props()

  const MODOS: { m: ModoVisual; icone: NomeIcone }[] = [
    { m: 'grade', icone: 'grade' }, { m: 'colunas', icone: 'colunas' }, { m: 'foco', icone: 'foco' }, { m: 'painel', icone: 'resumo' }
  ]
  const jogo = $derived($abaAtual ?? ($abas.length === 1 ? $abas[0].gameId : undefined))
  const info = $derived(jogo ? $jogos.find((j) => j.id === jogo) : undefined)
  const nome = $derived(info?.nome ?? $abas.find((a) => a.gameId === jogo)?.nome ?? $t('abas.todos'))
  const ligadas = $derived($perfisVisiveis.filter((p) => p.ligado).length)
  // Pelas contas à mostra, e não pelo jogo escolhido: com mais de um jogo no Hub, o topo começa em "Todos".
  const temPokeIdle = $derived($perfisVisiveis.some((p) => p.gameId === JOGO_POKEIDLE))
</script>

<header>
  {#if info?.icone}<img class="icone" src={info.icone} alt="" />{/if}
  <strong class="nome">{nome}</strong>
  {#if $abas.length > 1}
    <select class="troca" value={$abaAtual ?? ''} onchange={(e) => abaJogo.set(e.currentTarget.value || undefined)} aria-label={$t('abas.rotulo')}>
      <option value="">{$t('abas.todos')}</option>
      {#each $abas as a (a.gameId)}<option value={a.gameId}>{a.nome}</option>{/each}
    </select>
  {/if}
  <nav class="modos">
    {#each MODOS as x (x.m)}
      <button class:ativo={$modo === x.m} onclick={() => mudarModo(x.m)} title={$t('modo.' + x.m)}>
        <Icone nome={x.icone} tamanho={14} /> <span>{$t('modo.' + x.m)}</span>
      </button>
    {/each}
  </nav>
  <span class="esp"></span>
  {#if temPokeIdle}<button class="acao passar" onclick={onpassar} title={$t('pj.botao_dica')}><Icone nome="seta" tamanho={14} /> <span>{$t('pj.botao')}</span></button>{/if}
  <button class="acao" class:ligado={relatorioAberto} onclick={onrelatorio} title={$t('rel.botao_dica')}><Icone nome="relatorio" tamanho={14} /> <span>{$t('rel.botao')}</span></button>
  <button class="acao" class:ligado={$objetivosAberto} onclick={() => objetivosAberto.update((v) => !v)} title={$t('obj.dica')}><Icone nome="objetivos" tamanho={14} /> <span>{$t('obj.titulo')}</span></button>
  <span class="cont">{$t('topo.n_de_m', { n: ligadas, m: $perfisVisiveis.length })}</span>
</header>

<style>
  header { container-type: inline-size; height: 48px; flex: none; display: flex; align-items: center; gap: 8px; padding: 0 14px; border-bottom: 1px solid var(--borda); background: var(--fundo); white-space: nowrap; }
  .icone { width: 22px; height: 22px; border-radius: 50%; }
  .nome { font-size: 15px; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .troca { padding: 3px 6px; font-size: 12px; min-width: 0; }
  .modos { display: flex; gap: 2px; padding: 3px; border: 1px solid var(--borda); border-radius: 9px; background: var(--painel); margin-left: 6px; }
  .modos button { display: inline-flex; align-items: center; gap: 6px; border: 1px solid transparent !important; background: none !important; color: var(--texto2) !important; padding: 4px 11px !important; border-radius: 7px !important; font-size: 12.5px; }
  .modos button:hover { color: var(--texto) !important; }
  .modos button.ativo { background: var(--selecao) !important; color: var(--texto) !important; border-color: var(--borda2) !important; }
  .esp { flex: 1; }
  .acao { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; padding: 5px 11px !important; border-radius: 8px !important; }
  .acao.ligado { border-color: var(--acento) !important; color: var(--acento) !important; }
  .cont { color: var(--texto2); font-size: 12px; margin-left: 4px; }
  /* Faltou lugar: some primeiro o que tem ícone e dica, e por último o rótulo de "Passar para o jogo". Conta a largura
     do topo, e não a da janela, porque a barra lateral aberta tira 256 px. Na janela padrão (1280) cabe tudo. */
  @container (max-width: 990px) { .modos span { display: none; } }
  @container (max-width: 815px) { .acao:not(.passar) span { display: none; } }
  @container (max-width: 735px) { .cont { display: none; } }
  @container (max-width: 640px) { .passar span { display: none; } }
</style>
