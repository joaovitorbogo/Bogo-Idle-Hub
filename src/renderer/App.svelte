<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import type { ModoVisual } from '../shared/types'
  import type { Ret } from '../shared/ipc'
  import { focar, modo, focoId, destaqueId, editor, iniciarStores, irPara, objetivosAberto, pagina, perfisVisiveis } from './lib/stores'
  import { enviarAreaViews, ouvir, relatorioAcao } from './lib/api'
  import { IPC, type EstadoRelatorio } from '../shared/ipc'
  import Relatorio from './components/Relatorio.svelte'
  import Sidebar from './components/Sidebar.svelte'
  import TopoJogo from './components/TopoJogo.svelte'
  import Rodape from './components/Rodape.svelte'
  import Inicio from './components/Inicio.svelte'
  import ModoPainel from './components/ModoPainel.svelte'
  import AreaContas from './components/AreaContas.svelte'
  import ModoFoco from './components/ModoFoco.svelte'
  import Objetivos from './components/Objetivos.svelte'
  import PaginaExtensoes from './components/PaginaExtensoes.svelte'
  import EditorPerfil from './components/EditorPerfil.svelte'
  import Historico from './components/Historico.svelte'
  import Configuracoes from './components/Configuracoes.svelte'
  import ParaOJogo from './components/ParaOJogo.svelte'

  // A mesma página serve ao relatório flutuante (janela própria, aberta com #relatorio).
  const ehRelatorio = location.hash === '#relatorio'
  let pronto = $state(false)
  let relatorioAberto = $state(false)
  const alternarRelatorio = () => void relatorioAcao({ acao: 'alternar' }).then((e) => { relatorioAberto = e.aberto }).catch((e) => console.error(e))
  let area = $state.raw<{ modo: ModoVisual; ret: Ret; celulas?: Record<string, Ret> } | undefined>()

  onMount(() => {
    let parar: (() => void) | undefined
    let cancelado = false
    iniciarStores().then((f) => { if (cancelado) f(); else { parar = f; pronto = true } }).catch((e) => console.error(e))
    if (ehRelatorio) return () => { cancelado = true; parar?.() }
    // O relatório pediu para mostrar uma conta; e o estado dele (aberto/fechado) para os botões.
    const pararFocar = ouvir(IPC.focar, (id: string) => { editor.set(undefined); focar(id) })
    const pararRel = ouvir(IPC.relatorio, (e: EstadoRelatorio) => { relatorioAberto = e.aberto })
    void relatorioAcao({ acao: 'estado' }).then((e) => { relatorioAberto = e.aberto }).catch(() => {})
    return () => { cancelado = true; parar?.(); pararFocar(); pararRel() }
  })

  let monitorAberto = $state(false)
  let passarAberto = $state(false)
  const abrirPassar = () => { passarAberto = true }
  const modalAberto = $derived($editor !== undefined || monitorAberto || passarAberto)
  const focoEfetivo = $derived(($perfisVisiveis.find((p) => p.id === $focoId) ?? $perfisVisiveis[0])?.id)
  const idsAba = $derived($perfisVisiveis.map((p) => p.id))
  // As views dos jogos (nativas, por cima do painel) só aparecem na página do jogo e sem modal aberto.
  const modoEfetivo = $derived<ModoVisual>(modalAberto || $pagina !== 'jogo' ? 'painel' : $modo)
  const comObjetivos = $derived($pagina === 'jogo' && $objetivosAberto && $modo !== 'painel')

  // Informa o main onde ficam as views; sempre em pixels da janela.
  $effect(() => {
    if (!pronto || ehRelatorio) return
    if (modoEfetivo === 'painel') {
      enviarAreaViews({ modo: 'painel', area: { x: 0, y: 0, width: 0, height: 0 } })
    } else if (area && area.modo === modoEfetivo) {
      const emGrade = modoEfetivo === 'grade' || modoEfetivo === 'colunas'
      enviarAreaViews({
        modo: modoEfetivo, area: area.ret,
        hoverId: emGrade ? $destaqueId : undefined,
        focoId: modoEfetivo === 'foco' ? focoEfetivo : undefined,
        ids: emGrade ? idsAba : undefined,
        celulas: emGrade ? area.celulas : undefined
      })
    } else {
      // Modo novo ainda sem medida: esconde as views (retângulo zero) em vez de deixar o layout do modo anterior.
      enviarAreaViews({ modo: 'painel', area: { x: 0, y: 0, width: 0, height: 0 } })
    }
  })

  // Ao fechar um modal ou voltar à página do jogo a área é medida de novo: esquece a medida e remonta o modo.
  let remedir = $state(0)
  let escondidoAntes = false
  $effect(() => {
    const escondido = modalAberto || $pagina !== 'jogo'
    if (escondidoAntes && !escondido) untrack(() => { area = undefined; remedir += 1 })
    escondidoAntes = escondido
  })

  const medido = (m: ModoVisual) => (ret: Ret, celulas?: Record<string, Ret>) => { area = { modo: m, ret, celulas } }
