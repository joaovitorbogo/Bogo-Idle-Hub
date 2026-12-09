<script lang="ts">
  import type { Profile } from '../../shared/types'
  import type { AcaoExtensao } from '../../shared/ipc'
  import type { EstadoUltra } from '../../shared/ultra-pokeidle'
  import { dados, estados } from '../lib/stores'
  import { abrirPopupExtensao, acaoPerfil, acoesExtensao, testarVoto, ultraPokeidle } from '../lib/api'
  import { t } from '../lib/i18n'
  import { JOGO_POKEIDLE } from '../../shared/modulos'
  import { JOGO_ONEPIECE } from '../../shared/onepiece'
  import { corEstadoConta } from '../lib/visual'

  let { perfil }: { perfil: Profile } = $props()
  const est = $derived($estados[perfil.id] ?? 'desligada')
  const temCockpit = $derived(perfil.gameId === JOGO_POKEIDLE && perfil.modulos?.rotomSniper === true)
  const ehPokeidle = $derived(perfil.gameId === JOGO_POKEIDLE)
  const ehOnePiece = $derived(perfil.gameId === JOGO_ONEPIECE)

  // Aviso curto na própria barra (resultado do teste de voto, erro do Modo ULTRA); some sozinho.
  let aviso = $state<{ texto: string; erro: boolean } | null>(null)
  let timerAviso: ReturnType<typeof setTimeout> | undefined
  function avisar(texto: string, erro = false) {
    aviso = { texto, erro }
    clearTimeout(timerAviso)
    timerAviso = setTimeout(() => { aviso = null }, 10_000)
  }
  $effect(() => () => clearTimeout(timerAviso))
  const semPrefixo = (e: unknown) => (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

  // Modo ULTRA Economia do próprio PokeIdle (preferência do jogo, por conta): lê o estado ao abrir e a cada 15 s.
  let ultra = $state<EstadoUltra | null>(null)
  let mexendoUltra = $state(false)
  $effect(() => {
    if (!ehPokeidle || est === 'desligada') { ultra = null; return }
    const id = perfil.id
    const ler = () => { void ultraPokeidle(id, 'estado').then((u) => { if (id === perfil.id) ultra = u }).catch(() => {}) }
    ler()
    const ciclo = setInterval(ler, 15_000)
    return () => clearInterval(ciclo)
  })
  async function alternarUltra() {
    mexendoUltra = true
    try {
      const u = await ultraPokeidle(perfil.id, 'alternar')
      if (!u) avisar($t('barra.ultra_sem_pagina'), true)
      else { ultra = u; if (u.ligado && !u.naTela) avisar($t('barra.ultra_espera')) }
    } catch (e) { avisar(semPrefixo(e), true) } finally { mexendoUltra = false }
  }

  // "Testar voto agora": abre a página de voto à vista, com o nick e o link lidos do jogo.
  let testandoVoto = $state(false)
  async function testar() {
    testandoVoto = true
    try { avisar($t('status.testando_voto', { nick: (await testarVoto(perfil.id)).nick })) }
    catch (e) { avisar(semPrefixo(e), true) } finally { testandoVoto = false }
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
  {#if aviso}<span class="aviso" class:erro={aviso.erro} title={aviso.texto}>{aviso.texto}</span>{/if}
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
  {#if ehPokeidle}
    <button class="ultra" class:ligada={ultra?.ligado} aria-pressed={ultra?.ligado ?? false} onclick={alternarUltra}
      disabled={mexendoUltra || est === 'desligada'}
      title={$t(ultra?.ligado ? 'barra.ultra_ligado' : 'barra.ultra_desligado')}>🔋 {$t('barra.ultra')}</button>
    <button onclick={testar} disabled={testandoVoto || est === 'desligada'} title={$t('status.testar_voto_dica')}>🧪 {$t('status.testar_voto')}</button>
  {:else if ehOnePiece}
    <button onclick={testar} disabled={testandoVoto || est === 'desligada'} title={$t('op.testar_voto_dica')}>🧪 {$t('status.testar_voto')}</button>
  {/if}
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
  /* Modo ULTRA: desligado fica apagado; ligado ganha a borda e o texto no acento. */
  .ultra:not(.ligada) { opacity: 0.6; }
  .ultra.ligada { border-color: var(--acento); color: var(--acento); }
  .aviso { font-size: 12px; color: var(--texto2); overflow: hidden; text-overflow: ellipsis; min-width: 0; flex: 0 1 auto; }
  .aviso.erro { color: var(--erro, #e5534b); }
</style>
