<script lang="ts">
  import type { Profile } from '../../shared/types'
  import type { AcaoExtensao } from '../../shared/ipc'
  import { get } from 'svelte/store'
  import { dados, estados } from '../lib/stores'
  import { abrirPopupExtensao, acaoPerfil, acoesExtensao, salvarConfig } from '../lib/api'
  import { t } from '../lib/i18n'
  import { JOGO_POKEIDLE } from '../../shared/modulos'
  import { corEstadoConta } from '../lib/visual'

  let { perfil }: { perfil: Profile } = $props()
  const est = $derived($estados[perfil.id] ?? 'desligada')
  const temCockpit = $derived(perfil.gameId === JOGO_POKEIDLE && perfil.modulos?.rotomSniper === true)
  // "Economia máxima" é uma opção global (a mesma das Configurações); ausente conta como ligada.
  const economia = $derived($dados?.config.economiaMaxima !== false)
  // Grava sobre a config MAIS RECENTE da store; o main reaplica o PerfGovernor ao receber a mudança.
  function alternarEconomia() {
    const atual = get(dados)?.config
    if (!atual) return
    void salvarConfig({ ...atual, economiaMaxima: atual.economiaMaxima === false })
      .catch((e) => console.error(e))
  }

  // Botões das extensões ligadas na conta; refaz quando o perfil ou a lista de extensões muda.
  let acoes = $state<AcaoExtensao[]>([])
  let pedido = 0
  $effect(() => {
    const id = perfil.id
    void perfil.extensoes.join('|')
    void $dados?.extensoes
    const meu = ++pedido
    acoesExtensao(id).then((a) => { if (meu === pedido) acoes = a }).catch(() => { if (meu === pedido) acoes = [] })
  })

  const agir = (acao: Parameters<typeof acaoPerfil>[0]['acao'], arg?: string | number) =>
    void acaoPerfil({ perfilId: perfil.id, acao, arg }).catch((e) => console.error(e))
  // O popup abre ancorado no botão (coordenadas do painel = área de conteúdo da janela).
  function popup(ev: MouseEvent, extId: string) {
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect()
    void abrirPopupExtensao({ perfilId: perfil.id, extId, ancora: { x: r.x, y: r.y, width: r.width, height: r.height } })
      .catch((e) => console.error(e))
  }
</script>

<div class="barra">
  <span class="dot" style:background={corEstadoConta[est]}></span>
  <strong>{perfil.apelido}</strong>
  <span class="estado">{$t('estado.' + est)}</span>
  <span class="esp"></span>
  <button onclick={() => agir('recarregar')}>⟳ {$t('barra.recarregar')}</button>
  {#each acoes as a (a.extId)}
    <button class="ext" onclick={(ev) => popup(ev, a.extId)} title={`${$t('barra.extensoes')}: ${a.titulo}`}>
      {#if a.icone}<img src={a.icone} alt="" />{:else}🧩{/if} {a.titulo}
    </button>
  {/each}
  {#each perfil.abasExtras as aba, i (i)}
    <button onclick={() => agir('abrirAba', i)} title={aba.url}>{aba.titulo}</button>
  {/each}
  {#if temCockpit}
    <button onclick={() => agir('cockpit')} title={$t('cockpit.dica')}>🎯 {$t('cockpit.abrir')}</button>
  {/if}
  <button class="economia" class:ligada={economia} aria-pressed={economia} onclick={alternarEconomia}
    title={$t(economia ? 'barra.economia_ligada' : 'barra.economia_desligada')}>🔋 {$t('barra.economia')}</button>
  <button onclick={() => agir('devtools')}>{$t('barra.devtools')}</button>
</div>

<style>
  .barra { height: 40px; box-sizing: border-box; flex: none; display: flex; align-items: center; gap: 6px; padding: 0 10px; background: var(--painel); border-bottom: 1px solid var(--borda); overflow: hidden; white-space: nowrap; }
  .dot { width: 9px; height: 9px; border-radius: 50%; }
  .estado { color: var(--texto2); font-size: 12px; }
  .esp { flex: 1; }
  button { padding: 4px 9px; font-size: 12px; background: var(--campo); border: 1px solid var(--borda); border-radius: 5px; color: var(--texto); }
  button:hover:not(:disabled) { border-color: var(--acento); }
  button:disabled { opacity: 0.45; cursor: not-allowed; }
  .ext { display: inline-flex; align-items: center; gap: 5px; }
  .ext img { width: 16px; height: 16px; }
  /* Desligada fica apagada; ligada ganha a borda e o texto no acento. */
  .economia:not(.ligada) { opacity: 0.55; }
  .economia.ligada { border-color: var(--acento); color: var(--acento); }
</style>