</script>

{#if pronto && ehRelatorio}
  <Relatorio />
{:else if pronto}
  <div class="app">
    <Sidebar />
    <div class="coluna">
      <div class="conteudo">
        {#if $pagina === 'inicio'}
          <Inicio onrelatorio={alternarRelatorio} {relatorioAberto} onpassar={abrirPassar} />
        {:else if $pagina === 'jogo'}
          <TopoJogo {relatorioAberto} onrelatorio={alternarRelatorio} onpassar={abrirPassar} />
          <div class="jogo">
            <main>
              {#key remedir}
                {#if $modo === 'painel'}<ModoPainel />
                {:else if $modo === 'grade' || $modo === 'colunas'}<AreaContas modo={$modo} onarea={medido($modo)} />
                {:else}<ModoFoco onarea={medido('foco')} />{/if}
              {/key}
            </main>
            {#if comObjetivos}<Objetivos />{/if}
          </div>
        {:else if $pagina === 'atividade'}
          <Historico embutido onfechar={() => irPara('inicio')} />
        {:else if $pagina === 'extensoes'}
          <PaginaExtensoes />
        {:else}
          <Configuracoes embutido onfechar={() => irPara('inicio')} />
        {/if}
      </div>
      <Rodape {relatorioAberto} onrelatorio={alternarRelatorio} bind:monitorAberto />
    </div>
  </div>

  {#if $editor !== undefined}<EditorPerfil id={$editor} onfechar={() => editor.set(undefined)} onpassar={() => { editor.set(undefined); abrirPassar() }} />{/if}
  {#if passarAberto}<ParaOJogo onfechar={() => { passarAberto = false }} />{/if}
{/if}

<style>
  :global(:root) {
    --fundo: #0e0e10; --painel: #141416; --cartao: #1b1b1e; --campo: #232327; --hover: #26262b; --selecao: #2c2c33;
    --borda: #2a2a30; --borda2: #3a3a42;
    --texto: #ededf0; --texto2: #8e8e98;
    --acento: #8b5cf6;
    --ok: #34d399; --aviso: #fbbf24; --erro: #f87171; --info: #60a5fa; --cinza: #6b6b75;
    color-scheme: dark;
  }
  :global(html, body) { margin: 0; height: 100%; overflow: hidden; background: var(--fundo); color: var(--texto); font: 13px/1.45 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif; }
  :global(*) { box-sizing: border-box; }
  :global(button) { font: inherit; cursor: pointer; }
  :global(button:not(.perfil):not(.corpo):not(.editar):not(.icone):not(.nova)) { background: var(--campo); color: var(--texto); border: 1px solid var(--borda); border-radius: 8px; padding: 5px 12px; }
  :global(button:not(:disabled):hover) { border-color: var(--borda2); }
  :global(button.primario) { background: var(--acento); border-color: var(--acento); color: #fff; }
  :global(button.primario:not(:disabled):hover) { filter: brightness(1.1); border-color: var(--acento); }
  :global(button:disabled) { cursor: not-allowed; }
  :global(input:not([type='checkbox']):not([type='color']):not([type='radio'])), :global(select) { font: inherit; color: var(--texto); background: var(--campo); border: 1px solid var(--borda); border-radius: 8px; padding: 5px 8px; }
  :global(input[type='checkbox']), :global(input[type='radio']) { accent-color: var(--acento); }
  :global(input:focus-visible), :global(select:focus-visible), :global(button:focus-visible) { outline: 2px solid var(--acento); outline-offset: 1px; }
  :global(input[type='color']) { width: 44px; height: 28px; padding: 0; border: 1px solid var(--borda); background: var(--campo); border-radius: 6px; }
  :global(::-webkit-scrollbar) { width: 10px; height: 10px; }
  :global(::-webkit-scrollbar-thumb) { background: var(--borda2); border-radius: 5px; border: 2px solid var(--fundo); }
  :global(::-webkit-scrollbar-track) { background: transparent; }

  .app { display: flex; height: 100vh; }
  .coluna { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .conteudo { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .jogo { flex: 1; min-height: 0; display: flex; }
  main { flex: 1; min-width: 0; min-height: 0; padding: 8px; }
</style>
