<script lang="ts">
  import type { Profile } from '../../shared/types'
  import { dados, jogos, estados, estadosStream, eventos, ligadoDesde, perf, resumo, focar } from '../lib/stores'
  import { t } from '../lib/i18n'
  import { JOGO_POKEIDLE } from '../../shared/modulos'
  import { corEstadoConta, corEstadoStream, duracao, horaLocal, numero } from '../lib/visual'
  import IconeStream from './IconeStream.svelte'
  import { acaoPerfil, kickLogin } from '../lib/api'

  let { perfil }: { perfil: Profile } = $props()

  let agora = $state(Date.now())
  $effect(() => { const i = setInterval(() => { agora = Date.now() }, 30_000); return () => clearInterval(i) })

  const est = $derived($estados[perfil.id] ?? 'desligada')
  const temCockpit = $derived(perfil.gameId === JOGO_POKEIDLE && perfil.modulos?.rotomSniper === true)
  const desde = $derived($ligadoDesde[perfil.id])
  const uso = $derived($perf?.porPerfil[perfil.id])
  const quedas = $derived($resumo?.porPerfil[perfil.id]?.quedas ?? 0)
  const jogo = $derived($jogos.find((j) => j.id === perfil.gameId)?.nome ?? perfil.gameId)
  const recentes = $derived($eventos.filter((e) => e.perfilId === perfil.id).slice(0, 5))
  const contas = $derived(
    ([['twitch', perfil.twitchId], ['kick', perfil.kickId]] as const)
      .flatMap(([plat, id]) => {
        const c = $dados?.contas.find((x) => x.id === id)
        return c ? [{ plat, conta: c, st: $estadosStream[c.id] }] : []
      })
  )
</script>

<div class="cartao" role="button" tabindex="0" style:--cor={perfil.cor} class:desligada={est === 'desligada'}
  onclick={() => focar(perfil.id)}
  onkeydown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); focar(perfil.id) } }}>
    <header>
      <span class="dot" style:background={corEstadoConta[est]}></span>
      <strong>{perfil.apelido}</strong>
      <span class="jogo">{jogo}</span>
      <span class="estado" style:color={corEstadoConta[est]}>{$t('estado.' + est)}</span>
      {#if temCockpit}
        <button type="button" class="cockpit" title={$t('cockpit.dica')}
          onclick={(e) => { e.stopPropagation(); void acaoPerfil({ perfilId: perfil.id, acao: 'cockpit' }).catch((x) => console.error(x)) }}>🎯 {$t('cockpit.abrir')}</button>
      {/if}
    </header>

    <div class="metricas">
      <span>{desde ? $t('perfil.ligado', { tempo: duracao(agora - desde) }) : $t('perfil.desligado')}</span>
      <span class:alerta={quedas > 0}>{$t(quedas === 1 ? 'perfil.queda_um' : 'perfil.quedas', { n: quedas })}</span>
      <span>{uso ? `${uso.ramMB} MB · ${uso.cpu}%` : '—'}</span>
    </div>

    <div class="contas">
      {#each contas as { plat, conta, st } (conta.id)}
        <div class="conta">
          <IconeStream plataforma={plat} cor={corEstadoStream[st?.estado ?? 'parado']} titulo={$t('stream.' + (st?.estado ?? 'parado'))} />
          <span class="usuario">{conta.usuario}</span>
          {#if plat === 'kick' && (st?.estado === 'precisa_atencao' || st?.estado === 'relogar')}
            <button type="button" class="resolver" title={$t('perfil.resolver_dica')}
              onclick={(e) => { e.stopPropagation(); void kickLogin(conta.id).catch(() => {}) }}>{$t('perfil.resolver')}</button>
          {/if}
          {#each st?.canais ?? [] as c (c.slug)}
            <span class="canal" class:vivo={c.aoVivo} title={c.aoVivo ? 'ao vivo' : 'offline'}>
              {c.slug}{c.assistindo ? ' ▶' : ''} <b>{numero(c.saldo)}</b>
            </span>
          {/each}
        </div>
      {:else}
        <div class="conta mudo">{$t('perfil.sem_contas')}</div>
      {/each}
      <div class="conta mudo">{$t('perfil.proxima')}: {$t('perfil.nenhuma')}</div>
    </div>

    <div class="eventos">
      {#each recentes as e (e.ts + e.tipo + e.texto)}
        <div class="ev" title={e.texto}><time>{horaLocal(e.ts)}</time> <span class={'tipo ' + e.tipo}>{e.texto}</span></div>
      {:else}
        <div class="ev mudo">{$t('perfil.sem_eventos')}</div>
      {/each}
    </div>
</div>

<style>
  .cartao { display: flex; flex-direction: column; gap: 10px; padding: 12px; color: var(--texto); cursor: pointer; background: var(--painel); border: 1px solid var(--borda); border-top: 3px solid var(--cor); border-radius: 8px; min-width: 0; }
  .cartao:hover { border-color: var(--borda2); border-top-color: var(--cor); }
  .cartao.desligada { opacity: 0.65; }
  .cartao:focus-visible { outline: 2px solid var(--acento); outline-offset: 1px; }
  header { display: flex; align-items: center; gap: 8px; }
  header strong { font-size: 14px; }
  .dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
  .jogo { color: var(--texto2); font-size: 12px; }
  .estado { margin-left: auto; font-size: 12px; font-weight: 600; }
  .metricas { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 12px; color: var(--texto2); font-variant-numeric: tabular-nums; }
  .alerta { color: var(--aviso); }
  .contas { display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
  .conta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .usuario { font-weight: 600; }
  .cockpit { font-size: 11px; padding: 1px 8px; }
  .resolver { font-size: 11px; padding: 1px 8px; color: var(--aviso); border-color: var(--aviso); }
  .canal { color: var(--texto2); }
  .canal.vivo { color: var(--texto); }
  .canal b { color: var(--ok); font-variant-numeric: tabular-nums; }
  .mudo { color: var(--texto2); }
  .eventos { border-top: 1px solid var(--borda); padding-top: 8px; display: flex; flex-direction: column; gap: 2px; font-size: 11.5px; }
  .ev { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  time { color: var(--texto2); font-variant-numeric: tabular-nums; margin-right: 4px; }
  .tipo.caiu, .tipo.erro, .tipo.precisa_atencao, .tipo.troca_falhou { color: var(--erro); }
  .tipo.recarregou, .tipo.relogar { color: var(--aviso); }
  .tipo.conectada, .tipo.voltou, .tipo.troca_ok { color: var(--ok); }
</style>
