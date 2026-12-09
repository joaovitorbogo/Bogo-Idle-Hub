<script lang="ts">
  import type { Configuracoes } from '../../shared/types'
  import { OPCOES_FPS, fpsMaximoValido } from '../../shared/fps'
  import { OPCOES_RECARGA_MIN, recargaValida } from '../../shared/recarga'
  import { get } from 'svelte/store'
  import { dados } from '../lib/stores'
  import { exportarDados, importarDados, salvarConfig } from '../lib/api'
  import { t } from '../lib/i18n'
  import Modal from './Modal.svelte'
  import Diagnostico from './Diagnostico.svelte'
  import Extensoes from './Extensoes.svelte'
  import Notificacoes from './Notificacoes.svelte'
  import Atualizacao from './Atualizacao.svelte'

  let { onfechar, embutido = false }: { onfechar: () => void; embutido?: boolean } = $props()

  const cfg: Configuracoes = $state(structuredClone($state.snapshot($dados!.config)))
  // O chat ID nasce vazio para o bind funcionar; gravar() normaliza (vazio vira ausente).
  cfg.notificacoes.telegramChatId ??= ''
  // Cada mudança é gravada na hora, aplicada sobre a config MAIS RECENTE da store (modo/foco podem ter mudado
  // enquanto o modal estava aberto); só os campos editados aqui entram.
  function gravar() {
    const q = Math.max(1, Math.round(Number(cfg.notificacoes.quedasPorHora)) || 1)
    cfg.notificacoes.quedasPorHora = q
    const n = $state.snapshot(cfg.notificacoes)
    const chat = n.telegramChatId?.trim()
    const atual = get(dados)?.config
    if (!atual) return
    const novo: Configuracoes = {
      ...atual,
      idioma: cfg.idioma,
      iniciarComWindows: cfg.iniciarComWindows,
      fecharParaBandeja: cfg.fecharParaBandeja,
      fpsMaximo: fpsMaximoValido(Number(cfg.fpsMaximo)),
      aceleracaoGpu: cfg.aceleracaoGpu === true,
      economiaMaxima: cfg.economiaMaxima !== false,
      recargaMinutos: recargaValida(Number(cfg.recargaMinutos)),
      impedirRepouso: cfg.impedirRepouso === true,
      notificacoes: {
        ...atual.notificacoes, windows: n.windows, som: n.som, quedasPorHora: q, tipos: n.tipos,
        telegramChatId: chat || undefined
      }
    }
    void salvarConfig(novo).catch((e) => console.error(e))
  }
  let gpuMudou = $state(false)
  const soon = () => $t('em_breve')
  let msgDados = $state(''); let erroDados = $state(false)
  async function mover(acao: 'exportar' | 'importar') {
    msgDados = ''; erroDados = false
    try {
      const r = await (acao === 'exportar' ? exportarDados() : importarDados())
      if (r.cancelou) return
      if (!r.ok) { erroDados = true; msgDados = `${$t(acao === 'exportar' ? 'cfg.exportar_erro' : 'cfg.importar_erro')}: ${r.erro ?? ''}`; return }
      msgDados = acao === 'exportar' ? $t('cfg.exportado') : $t('cfg.importado', { perfis: r.perfis ?? 0, contas: r.contas ?? 0 })
    } catch (e) { erroDados = true; msgDados = (e as Error).message }
  }
</script>

