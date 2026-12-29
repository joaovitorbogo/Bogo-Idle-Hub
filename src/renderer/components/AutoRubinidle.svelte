<script lang="ts">
  // Automação do Rubinidle (modulos/rubinidle/auto.js). Tudo nasce ligado, menos `evoluir` (Lucky Stone, segundo sorteio e
  // Grand Sanguine): aqui se desliga o que não quiser e se escolhe onde caçar, a árvore de cada herói e, por raridade, o que
  // fazer com o que sobra na bolsa. Grava a config inteira em `hub_ri_auto` (só o editor escreve nela); a página publica o estado.
  import { onDestroy } from 'svelte'
  import { gravarModulos, lerModulos, ouvir } from '../lib/api'
  import { AVISOS_ITEM_RI, CHAVE_RI_AUTO, CHAVE_RI_ESTADO, FEITOS_RI, FURIAS_RI, GRADES_RI, HUNTS_RI, RAMOS_RI, SOBRAS_RI, VOCACOES_RI, estadoRiDe, normalizarRiAuto, type AvisoItemRi, type EstadoRi, type FuriaRi, type GradeRi, type HuntRi, type ParteRi, type RiAutoCfg, type SobraRi, type VocacaoRi } from '../../shared/rubinidle'
  import { IPC } from '../../shared/ipc'
  import { idioma, t } from '../lib/i18n'
  import { compacto } from '../lib/visual'
  import Secao from './Secao.svelte'

  // `onrascunho`: perfil ainda não salvo (o main recusa storage de perfil inexistente); o editor grava ao salvar.
  let { perfilId, onrascunho }: { perfilId: string; onrascunho?: (cfg: RiAutoCfg) => void } = $props()

  let cfg = $state<RiAutoCfg>(normalizarRiAuto({}))
  let estado = $state<EstadoRi>(estadoRiDe(null))
  let pronto = $state(false)
  let erro = $state('')
  const n = (v: number | undefined) => compacto(v, $idioma)
  const feitos = $derived(FEITOS_RI.filter((k) => estado.feito[k]))

  const ITENS = ['equipar', 'tier', 'status', 'evoluir'] as const
  const COLETA: ParteRi[] = ['chao', 'abrir', 'missoes']
  const HEROIS: ParteRi[] = ['pontos', 'grupo']
  const COMPRAS: ParteRi[] = ['comprar', 'bencaos', 'bags']
  const LIVE: ParteRi[] = ['bauLive', 'raid', 'avisoLive', 'entrar']
  const ligadas = (partes: ParteRi[]) => $t('ri.n_ligadas', { n: partes.filter((k) => cfg[k]).length, total: partes.length })

  function carregar() {
    if (onrascunho) { pronto = true; return }
    void lerModulos(perfilId, { [CHAVE_RI_AUTO]: null, [CHAVE_RI_ESTADO]: null }).then((r) => {
      cfg = normalizarRiAuto(r[CHAVE_RI_AUTO])
      estado = estadoRiDe(r[CHAVE_RI_ESTADO])
      pronto = true
    }).catch(() => { pronto = true })
  }
  carregar()

  const parar = ouvir(IPC.modulosMudou, (v: { perfilId: string; changes: Record<string, { newValue?: unknown }> }) => {
    if (v?.perfilId !== perfilId) return
    const c = v.changes ?? {}
    if (c[CHAVE_RI_AUTO]) cfg = normalizarRiAuto(c[CHAVE_RI_AUTO].newValue)
    if (c[CHAVE_RI_ESTADO]) estado = estadoRiDe(c[CHAVE_RI_ESTADO].newValue)
  })
  onDestroy(parar)

  function salvar(campos: Partial<RiAutoCfg>) {
    cfg = normalizarRiAuto({ ...$state.snapshot(cfg), ...campos })
    const snap = $state.snapshot(cfg) as RiAutoCfg
    erro = ''
    if (onrascunho) onrascunho(snap)
    else gravarModulos(perfilId, { [CHAVE_RI_AUTO]: snap }).catch((e: Error) => { erro = e.message })
  }
  const mudarSobra = (g: GradeRi, v: SobraRi) => salvar({ sobra: { ...$state.snapshot(cfg).sobra, [g]: v } })
  const mudarRamo = (voc: VocacaoRi, v: string) => salvar({ ramo: { ...$state.snapshot(cfg).ramo, [voc]: v } })
  /** Quem já estava em outro lugar da lista troca de lugar com o anterior. */
  function mudarTrio(i: number, voc: VocacaoRi) {
    const trio = [...cfg.trio]
    const antes = trio.indexOf(voc)
    if (antes >= 0) trio[antes] = trio[i]
    trio[i] = voc
    salvar({ trio })
  }
