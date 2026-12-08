<script lang="ts">
  import type { Configuracoes } from '../../shared/types'
  import { get } from 'svelte/store'
  import { dados } from '../lib/stores'
  import { salvarConfig } from '../lib/api'
  import { t } from '../lib/i18n'
  import Modal from './Modal.svelte'
  import Diagnostico from './Diagnostico.svelte'

  let { onfechar }: { onfechar: () => void } = $props()

  const cfg: Configuracoes = $state(structuredClone($state.snapshot($dados!.config)))
  // Cada mudança é gravada na hora, aplicada sobre a config MAIS RECENTE da store (modo/foco podem ter mudado
  // enquanto o modal estava aberto); só os campos editados aqui entram.
  function gravar() {
    const q = Math.max(1, Math.round(Number(cfg.notificacoes.quedasPorHora)) || 1)
    cfg.notificacoes.quedasPorHora = q
    const atual = get(dados)?.config
    if (!atual) return
    const novo: Configuracoes = {
      ...atual,
      idioma: cfg.idioma,
      iniciarComWindows: cfg.iniciarComWindows,
      fecharParaBandeja: cfg.fecharParaBandeja,
      notificacoes: { ...atual.notificacoes, windows: cfg.notificacoes.windows, som: cfg.notificacoes.som, quedasPorHora: q }
    }
    void salvarConfig(novo).catch((e) => console.error(e))
  }
  const soon = () => $t('em_breve')
</script>

<Modal titulo={$t('cfg.titulo')} {onfechar} largura={560}>
  <div class="col">
    <label>{$t('cfg.idioma')}
      <select bind:value={cfg.idioma} onchange={gravar}><option value="pt-BR">Português (Brasil)</option><option value="en">English</option></select>
    </label>
    <label class="check"><input type="checkbox" bind:checked={cfg.iniciarComWindows} onchange={gravar} /> {$t('cfg.iniciar')}</label>
    <label class="check"><input type="checkbox" bind:checked={cfg.fecharParaBandeja} onchange={gravar} /> {$t('cfg.bandeja')}</label>

    <fieldset>
      <legend>{$t('cfg.notif')}</legend>
      <label class="check"><input type="checkbox" bind:checked={cfg.notificacoes.windows} onchange={gravar} /> {$t('cfg.notif_windows')}</label>
      <label class="check"><input type="checkbox" bind:checked={cfg.notificacoes.som} onchange={gravar} /> {$t('cfg.notif_som')}</label>
      <label>{$t('cfg.quedas')}
        <input type="number" min="1" max="20" bind:value={cfg.notificacoes.quedasPorHora} onchange={gravar} />
      </label>
    </fieldset>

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
      <div class="botoes"><button disabled title={soon()}>{$t('cfg.instalar_ext')}</button></div>
    </fieldset>
    <fieldset>
      <legend>{$t('cfg.dados')}</legend>
      <div class="botoes">
        <button disabled title={soon()}>{$t('cfg.exportar')}</button>
        <button disabled title={soon()}>{$t('cfg.importar')}</button>
      </div>
    </fieldset>
    <footer><button class="primario" onclick={onfechar}>{$t('cfg.fechar')}</button></footer>
  </div>
</Modal>

<style>
  .col { display: flex; flex-direction: column; gap: 12px; }
  label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--texto2); }
  label.check { flex-direction: row; align-items: center; gap: 6px; color: var(--texto); font-size: 13px; }
  fieldset { border: 1px solid var(--borda); border-radius: 8px; margin: 0; padding: 8px 12px 12px; display: flex; flex-direction: column; gap: 8px; }
  legend { font-size: 12px; color: var(--texto2); padding: 0 4px; }
  .botoes { display: flex; gap: 8px; }
  button:disabled { opacity: 0.45; cursor: not-allowed; }
  footer { display: flex; justify-content: flex-end; }
</style>
