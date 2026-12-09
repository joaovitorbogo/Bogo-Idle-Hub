<script lang="ts">
  import { onDestroy } from 'svelte'
  import { entrarIdlehub, idlehubLogado, lerModulos, testarVoto } from '../lib/api'
  import { t } from '../lib/i18n'

  let { perfilId }: { perfilId: string } = $props()

  interface Resultado { quando: number; ok?: boolean; texto: string }
  let votoUltimo = $state<Resultado | null>(null)
  let votoProxima = $state(0)
  let passeUltimo = $state<Resultado | null>(null)
  let passeProxima = $state(0)
  let erro = $state('')
  let aviso = $state('')
  let testando = $state(false)
  // undefined = ainda conferindo (não pisca o botão de entrar à toa).
  let logado = $state<boolean | undefined>()

  async function atualizar() {
    try {
      const r = await lerModulos(perfilId, { voto_ultimo: null, voto_proxima: 0, passe_ultimo: null, passe_proxima: 0 })
      votoUltimo = (r.voto_ultimo as Resultado | null) ?? null
      votoProxima = Number(r.voto_proxima) || 0
      passeUltimo = (r.passe_ultimo as Resultado | null) ?? null
      passeProxima = Number(r.passe_proxima) || 0
    } catch { /* o painel tenta de novo no próximo ciclo */ }
    try { logado = await idlehubLogado(perfilId) } catch { /* idem */ }
  }
  void atualizar()
  const ciclo = setInterval(() => void atualizar(), 5000)
  onDestroy(() => clearInterval(ciclo))

  const hora = (ms: number) => new Date(ms).toLocaleString()
  const ultimo = (r: Resultado | null) => r ? `${hora(r.quando)} — ${r.ok === false ? '✗ ' : r.ok ? '✓ ' : ''}${r.texto}` : $t('status.nunca')
  const proxima = (ms: number) => ms > Date.now() ? hora(ms) : $t('status.quando_houver')
  const entrar = () => { erro = ''; void entrarIdlehub(perfilId).catch((e: Error) => { erro = e.message }) }
  const semPrefixo = (e: unknown) => (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
  async function testar() {
    erro = ''; aviso = ''; testando = true
    try { aviso = $t('status.testando_voto', { nick: (await testarVoto(perfilId)).nick }) } catch (e) { erro = semPrefixo(e) } finally { testando = false }
  }
</script>

<div class="status">
  <p><strong>{$t('status.voto')}</strong> {$t('status.ultimo')}: {ultimo(votoUltimo)} · {$t('status.proximo')}: {proxima(votoProxima)}
    <button type="button" class="testar" disabled={testando} title={$t('status.testar_voto_dica')} onclick={testar}>🧪 {$t('status.testar_voto')}</button></p>
  {#if aviso}<p class="mudo">{aviso}</p>{/if}
  <p><strong>{$t('status.passe')}</strong> {$t('status.ultimo')}: {ultimo(passeUltimo)} · {$t('status.proximo')}: {proxima(passeProxima)}</p>
  {#if logado}
    <p class="ok">✓ {$t('status.idlehub_ok')} <button type="button" class="link" onclick={entrar}>{$t('status.idlehub_trocar')}</button></p>
  {:else if logado === false}
    <button type="button" onclick={entrar}>{$t('status.entrar_idlehub')}</button>
    <span class="mudo">{$t('status.entrar_dica')}</span>
  {/if}
  {#if erro}<p class="erro">{erro}</p>{/if}
</div>

<style>
  .status { display: flex; flex-direction: column; gap: 4px; align-items: flex-start; }
  p { margin: 0; font-size: 12px; }
  .mudo { color: var(--texto2); font-size: 12px; }
  .erro { color: var(--erro, #e5534b); }
  .ok { color: var(--ok); }
  .testar { font-size: 11px; padding: 1px 8px; margin-left: 6px; }
  .link { background: none !important; border: none !important; padding: 0 4px !important; color: var(--texto2) !important; text-decoration: underline; font-size: 12px; }
</style>