</script>

{#snippet chave(k: ParteRi | 'evoluir')}
  <label class="check"><input type="checkbox" role="switch" checked={cfg[k]} onchange={(e) => salvar({ [k]: e.currentTarget.checked })} />
    <span><strong>{$t(`ri.${k}`)}</strong><span class="mudo">{$t(`ri.${k}_dica`)}</span></span></label>
{/snippet}

{#if pronto}
  <div class="ri">
    {#if estado.em}
      <div class="agora">
        <p>
          {#if estado.situacao === 'login'}<span class="aviso">{$t('ri.na_tela_de_login')}</span>
          {:else if estado.situacao === 'espera'}<span class="aviso">{$t('ri.esperando')}</span>{/if}
          {#if estado.fase}<span>{$t('ri.fase', { n: estado.fase, max: estado.faseMaxima ?? estado.fase })}</span>{/if}
          {#if estado.indicada}<span>{$t('ri.indicada', { n: estado.indicada })}</span>{/if}
          {#if estado.garraParada}<span class="aviso">{$t('ri.garra_parada')}</span>
          {:else if estado.garra}<span>{$t('ri.garra', { n: estado.garra, de: estado.garraDe ?? estado.garra })}</span>{/if}
          {#if estado.power}<span>{$t('ri.power', { n: n(estado.power) })}</span>{/if}
          {#if estado.level}<span>{$t('ri.level', { n: estado.level })}</span>{/if}
          {#if estado.moedas !== undefined}<span>{$t('ri.moedas', { n: n(estado.moedas) })}</span>{/if}
          {#if estado.po !== undefined}<span>{$t('ri.po', { n: n(estado.po) })}</span>{/if}
          {#if estado.live}<span class="ok">{$t('ri.no_ar')}</span>{/if}
        </p>
        {#if feitos.length}
          <p class="mudo"><span>{$t('ri.desde_que_abriu')}</span>{#each feitos as k (k)}<span>{$t(`ri.feito_${k}`, { n: n(estado.feito[k]) })}</span>{/each}</p>
        {/if}
        {#if estado.msg}<p class="mudo">{$t('ri.ultima', { msg: estado.msg })}</p>{/if}
      </div>
    {:else if !onrascunho}
      <p class="mudo solto">{$t('ri.sem_estado')}</p>
    {/if}
    {#if erro}<p class="erro">{$t('ri.erro_salvar', { erro })}</p>{/if}

    {@render chave('ligado')}

    {#if cfg.ligado}
      <Secao titulo={$t('ri.g_hunt')} chave="ri.hunt" resumo={$t(`ri.hunt_${cfg.hunt}`)} nivel={2}>
        <label class="linha">{$t('ri.hunt')}
          <select value={cfg.hunt} onchange={(e) => salvar({ hunt: e.currentTarget.value as HuntRi })}>
            {#each HUNTS_RI as h (h)}<option value={h}>{$t(`ri.hunt_${h}`)}</option>{/each}
          </select></label>
        <span class="mudo">{$t(`ri.hunt_${cfg.hunt}_dica`)}</span>
        {@render chave('bauBoss')}
      </Secao>

      <Secao titulo={$t('ri.g_itens')} chave="ri.itens" nivel={2}>
        {#each ITENS as k (k)}{@render chave(k)}{/each}
        <strong class="titulo">{$t('ri.sobra')}</strong>
        <span class="mudo">{$t('ri.sobra_dica')}</span>
        <div class="grades lista">
          {#each GRADES_RI as g (g)}
            <label class="linha"><span class="grade {g}">{$t(`ri.grade_${g}`)}</span>
              <select value={cfg.sobra[g]} onchange={(e) => mudarSobra(g, e.currentTarget.value as SobraRi)}>
                {#each SOBRAS_RI as s (s)}<option value={s}>{$t(`ri.sobra_${s}`)}</option>{/each}
              </select></label>
          {/each}
        </div>
        <span class="mudo">{$t('ri.sobra_auto_dica')}</span>
        <label class="linha">{$t('ri.aviso_item')}
          <select value={cfg.avisoItem} onchange={(e) => salvar({ avisoItem: e.currentTarget.value as AvisoItemRi })}>
            {#each AVISOS_ITEM_RI as a (a)}<option value={a}>{$t(`ri.aviso_${a}`)}</option>{/each}
          </select></label>
        <span class="mudo">{$t('ri.aviso_item_dica')}</span>
      </Secao>

      <Secao titulo={$t('ri.g_coleta')} chave="ri.coleta" resumo={ligadas(COLETA)} nivel={2} aberta={false}>
        {#each COLETA as k (k)}{@render chave(k)}{/each}
      </Secao>

      <Secao titulo={$t('ri.g_live')} chave="ri.live" resumo={ligadas(LIVE)} nivel={2} aberta={false}>
        {#each LIVE as k (k)}{@render chave(k)}{/each}
      </Secao>

      <Secao titulo={$t('ri.g_herois')} chave="ri.herois" resumo={ligadas(HEROIS)} nivel={2} aberta={false}>
        <label class="linha">{$t('ri.furia')}
          <select value={cfg.furia} onchange={(e) => salvar({ furia: e.currentTarget.value as FuriaRi })}>
            {#each FURIAS_RI as f (f)}<option value={f}>{$t(`ri.furia_${f}`)}</option>{/each}
          </select></label>
        <span class="mudo">{$t('ri.furia_dica')}</span>
        {@render chave('grupo')}
        {#if cfg.grupo}
          <div class="sub">
            <span class="mudo">{$t('ri.trio')}</span>
            <div class="trio">
              {#each cfg.trio as atual, i (i)}
                <select value={atual} aria-label="{$t('ri.trio')} {i + 1}" onchange={(e) => mudarTrio(i, e.currentTarget.value as VocacaoRi)}>
                  {#each VOCACOES_RI as voc (voc)}<option value={voc}>{voc}</option>{/each}
                </select>
              {/each}
            </div>
          </div>
        {/if}
        {@render chave('pontos')}
        {#if cfg.pontos}
          <div class="sub">
            <span class="mudo">{$t('ri.ramos')}</span>
            <div class="grades">
              {#each VOCACOES_RI as voc (voc)}
                <label class="linha"><span class="voc">{voc}</span>
                  <select value={cfg.ramo[voc]} onchange={(e) => mudarRamo(voc, e.currentTarget.value)}>
                    {#each ['auto', ...RAMOS_RI[voc]] as r (r)}<option value={r}>{$t(`ri.ramo_${r}`)}</option>{/each}
                  </select></label>
              {/each}
            </div>
            <span class="mudo">{$t('ri.ramos_dica')}</span>
          </div>
        {:else}
          <span class="aviso solto">{$t('ri.pontos_garra')}</span>
        {/if}
      </Secao>

      <Secao titulo={$t('ri.g_compras')} chave="ri.compras" resumo={ligadas(COMPRAS)} nivel={2} aberta={false}>
        <label class="linha">{$t('ri.reserva_a')}
          <input type="number" min="0" step="1000" value={cfg.reserva} onchange={(e) => salvar({ reserva: Number(e.currentTarget.value) })} />
          {$t('ri.reserva_b')}</label>
        {#each COMPRAS as k (k)}{@render chave(k)}{/each}
      </Secao>
    {/if}
  </div>
{/if}

<style>
  .ri { display: flex; flex-direction: column; gap: 8px; }
  .agora { display: flex; flex-direction: column; gap: 3px; padding: 6px 10px; border-radius: 8px; background: var(--campo); border: 1px solid var(--borda); font-size: 12px; color: var(--texto); font-variant-numeric: tabular-nums; }
  .agora p { display: flex; flex-wrap: wrap; gap: 2px 12px; margin: 0; }
  .solto { margin: 0; }
  .aviso { color: var(--aviso, #f0b429); }
  .aviso.solto { font-size: 12px; }
  .ok { color: var(--ok, #3ddc84); }
  .erro { margin: 0; color: var(--erro, #e5534b); font-size: 12px; }
  .check { display: flex; flex-direction: row; align-items: flex-start; gap: 8px; color: var(--texto); }
  .check input { margin-top: 2px; }
  .check > span { display: flex; flex-direction: column; gap: 2px; }
  .mudo { color: var(--texto2); font-size: 12px; }
  .titulo { margin-top: 4px; font-size: 12px; color: var(--texto); }
  .sub { display: flex; flex-direction: column; gap: 6px; margin-left: 26px; padding-left: 10px; border-left: 2px solid var(--borda, #444); }
  .linha { display: flex; flex-direction: row; align-items: center; gap: 8px; font-size: 12px; color: var(--texto); }
  .linha input { width: 9em; }
  .linha select { min-width: 0; }
  .grades { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 6px 14px; }
  .grades.lista { grid-template-columns: minmax(0, 260px); gap: 4px; }
  .grades .linha { justify-content: space-between; }
  .grades select { width: 9.5em; }
  .trio { display: flex; flex-wrap: wrap; gap: 6px; }
  /* As cores das raridades, próximas das do jogo. */
  .grade { font-weight: 600; }
  .grade.comum { color: var(--texto); }
  .grade.incomum { color: #7cd968; }
  .grade.raro { color: #6fb4ff; }
  .grade.epico { color: #cfa2ff; }
  .grade.dourado { color: #f6d27a; }
</style>
