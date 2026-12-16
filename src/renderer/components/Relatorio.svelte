<script lang="ts">
  // Relatório flutuante (janela própria, sempre por cima): resumo do Hub e de cada conta, com as estatísticas da
  // sessão de hunt (total e por hora). Clicar numa conta abre o Hub nela. Mini: só a faixa dos totais.
  import { dados, estados, estadosStream, estatisticas, jogos, perf, resumo } from '../lib/stores'
  import { relatorioAcao } from '../lib/api'
  import { idioma, t } from '../lib/i18n'
  import { compacto, corEstadoConta, corEstadoStream, dolar, duracao, numero } from '../lib/visual'
  import { OPCOES_METRICAS, RELATORIO_PADRAO, somarRitmos, type ConfigRelatorio, type RitmoRelatorio } from '../../shared/sessao-jogo'
  import type { EstadoStream } from '../../shared/types'
  import { somarValores } from '../../shared/valor-drops'
  import IconeStream from './IconeStream.svelte'
  import CartaoSessao from './CartaoSessao.svelte'
  import ZerarSessao from './ZerarSessao.svelte'

  let mini = $state(false)
  let configAberta = $state(false)
  void relatorioAcao({ acao: 'estado' }).then((e) => { mini = e.mini }).catch(() => {})
  const alternarMini = () => void relatorioAcao({ acao: 'mini' }).then((e) => { mini = e.mini; if (mini) configAberta = false }).catch(() => {})
  const fechar = () => void relatorioAcao({ acao: 'fechar' }).catch(() => {})
  const focar = (perfilId: string) => void relatorioAcao({ acao: 'focar', perfilId }).catch(() => {})

  const cfg = $derived<ConfigRelatorio>($dados?.config.relatorio ?? RELATORIO_PADRAO)
  const gravar = (c: ConfigRelatorio) => void relatorioAcao({ acao: 'config', relatorio: c }).catch((e) => console.error(e))
  const alternarMetrica = (m: string) => gravar({ ...cfg, metricas: cfg.metricas.includes(m) ? cfg.metricas.filter((x) => x !== m) : [...cfg.metricas, m] })
  const mudarRitmo = (r: RitmoRelatorio) => gravar({ ...cfg, ritmo: r })

  const ram = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`)
  const ligados = $derived(($dados?.perfis ?? []).filter((p) => p.ligado))
  const online = $derived(ligados.filter((p) => ['conectada', 'voltou_sozinha'].includes($estados[p.id] ?? '')).length)

  // Por plataforma: lives assistidas agora e pontos de hoje (somando as contas dela).
  const plataformas = $derived((['twitch', 'kick'] as const).map((plat) => {
    const contas = ($dados?.contas ?? []).filter((c) => c.plataforma === plat)
    const lives = contas.reduce((n, c) => n + ($estadosStream[c.id]?.canais.filter((x) => x.assistindo).length ?? 0), 0)
    const pontos = contas.reduce((n, c) => n + ($resumo?.porConta[c.id]?.pontos ?? 0), 0)
    const estado: EstadoStream | undefined = contas.some((c) => $estadosStream[c.id]?.estado === 'farmando') ? 'farmando' : contas.length ? 'parado' : undefined
    return { plat, contas: contas.length, lives, pontos, estado }
  }).filter((x) => x.contas > 0))

  const total = $derived(somarRitmos(ligados.map((p) => $estatisticas[p.id]?.ritmos).filter((r) => !!r)))
  // Valor dos drops de todas as contas (média da sessão de cada uma).
  const totalValor = $derived(somarValores(ligados.map((p) => $estatisticas[p.id]?.valor).filter((v) => !!v)))
  const porHora = (k: string) => {
    const r = total[k]
    const v = cfg.ritmo === 'recente' ? r?.recenteH : r?.mediaH
    return v != null ? `+${compacto(v, $idioma)}${$t('rel.por_hora')}` : '—'
  }

  const grupos = $derived.by(() => {
    const mapa = new Map<string, typeof ligados>()
    for (const p of ligados) mapa.set(p.gameId, [...(mapa.get(p.gameId) ?? []), p])
    return [...mapa.entries()].map(([gameId, lista]) => ({ gameId, nome: $jogos.find((j) => j.id === gameId)?.nome ?? gameId, lista }))
  })
  const streams = (p: (typeof ligados)[number]) => (['twitch', 'kick'] as const).map((plat) => {
    const cid = plat === 'twitch' ? p.twitchId : p.kickId
    const st = cid ? $estadosStream[cid] : undefined
    return { plat, cid, estado: cid ? st?.estado ?? 'parado' : undefined, pontos: cid ? $resumo?.porConta[cid]?.pontos ?? 0 : 0,
      assistindo: st?.canais.filter((c) => c.assistindo).map((c) => c.slug) ?? [] }
  }).filter((s) => s.cid)
</script>

<div class="rel" class:mini>
  <header>
    <span class="logo">◆</span>
    <strong>{$t('rel.titulo')}</strong>
    <span class="totais">{$t('rel.online', { n: online, m: ligados.length })}{#if mini} · {numero($resumo?.pontos ?? 0)} {$t('rel.pts')} · XP {porHora('xpTreinador')} · {$perf ? ram($perf.total.ramMB) : '—'}{/if}</span>
    {#if !mini}<button class="ic" class:on={configAberta} onclick={() => { configAberta = !configAberta }} title={$t('rel.config_dica')} aria-label={$t('rel.config_dica')}>⚙</button>{/if}
    <button class="ic" onclick={alternarMini} title={mini ? $t('rel.expandir') : $t('rel.mini')} aria-label={mini ? $t('rel.expandir') : $t('rel.mini')}>{mini ? '▴' : '▾'}</button>
    <button class="ic" onclick={fechar} title={$t('rel.fechar')} aria-label={$t('rel.fechar')}>×</button>
  </header>
  {#if !mini}
    <div class="corpo">
      {#if configAberta}
        <section class="config">
          <h4>{$t('rel.config')}</h4>
          <div class="opcoes">
            {#each OPCOES_METRICAS as m (m)}
              <label><input type="checkbox" checked={cfg.metricas.includes(m)} onchange={() => alternarMetrica(m)} /> {$t('met.' + m)}</label>
            {/each}
          </div>
          <h4>{$t('rel.ritmo')}</h4>
          <div class="opcoes">
            {#each ['media', 'recente', 'ambos'] as const as r (r)}
              <label><input type="radio" name="ritmo" checked={cfg.ritmo === r} onchange={() => mudarRitmo(r)} /> {$t('rel.ritmo_' + r)}</label>
            {/each}
          </div>
        </section>
      {/if}

      <section class="resumo">
        <div class="linha-topo">
          <span>{$t('rel.contas_abertas', { n: ligados.length })} · RAM <b>{$perf ? ram($perf.total.ramMB) : '—'}</b></span>
          <ZerarSessao />
        </div>
        {#each plataformas as p (p.plat)}
          <div class="plat">
            <i class="dot" style:background={p.estado ? corEstadoStream[p.estado] : 'var(--cinza)'}></i>
            {p.plat === 'twitch' ? 'Twitch' : 'Kick'} · {$t('rel.lives', { n: p.lives })} · <b>{$t('rel.pontos_hoje', { n: numero(p.pontos) })}</b>
          </div>
        {/each}
        {#if Object.keys(total).length}
          <div class="tot">{$t('rel.total_contas')}: XP <b>{porHora('xpTreinador')}</b> · {$t('met.gold')} <b>{porHora('gold')}</b> · {$t('met.abates')} <b>{porHora('abates')}</b>{#if totalValor.gemasH !== null && cfg.metricas.includes('drops')} · 💎 {$t('val.total')} <b>≈ {compacto(totalValor.gemasH, $idioma)} {$t('val.gemas')}{$t('rel.por_hora')}</b>{#if totalValor.usdH !== null} ≈ <b>{dolar(totalValor.usdH, $idioma)}{$t('rel.por_hora')}</b>{/if}{/if}</div>
        {/if}
      </section>

      {#each grupos as g (g.gameId)}
        <h3>{g.nome}</h3>
        <div class="grade">
          {#each g.lista as p (p.id)}
            {@const est = $estados[p.id] ?? 'desligada'}
            {@const s = $estatisticas[p.id]}
            <div class="cartao-conta">
            <button class="conta" onclick={() => focar(p.id)} title={$t('rel.abrir')}>
              <div class="topo">
                <i class="dot" style:background={corEstadoConta[est]}></i>
                <span class="nome">{p.apelido}</span>
                {#if ($resumo?.porPerfil[p.id]?.quedas ?? 0) > 0}<span class="quedas" title={$t('rel.quedas')}>⚠ {$resumo?.porPerfil[p.id]?.quedas}</span>{/if}
                <span class="meta">{s ? $t('rel.sessao', { d: duracao(s.ms) }) : ''}{$perf?.porPerfil[p.id] ? ` · ${ram($perf.porPerfil[p.id].ramMB)}` : ''}</span>
              </div>
              <span class="estado">{$t('estado.' + est)}{s?.nick ? ` · ${s.nick}` : ''}</span>
              <CartaoSessao resumo={s} {cfg} />
              {#each streams(p) as st (st.plat)}
                <div class="stream">
                  <IconeStream plataforma={st.plat} cor={st.estado ? corEstadoStream[st.estado] : 'var(--cinza)'} titulo={st.estado ? $t('stream.' + st.estado) : ''} />
                  <span class="canais">{st.assistindo.length ? st.assistindo.join(', ') : st.estado ? $t('stream.' + st.estado) : ''}</span>
                  <span class="pts">+{numero(st.pontos)} {$t('rel.pts')}</span>
                </div>
              {/each}
            </button>
            <span class="zerar-uma"><ZerarSessao perfilIds={[p.id]} /></span>
            </div>
          {/each}
        </div>
      {:else}
        <p class="vazio">{$t('rel.vazio')}</p>
      {/each}
    </div>
    <footer>{$t('rel.rodape', { trocas: $resumo?.trocasOk ?? 0, quedas: $resumo?.quedas ?? 0 })}</footer>
  {/if}
</div>

<style>
  .linha-topo { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .cartao-conta { position: relative; display: flex; }
  .zerar-uma { position: absolute; top: 6px; right: 6px; }
  .conta .topo { padding-right: 22px; }
  .rel { height: 100vh; display: flex; flex-direction: column; background: var(--fundo); border: 1px solid var(--borda2); border-radius: 10px; overflow: hidden; }
  header { flex: none; display: flex; align-items: center; gap: 8px; padding: 8px 8px 8px 12px; border-bottom: 1px solid var(--borda); -webkit-app-region: drag; user-select: none; }
  .mini header { border-bottom: none; height: 100%; padding-block: 0; }
  .logo { color: var(--acento); font-size: 13px; }
  header strong { font-size: 13px; }
  .totais { flex: 1; min-width: 0; color: var(--texto2); font-size: 12px; font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ic { -webkit-app-region: no-drag; background: none !important; border: none !important; color: var(--texto2) !important; padding: 2px 6px !important; font-size: 15px; line-height: 1; border-radius: 6px !important; }
  .ic:hover, .ic.on { color: var(--texto) !important; background: var(--hover) !important; }
  .corpo { flex: 1; overflow-y: auto; padding: 10px; display: flex; flex-direction: column; gap: 10px; }
  section { background: var(--cartao); border: 1px solid var(--borda); border-radius: 12px; padding: 10px 12px; display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; color: var(--texto2); }
  section b { color: var(--texto); font-weight: 600; }
  .config h4 { margin: 2px 0 0; font-size: 12px; color: var(--texto); }
  .opcoes { display: flex; flex-wrap: wrap; gap: 4px 14px; }
  .opcoes label { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; }
  .plat { display: flex; align-items: center; gap: 6px; }
  .tot { border-top: 1px solid var(--borda); padding-top: 5px; }
  h3 { margin: 4px 2px -2px; font-size: 13px; color: var(--texto); font-weight: 600; }
  .grade { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 8px; }
  .conta { display: flex; flex-direction: column; gap: 6px; text-align: left; width: 100%; height: 100%; background: var(--cartao) !important; border: 1px solid var(--borda) !important; border-radius: 12px !important; padding: 10px 12px !important; color: var(--texto) !important; }
  .conta:hover { border-color: var(--acento) !important; }
  .topo, .stream { display: flex; align-items: center; gap: 7px; min-width: 0; }
  .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; display: inline-block; }
  .nome { flex: 1; min-width: 0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meta, .pts, .estado { color: var(--texto2); font-size: 11.5px; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .estado { margin-top: -4px; }
  .quedas { color: var(--aviso); font-size: 11px; }
  .stream { font-size: 12px; }
  .canais { flex: 1; min-width: 0; color: var(--texto2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .vazio { color: var(--texto2); margin: 12px 4px; }
  footer { flex: none; padding: 6px 12px; font-size: 11px; color: var(--texto2); border-top: 1px solid var(--borda); }
</style>
