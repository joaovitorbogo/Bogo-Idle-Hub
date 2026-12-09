<script lang="ts">
  // Painel de Objetivos (à direita das contas): tarefas diárias e semanais do jogo em vigor, que voltam a ficar
  // pendentes sozinhas no reset, e a contagem para os próximos resets.
  import { get } from 'svelte/store'
  import { onDestroy } from 'svelte'
  import { feita, objetivosPadrao, proximoReset, ultimoReset, type ObjetivosJogo, type Periodo, type Tarefa } from '../../shared/objetivos'
  import { abas, abaAtual, dados, jogos, objetivosAberto } from '../lib/stores'
  import { salvarConfig } from '../lib/api'
  import { t } from '../lib/i18n'
  import Icone from './Icone.svelte'

  let agora = $state(Date.now())
  const relogio = setInterval(() => { agora = Date.now() }, 30_000)
  onDestroy(() => clearInterval(relogio))

  const gameId = $derived($abaAtual ?? $abas[0]?.gameId ?? '')
  const jogo = $derived($jogos.find((j) => j.id === gameId))
  const obj = $derived<ObjetivosJogo>($dados?.config.objetivos?.[gameId] ?? objetivosPadrao(gameId))
  let aba = $state<Periodo>('dia')
  let nova = $state('')
  let erro = $state('')

  const lista = (o: ObjetivosJogo, p: Periodo) => (p === 'dia' ? o.diarias : o.semanais)
  const desde = (p: Periodo) => ultimoReset(agora, p, obj.resetHora, obj.resetDia)
  const feitas = (p: Periodo) => lista(obj, p).filter((x) => feita(x, desde(p))).length

  // Grava sobre a config mais recente da store (nunca sobre um instantâneo velho).
  async function gravar(mudar: (o: ObjetivosJogo) => ObjetivosJogo): Promise<void> {
    const d = get(dados)
    if (!d || !gameId) return
    const atual = d.config.objetivos?.[gameId] ?? objetivosPadrao(gameId)
    erro = ''
    try { await salvarConfig({ ...d.config, objetivos: { ...d.config.objetivos, [gameId]: mudar(atual) } }) } catch (e) { erro = (e as Error).message }
  }
  const trocarLista = (o: ObjetivosJogo, p: Periodo, l: Tarefa[]): ObjetivosJogo => (p === 'dia' ? { ...o, diarias: l } : { ...o, semanais: l })
  const alternar = (x: Tarefa) => void gravar((o) => trocarLista(o, aba, lista(o, aba).map((y) => y.id !== x.id ? y
    : feita(y, desde(aba)) ? { ...y, feitoEm: undefined } : { ...y, feitoEm: Date.now() })))
  const remover = (x: Tarefa) => void gravar((o) => trocarLista(o, aba, lista(o, aba).filter((y) => y.id !== x.id)))
  function adicionar(): void {
    const texto = nova.trim()
    if (!texto) return
    nova = ''
    void gravar((o) => trocarLista(o, aba, [...lista(o, aba), { id: crypto.randomUUID(), texto }]))
  }
  const falta = (ts: number) => {
    const min = Math.max(0, Math.round((ts - agora) / 60_000))
    const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60
    return d > 0 ? `${d} d ${h} h` : h > 0 ? `${h} h ${m} min` : `${m} min`
  }
  const DIAS = [0, 1, 2, 3, 4, 5, 6]
</script>

