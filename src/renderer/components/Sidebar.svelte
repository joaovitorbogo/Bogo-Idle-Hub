<script lang="ts">
  import { jogos, estados, estadosStream, modo, focoId, destaqueId, editor, focar, perfisVisiveis } from '../lib/stores'
  import { t } from '../lib/i18n'
  import { corEstadoConta, corEstadoStream } from '../lib/visual'
  import IconeStream from './IconeStream.svelte'
  import type { Profile } from '../../shared/types'

  const grupos = $derived.by(() => {
    const perfis = $perfisVisiveis
    const mapa = new Map<string, Profile[]>()
    for (const p of perfis) mapa.set(p.gameId, [...(mapa.get(p.gameId) ?? []), p])
    return [...mapa.entries()].map(([gameId, lista]) => ({
      gameId, nome: $jogos.find((j) => j.id === gameId)?.nome ?? gameId, lista
    }))
  })

  function estadoStream(contaId: string | undefined) {
    return contaId ? $estadosStream[contaId]?.estado ?? 'parado' : undefined
  }

  function clicar(p: Profile): void {
    if ($modo === 'grade') destaqueId.update((id) => (id === p.id ? undefined : p.id))
    else focar(p.id)
  }
</script>

<aside>
  <div class="lista">
    {#each grupos as g (g.gameId)}
      <h3>{g.nome}</h3>
      {#each g.lista as p (p.id)}
        {@const est = $estados[p.id] ?? 'desligada'}
        {@const ativo = ($modo === 'grade' && $destaqueId === p.id) || ($modo === 'foco' && $focoId === p.id)}
        <div class="linha" class:ativo>
          <button class="perfil" onclick={() => clicar(p)} title={$modo === 'grade' ? $t('side.destacar') : p.apelido}>
            <span class="dot" style:background={corEstadoConta[est]} title={$t('estado.' + est)}></span>
            <span class="barra-cor" style:background={p.cor}></span>
            <span class="apelido">{p.apelido}</span>
            {#each ['twitch', 'kick'] as const as plat}
              {@const cid = plat === 'twitch' ? p.twitchId : p.kickId}
              {@const es = estadoStream(cid)}
              <IconeStream plataforma={plat} apagado={!cid}
                cor={es ? corEstadoStream[es] : 'var(--cinza)'}
                titulo={`${plat === 'twitch' ? 'Twitch' : 'Kick'}: ${es ? $t('stream.' + es) : $t('stream.sem_conta')}`} />
            {/each}
          </button>
          <button class="editar" onclick={() => editor.set(p.id)} title={$t('side.editar')} aria-label={$t('side.editar')}>✎</button>
        </div>
      {/each}
    {:else}
      <p class="vazio">{$t('side.vazio')}</p>
    {/each}
  </div>
  <button class="nova" onclick={() => editor.set('novo')}>{$t('side.nova')}</button>
</aside>

<style>
  aside { width: 240px; flex: none; display: flex; flex-direction: column; background: var(--painel); border-right: 1px solid var(--borda); min-height: 0; }
  .lista { flex: 1; overflow-y: auto; padding: 8px 8px 0; }
  h3 { margin: 12px 6px 4px; font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase; color: var(--texto2); font-weight: 600; }
  .linha { display: flex; align-items: center; border-radius: 6px; }
  .linha:hover { background: var(--hover); }
  .linha.ativo { background: var(--selecao); box-shadow: inset 2px 0 0 var(--acento); }
  .perfil { flex: 1; min-width: 0; display: flex; align-items: center; gap: 7px; padding: 7px 6px; background: none; border: none; color: var(--texto); text-align: left; }
  .dot { width: 9px; height: 9px; border-radius: 50%; flex: none; }
  .barra-cor { width: 3px; height: 16px; border-radius: 2px; flex: none; }
  .apelido { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .editar { background: none; border: none; color: var(--texto2); padding: 6px 8px; opacity: 0; }
  .linha:hover .editar, .editar:focus-visible { opacity: 1; }
  .editar:hover { color: var(--texto); }
  .vazio { color: var(--texto2); padding: 8px 6px; margin: 0; }
  .nova { margin: 8px; padding: 9px; border: 1px dashed var(--borda2); border-radius: 6px; background: none; color: var(--texto); }
  .nova:hover { background: var(--hover); border-color: var(--acento); }
</style>
