<script lang="ts">
  // Grade e Colunas: cada conta numa célula com um cabeçalho (estado, nome, memória e ações) desenhado aqui e a
  // view do jogo logo abaixo. O layout é o mesmo do main (shared/layout.ts): o painel calcula as células, desenha
  // os cabeçalhos e manda ao main só o retângulo da view de cada conta (`celulas`).
  import type { Ret } from '../../shared/ipc'
  import { layoutColunas, layoutGrade, separarCabecalho } from '../../shared/layout'
  import { destaqueId, editor, estados, perf, perfisVisiveis } from '../lib/stores'
  import { acaoPerfil } from '../lib/api'
  import { t } from '../lib/i18n'
  import { corEstadoConta, medirArea } from '../lib/visual'
  import Icone from './Icone.svelte'

  let { modo, onarea }: { modo: 'grade' | 'colunas'; onarea: (r: Ret, celulas: Record<string, Ret>) => void } = $props()

  const GAP = 8
  const CABECALHO = 30
  // raw: o retângulo vai ao main pelo IPC, e um proxy do $state não passa pelo structured clone.
  let area = $state.raw<Ret | undefined>()
  // Só contas ligadas têm view (na ordem do ProfileStore, a mesma do main).
  const contas = $derived($perfisVisiveis.filter((p) => p.ligado))
  const celulas = $derived.by(() => {
    if (!area) return []
    const rets = (modo === 'grade' ? layoutGrade : layoutColunas)(area, contas.length, GAP)
    return contas.map((p, i) => {
      const { cabecalho, view } = separarCabecalho(rets[i], CABECALHO)
      // A view fica 1 px para dentro da borda da célula (a borda continua visível em volta do jogo).
      return { p, cabecalho, view: { x: view.x + 1, y: view.y, width: Math.max(0, view.width - 2), height: Math.max(0, view.height - 1) } }
    })
  })
  // Informa o main sempre que as células mudam (tamanho da janela, contas, modo).
  $effect(() => {
    if (!area) return
    onarea(area, Object.fromEntries(celulas.map((c) => [c.p.id, c.view])))
  })
  const ram = (mb?: number) => (mb === undefined ? '' : mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`)
  const recarregar = (id: string) => void acaoPerfil({ perfilId: id, acao: 'recarregar' }).catch((e) => console.error(e))
</script>

<div class="area" use:medirArea={(r) => { area = r }}>
  {#each celulas as c (c.p.id)}
    {@const est = $estados[c.p.id] ?? 'desligada'}
    <div class="celula" class:destaque={$destaqueId === c.p.id}
      style:left="{c.cabecalho.x - (area?.x ?? 0)}px" style:top="{c.cabecalho.y - (area?.y ?? 0)}px"
      style:width="{c.cabecalho.width}px" style:height="{c.cabecalho.height + c.view.height}px">
      <div class="cab">
        <button class="nome" onclick={() => destaqueId.update((id) => (id === c.p.id ? undefined : c.p.id))} title={$t('side.destacar')}>
          <i class="dot" style:background={corEstadoConta[est]}></i>
          <span class="cor" style:background={c.p.cor}></span>
          <strong>{c.p.apelido}</strong>
        </button>
        <span class="meta">{$t('estado.' + est)}{$perf?.porPerfil[c.p.id] ? ` · ${ram($perf.porPerfil[c.p.id].ramMB)}` : ''}</span>
        <button class="ico" onclick={() => recarregar(c.p.id)} title={$t('barra.recarregar')} aria-label={$t('barra.recarregar')}><Icone nome="recarregar" tamanho={14} /></button>
        <button class="ico" onclick={() => editor.set(c.p.id)} title={$t('side.editar')} aria-label={$t('side.editar')}><Icone nome="lapis" tamanho={14} /></button>
      </div>
    </div>
  {:else}
    <p class="vazio">{$perfisVisiveis.length ? $t('area.todas_desligadas') : $t('painel.vazio')}</p>
  {/each}
</div>

<style>
  .area { position: relative; width: 100%; height: 100%; overflow: hidden; }
  .celula { position: absolute; box-sizing: border-box; border: 1px solid var(--borda); border-radius: 10px; background: var(--cartao); overflow: hidden; }
  .celula.destaque { border-color: var(--acento); }
  .cab { height: 30px; display: flex; align-items: center; gap: 6px; padding: 0 6px 0 4px; }
  .nome { flex: 1; min-width: 0; display: flex; align-items: center; gap: 7px; background: none !important; border: none !important; padding: 2px 6px !important; color: var(--texto) !important; text-align: left; }
  .nome strong { font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
  .cor { width: 3px; height: 13px; border-radius: 2px; flex: none; }
  .meta { color: var(--texto2); font-size: 11.5px; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .ico { display: inline-flex; background: none !important; border: none !important; color: var(--texto2) !important; padding: 4px !important; border-radius: 6px !important; }
  .ico:hover { color: var(--texto) !important; background: var(--hover) !important; }
  .vazio { position: absolute; inset: 0; margin: auto; height: 1.4em; text-align: center; color: var(--texto2); }
</style>
