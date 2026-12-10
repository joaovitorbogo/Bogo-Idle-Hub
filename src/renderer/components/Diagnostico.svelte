<script lang="ts">
  // Diagnóstico de trocas: troca REAL ignorando as regras (mostra a resposta bruta) e o modo aprender.
  // O molde nunca chega aqui: só os metadados (método, host, se exige Client-Integrity).
  import type { Recompensa } from '../../shared/types'
  import { untrack } from 'svelte'
  import { IPC, type EventoAprender, type InfoMolde, type ResultadoDiagnostico } from '../../shared/ipc'
  import { dados } from '../lib/stores'
  import { apagarMolde, aprenderTroca, diagnosticar, infoMolde, listarRecompensas, ouvir } from '../lib/api'
  import { t } from '../lib/i18n'
  import { CANAL_TODOS } from '../../shared/recompensas'

  const contas = $derived($dados?.contas ?? [])
  let contaId = $state('')
  let canal = $state('')
  let lista = $state<Recompensa[] | null>(null)
  let rewardId = $state('')
  let buscando = $state(false)
  let confirmando = $state(false)
  let trocando = $state(false)
  let resultado = $state<ResultadoDiagnostico | null>(null)
  let molde = $state<InfoMolde | null>(null)
  let aviso = $state('')
  let erro = $state('')

  const conta = $derived(contas.find((c) => c.id === contaId))
  const rec = $derived(lista?.find((r) => r.id === rewardId))

  $effect(() => { if (!contaId && contas[0]) contaId = contas[0].id })
  // Só a troca de conta reinicia o formulário (mudanças nos dados, como uma regra desativada, não apagam o resultado).
  $effect(() => {
    const id = contaId
    untrack(() => {
      molde = null; lista = null; rewardId = ''; resultado = null; aviso = ''; confirmando = false
      canal = contas.find((c) => c.id === id)?.canais[0]?.slug ?? ''
    })
    if (id) void infoMolde(id).then((m) => { if (contaId === id) molde = m }).catch(() => {})
  })
  $effect(() => ouvir(IPC.aprendeu, (e: EventoAprender) => {
    if (e?.contaId !== contaId) return
    aviso = e.ok ? $t(e.integridade ? 'diag.aprendeu_int' : 'diag.aprendeu') : $t('diag.nao_aprendeu')
    if (e.ok) void infoMolde(contaId).then((m) => { molde = m }).catch(() => {})
  }))

  async function buscar() {
    if (!contaId || !canal.trim()) return
    buscando = true; erro = ''; lista = null; rewardId = ''; resultado = null
    try {
      lista = await listarRecompensas(contaId, canal.trim().toLowerCase())
      rewardId = lista.find((r) => !r.pedeTexto)?.id ?? ''
    } catch (e) { erro = (e as Error).message } finally { buscando = false }
  }
  async function trocar() {
    if (!rec) return
    if (!confirmando) { confirmando = true; return }
    confirmando = false; trocando = true; erro = ''; resultado = null
    try { resultado = await diagnosticar({ contaId, canal: canal.trim().toLowerCase(), rewardId: rec.id }) } catch (e) { erro = (e as Error).message } finally { trocando = false }
  }
  async function ensinar() {
    if (!rec) return
    erro = ''; aviso = ''
    try {
      await aprenderTroca({ contaId, canal: canal.trim().toLowerCase(), rewardId: rec.id, custo: rec.custo, titulo: rec.titulo })
      aviso = $t('diag.aprendendo')
    } catch (e) { erro = (e as Error).message }
  }
  async function apagar() {
    try { molde = await apagarMolde(contaId) } catch (e) { erro = (e as Error).message }
  }
</script>

<div class="diag">
  {#if contas.length === 0}
    <span class="mudo">{$t('diag.nenhuma')}</span>
  {:else}
    <span class="mudo">{$t('diag.aviso')}</span>
    <div class="linha">
      <label>{$t('diag.conta')}
        <select bind:value={contaId}>
          {#each contas as c (c.id)}<option value={c.id}>{c.plataforma === 'twitch' ? 'Twitch' : 'Kick'} · {c.usuario}</option>{/each}
        </select>
      </label>
      <label>{$t('regras.canal')}
        <input list="diag-canais" bind:value={canal} maxlength="40" onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void buscar() } }} />
      </label>
      <datalist id="diag-canais">
        {#each [...new Set([...(conta?.canais.map((c) => c.slug) ?? []), ...(conta?.regras.map((r) => r.canal).filter((c) => c !== CANAL_TODOS) ?? [])])] as s (s)}<option value={s}></option>{/each}
      </datalist>
      <button disabled={buscando || !canal.trim()} onclick={buscar}>{buscando ? $t('regras.buscando') : $t('regras.buscar')}</button>
    </div>
    {#if molde}
      <div class="linha molde">
        {#if molde.tem}
          <span>{$t('diag.molde')}: {molde.metodo} {molde.host}{molde.integridade ? ` · ${$t('diag.molde_int')}` : ''}</span>
          <button onclick={apagar}>{$t('diag.apagar_molde')}</button>
        {:else}<span class="mudo">{$t('diag.molde_nao')}</span>{/if}
      </div>
    {/if}
    {#if lista}
      {#if lista.length === 0}<span class="mudo">{$t('regras.nenhuma_rec')}</span>
      {:else}
        <label>{$t('diag.recompensa')}
          <select bind:value={rewardId} onchange={() => { confirmando = false }}>
            {#each lista as r (r.id)}
              <option value={r.id} disabled={r.pedeTexto}>{r.titulo} — {r.custo.toLocaleString()} {$t('regras.pts')}{r.pedeTexto ? ` (${$t('regras.pede_texto')})` : ''}</option>
            {/each}
          </select>
        </label>
        <div class="linha">
          <button class:perigo={confirmando} disabled={!rec || trocando} onclick={trocar}>{trocando ? $t('diag.trocando') : confirmando ? $t('diag.confirmar') : $t('diag.trocar')}</button>
          <button disabled={!rec} onclick={ensinar} title={$t('diag.aprender_dica')}>{$t('diag.aprender')}</button>
        </div>
      {/if}
    {/if}
    {#if aviso}<span class="ok">{aviso}</span>{/if}
    {#if erro}<span class="erro">{erro}</span>{/if}
    {#if resultado}<pre class:falhou={!resultado.ok}>{resultado.detalhe}</pre>{/if}
  {/if}
</div>

<style>
  .diag { display: flex; flex-direction: column; gap: 8px; }
  .linha { display: flex; gap: 8px; align-items: flex-end; flex-wrap: wrap; }
  label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--texto2); flex: 1; min-width: 120px; }
  .molde { font-size: 12px; align-items: center; }
  pre { margin: 0; max-height: 260px; overflow: auto; white-space: pre-wrap; word-break: break-all; font-size: 11px;
    background: rgba(0, 0, 0, 0.25); border: 1px solid var(--borda); border-left: 3px solid var(--ok, #3ddc84); border-radius: 6px; padding: 8px; user-select: text; }
  pre.falhou { border-left-color: var(--erro); }
  .mudo { color: var(--texto2); font-size: 12px; }
  .ok { color: var(--ok, #3ddc84); font-size: 12px; }
  .erro { color: var(--erro); font-size: 12px; }
  .perigo { color: var(--erro); border-color: var(--erro); }
  button:disabled { opacity: 0.45; cursor: not-allowed; }
</style>
