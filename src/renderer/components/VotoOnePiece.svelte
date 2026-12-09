<script lang="ts">
  // Vote e Ganhe do One Piece Idle: último voto e próxima tentativa em cada site (gravados pelo Hub em hub_op_voto)
  // e o login da conta no TopIdle e no idlehub.io, que o voto automático precisa.
  import { onDestroy } from 'svelte'
  import { entrarIdlehub, idlehubLogado, lerModulos, ouvir } from '../lib/api'
  import { CHAVE_OP_VOTO, SITES_VOTO_OP, statusVotoOpDe, type SiteVotoOp, type StatusVotoOp } from '../../shared/onepiece'
  import { IPC } from '../../shared/ipc'
  import { t } from '../lib/i18n'

  let { perfilId }: { perfilId: string } = $props()

  const NOME: Record<SiteVotoOp, string> = { topidle: 'TopIdle', idlehub: 'IdleHub' }
  let status = $state<StatusVotoOp>({})
  // undefined = ainda conferindo (não pisca o botão de entrar à toa).
  let logado = $state<Partial<Record<SiteVotoOp, boolean>>>({})
  let erro = $state('')

  async function atualizar() {
    try { status = statusVotoOpDe((await lerModulos(perfilId, { [CHAVE_OP_VOTO]: null }))[CHAVE_OP_VOTO]) } catch { /* tenta no próximo ciclo */ }
    for (const site of SITES_VOTO_OP) {
      try { logado = { ...logado, [site]: await idlehubLogado(perfilId, site) } } catch { /* idem */ }
    }
  }
  void atualizar()
  const ciclo = setInterval(() => void atualizar(), 10_000)
  const parar = ouvir(IPC.modulosMudou, (v: { perfilId: string; changes: Record<string, { newValue?: unknown }> }) => {
    if (v?.perfilId === perfilId && v.changes?.[CHAVE_OP_VOTO]) status = statusVotoOpDe(v.changes[CHAVE_OP_VOTO].newValue)
  })
  onDestroy(() => { clearInterval(ciclo); parar() })

  const hora = (ms: number) => new Date(ms).toLocaleString()
  function ultimo(site: SiteVotoOp): string {
    const u = status[site]?.ultimo
    return u ? `${hora(u.quando)} — ${u.ok ? '✓' : '✗'} ${u.texto}` : $t('status.nunca')
  }
  function proxima(site: SiteVotoOp): string {
    const p = status[site]?.proxima ?? 0
    return p > Date.now() ? hora(p) : $t('status.quando_houver')
  }
  const entrar = (site: SiteVotoOp) => { erro = ''; void entrarIdlehub(perfilId, site).catch((e: Error) => { erro = e.message }) }
</script>

<div class="voto">
  {#each SITES_VOTO_OP as site (site)}
    <div class="site">
      <p><strong>{NOME[site]}</strong> {$t('status.ultimo')}: {ultimo(site)} · {$t('status.proximo')}: {proxima(site)}</p>
      {#if logado[site]}
        <p class="ok">✓ {$t('op.voto_conectado', { site: NOME[site] })} <button type="button" class="link" onclick={() => entrar(site)}>{$t('status.idlehub_trocar')}</button></p>
      {:else if logado[site] === false}
        <button type="button" onclick={() => entrar(site)}>{$t('op.voto_entrar', { site: NOME[site] })}</button>
      {/if}
    </div>
  {/each}
  {#if erro}<p class="erro">{erro}</p>{/if}
</div>

<style>
  .voto { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
  .site { display: flex; flex-direction: column; gap: 3px; align-items: flex-start; }
  p { margin: 0; font-size: 12px; color: var(--texto); }
  .erro { color: var(--erro, #e5534b); }
  .ok { color: var(--ok); }
  .link { background: none !important; border: none !important; padding: 0 4px !important; color: var(--texto2) !important; text-decoration: underline; font-size: 12px; }
</style>
