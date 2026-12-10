<script lang="ts">
  import { onDestroy } from 'svelte'
  import { gravarModulos, lerModulos, ouvir } from '../lib/api'
  import { CHAVE_TREINADOR, CHAVE_TREINADOR_ESTADO, NIVEL_MAX_TREINADOR, ORDENS_TREINADOR, estadoTreinadorDe, metasTreinador, normalizarTreinador, type EstadoTreinador, type TreinadorCfg } from '../../shared/treinador'
  import { IPC } from '../../shared/ipc'
  import { t } from '../lib/i18n'

  let { perfilId }: { perfilId: string } = $props()

  let cfg = $state<TreinadorCfg>(normalizarTreinador({}))
  let estado = $state<EstadoTreinador | null>(null)
  let pronto = $state(false)

  function carregar() {
    void lerModulos(perfilId, { [CHAVE_TREINADOR]: null, [CHAVE_TREINADOR_ESTADO]: null }).then((r) => {
      cfg = normalizarTreinador(r[CHAVE_TREINADOR])
      estado = estadoTreinadorDe(r[CHAVE_TREINADOR_ESTADO])
      pronto = true
    }).catch(() => { pronto = true })
  }
  carregar()

  // A página publica o estado; outra janela do editor pode mudar a config: acompanha sem polling.
  const parar = ouvir(IPC.modulosMudou, (v: { perfilId: string; changes: Record<string, { newValue?: unknown }> }) => {
    if (v?.perfilId !== perfilId) return
    const c = v.changes ?? {}
    if (c[CHAVE_TREINADOR]) cfg = normalizarTreinador(c[CHAVE_TREINADOR].newValue)
    if (c[CHAVE_TREINADOR_ESTADO]) estado = estadoTreinadorDe(c[CHAVE_TREINADOR_ESTADO].newValue)
  })
  onDestroy(parar)

  let erro = $state('')

  /** Só o editor grava `hub_treinador` (a página só lê): grava a config inteira, normalizada.
   *  Vai o snapshot: o `cfg` é um `$state` (Proxy) e não atravessa o IPC. */
  function salvar(campos: Partial<TreinadorCfg>) {
    cfg = normalizarTreinador({ ...cfg, ...campos })
    const snap = $state.snapshot(cfg) as TreinadorCfg
    erro = ''
    gravarModulos(perfilId, { [CHAVE_TREINADOR]: snap }).catch((e: Error) => { erro = e.message })
  }

  const hora = (ms: number) => new Date(ms).toLocaleTimeString('pt-BR')
  const metas = $derived(metasTreinador(cfg))
</script>

