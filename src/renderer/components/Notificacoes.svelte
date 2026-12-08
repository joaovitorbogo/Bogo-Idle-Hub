<script lang="ts">
  import type { Configuracoes, TipoEvento } from '../../shared/types'
  import type { ResultadoTeste } from '../../shared/ipc'
  import { testarNotificacao } from '../lib/api'
  import { t } from '../lib/i18n'

  let { cfg, gravar }: { cfg: Configuracoes; gravar: () => void } = $props()

  // Tipos que o usuário pode ligar; 'ext' avisa só os alertas das extensões.
  const TIPOS: TipoEvento[] = ['precisa_atencao', 'relogar', 'troca_falhou', 'caiu', 'erro', 'ext']
  let testando = $state(false)
  let resultado = $state<ResultadoTeste[] | null>(null)
  let erroTeste = $state('')

  async function testar() {
    testando = true; resultado = null; erroTeste = ''
    try { gravar(); resultado = await testarNotificacao() } catch (e) { erroTeste = (e as Error).message } finally { testando = false }
  }
</script>

<fieldset>
  <legend>{$t('cfg.notif')}</legend>
  <label class="check"><input type="checkbox" bind:checked={cfg.notificacoes.windows} onchange={gravar} /> {$t('cfg.notif_windows')}</label>
  <label class="check"><input type="checkbox" bind:checked={cfg.notificacoes.som} onchange={gravar} /> {$t('cfg.notif_som')}</label>
  <label>{$t('cfg.quedas')}
    <input type="number" min="1" max="20" bind:value={cfg.notificacoes.quedasPorHora} onchange={gravar} />
  </label>
  <span class="titulo">{$t('notif.tipos')}</span>
  <div class="tipos">
    {#each TIPOS as tp (tp)}
      <label class="check"><input type="checkbox" checked={!!cfg.notificacoes.tipos[tp]}
        onchange={(e) => { cfg.notificacoes.tipos[tp] = e.currentTarget.checked; gravar() }} /> {$t(`tipo.${tp}`)}</label>
    {/each}
  </div>
  <label>{$t('notif.discord')}
    <input type="url" placeholder="https://discord.com/api/webhooks/…" autocomplete="off" bind:value={cfg.notificacoes.discordWebhook} onchange={gravar} />
  </label>
  <label>{$t('notif.telegram_token')}
    <input type="password" autocomplete="off" bind:value={cfg.notificacoes.telegram!.botToken} onchange={gravar} />
  </label>
  <label>{$t('notif.telegram_chat')}
    <input autocomplete="off" bind:value={cfg.notificacoes.telegram!.chatId} onchange={gravar} />
  </label>
  <span class="mudo">{$t('notif.segredo')}</span>
  <div class="botoes">
    <button type="button" disabled={testando} onclick={testar}>{testando ? $t('notif.testando') : $t('notif.testar')}</button>
  </div>
  {#if resultado}
    {#if resultado.length === 0}<span class="mudo">{$t('notif.nenhum_canal')}</span>{/if}
    {#each resultado as r (r.canal)}
      <span class="mudo" class:erro={!r.ok}>{r.canal}: {r.ok ? $t('notif.ok') : `${$t('notif.falhou')} (${r.erro ?? ''})`}</span>
    {/each}
  {/if}
  {#if erroTeste}<span class="mudo erro">{erroTeste}</span>{/if}
</fieldset>

<style>
  fieldset { border: 1px solid var(--borda); border-radius: 8px; margin: 0; padding: 8px 12px 12px; display: flex; flex-direction: column; gap: 8px; }
  legend { font-size: 12px; color: var(--texto2); padding: 0 4px; }
  label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--texto2); }
  label.check { flex-direction: row; align-items: center; gap: 6px; color: var(--texto); font-size: 13px; }
  .titulo { font-size: 12px; color: var(--texto2); }
  .tipos { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 12px; }
  .mudo { font-size: 12px; color: var(--texto2); }
  .erro { color: #ff6b6b; }
  .botoes { display: flex; gap: 8px; }
</style>
