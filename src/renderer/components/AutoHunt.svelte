<script lang="ts">
  import { onDestroy } from 'svelte'
  import { gravarModulos, lerModulos, ouvir } from '../lib/api'
  import { CHAVE_AUTO_HUNT, CHAVE_AUTO_LOJA, mesclarAutoHunt, normalizarAutoHunt, type AutoHuntCfg, type ItemLoja } from '../../shared/auto-hunt'
  import { IPC } from '../../shared/ipc'
  import { t } from '../lib/i18n'

  // `onrascunho`: perfil ainda não salvo (o main recusa storage de perfil inexistente). Nada é lido nem gravado aqui;
  // cada mudança vai para o editor, que grava tudo junto ao salvar o perfil.
  let { perfilId, onrascunho }: { perfilId: string; onrascunho?: (campos: Partial<AutoHuntCfg>) => void } = $props()

  let cfg = $state<AutoHuntCfg>(normalizarAutoHunt({}))
  let loja = $state<ItemLoja[]>([])
  let pronto = $state(false)

  const grupos = $derived([...new Set(loja.map((i) => i.grupo))].map((g) => ({ nome: g, itens: loja.filter((i) => i.grupo === g) })))

  function carregar() {
    if (onrascunho) { pronto = true; return }
    void lerModulos(perfilId, { [CHAVE_AUTO_HUNT]: null, [CHAVE_AUTO_LOJA]: [] }).then((r) => {
      if (r[CHAVE_AUTO_HUNT]) cfg = normalizarAutoHunt(r[CHAVE_AUTO_HUNT])
      loja = Array.isArray(r[CHAVE_AUTO_LOJA]) ? (r[CHAVE_AUTO_LOJA] as ItemLoja[]) : []
      pronto = true
    }).catch(() => { pronto = true })
  }
  carregar()

  // O jogo também grava (compra, Modo Pokédex, loja nova): o main avisa e o editor acompanha, sem polling.
  const parar = ouvir(IPC.modulosMudou, (v: { perfilId: string; changes: Record<string, { newValue?: unknown }> }) => {
    if (v?.perfilId !== perfilId) return
    const c = v.changes ?? {}
    if (c[CHAVE_AUTO_HUNT]?.newValue) cfg = normalizarAutoHunt(mesclarAutoHunt(cfg, c[CHAVE_AUTO_HUNT].newValue))
    if (c[CHAVE_AUTO_LOJA] && Array.isArray(c[CHAVE_AUTO_LOJA].newValue)) loja = c[CHAVE_AUTO_LOJA].newValue as ItemLoja[]
  })
  onDestroy(parar)

  /** Grava só o que mudou: o main funde por campo (e por item em `regras`), então nunca apaga o que o jogo gravou. */
  function salvar(campos: Partial<AutoHuntCfg>) {
    cfg = normalizarAutoHunt({ ...cfg, ...campos, regras: { ...cfg.regras, ...campos.regras } })
    if (onrascunho) onrascunho(campos)
    else void gravarModulos(perfilId, { [CHAVE_AUTO_HUNT]: campos })
  }
  function regra(chave: string, campo: 'min' | 'alvo', valor: string) {
    const r = { ...(cfg.regras[chave] ?? { min: 0, alvo: 0 }) }
    r[campo] = Math.max(0, Math.round(Number(valor) || 0))
    r.alvo = Math.max(r.min, r.alvo)
    salvar({ regras: { [chave]: r } })
  }
</script>

{#if pronto}
  <div class="autohunt">
    <strong>{$t('auto.titulo')}</strong>
    <label class="check"><input type="checkbox" checked={cfg.trocarHunt} onchange={(e) => salvar({ trocarHunt: e.currentTarget.checked })} /> {$t('auto.trocar')}</label>
    <label class="check"><input type="checkbox" checked={cfg.soOutland} onchange={(e) => salvar({ soOutland: e.currentTarget.checked })} /> {$t('auto.outland')}</label>
    <label class="check"><input type="checkbox" checked={cfg.reporEstoque} onchange={(e) => salvar({ reporEstoque: e.currentTarget.checked })} /> {$t('auto.repor')}</label>
    {#if cfg.reporEstoque}
    <div class="compras">
    <label class="linha2">{$t('auto.reserva_a')}
      <input type="number" min="0" step="100" value={cfg.reservaOuro} onchange={(e) => salvar({ reservaOuro: Number(e.currentTarget.value) })} /> {$t('auto.reserva_b')}</label>
    {#if loja.length === 0}
      <span class="mudo">{$t(onrascunho ? 'auto.sem_loja_novo' : 'auto.sem_loja')}</span>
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
  </div>
{/if}

<style>
  .autohunt { display: flex; flex-direction: column; gap: 6px; margin: 4px 0 8px 22px; padding-left: 10px; border-left: 2px solid var(--borda, #444); }
  .item { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .item .nome { min-width: 9em; }
  input[type='number'] { width: 6em; }
  .grupo { margin-top: 4px; }
  .compras { display: flex; flex-direction: column; gap: 6px; margin-left: 22px; }
</style>
