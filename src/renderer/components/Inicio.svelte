<script lang="ts">
  // Tela Início: faixa de situação com os cartões (contas, Twitch, Kick, extensões, atividade), resumo das contas
  // com as estatísticas da sessão de hunt, monitor de CPU/RAM e o farming de hoje com as lives que estão tocando.
  import type { PartesMemoria } from '../../shared/ipc'
  import { JOGO_POKEIDLE } from '../../shared/modulos'
  import { RELATORIO_PADRAO } from '../../shared/sessao-jogo'
  import { onDestroy } from 'svelte'
  import { dados, estados, estadosStream, estatisticas, focar, historicoPerf, irPara, jogos, novidades, perf, plataformas, resumo } from '../lib/stores'
  import { textoDuracao, TIPOS_BUFF, type Parceiro } from '../../shared/buffs'
  import { t } from '../lib/i18n'
  import { corEstadoConta, duracao, numero } from '../lib/visual'
  import CartaoSessao from './CartaoSessao.svelte'
  import ZerarSessao from './ZerarSessao.svelte'
  import IconeStream from './IconeStream.svelte'
  import Icone from './Icone.svelte'

  let { relatorioAberto, onrelatorio, onpassar }: { relatorioAberto: boolean; onrelatorio: () => void; onpassar: () => void } = $props()

  const ram = (mb?: number) => (mb === undefined ? '—' : mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`)
  const perfis = $derived($dados?.perfis ?? [])
  const ligados = $derived(perfis.filter((p) => p.ligado))
  const comProblema = $derived(ligados.filter((p) => ['precisa_atencao', 'sem_conexao'].includes($estados[p.id] ?? '')).length)
  const cfg = $derived($dados?.config.relatorio ?? RELATORIO_PADRAO)

  const plat = (pl: 'twitch' | 'kick') => {
    const contas = ($dados?.contas ?? []).filter((c) => c.plataforma === pl)
    const canais = contas.flatMap((c) => ($estadosStream[c.id]?.canais ?? []).filter((x) => x.assistindo).map((x) => ({ ...x, conta: c.usuario, contaId: c.id })))
    const pontos = contas.reduce((n, c) => n + ($resumo?.porConta[c.id]?.pontos ?? 0), 0)
    const trocas = contas.reduce((n, c) => n + ($resumo?.porConta[c.id]?.trocasOk ?? 0), 0)
    return { contas: contas.length, canais, pontos, trocas }
  }
  const twitch = $derived(plat('twitch'))
  const kick = $derived(plat('kick'))
  const lives = $derived([...twitch.canais.map((c) => ({ ...c, plat: 'twitch' as const })), ...kick.canais.map((c) => ({ ...c, plat: 'kick' as const }))])
  const extUsadas = $derived(new Set(perfis.flatMap((p) => p.extensoes)).size)
  const contasComExt = $derived(perfis.filter((p) => p.extensoes.length > 0).length)

  // Monitor: anel de CPU, linha de RAM e "para onde vai a memória".
  const cpu = $derived(Math.min(100, $perf?.total.cpu ?? 0))
  const R = 34
  const CIRC = 2 * Math.PI * R
  const linha = (valores: number[]) => {
    if (valores.length < 2) return ''
    const max = Math.max(...valores, 1), min = Math.min(...valores)
    const amp = Math.max(1, max - min)
    return valores.map((v, i) => `${(i / (valores.length - 1)) * 100},${28 - ((v - min) / amp) * 24}`).join(' ')
  }
  const PARTES: { k: keyof PartesMemoria; cor: string }[] = [
    { k: 'jogos', cor: 'var(--acento)' }, { k: 'servicos', cor: '#53fc18' }, { k: 'painel', cor: 'var(--info)' },
    { k: 'principal', cor: '#f59e0b' }, { k: 'gpu', cor: '#ec4899' }, { k: 'outros', cor: 'var(--cinza)' }
  ]
  const somaPartes = $derived(PARTES.reduce((n, p) => n + ($perf?.partes?.[p.k] ?? 0), 0))
  const nomeJogo = (gameId: string) => $jogos.find((j) => j.id === gameId)?.nome ?? gameId

  // Buffs da Twitch/Kick no jogo (PokeIdle), por conta, e quantos parceiros estão ao vivo.
  let agora = $state(Date.now())
  const relogio = setInterval(() => { agora = Date.now() }, 30_000)
  onDestroy(() => clearInterval(relogio))
  const buffsContas = $derived(ligados.filter((p) => $plataformas[p.id]).map((p) => ({ p, d: $plataformas[p.id] })))
  const parceirosVivo = (pl: 'twitch' | 'kick') => {
    let melhor: { lidoEm: number; lista: Parceiro[] } | undefined
    for (const l of Object.values($plataformas)) {
      const x = l[pl]
      if (x && (!melhor || l.lidoEm > melhor.lidoEm)) melhor = { lidoEm: l.lidoEm, lista: x.parceiros }
    }
    return melhor?.lista.filter((x) => x.ativo && x.aoVivo).length
  }
  const PLATS = ['twitch', 'kick'] as const
  const corPlat = { twitch: '#a970ff', kick: '#53fc18' }
</script>

<div class="inicio">
  <section class="faixa">
    <div class="titulo">
      <h1>{comProblema ? $t('ini.atencao', { n: comProblema }) : ligados.length ? $t('ini.tudo_rodando') : $t('ini.nada_ligado')}</h1>
      <p>{$t('rel.contas_abertas', { n: ligados.length })} · {$t('ini.lives_tocando', { n: lives.length })}</p>
    </div>
    <div class="cartoes">
      <button class="cartao" onclick={() => irPara('jogo')}>
        <span class="rot"><Icone nome="grade" tamanho={14} /> {$t('ini.contas')}</span>
        <b>{ligados.length}</b><span class="sub">{$t('ini.de_n', { n: perfis.length })}</span>
      </button>
      {#if twitch.contas}
        <div class="cartao"><span class="rot"><IconeStream plataforma="twitch" cor="#a970ff" titulo="" /> Twitch</span>
          <b>{twitch.canais.length}</b><span class="sub">{$t('ini.lives_hoje', { n: numero(twitch.pontos) })}</span></div>
      {/if}
      {#if kick.contas}
        <div class="cartao"><span class="rot"><IconeStream plataforma="kick" cor="#53fc18" titulo="" /> Kick</span>
          <b>{kick.canais.length}</b><span class="sub">{$t('ini.lives_hoje', { n: numero(kick.pontos) })}</span></div>
      {/if}
      <button class="cartao" onclick={() => irPara('extensoes')}>
        <span class="rot"><Icone nome="peca" tamanho={14} /> {$t('nav.extensoes')}</span>
        <b>{$dados?.extensoes.length ?? 0}</b><span class="sub">{$t('ini.ext_em_uso', { n: extUsadas, c: contasComExt })}</span>
      </button>
      <button class="cartao" onclick={() => irPara('atividade')}>
        <span class="rot"><Icone nome="sino" tamanho={14} /> {$t('nav.atividade')}</span>
        <b>{$novidades}</b><span class="sub">{$t('ini.novidades')}</span>
      </button>
    </div>
  </section>

  <div class="colunas">
    <section class="bloco contas">
      <div class="cab">
        <h2>{$t('ini.resumo')} <small>{$t('rel.online', { n: ligados.length - comProblema, m: ligados.length })}</small></h2>
        <div class="acoes">
          <ZerarSessao />
          {#if perfis.some((p) => p.gameId === JOGO_POKEIDLE)}<button class="acao" onclick={onpassar} title={$t('pj.botao_dica')}><Icone nome="seta" tamanho={14} /> {$t('pj.botao')}</button>{/if}
          <button class="acao" class:ligado={relatorioAberto} onclick={onrelatorio}><Icone nome="relatorio" tamanho={14} /> {$t('rodape.relatorio')}</button>
        </div>
      </div>
      <div class="grade">
        {#each ligados as p (p.id)}
          {@const est = $estados[p.id] ?? 'desligada'}
          {@const s = $estatisticas[p.id]}
          <div class="cartao-conta">
          <button class="conta" onclick={() => focar(p.id)} title={$t('rel.abrir')}>
            <div class="topo">
              <i class="dot" style:background={corEstadoConta[est]}></i>
              <span class="nome">{p.apelido}</span>
              <span class="meta">{$t('estado.' + est)}{s ? ` · ${$t('rel.sessao', { d: duracao(s.ms) })}` : ''}</span>
            </div>
            {#if $jogos.length > 1}<span class="meta">{nomeJogo(p.gameId)}</span>{/if}
            <CartaoSessao resumo={s} {cfg} />
          </button>
          <span class="zerar-uma"><ZerarSessao perfilIds={[p.id]} /></span>
          </div>
        {:else}
          <p class="vazio">{$t('rel.vazio')}</p>
        {/each}
      </div>
    </section>

    <div class="lateral">
      <section class="bloco">
        <div class="cab"><h2>{$t('ini.monitor')}</h2><span class="aovivo"><i></i> {$t('ini.ao_vivo')}</span></div>
        <div class="medidores">
          <div class="medidor">
            <svg viewBox="0 0 80 80" width="92" height="92">
              <circle cx="40" cy="40" r={R} class="trilho" />
              <circle cx="40" cy="40" r={R} class="valor" stroke-dasharray="{(cpu / 100) * CIRC} {CIRC}" transform="rotate(-90 40 40)" />
              <text x="40" y="40" class="num">{cpu.toFixed(1)}%</text><text x="40" y="54" class="leg">CPU</text>
            </svg>
            <svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none"><polyline points={linha($historicoPerf.map((h) => h.cpu))} /></svg>
          </div>
          <div class="medidor">
            <div class="ram"><b>{ram($perf?.total.ramMB)}</b><span>RAM</span></div>
            <svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none"><polyline points={linha($historicoPerf.map((h) => h.ramMB))} /></svg>
          </div>
        </div>
        {#if $perf?.partes && somaPartes > 0}
          <h3>{$t('ini.memoria')}</h3>
          <div class="pilha">
            {#each PARTES as p (p.k)}<i style:width="{(($perf.partes[p.k] ?? 0) / somaPartes) * 100}%" style:background={p.cor} title={$t('ram.' + p.k)}></i>{/each}
          </div>
          <div class="legenda">
            {#each PARTES.filter((p) => ($perf?.partes?.[p.k] ?? 0) >= 1) as p (p.k)}
              <span><i style:background={p.cor}></i>{$t('ram.' + p.k)} <b>{ram($perf.partes[p.k])}</b></span>
            {/each}
          </div>
        {/if}
      </section>

      {#if twitch.contas || kick.contas || buffsContas.length}
        <section class="bloco">
          <div class="cab"><h2>{$t('nav.farming')}</h2></div>
          <div class="hoje">
            {#if twitch.contas}<div><span><IconeStream plataforma="twitch" cor="#a970ff" titulo="" /> Twitch</span><b>+{numero(twitch.pontos)}</b><small>{$t('ini.pontos_trocas', { n: twitch.trocas })}</small></div>{/if}
            {#if kick.contas}<div><span><IconeStream plataforma="kick" cor="#53fc18" titulo="" /> Kick</span><b>+{numero(kick.pontos)}</b><small>{$t('ini.pontos_trocas', { n: kick.trocas })}</small></div>{/if}
          </div>
          <h3>{$t('ini.lives_agora')} <small>{lives.length}</small></h3>
          {#each lives as l (l.plat + l.contaId + l.slug)}
            <div class="live">
              <span class="av">{l.slug.slice(0, 2).toUpperCase()}<i></i></span>
              <span class="txt"><b>{l.slug}</b><small>{l.conta}{l.saldo !== undefined ? ` · ${numero(l.saldo)} pts` : ''}</small></span>
              <IconeStream plataforma={l.plat} cor="var(--texto2)" titulo={l.plat === 'twitch' ? 'Twitch' : 'Kick'} />
            </div>
          {:else}
            <p class="vazio">{$t('ini.sem_lives')}</p>
          {/each}
          {#if buffsContas.length}
            <h3>{$t('ini.buffs')}
              {#each PLATS as pl (pl)}{@const n = parceirosVivo(pl)}{#if n !== undefined}<small class="pv"><IconeStream plataforma={pl} cor={corPlat[pl]} titulo="" /> {$t('ini.parceiros_vivo', { n })}</small>{/if}{/each}
            </h3>
            {#each buffsContas as { p, d } (p.id)}
              <div class="buffs">
                <b>{p.apelido}</b>
                {#each PLATS as pl (pl)}
                  {@const x = d[pl]}
                  {#if x}
                    <span class="bl"><IconeStream plataforma={pl} cor={corPlat[pl]} titulo={pl === 'twitch' ? 'Twitch' : 'Kick'} />
                      {#each TIPOS_BUFF as tb (tb)}
                        {@const ms = Math.max(0, (x.fim[tb] ?? 0) - agora)}
                        <span class="bf" class:on={ms > 0}>{$t('buff.' + tb)} <i>{textoDuracao(ms)}</i></span>
                      {/each}
                    </span>
                  {/if}
                {/each}
              </div>
            {/each}
          {/if}
        </section>
      {/if}
    </div>
  </div>
</div>

<style>
  .cartao-conta { position: relative; display: flex; }
  .zerar-uma { position: absolute; top: 6px; right: 6px; }
  .conta .topo { padding-right: 22px; }
  .inicio { height: 100%; overflow-y: auto; padding: 22px 26px 28px; display: flex; flex-direction: column; gap: 22px; }
  .faixa { border: 1px solid var(--borda); border-radius: 16px; padding: 26px 28px; background:
    radial-gradient(120% 140% at 100% 0%, rgba(139, 92, 246, 0.28), transparent 55%),
    radial-gradient(80% 120% at 0% 100%, rgba(96, 165, 250, 0.10), transparent 60%), var(--painel); }
  h1 { margin: 0; font-size: 28px; font-weight: 700; letter-spacing: -0.01em; }
  .titulo p { margin: 4px 0 18px; color: var(--texto2); font-size: 14px; }
  .cartoes { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 10px; }
  .cartao { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; text-align: left; padding: 12px 14px !important; border-radius: 12px !important; background: rgba(27, 27, 30, 0.85) !important; border: 1px solid var(--borda) !important; color: var(--texto) !important; }
  button.cartao:hover { border-color: var(--borda2) !important; }
  .rot { display: inline-flex; align-items: center; gap: 6px; color: var(--texto2); font-size: 12.5px; }
  .cartao b { font-size: 26px; font-weight: 650; font-variant-numeric: tabular-nums; line-height: 1.2; margin-top: 4px; }
  .sub { color: var(--texto2); font-size: 12px; }
  .colunas { display: grid; grid-template-columns: minmax(0, 1fr) minmax(300px, 380px); gap: 22px; align-items: start; }
  @media (max-width: 1100px) { .colunas { grid-template-columns: 1fr; } }
  .lateral { display: flex; flex-direction: column; gap: 22px; }
  .pv { display: inline-flex; align-items: center; gap: 4px; margin-left: 8px; color: var(--texto2); font-weight: 400; font-size: 11.5px; }
  .buffs { display: flex; flex-direction: column; gap: 4px; padding: 6px 0; border-top: 1px solid var(--borda); font-size: 12.5px; }
  .bl { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; color: var(--texto2); }
  .bf { border: 1px solid var(--borda); border-radius: 6px; padding: 1px 6px; font-size: 11.5px; }
  .bf i { font-style: normal; font-variant-numeric: tabular-nums; }
  .bf.on { color: var(--texto); border-color: var(--borda2); background: var(--campo); }
  .bloco { display: flex; flex-direction: column; gap: 10px; }
  .lateral .bloco { background: var(--cartao); border: 1px solid var(--borda); border-radius: 14px; padding: 14px 16px; }
  .cab { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .contas .cab, .acoes { flex-wrap: wrap; }
  .acoes { display: flex; align-items: center; gap: 8px; }
  h2 { margin: 0; font-size: 18px; font-weight: 650; }
  h2 small, h3 small { color: var(--texto2); font-weight: 400; font-size: 13px; margin-left: 4px; }
  h3 { margin: 6px 0 0; font-size: 13px; font-weight: 600; }
  .acao { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; }
  .acao.ligado { border-color: var(--acento) !important; color: var(--acento) !important; }
  .grade { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 10px; }
  .conta { display: flex; flex-direction: column; width: 100%; height: 100%; gap: 7px; text-align: left; background: var(--cartao) !important; border: 1px solid var(--borda) !important; border-radius: 12px !important; padding: 12px 14px !important; color: var(--texto) !important; }
  .conta:hover { border-color: var(--borda2) !important; }
  .topo { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; display: inline-block; }
  .nome { flex: 1; min-width: 0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meta { color: var(--texto2); font-size: 11.5px; white-space: nowrap; }
  .vazio { color: var(--texto2); margin: 4px 0; font-size: 12.5px; }
  .aovivo { color: var(--texto2); font-size: 11.5px; display: inline-flex; align-items: center; gap: 5px; }
  .aovivo i { width: 7px; height: 7px; border-radius: 50%; background: var(--ok); }
  .medidores { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .medidor { background: var(--fundo); border: 1px solid var(--borda); border-radius: 12px; padding: 10px; display: flex; flex-direction: column; align-items: center; gap: 6px; min-height: 140px; justify-content: space-between; }
  .trilho { fill: none; stroke: var(--campo); stroke-width: 7; }
  .valor { fill: none; stroke: var(--acento); stroke-width: 7; stroke-linecap: round; }
  .num { fill: var(--texto); font-size: 14px; font-weight: 650; text-anchor: middle; }
  .leg { fill: var(--texto2); font-size: 8px; text-anchor: middle; }
  .ram { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; }
  .ram b { font-size: 22px; font-weight: 650; }
  .ram span { color: var(--texto2); font-size: 11px; }
  .spark { width: 100%; height: 26px; }
  .spark polyline { fill: none; stroke: var(--acento); stroke-width: 1.6; vector-effect: non-scaling-stroke; }
  .pilha { display: flex; height: 8px; border-radius: 4px; overflow: hidden; background: var(--campo); gap: 2px; }
  .pilha i { display: block; height: 100%; }
  .legenda { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 12px; font-size: 12px; color: var(--texto2); }
  .legenda span { display: flex; align-items: center; gap: 6px; }
  .legenda i { width: 8px; height: 8px; border-radius: 2px; flex: none; }
  .legenda b { margin-left: auto; color: var(--texto); font-weight: 500; font-variant-numeric: tabular-nums; }
  .hoje { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .hoje div { display: flex; flex-direction: column; gap: 2px; }
  .hoje span { display: inline-flex; align-items: center; gap: 6px; color: var(--texto2); font-size: 12.5px; }
  .hoje b { font-size: 20px; font-weight: 650; font-variant-numeric: tabular-nums; }
  .hoje small, .live small { color: var(--texto2); font-size: 11.5px; }
  .live { display: flex; align-items: center; gap: 10px; padding: 4px 0; }
  .av { position: relative; width: 32px; height: 32px; border-radius: 50%; background: var(--selecao); display: inline-flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700; flex: none; }
  .av i { position: absolute; right: 0; bottom: 0; width: 9px; height: 9px; border-radius: 50%; background: var(--ok); border: 2px solid var(--cartao); }
  .live .txt { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
  .live b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