{#if pronto}
  <div class="treinador">
    <span class="mudo">{$t('treinador.dica')}</span>
    {#if erro}<span class="erro">{$t('treinador.erro_salvar', { erro })}</span>{/if}
    <div class="linha">
      <label>{$t('treinador.nivel')}
        <input type="number" min="1" max={NIVEL_MAX_TREINADOR} step="1" value={cfg.nivelAlvo} onchange={(e) => salvar({ nivelAlvo: Number(e.currentTarget.value) })} /></label>
      <label>{$t('treinador.nivel2')}
        <input type="number" min="0" max={NIVEL_MAX_TREINADOR} step="1" value={cfg.nivelAlvo2} onchange={(e) => salvar({ nivelAlvo2: Number(e.currentTarget.value) })} /></label>
      <label>{$t('treinador.nivel3')}
        <input type="number" min="0" max={NIVEL_MAX_TREINADOR} step="1" value={cfg.nivelAlvo3} onchange={(e) => salvar({ nivelAlvo3: Number(e.currentTarget.value) })} /></label>
    </div>
    {#if metas.length > 1}<span class="mudo">{$t('treinador.metas_dica')}</span>{/if}
    <div class="linha">
      <label>{$t('treinador.nota_min')}
        <input type="number" min="0" max="10" step="0.1" value={cfg.notaMin} onchange={(e) => salvar({ notaMin: Number(e.currentTarget.value) })} /></label>
    </div>
    <div class="linha">
      <label>{$t('treinador.ordem')}
        <select value={cfg.ordem} onchange={(e) => salvar({ ordem: e.currentTarget.value as TreinadorCfg['ordem'] })}>
          {#each ORDENS_TREINADOR as o (o)}<option value={o}>{$t(`treinador.ordem_${o}`)}</option>{/each}
        </select></label>
      <label>&nbsp;
        <select value={cfg.direcao} onchange={(e) => salvar({ direcao: e.currentTarget.value as TreinadorCfg['direcao'] })}>
          <option value="asc">{$t('treinador.asc')}</option>
          <option value="desc">{$t('treinador.desc')}</option>
        </select></label>
    </div>
    <div class="linha">
      <label>{$t('treinador.shiny')}
        <select value={cfg.shiny} onchange={(e) => salvar({ shiny: e.currentTarget.value as TreinadorCfg['shiny'] })}>
          <option value="todos">{$t('treinador.shiny_todos')}</option>
          <option value="so">{$t('treinador.shiny_so')}</option>
          <option value="sem">{$t('treinador.shiny_sem')}</option>
        </select></label>
    </div>

    <label class="check"><input type="checkbox" checked={cfg.postosXp} onchange={(e) => salvar({ postosXp: e.currentTarget.checked })} /> {$t('treinador.postos_xp')}</label>
    {#if cfg.postosXp}
      <div class="linha bloco">
        <label>{$t('treinador.local')}
          <select value={cfg.local} onchange={(e) => salvar({ local: e.currentTarget.value as TreinadorCfg['local'] })}>
            <option value="ambos">{$t('treinador.local_ambos')}</option>
            <option value="equipe">{$t('treinador.local_equipe')}</option>
            <option value="colecao">{$t('treinador.local_colecao')}</option>
          </select></label>
      </div>
    {/if}

    <label class="check"><input type="checkbox" checked={cfg.equipe} onchange={(e) => salvar({ equipe: e.currentTarget.checked })} /> {$t('treinador.equipe')}</label>
    {#if cfg.equipe}
      <span class="mudo bloco">{$t('treinador.equipe_dica')}</span>
      <div class="linha bloco">
        <label>{$t('treinador.equipe_vagas')}
          <input type="number" min="1" max="4" step="1" value={cfg.equipeVagas} onchange={(e) => salvar({ equipeVagas: Number(e.currentTarget.value) })} /></label>
        <label>{$t('treinador.equipe_origem')}
          <select value={cfg.equipeOrigem} onchange={(e) => salvar({ equipeOrigem: e.currentTarget.value as TreinadorCfg['equipeOrigem'] })}>
            <option value="ambos">{$t('treinador.origem_ambos')}</option>
            <option value="depot">{$t('treinador.origem_depot')}</option>
            <option value="colecao">{$t('treinador.origem_colecao')}</option>
          </select></label>
        <label>{$t('treinador.equipe_intervalo')}
          <input type="number" min="5" max="240" step="1" value={cfg.equipeIntervaloMin} onchange={(e) => salvar({ equipeIntervaloMin: Number(e.currentTarget.value) })} /></label>
      </div>
    {/if}

    {#if estado && estado.postosTotal + estado.xpShareTotal + estado.equipeTotal === 0}
      <span class="mudo">{estado.proximo ? $t('treinador.parado', { texto: estado.proximo }) : $t('treinador.sem_vagas')}</span>
    {:else if estado}
      {#if metas.length > 1 && metas.includes(estado.meta)}
        <span class="sub">{$t('treinador.meta_atual', { nivel: estado.meta, n: metas.indexOf(estado.meta) + 1, total: metas.length })}</span>
      {/if}
      {#if cfg.postosXp && estado.postosTotal + estado.xpShareTotal > 0}
        <span class="sub">{$t('treinador.estado', { postos: estado.postos, postosTotal: estado.postosTotal, xp: estado.xpShare, xpTotal: estado.xpShareTotal, fila: estado.fila })}</span>
      {/if}
      {#if estado.equipeTotal > 0}
        <span class="sub">{$t('treinador.equipe_estado', { n: estado.equipe, total: estado.equipeTotal })}</span>
        {#if estado.proximaIdaEm > 0}
          <span class="mudo">{estado.proximaIdaEm > estado.em
            ? $t('treinador.proxima_ida', { hora: hora(estado.proximaIdaEm) })
            : $t('treinador.proxima_ida_ja')}</span>
        {/if}
      {/if}
      {#if estado.proximo}
        <span class="mudo">{estado.proximoEm > estado.em
          ? $t('treinador.proximo_em', { texto: estado.proximo, hora: hora(estado.proximoEm) })
          : $t('treinador.proximo', { texto: estado.proximo })}</span>
      {:else}
        <span class="mudo">{$t('treinador.tudo_certo')}</span>
      {/if}
      {#if estado.msg}<span class="mudo">{$t('treinador.ultimo', { texto: estado.msg })}</span>{/if}
    {:else}
      <span class="mudo">{$t('treinador.sem_estado')}</span>
    {/if}
  </div>
{/if}

<style>
  .treinador { display: flex; flex-direction: column; gap: 6px; margin: 4px 0 8px 22px; padding-left: 10px; border-left: 2px solid var(--borda, #444); }
  .linha { display: flex; flex-wrap: wrap; gap: 12px; }
  .linha label { display: flex; flex-direction: column; gap: 2px; color: var(--texto); }
  .linha input[type='number'] { width: 7em; }
  .sub { font-weight: 600; color: var(--texto); }
  .mudo { color: var(--texto2); font-size: 12px; }
  .erro { color: var(--erro, #e5534b); font-size: 12px; }
  .check { display: flex; flex-direction: row; align-items: center; gap: 6px; color: var(--texto); }
  .bloco { margin-left: 22px; }
</style>
