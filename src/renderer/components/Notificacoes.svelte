<script lang="ts">
  import type { Configuracoes, TipoEvento } from '../../shared/types'
  import type { ResultadoTeste } from '../../shared/ipc'
  import { dados } from '../lib/stores'
  import { definirSegredoNotif, testarNotificacao } from '../lib/api'
  import { t } from '../lib/i18n'

  let { cfg, gravar }: { cfg: Configuracoes; gravar: () => void } = $props()

  // Tipos que o usuário pode ligar; 'ext' avisa só os alertas das extensões.
  const TIPOS: TipoEvento[] = ['precisa_atencao', 'relogar', 'troca_falhou', 'caiu', 'erro', 'ext']
  let testando = $state(false)
  let resultado = $state<ResultadoTeste[] | null>(null)
  let erroTeste = $state('')

  // Os segredos ficam só no cofre: o painel nunca os recebe de volta, só sabe se estão configurados.
  let novoDiscord = $state(''); let novoToken = $state(''); let erroSegredo = $state('')
  const cofreOk = $derived($dados?.cofreOk !== false)
  const discordOk = $derived(!!$dados?.config.notificacoes.discordConfigurado)
  const telegramOk = $derived(!!$dados?.config.notificacoes.telegramConfigurado)
  async function segredo(canal: 'discord' | 'telegram', valor: string | null) {
    erroSegredo = ''
    try {
      await definirSegredoNotif(canal, valor)
      if (canal === 'discord') novoDiscord = ''; else novoToken = ''
    } catch (e) { erroSegredo = (e as Error).message }
  }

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
  {#if !cofreOk}<span class="mudo erro">{$t('notif.sem_cofre')}</span>{/if}
  <div class="segredo">
    <span class="titulo">{$t('notif.discord')}</span>
    {#if discordOk}<span class="mudo">{$t('notif.configurado')}</span>{/if}
    <input type="url" placeholder="https://discord.com/api/webhooks/…" autocomplete="off" bind:value={novoDiscord} />
    <div class="botoes">
      <button type="button" disabled={!novoDiscord.trim()} onclick={() => segredo('discord', novoDiscord)}>{discordOk ? $t('notif.trocar') : $t('notif.salvar')}</button>
      {#if discordOk}<button type="button" onclick={() => segredo('discord', null)}>{$t('notif.remover')}</button>{/if}
    </div>
  </div>
  <div class="segredo">
    <span class="titulo">{$t('notif.telegram_token')}</span>
    {#if telegramOk}<span class="mudo">{$t('notif.configurado')}</span>{/if}
    <input type="password" autocomplete="off" bind:value={novoToken} />
    <div class="botoes">
      <button type="button" disabled={!novoToken.trim()} onclick={() => segredo('telegram', novoToken)}>{telegramOk ? $t('notif.trocar') : $t('notif.salvar')}</button>
      {#if telegramOk}<button type="button" onclick={() => segredo('telegram', null)}>{$t('notif.remover')}</button>{/if}
    </div>
  </div>
  <label>{$t('notif.telegram_chat')}
    <input autocomplete="off" bind:value={cfg.notificacoes.telegramChatId} onchange={gravar} />
  </label>
  {#if erroSegredo}<span class="mudo erro">{erroSegredo}</span>{/if}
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
  .segredo { display: flex; flex-direction: column; gap: 4px; }
  .botoes { display: flex; gap: 8px; }
</style>
