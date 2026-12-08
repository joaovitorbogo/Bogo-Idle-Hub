<script lang="ts">
  import type { Profile } from '../../shared/types'
  import { dados, jogos, estados } from '../lib/stores'
  import { acaoPerfil } from '../lib/api'
  import { t } from '../lib/i18n'
  import { corEstadoConta } from '../lib/visual'

  let { perfil }: { perfil: Profile } = $props()
  const est = $derived($estados[perfil.id] ?? 'desligada')
  const jogo = $derived($jogos.find((j) => j.id === perfil.gameId))
  const vinculos = $derived((['twitch', 'kick'] as const).filter((p) => jogo?.urlVinculo?.[p]))

  const agir = (acao: Parameters<typeof acaoPerfil>[0]['acao'], arg?: string | number) =>
    void acaoPerfil({ perfilId: perfil.id, acao, arg }).catch((e) => console.error(e))
</script>

<div class="barra">
  <span class="dot" style:background={corEstadoConta[est]}></span>
  <strong>{perfil.apelido}</strong>
  <span class="estado">{$t('estado.' + est)}</span>
  <span class="esp"></span>
  <button onclick={() => agir('recarregar')}>⟳ {$t('barra.recarregar')}</button>
  <button disabled title={$t('em_breve') + ' — ' + $t('barra.extensoes')}>🧩 {$t('barra.extensoes')}</button>
  {#each perfil.abasExtras as aba, i (i)}
    <button onclick={() => agir('abrirAba', i)} title={aba.url}>{aba.titulo}</button>
  {/each}
  {#each vinculos as p (p)}
    <button onclick={() => agir('abrirVinculo', p)}>🔗 {$t('barra.vinculo')} {p === 'twitch' ? 'Twitch' : 'Kick'}</button>
  {/each}
  <button onclick={() => agir('devtools')}>{$t('barra.devtools')}</button>
</div>

<style>
  .barra { height: 40px; box-sizing: border-box; flex: none; display: flex; align-items: center; gap: 6px; padding: 0 10px; background: var(--painel); border-bottom: 1px solid var(--borda); overflow: hidden; white-space: nowrap; }
  .dot { width: 9px; height: 9px; border-radius: 50%; }
  .estado { color: var(--texto2); font-size: 12px; }
  .esp { flex: 1; }
  button { padding: 4px 9px; font-size: 12px; background: var(--campo); border: 1px solid var(--borda); border-radius: 5px; color: var(--texto); }
  button:hover:not(:disabled) { border-color: var(--acento); }
  button:disabled { opacity: 0.45; cursor: not-allowed; }
</style>
