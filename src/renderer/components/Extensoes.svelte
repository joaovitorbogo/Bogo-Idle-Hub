<script lang="ts">
  import { dados } from '../lib/stores'
  import { instalarExtensao, removerExtensao } from '../lib/api'
  import { t } from '../lib/i18n'

  let erro = $state('')
  let aviso = $state('')
  let ocupado = $state(false)
  let confirmando = $state<string | undefined>(undefined)
  // .zip usa o Expand-Archive do PowerShell: só no Windows.
  const windows = navigator.userAgent.includes('Windows')

  const usos = (id: string) => $dados?.perfis.filter((p) => p.extensoes.includes(id)).length ?? 0

  async function instalar(zip: boolean) {
    erro = ''; aviso = ''; ocupado = true
    try {
      const info = await instalarExtensao(zip)
      if (info) aviso = $t('ext.instalada', { nome: info.nome, versao: info.versao })
    } catch (e) { erro = (e as Error).message } finally { ocupado = false }
  }
  async function remover(id: string) {
    if (confirmando !== id) { confirmando = id; return }
    confirmando = undefined; erro = ''; aviso = ''
    try { await removerExtensao(id) } catch (e) { erro = (e as Error).message }
  }
</script>

<div class="col">
  {#each $dados?.extensoes ?? [] as x (x.id)}
    <div class="linha">
      <span class="nome" title={x.pasta}>{x.nome}</span>
      <span class="mudo">v{x.versao} · {$t('ext.contas', { n: usos(x.id) })}</span>
      <span class="esp"></span>
      <button class="perigo" onclick={() => remover(x.id)}>{confirmando === x.id ? $t('ext.confirmar_remover') : $t('ext.remover')}</button>
    </div>
  {:else}
    <span class="mudo">{$t('editor.sem_extensoes')}</span>
  {/each}
  <div class="botoes">
    <button disabled={ocupado} onclick={() => instalar(false)}>{$t('ext.instalar_pasta')}</button>
    {#if windows}<button disabled={ocupado} onclick={() => instalar(true)}>{$t('ext.instalar_zip')}</button>{/if}
  </div>
  <span class="mudo">{$t('ext.dica')}</span>
  {#if aviso}<span class="ok">{aviso}</span>{/if}
  {#if erro}<p class="erro">{erro}</p>{/if}
</div>

<style>
  .col { display: flex; flex-direction: column; gap: 8px; }
  .linha { display: flex; align-items: center; gap: 8px; }
  .nome { font-size: 13px; }
  .esp { flex: 1; }
  .botoes { display: flex; gap: 8px; }
  .mudo { color: var(--texto2); font-size: 12px; }
  .ok { color: var(--ok, #3ddc84); font-size: 12px; }
  .erro { color: var(--erro); margin: 0; font-size: 12px; }
  .perigo { color: var(--erro); border-color: var(--erro); }
  button:disabled { opacity: 0.45; cursor: not-allowed; }
</style>
