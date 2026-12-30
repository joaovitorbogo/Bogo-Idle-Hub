<script lang="ts">
  import { onDestroy } from 'svelte'
  import { entrarIdlehub, idlehubLogado, lerModulos } from '../lib/api'
  import { t } from '../lib/i18n'

  let { perfilId }: { perfilId: string } = $props()

  interface Resultado { quando: number; ok?: boolean; texto: string }
  let votoUltimo = $state<Resultado | null>(null)
  let votoProxima = $state(0)
  let passeUltimo = $state<Resultado | null>(null)
  let passeProxima = $state(0)
  let pvpUltimo = $state<Resultado | null>(null)
  let erro = $state('')
  // undefined = ainda conferindo (não pisca o botão de entrar à toa).
  let logado = $state<boolean | undefined>()

  async function atualizar() {
    try {
      const r = await lerModulos(perfilId, { voto_ultimo: null, voto_proxima: 0, passe_ultimo: null, passe_proxima: 0, hub_pvp_ultimo: null })
      votoUltimo = (r.voto_ultimo as Resultado | null) ?? null
      votoProxima = Number(r.voto_proxima) || 0
      passeUltimo = (r.passe_ultimo as Resultado | null) ?? null
      passeProxima = Number(r.passe_proxima) || 0
      pvpUltimo = (r.hub_pvp_ultimo as Resultado | null) ?? null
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
</script>

<div class="status">
  <p><strong>{$t('status.voto')}</strong> {$t('status.ultimo')}: {ultimo(votoUltimo)} · {$t('status.proximo')}: {proxima(votoProxima)}</p>
  <p><strong>{$t('status.passe')}</strong> {$t('status.ultimo')}: {ultimo(passeUltimo)} · {$t('status.proximo')}: {proxima(passeProxima)}</p>
  <p><strong>{$t('status.pvp')}</strong> {$t('status.ultimo')}: {ultimo(pvpUltimo)}</p>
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
  .link { background: none !important; border: none !important; padding: 0 4px !important; color: var(--texto2) !important; text-decoration: underline; font-size: 12px; }
</style>