<aside>
  <div class="topo">
    {#if jogo?.icone}<img src={jogo.icone} alt="" />{/if}
    <div class="tit"><strong>{$t('obj.titulo')}</strong><small>{$t('obj.sub', { jogo: jogo?.nome ?? '' })}</small></div>
    <button class="ico" onclick={() => objetivosAberto.set(false)} title={$t('obj.fechar')} aria-label={$t('obj.fechar')}><Icone nome="recolher" tamanho={15} /></button>
  </div>

  <div class="abas" role="tablist">
    {#each ['dia', 'semana'] as const as p (p)}
      <button role="tab" aria-selected={aba === p} class:ativa={aba === p} onclick={() => { aba = p }}>
        {$t(p === 'dia' ? 'obj.diarias' : 'obj.semanais')} <span>{feitas(p)}/{lista(obj, p).length}</span>
      </button>
    {/each}
  </div>

  <div class="lista">
    {#each lista(obj, aba) as x (x.id)}
      {@const ok = feita(x, desde(aba))}
      <div class="tarefa" class:ok>
        <label>
          <input type="checkbox" checked={ok} onchange={() => alternar(x)} />
          <span class="txt">{x.texto}{#if x.auto === 'voto'}<small>{$t('obj.auto_voto')}</small>{/if}</span>
        </label>
        <button class="ico rem" onclick={() => remover(x)} title={$t('obj.remover')} aria-label={$t('obj.remover')}>×</button>
      </div>
    {:else}
      <p class="vazio">{$t('obj.vazio')}</p>
    {/each}
    <form class="nova" onsubmit={(e) => { e.preventDefault(); adicionar() }}>
      <Icone nome="mais" tamanho={14} />
      <input placeholder={$t('obj.adicionar')} bind:value={nova} maxlength="120" />
    </form>
    {#if erro}<p class="erro">{erro}</p>{/if}
  </div>

  <div class="resets">
    <h4>{$t('obj.proximos')}</h4>
    <div class="linha"><span>{$t('obj.reset_diario')}</span><b>{falta(proximoReset(agora, 'dia', obj.resetHora, obj.resetDia))}</b></div>
    <div class="linha"><span>{$t('obj.reset_semanal')}</span><b>{falta(proximoReset(agora, 'semana', obj.resetHora, obj.resetDia))}</b></div>
    <div class="cfg">
      <label>{$t('obj.hora')}
        <select value={obj.resetHora} onchange={(e) => { const h = Number(e.currentTarget.value); void gravar((o) => ({ ...o, resetHora: h })) }}>
          {#each Array.from({ length: 24 }, (_, i) => i) as h (h)}<option value={h}>{String(h).padStart(2, '0')}:00</option>{/each}
        </select></label>
      <label>{$t('obj.dia')}
        <select value={obj.resetDia} onchange={(e) => { const d = Number(e.currentTarget.value); void gravar((o) => ({ ...o, resetDia: d })) }}>
          {#each DIAS as d (d)}<option value={d}>{$t('obj.dia_' + d)}</option>{/each}
        </select></label>
    </div>
  </div>
</aside>

<style>
  aside { width: 300px; flex: none; margin: 8px 8px 8px 0; display: flex; flex-direction: column; background: var(--cartao); border: 1px solid var(--borda); border-radius: 12px; min-height: 0; overflow: hidden; }
  .topo { display: flex; align-items: center; gap: 10px; padding: 12px 12px 10px 14px; }
  .topo img { width: 30px; height: 30px; border-radius: 50%; }
  .tit { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
  .tit small { color: var(--texto2); font-size: 11.5px; }
  .ico { display: inline-flex; background: none !important; border: none !important; color: var(--texto2) !important; padding: 4px !important; border-radius: 6px !important; }
  .ico:hover { color: var(--texto) !important; background: var(--hover) !important; }
  .abas { display: grid; grid-template-columns: 1fr 1fr; margin: 0 12px; padding: 3px; border-radius: 9px; background: var(--fundo); border: 1px solid var(--borda); }
  .abas button { background: none !important; border: none !important; color: var(--texto2) !important; padding: 6px !important; border-radius: 7px !important; font-size: 12.5px; }
  .abas button.ativa { background: var(--selecao) !important; color: var(--texto) !important; }
  .abas span { color: var(--texto2); font-size: 11.5px; margin-left: 3px; }
  .lista { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 12px; display: flex; flex-direction: column; gap: 2px; }
  .tarefa { display: flex; align-items: flex-start; gap: 4px; border-radius: 8px; padding: 4px 4px 4px 6px; }
  .tarefa:hover { background: var(--hover); }
  .tarefa label { flex: 1; min-width: 0; display: flex; align-items: flex-start; gap: 9px; cursor: pointer; font-size: 13px; }
  .tarefa input { margin-top: 3px; }
  .tarefa.ok .txt { color: var(--texto2); text-decoration: line-through; }
  .txt { display: flex; flex-direction: column; }
  .txt small { color: var(--texto2); font-size: 11.5px; text-decoration: none; }
  .rem { opacity: 0; font-size: 15px; line-height: 1; }
  .tarefa:hover .rem { opacity: 1; }
  .vazio { color: var(--texto2); font-size: 12.5px; margin: 4px 6px; }
  .nova { display: flex; align-items: center; gap: 8px; padding: 4px 6px; color: var(--texto2); }
  .nova input { flex: 1; min-width: 0; background: none !important; border: none !important; padding: 4px 0 !important; }
  .erro { color: var(--erro); font-size: 12px; margin: 4px 6px; }
  .resets { border-top: 1px solid var(--borda); padding: 10px 14px 12px; display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; }
  h4 { margin: 0 0 2px; font-size: 12.5px; }
  .linha { display: flex; justify-content: space-between; color: var(--texto2); background: var(--fundo); border-radius: 6px; padding: 5px 8px; }
  .linha b { color: var(--texto); font-variant-numeric: tabular-nums; }
  .cfg { display: flex; gap: 8px; margin-top: 4px; }
  .cfg label { flex: 1; display: flex; flex-direction: column; gap: 3px; color: var(--texto2); font-size: 11.5px; }
  .cfg select { padding: 3px 5px; font-size: 12px; }
</style>
