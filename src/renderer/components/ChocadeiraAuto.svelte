<script lang="ts">
  import { onDestroy } from 'svelte'
  import { gravarModulos, lerModulos, ouvir } from '../lib/api'
  import { CHAVE_CHOCADEIRA, CHAVE_CHOCADEIRA_ESTADO, OVOS_CHOCADEIRA, estadoChocadeiraDe, normalizarChocadeiraCfg, type ChocadeiraCfg, type EstadoChocadeira, type OvoChocadeira } from '../../shared/chocadeira'
  import { IPC } from '../../shared/ipc'
  import { t } from '../lib/i18n'

  let { perfilId }: { perfilId: string } = $props()

  let cfg = $state<ChocadeiraCfg>(normalizarChocadeiraCfg({}))
  let estado = $state<EstadoChocadeira | null>(null)
  let pronto = $state(false)
  let erro = $state('')

  function carregar() {
    void lerModulos(perfilId, { [CHAVE_CHOCADEIRA]: null, [CHAVE_CHOCADEIRA_ESTADO]: null }).then((r) => {
      cfg = normalizarChocadeiraCfg(r[CHAVE_CHOCADEIRA])
      estado = estadoChocadeiraDe(r[CHAVE_CHOCADEIRA_ESTADO])
      pronto = true
    }).catch(() => { pronto = true })
  }
  carregar()

  // A página publica o estado; outra janela do editor pode mudar a config: acompanha sem polling.
  const parar = ouvir(IPC.modulosMudou, (v: { perfilId: string; changes: Record<string, { newValue?: unknown }> }) => {
    if (v?.perfilId !== perfilId) return
    const c = v.changes ?? {}
    if (c[CHAVE_CHOCADEIRA]) cfg = normalizarChocadeiraCfg(c[CHAVE_CHOCADEIRA].newValue)
    if (c[CHAVE_CHOCADEIRA_ESTADO]) estado = estadoChocadeiraDe(c[CHAVE_CHOCADEIRA_ESTADO].newValue)
  })
  onDestroy(parar)

  /** Só o editor grava `hub_chocadeira` (a página só lê); vai o snapshot, o `$state` (Proxy) não atravessa o IPC. */
  function salvar(campos: Partial<ChocadeiraCfg>) {
    cfg = normalizarChocadeiraCfg({ ...$state.snapshot(cfg), ...campos })
    erro = ''
    gravarModulos(perfilId, { [CHAVE_CHOCADEIRA]: $state.snapshot(cfg) as ChocadeiraCfg }).catch((e: Error) => { erro = e.message })
  }
  function marcarOvo(id: OvoChocadeira, ligado: boolean) {
    salvar({ ovos: { ...$state.snapshot(cfg).ovos, [id]: ligado } })
  }

  const quando = (ms: number) => new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
</script>

{#if pronto}
  <div class="chocadeira">
    <span class="mudo">{$t('chocadeira.dica')}</span>
    {#if erro}<span class="erro">{$t('chocadeira.erro_salvar', { erro })}</span>{/if}
    <div class="linha">
      {#each OVOS_CHOCADEIRA as id (id)}
        <label class="check"><input type="checkbox" checked={cfg.ovos[id]} onchange={(e) => marcarOvo(id, e.currentTarget.checked)} />
          {$t(`chocadeira.ovo_${id}`)}{#if estado} <span class="mudo">×{estado.bolsa[id]}</span>{/if}</label>
      {/each}
    </div>
    <label class="check"><input type="checkbox" checked={cfg.fecharAviso} onchange={(e) => salvar({ fecharAviso: e.currentTarget.checked })} /> {$t('chocadeira.fechar_aviso')}</label>
    {#if estado}
      <span class="sub">{$t('chocadeira.estado', { ocupados: estado.ocupados, total: estado.total })}</span>
      {#if estado.proximoFim > 0}<span class="mudo">{$t('chocadeira.proximo_fim', { quando: quando(estado.proximoFim) })}</span>{/if}
      {#if estado.proximo}<span class="mudo">{estado.proximo}</span>{/if}
    {:else}
      <span class="mudo">{$t('chocadeira.sem_estado')}</span>
    {/if}
  </div>
{/if}

<style>
  .chocadeira { display: flex; flex-direction: column; gap: 6px; margin: 4px 0 8px 22px; padding-left: 10px; border-left: 2px solid var(--borda, #444); }
  .linha { display: flex; flex-wrap: wrap; gap: 4px 14px; }
  .sub { font-weight: 600; color: var(--texto); }
  .mudo { color: var(--texto2); font-size: 12px; }
  .erro { color: var(--erro, #e5534b); font-size: 12px; }
  .check { display: flex; flex-direction: row; align-items: center; gap: 6px; color: var(--texto); }
</style>
