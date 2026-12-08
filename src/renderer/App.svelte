<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import type { ModoVisual } from '../shared/types'
  import type { Ret } from '../shared/ipc'
  import { dados, perf, modo, focoId, destaqueId, editor, historicoAberto, configAberta, iniciarStores, mudarModo } from './lib/stores'
  import { enviarAreaViews } from './lib/api'
  import { t } from './lib/i18n'
  import Sidebar from './components/Sidebar.svelte'
  import ModoPainel from './components/ModoPainel.svelte'
  import ModoGrade from './components/ModoGrade.svelte'
  import ModoFoco from './components/ModoFoco.svelte'
  import EditorPerfil from './components/EditorPerfil.svelte'
  import Historico from './components/Historico.svelte'
  import Configuracoes from './components/Configuracoes.svelte'

  let pronto = $state(false)
  let area = $state.raw<{ modo: ModoVisual; ret: Ret } | undefined>()

  onMount(() => {
    let parar: (() => void) | undefined
    let cancelado = false
    iniciarStores().then((f) => { if (cancelado) f(); else { parar = f; pronto = true } }).catch((e) => console.error(e))
    return () => { cancelado = true; parar?.() }
  })

  const modalAberto = $derived($editor !== undefined || $historicoAberto || $configAberta)
  const focoEfetivo = $derived(($dados?.perfis.find((p) => p.id === $focoId) ?? $dados?.perfis[0])?.id)
  // Com um modal aberto as views dos jogos (nativas, por cima do painel) sairiam na frente dele: esconde-as.
  const modoEfetivo = $derived<ModoVisual>(modalAberto ? 'painel' : $modo)

  // Informa o main onde ficam as views; sempre em pixels da janela.
  $effect(() => {
    if (!pronto) return
    if (modoEfetivo === 'painel') {
      enviarAreaViews({ modo: 'painel', area: { x: 0, y: 0, width: 0, height: 0 } })
    } else if (area && area.modo === modoEfetivo) {
      enviarAreaViews({
        modo: modoEfetivo, area: area.ret,
        hoverId: modoEfetivo === 'grade' ? $destaqueId : undefined,
        focoId: modoEfetivo === 'foco' ? focoEfetivo : undefined
      })
    } else {
      // Modo novo ainda sem medida: esconde as views (retângulo zero) em vez de deixar o layout do modo anterior.
      enviarAreaViews({ modo: 'painel', area: { x: 0, y: 0, width: 0, height: 0 } })
    }
  })

  // Ao fechar um modal a área é medida de novo (a medida em cache pode estar velha): esquece a medida e remonta o modo,
  // cuja action medirArea mede e informa na hora. Até lá o main recebe o retângulo zero.
  let remedir = $state(0)
  let modalAntes = false
  $effect(() => {
    const aberto = modalAberto
    if (modalAntes && !aberto) untrack(() => { area = undefined; remedir += 1 })
    modalAntes = aberto
  })

  const medido = (m: ModoVisual) => (ret: Ret) => { area = { modo: m, ret } }
  const BOTOES: ModoVisual[] = ['grade', 'painel', 'foco']
</script>

{#if pronto}
  <div class="app">
    <Sidebar />
    <div class="coluna">
      <header>
        <nav>
          {#each BOTOES as m (m)}
            <button class:ativo={$modo === m} onclick={() => mudarModo(m)}>{$t('modo.' + m)}</button>
          {/each}
        </nav>
        <span class="esp"></span>
        <span class="uso" title="{$t('topo.ram')} / {$t('topo.cpu')}">
          {$t('topo.ram')} {$perf ? ($perf.total.ramMB / 1024).toFixed(1) + ' GB' : '—'} · {$t('topo.cpu')} {$perf ? $perf.total.cpu.toFixed(0) + '%' : '—'}
        </span>
        <button onclick={() => historicoAberto.set(true)}>{$t('topo.historico')}</button>
        <button onclick={() => configAberta.set(true)}>⚙ {$t('topo.config')}</button>
      </header>
      <main>
        {#key remedir}
          {#if $modo === 'painel'}<ModoPainel />
          {:else if $modo === 'grade'}<ModoGrade onarea={medido('grade')} />
          {:else}<ModoFoco onarea={medido('foco')} />{/if}
        {/key}
      </main>
    </div>
  </div>

  {#if $editor !== undefined}<EditorPerfil id={$editor} onfechar={() => editor.set(undefined)} />{/if}
  {#if $historicoAberto}<Historico onfechar={() => historicoAberto.set(false)} />{/if}
  {#if $configAberta}<Configuracoes onfechar={() => configAberta.set(false)} />{/if}
{/if}

<style>
  :global(:root) {
    --fundo: #14161b; --painel: #1b1e25; --campo: #232733; --hover: #242834; --selecao: #2a2f40;
    --borda: #2a2e3a; --borda2: #3b4152;
    --texto: #e6e8ee; --texto2: #9097a8;
    --acento: #7c5cff;
    --ok: #3ddc84; --aviso: #ffb02e; --erro: #ff5c5c; --info: #5aa9ff; --cinza: #6b7080;
    color-scheme: dark;
  }
  :global(html, body) { margin: 0; height: 100%; overflow: hidden; background: var(--fundo); color: var(--texto); font: 13px/1.4 system-ui, 'Segoe UI', sans-serif; }
  :global(*) { box-sizing: border-box; }
  :global(button) { font: inherit; cursor: pointer; }
  :global(button:not(.perfil):not(.corpo):not(.editar):not(.icone):not(.nova)) { background: var(--campo); color: var(--texto); border: 1px solid var(--borda); border-radius: 6px; padding: 5px 12px; }
  :global(button:not(:disabled):hover) { border-color: var(--acento); }
  :global(button.primario) { background: var(--acento); border-color: var(--acento); color: #fff; }
  :global(button:disabled) { cursor: not-allowed; }
  :global(input:not([type='checkbox']):not([type='color'])), :global(select) { font: inherit; color: var(--texto); background: var(--campo); border: 1px solid var(--borda); border-radius: 6px; padding: 5px 8px; }
  :global(input:focus-visible), :global(select:focus-visible), :global(button:focus-visible) { outline: 2px solid var(--acento); outline-offset: 1px; }
  :global(input[type='color']) { width: 44px; height: 28px; padding: 0; border: 1px solid var(--borda); background: var(--campo); border-radius: 6px; }
  :global(::-webkit-scrollbar) { width: 10px; }
  :global(::-webkit-scrollbar-thumb) { background: var(--borda2); border-radius: 5px; }

  .app { display: flex; height: 100vh; }
  .coluna { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  header { height: 48px; flex: none; display: flex; align-items: center; gap: 8px; padding: 0 12px; background: var(--painel); border-bottom: 1px solid var(--borda); }
  nav { display: flex; gap: 2px; background: var(--campo); border-radius: 7px; padding: 2px; }
  nav button { border: none !important; background: none !important; color: var(--texto2) !important; padding: 5px 14px !important; }
  nav button.ativo { background: var(--acento) !important; color: #fff !important; }
  .esp { flex: 1; }
  .uso { color: var(--texto2); font-variant-numeric: tabular-nums; margin-right: 6px; }
  main { flex: 1; min-height: 0; }
</style>