<Modal titulo={$t('cfg.titulo')} {onfechar} {embutido} largura={560}>
  <div class="col">
    <label>{$t('cfg.idioma')}
      <select bind:value={cfg.idioma} onchange={gravar}><option value="pt-BR">Português (Brasil)</option><option value="en">English</option></select>
    </label>
    <label class="check"><input type="checkbox" bind:checked={cfg.iniciarComWindows} onchange={gravar} /> {$t('cfg.iniciar')}</label>
    <label class="check"><input type="checkbox" bind:checked={cfg.fecharParaBandeja} onchange={gravar} /> {$t('cfg.bandeja')}</label>
    <label>{$t('cfg.fps')}
      <select value={fpsMaximoValido(cfg.fpsMaximo)} onchange={(e) => { cfg.fpsMaximo = Number(e.currentTarget.value); gravar() }}>
        {#each OPCOES_FPS as n (n)}<option value={n}>{n === 60 ? $t('cfg.fps_sem') : `${n} fps`}</option>{/each}
      </select>
      <span class="dica">{$t('cfg.fps_dica')}</span>
    </label>
    <div class="opcao">
      <label class="check"><input type="checkbox" checked={cfg.economiaMaxima !== false} onchange={(e) => { cfg.economiaMaxima = e.currentTarget.checked; gravar() }} /> {$t('cfg.economia')}</label>
      <span class="dica">{$t('cfg.economia_dica')}</span>
    </div>
    <label>{$t('cfg.recarga')}
      <select value={recargaValida(cfg.recargaMinutos)} onchange={(e) => { cfg.recargaMinutos = Number(e.currentTarget.value); gravar() }}>
        {#each OPCOES_RECARGA_MIN as n (n)}<option value={n}>{n === 0 ? $t('cfg.recarga_off') : n < 60 ? `${n} min` : $t('cfg.recarga_h', { h: n / 60 })}</option>{/each}
      </select>
      <span class="dica">{$t('cfg.recarga_dica')}</span>
    </label>
    <div class="opcao">
      <label class="check"><input type="checkbox" checked={cfg.impedirRepouso === true} onchange={(e) => { cfg.impedirRepouso = e.currentTarget.checked; gravar() }} /> {$t('cfg.repouso')}</label>
      <span class="dica">{$t('cfg.repouso_dica')}</span>
    </div>
    <div class="opcao">
      <label class="check"><input type="checkbox" bind:checked={cfg.aceleracaoGpu} onchange={() => { gpuMudou = true; gravar() }} /> {$t('cfg.gpu')}</label>
      <span class="dica">{$t('cfg.gpu_dica')}</span>
      {#if gpuMudou}<span class="dica aviso">{$t('cfg.gpu_reiniciar')}</span>{/if}
    </div>

    <Notificacoes {cfg} {gravar} />

    <fieldset>
      <legend>{$t('cfg.contas')}</legend>
      <div class="botoes">
        <button disabled title={soon()}>{$t('cfg.conectar_twitch')}</button>
        <button disabled title={soon()}>{$t('cfg.conectar_kick')}</button>
      </div>
    </fieldset>
    <fieldset>
      <legend>{$t('diag.titulo')}</legend>
      <Diagnostico />
    </fieldset>
    <fieldset>
      <legend>{$t('cfg.extensoes')}</legend>
      <Extensoes />
    </fieldset>
    <fieldset>
      <legend>{$t('cfg.dados')}</legend>
      <div class="botoes">
        <button onclick={() => mover('exportar')}>{$t('cfg.exportar')}</button>
        <button onclick={() => mover('importar')}>{$t('cfg.importar')}</button>
      </div>
      {#if msgDados}<p class="msg" class:erro={erroDados}>{msgDados}</p>{/if}
    </fieldset>
    <fieldset>
      <legend>{$t('atu.titulo')}</legend>
      <Atualizacao />
    </fieldset>
    {#if !embutido}<footer><button class="primario" onclick={onfechar}>{$t('cfg.fechar')}</button></footer>{/if}
  </div>
</Modal>

<style>
  .col { display: flex; flex-direction: column; gap: 12px; }
  label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--texto2); }
  label.check { flex-direction: row; align-items: center; gap: 6px; color: var(--texto); font-size: 13px; }
  fieldset { border: 1px solid var(--borda); border-radius: 8px; margin: 0; padding: 8px 12px 12px; display: flex; flex-direction: column; gap: 8px; }
  legend { font-size: 12px; color: var(--texto2); padding: 0 4px; }
  .botoes { display: flex; gap: 8px; }
  .dica { font-size: 11px; color: var(--texto2); line-height: 1.35; }
  .opcao { display: flex; flex-direction: column; gap: 4px; }
  .dica.aviso { color: var(--aviso, #f0b429); }
  button:disabled { opacity: 0.45; cursor: not-allowed; }
  .msg { margin: 0; font-size: 12px; color: var(--texto2); }
  .msg.erro { color: #ff6b6b; }
  footer { display: flex; justify-content: flex-end; }
</style>
