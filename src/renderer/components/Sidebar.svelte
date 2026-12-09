<script lang="ts">
  // Barra lateral: Início/Atividade, "Meus jogos" com as contas de cada jogo, Farming, Extensões e Configurações.
  // Recolhida, mostra só os ícones (lembrado neste computador).
  import { abas, abaAtual, dados, destaqueId, editor, estados, estadosStream, focar, focoId, irPara, jogos, modo, novidades, pagina, perf, sidebarRecolhida } from '../lib/stores'
  import { t } from '../lib/i18n'
  import { corEstadoConta } from '../lib/visual'
  import Icone, { type NomeIcone } from './Icone.svelte'
  import IconeStream from './IconeStream.svelte'
  import type { Profile } from '../../shared/types'

  const recolhida = $derived($sidebarRecolhida)
  // Jogos abertos na lista (o do jogo em vigor sempre aberto).
  let abertos = $state<Record<string, boolean>>({})
  const ram = (mb?: number) => (mb === undefined ? '' : mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`)
  const iniciais = (nome: string) => nome.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || '?'
  const perfisDo = (gameId: string) => ($dados?.perfis ?? []).filter((p) => p.gameId === gameId)
  const icone = (gameId: string) => $jogos.find((j) => j.id === gameId)?.icone ?? ''
  const jogoAtual = $derived($abaAtual ?? ($abas.length === 1 ? $abas[0].gameId : undefined))

  const livesDe = (plat: 'twitch' | 'kick') => ($dados?.contas ?? []).filter((c) => c.plataforma === plat)
    .reduce((n, c) => n + ($estadosStream[c.id]?.canais.filter((x) => x.assistindo).length ?? 0), 0)
  const temPlat = (plat: 'twitch' | 'kick') => ($dados?.contas ?? []).some((c) => c.plataforma === plat)

  function abrirJogo(gameId: string): void {
    abertos[gameId] = jogoAtual === gameId && $pagina === 'jogo' ? !(abertos[gameId] ?? true) : true
    irPara('jogo', $abas.length > 1 ? gameId : undefined)
  }
  function abrirConta(p: Profile): void {
    if ($pagina === 'jogo' && ($modo === 'grade' || $modo === 'colunas')) {
      if ($abas.length > 1) irPara('jogo', p.gameId)
      destaqueId.update((id) => (id === p.id ? undefined : p.id))
    } else focar(p.id)
  }
  const ativoConta = (p: Profile) => $pagina === 'jogo' && (($modo === 'foco' && $focoId === p.id) || (($modo === 'grade' || $modo === 'colunas') && $destaqueId === p.id))
  const NAV: { p: 'inicio' | 'atividade'; icone: NomeIcone; rotulo: string }[] = [
    { p: 'inicio', icone: 'inicio', rotulo: 'nav.inicio' },
    { p: 'atividade', icone: 'sino', rotulo: 'nav.atividade' }
  ]
</script>

<aside class:recolhida>
  <div class="marca">
    {#if !recolhida}<span class="logo">◆</span><strong>Bogo Idle Hub</strong>{/if}
    <button class="ico" onclick={() => sidebarRecolhida.update((v) => !v)} title={$t(recolhida ? 'nav.expandir' : 'nav.recolher')} aria-label={$t(recolhida ? 'nav.expandir' : 'nav.recolher')}><Icone nome="recolher" /></button>
  </div>

  <nav class="rolagem">
    {#each NAV as n (n.p)}
      <button class="item" class:ativo={$pagina === n.p} onclick={() => irPara(n.p)} title={$t(n.rotulo)}>
        <Icone nome={n.icone} tamanho={17} />
        {#if !recolhida}<span class="rot">{$t(n.rotulo)}</span>{/if}
        {#if n.p === 'atividade' && $novidades > 0}<span class="badge">{$novidades > 99 ? '99+' : $novidades}</span>{/if}
      </button>
    {/each}

    <div class="secao">
      {#if !recolhida}<span>{$t('nav.meus_jogos')}</span>{/if}
      <button class="ico" onclick={() => editor.set('novo')} title={$t('side.nova')} aria-label={$t('side.nova')}><Icone nome="mais" tamanho={14} /></button>
    </div>
    {#each $abas as a (a.gameId)}
      {@const perfis = perfisDo(a.gameId)}
      {@const ligadas = perfis.filter((p) => p.ligado).length}
      {@const aberto = abertos[a.gameId] ?? jogoAtual === a.gameId}
      <div class="jogo" class:aberto={aberto && !recolhida}>
        <button class="item" class:ativo={$pagina === 'jogo' && jogoAtual === a.gameId} onclick={() => abrirJogo(a.gameId)} title={a.nome}>
          {#if icone(a.gameId)}<img class="icone-jogo" src={icone(a.gameId)} alt="" />{:else}<span class="icone-jogo letra">{a.nome[0]}</span>{/if}
          {#if !recolhida}
            <span class="rot">{a.nome}</span>
            <span class="cont">{ligadas}/{perfis.length}</span>
            <span class="seta" class:girada={aberto}><Icone nome="seta" tamanho={13} /></span>
          {/if}
        </button>
        {#if aberto && !recolhida}
          <div class="contas">
            {#each perfis as p (p.id)}
              {@const est = $estados[p.id] ?? 'desligada'}
              <div class="conta" class:ativo={ativoConta(p)} class:desligada={!p.ligado}>
                <button class="corpo" onclick={() => abrirConta(p)} title={$modo === 'grade' || $modo === 'colunas' ? $t('side.destacar') : p.apelido}>
                  <span class="avatar" style:background={p.cor}>{iniciais(p.apelido)}<i style:background={corEstadoConta[est]}></i></span>
                  <span class="txt">
                    <span class="apelido">{p.apelido}</span>
                    <span class="sub">{$t('estado.' + est)}{$perf?.porPerfil[p.id] ? ` · ${ram($perf.porPerfil[p.id].ramMB)}` : ''}</span>
                  </span>
                </button>
                <button class="ico editar" onclick={() => editor.set(p.id)} title={$t('side.editar')} aria-label={$t('side.editar')}><Icone nome="lapis" tamanho={13} /></button>
              </div>
            {/each}
            <button class="nova" onclick={() => editor.set('novo')}><Icone nome="mais" tamanho={13} /> {$t('nav.nova_conta')}</button>
          </div>
        {/if}
      </div>
    {:else}
      {#if !recolhida}<button class="nova solta" onclick={() => editor.set('novo')}><Icone nome="mais" tamanho={13} /> {$t('nav.nova_conta')}</button>{/if}
    {/each}

    {#if temPlat('twitch') || temPlat('kick')}
      <div class="secao">{#if !recolhida}<span>{$t('nav.farming')}</span>{/if}</div>
      {#each ['twitch', 'kick'] as const as plat (plat)}
        {#if temPlat(plat)}
          {@const n = livesDe(plat)}
          <button class="item" onclick={() => irPara('inicio')} title={plat === 'twitch' ? 'Twitch' : 'Kick'}>
            <IconeStream plataforma={plat} cor={n > 0 ? 'var(--ok)' : 'var(--texto2)'} titulo="" />
            {#if !recolhida}<span class="rot">{plat === 'twitch' ? 'Twitch' : 'Kick'}</span><span class="cont">{$t('rel.lives', { n })}</span>{/if}
          </button>
        {/if}
      {/each}
    {/if}
  </nav>

  <div class="baixo">
    <button class="item" class:ativo={$pagina === 'extensoes'} onclick={() => irPara('extensoes')} title={$t('nav.extensoes')}>
      <Icone nome="peca" tamanho={17} />{#if !recolhida}<span class="rot">{$t('nav.extensoes')}</span>{/if}
    </button>
    <button class="item" class:ativo={$pagina === 'configuracoes'} onclick={() => irPara('configuracoes')} title={$t('topo.config')}>
      <Icone nome="engrenagem" tamanho={17} />{#if !recolhida}<span class="rot">{$t('topo.config')}</span>{/if}
    </button>
  </div>
</aside>

<style>
  aside { width: 256px; flex: none; display: flex; flex-direction: column; background: var(--painel); border-right: 1px solid var(--borda); min-height: 0; padding: 10px 10px 8px; gap: 4px; transition: width 0.12s; }
  aside.recolhida { width: 60px; padding-inline: 8px; }
  .marca { display: flex; align-items: center; gap: 8px; padding: 4px 4px 10px 8px; min-height: 36px; }
  .recolhida .marca { justify-content: center; padding-left: 4px; }
  .logo { color: var(--acento); font-size: 16px; }
  .marca strong { flex: 1; font-size: 15px; letter-spacing: 0.01em; white-space: nowrap; }
  .rolagem { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; display: flex; flex-direction: column; gap: 2px; }
  .item { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 36px; padding: 0 10px !important; border: none !important; border-radius: 8px !important; background: none !important; color: var(--texto2) !important; text-align: left; position: relative; }
  .recolhida .item { justify-content: center; padding: 0 !important; }
  .item:hover { background: var(--hover) !important; color: var(--texto) !important; }
  .item.ativo { background: var(--selecao) !important; color: var(--texto) !important; }
  .item.ativo::before { content: ''; position: absolute; left: -10px; top: 8px; bottom: 8px; width: 3px; border-radius: 2px; background: var(--acento); }
  .recolhida .item.ativo::before { left: -8px; }
  .rot { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13.5px; }
  .cont { color: var(--texto2); font-size: 11.5px; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .badge { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--acento); color: #fff; font-size: 11px; display: inline-flex; align-items: center; justify-content: center; }
  .recolhida .badge { position: absolute; top: 2px; right: 2px; min-width: 15px; height: 15px; font-size: 9.5px; padding: 0 3px; }
  .secao { display: flex; align-items: center; justify-content: space-between; padding: 14px 6px 4px 10px; color: var(--texto2); font-size: 12px; }
  .recolhida .secao { justify-content: center; padding: 10px 0 2px; }
  .ico { display: inline-flex; align-items: center; justify-content: center; background: none !important; border: none !important; color: var(--texto2) !important; padding: 5px !important; border-radius: 6px !important; }
  .ico:hover { color: var(--texto) !important; background: var(--hover) !important; }
  .jogo.aberto { background: var(--cartao); border: 1px solid var(--borda); border-radius: 10px; padding: 2px; }
  .icone-jogo { width: 20px; height: 20px; border-radius: 50%; flex: none; object-fit: cover; }
  .letra { display: inline-flex; align-items: center; justify-content: center; background: var(--acento); color: #fff; font-size: 11px; font-weight: 700; }
  .seta { display: inline-flex; transition: transform 0.12s; }
  .seta.girada { transform: rotate(90deg); }
  .contas { display: flex; flex-direction: column; gap: 1px; padding: 2px 0 4px; }
  .conta { display: flex; align-items: center; border-radius: 8px; }
  .conta:hover { background: var(--hover); }
  .conta.ativo { background: var(--selecao); }
  .conta.desligada { opacity: 0.55; }
  .corpo { flex: 1; min-width: 0; display: flex; align-items: center; gap: 9px; padding: 5px 6px 5px 10px !important; background: none !important; border: none !important; color: var(--texto) !important; text-align: left; }
  .avatar { position: relative; width: 26px; height: 26px; border-radius: 50%; flex: none; display: inline-flex; align-items: center; justify-content: center; font-size: 10.5px; font-weight: 700; color: #fff; text-shadow: 0 1px 2px rgba(0,0,0,.4); }
  .avatar i { position: absolute; right: -1px; bottom: -1px; width: 9px; height: 9px; border-radius: 50%; border: 2px solid var(--cartao); }
  .txt { min-width: 0; display: flex; flex-direction: column; line-height: 1.25; }
  .apelido { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sub { font-size: 11.5px; color: var(--texto2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .editar { opacity: 0; margin-right: 4px; }
  .conta:hover .editar, .editar:focus-visible { opacity: 1; }
  .nova { display: flex; align-items: center; gap: 8px; padding: 6px 12px !important; background: none !important; border: none !important; color: var(--texto2) !important; font-size: 12.5px; border-radius: 8px !important; }
  .nova:hover { color: var(--texto) !important; background: var(--hover) !important; }
  .nova.solta { border: 1px dashed var(--borda2) !important; margin-top: 4px; }
  .baixo { border-top: 1px solid var(--borda); padding-top: 6px; display: flex; flex-direction: column; gap: 2px; }
</style>
