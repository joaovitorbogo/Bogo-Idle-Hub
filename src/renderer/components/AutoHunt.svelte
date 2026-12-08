<script lang="ts">
  import { gravarModulos, lerModulos } from '../lib/api'
  import { CHAVE_AUTO_HUNT, CHAVE_AUTO_LOJA, normalizarAutoHunt, type AutoHuntCfg, type ItemLoja } from '../../shared/auto-hunt'
  import { t } from '../lib/i18n'

  let { perfilId }: { perfilId: string } = $props()

  let cfg = $state<AutoHuntCfg>(normalizarAutoHunt({}))
  let loja = $state<ItemLoja[]>([])
  let pronto = $state(false)

  const grupos = $derived([...new Set(loja.map((i) => i.grupo))].map((g) => ({ nome: g, itens: loja.filter((i) => i.grupo === g) })))

  void lerModulos(perfilId, { [CHAVE_AUTO_HUNT]: null, [CHAVE_AUTO_LOJA]: [] }).then((r) => {
    if (r[CHAVE_AUTO_HUNT]) cfg = normalizarAutoHunt(r[CHAVE_AUTO_HUNT])
    loja = Array.isArray(r[CHAVE_AUTO_LOJA]) ? (r[CHAVE_AUTO_LOJA] as ItemLoja[]) : []
    pronto = true
  }).catch(() => { pronto = true })

  /** Grava na hora no store do perfil: a view recebe pelo onChanged. */
  function salvar() {
    cfg = normalizarAutoHunt(cfg)
    void gravarModulos(perfilId, { [CHAVE_AUTO_HUNT]: $state.snapshot(cfg) })
  }
  function regra(chave: string, campo: 'min' | 'alvo', valor: string) {
    const r = cfg.regras[chave] ?? { min: 0, alvo: 0 }
    r[campo] = Math.max(0, Math.round(Number(valor) || 0))
    cfg.regras[chave] = r
    salvar()
  }
</script>

{#if pronto}
  <div class="autohunt">
    <strong>{$t('auto.titulo')}</strong>
    <label class="check"><input type="checkbox" bind:checked={cfg.trocarHunt} onchange={salvar} /> {$t('auto.trocar')}</label>
    <label class="check"><input type="checkbox" bind:checked={cfg.soOutland} onchange={salvar} /> {$t('auto.outland')}</label>
    <label class="check"><input type="checkbox" bind:checked={cfg.reporEstoque} onchange={salvar} /> {$t('auto.repor')}</label>
    <label class="linha2">{$t('auto.reserva_a')}
      <input type="number" min="0" step="100" bind:value={cfg.reservaOuro} onchange={salvar} /> {$t('auto.reserva_b')}</label>
    {#if loja.length === 0}
      <span class="mudo">{$t('auto.sem_loja')}</span>
    {:else}
      <span class="mudo">{$t('auto.dica')}</span>
      {#each grupos as g (g.nome)}
        <strong class="grupo">{g.nome}</strong>
        {#each g.itens as i (i.chave)}
          <div class="linha2 item">
            <span class="nome">{i.nome} <span class="mudo">({i.preco})</span></span>
            {$t('auto.abaixo')}
            <input type="number" min="0" value={cfg.regras[i.chave]?.min ?? 0} onchange={(e) => regra(i.chave, 'min', e.currentTarget.value)} />
            {$t('auto.ate')}
            <input type="number" min="0" value={cfg.regras[i.chave]?.alvo ?? 0} onchange={(e) => regra(i.chave, 'alvo', e.currentTarget.value)} />
          </div>
        {/each}
      {/each}
    {/if}
  </div>
{/if}

<style>
  .autohunt { display: flex; flex-direction: column; gap: 6px; margin: 4px 0 8px 22px; padding-left: 10px; border-left: 2px solid var(--borda, #444); }
  .item { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .item .nome { min-width: 9em; }
  input[type='number'] { width: 6em; }
  .grupo { margin-top: 4px; }
</style>
