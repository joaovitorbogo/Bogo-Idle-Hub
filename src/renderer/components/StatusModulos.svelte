<script lang="ts">
  import { onDestroy } from 'svelte'
  import { entrarIdlehub, lerModulos } from '../lib/api'
  import { t } from '../lib/i18n'

  let { perfilId }: { perfilId: string } = $props()

  interface Resultado { quando: number; ok?: boolean; texto: string }
  let votoUltimo = $state<Resultado | null>(null)
  let votoProxima = $state(0)
  let passeUltimo = $state<Resultado | null>(null)
  let passeProxima = $state(0)
  let erro = $state('')

  async function atualizar() {
    try {
      const r = await lerModulos(perfilId, { voto_ultimo: null, voto_proxima: 0, passe_ultimo: null, passe_proxima: 0 })
      votoUltimo = (r.voto_ultimo as Resultado | null) ?? null
      votoProxima = Number(r.voto_proxima) || 0
      passeUltimo = (r.passe_ultimo as Resultado | null) ?? null
      passeProxima = Number(r.passe_proxima) || 0
    } catch { /* o painel tenta de novo no próximo ciclo */ }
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
  <button type="button" onclick={entrar}>{$t('status.entrar_idlehub')}</button>
  <span class="mudo">{$t('status.entrar_dica')}</span>
  {#if erro}<p class="erro">{erro}</p>{/if}
</div>

<style>
  .status { display: flex; flex-direction: column; gap: 4px; align-items: flex-start; }
  p { margin: 0; font-size: 12px; }
  .mudo { color: var(--texto2); font-size: 12px; }
  .erro { color: var(--erro, #e5534b); }
</style>
