<script lang="ts">
  import { onDestroy } from 'svelte'
  import { gravarModulos, lerModulos, ouvir } from '../lib/api'
  import { CHAVE_AUTO_ESTOQUE, CHAVE_AUTO_HUNT, CHAVE_AUTO_LOJA, EVENTO_MIN_PADRAO, estoqueDe, iconeSeguro, mesclarAutoHunt, normalizarAutoHunt, type AutoHuntCfg, type ItemLoja } from '../../shared/auto-hunt'
  import { IPC } from '../../shared/ipc'
  import { t } from '../lib/i18n'
  import { dados } from '../lib/stores'

  // `onrascunho`: perfil ainda não salvo (o main recusa storage de perfil inexistente). Nada é lido nem gravado aqui;
  // cada mudança vai para o editor, que grava tudo junto ao salvar o perfil.
  let { perfilId, onrascunho }: { perfilId: string; onrascunho?: (campos: Partial<AutoHuntCfg>) => void } = $props()

  let cfg = $state<AutoHuntCfg>(normalizarAutoHunt({}))
  let loja = $state<ItemLoja[]>([])
  // Quanto há de cada item agora (a página publica com o jogo aberto); vazio = ainda não sabemos.
  let estoque = $state<Record<string, number>>({})
  let semIcone = $state<Record<string, boolean>>({})
  const fmt = (n: number) => n.toLocaleString('pt-BR')
  let pronto = $state(false)

  const grupos = $derived([...new Set(loja.map((i) => i.grupo))].map((g) => ({ nome: g, itens: loja.filter((i) => i.grupo === g) })))

  // AutoBoost: alguma conta de stream vinculada a este perfil tem regra ativa com buff XP?
  const temRegraXp = $derived.by(() => {
    const p = $dados?.perfis.find((x) => x.id === perfilId)
    const ids = [p?.twitchId, p?.kickId].filter((x): x is string => !!x)
    return ($dados?.contas ?? []).some((c) => ids.includes(c.id) && c.regras.some((r) => r.ativa && r.buff === 'xp'))
  })

  function carregar() {
    if (onrascunho) { pronto = true; return }
    void lerModulos(perfilId, { [CHAVE_AUTO_HUNT]: null, [CHAVE_AUTO_LOJA]: [], [CHAVE_AUTO_ESTOQUE]: {} }).then((r) => {
      estoque = estoqueDe(r[CHAVE_AUTO_ESTOQUE])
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
    if (c[CHAVE_AUTO_ESTOQUE]) estoque = estoqueDe(c[CHAVE_AUTO_ESTOQUE].newValue)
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
    {#if cfg.trocarHunt}
      <label class="check" title={$t('auto.inteligente_dica')}><input type="checkbox" checked={cfg.inteligente} onchange={(e) => salvar({ inteligente: e.currentTarget.checked })} /> {$t('auto.inteligente')}</label>
      {#if cfg.inteligente}
        <div class="compras">
          <label class="reserva">{$t('auto.evento_a')}
            <input type="number" min="1" max="1000" step="5" value={cfg.eventoMinPct} onchange={(e) => salvar({ eventoMinPct: e.currentTarget.value.trim() === '' ? EVENTO_MIN_PADRAO : Number(e.currentTarget.value) })} />
            {$t('auto.evento_b')}</label>
          <label class="check" title={$t('auto.boost_dica')}><input type="checkbox" checked={cfg.autoBoostXp} onchange={(e) => salvar({ autoBoostXp: e.currentTarget.checked })} /> {$t('auto.boost')}</label>
          {#if cfg.autoBoostXp && !temRegraXp}<span class="mudo aviso">{$t('auto.boost_sem_regra')}</span>{/if}
        </div>
      {/if}
    {/if}
    <label class="check"><input type="checkbox" checked={cfg.reporEstoque} onchange={(e) => salvar({ reporEstoque: e.currentTarget.checked })} /> {$t('auto.repor')}</label>
    {#if cfg.reporEstoque}
      <div class="compras">
        <label class="reserva">{$t('auto.reserva_a')}
          <input type="number" min="0" step="100" value={cfg.reservaOuro} onchange={(e) => salvar({ reservaOuro: Number(e.currentTarget.value) })} />
          {$t('auto.reserva_b')}</label>
        {#if loja.length === 0}
          <span class="mudo">{$t(onrascunho ? 'auto.sem_loja_novo' : 'auto.sem_loja')}</span>
        {:else}
          <span class="mudo">{$t('auto.dica')}</span>
          <div class="tabela">
            <span class="cab">{$t('auto.col_item')}</span>
            <span class="cab num" title={$t('auto.tem_dica')}>{$t('auto.col_tem')}</span>
            <span class="cab num">{$t('auto.abaixo')}</span>
            <span class="cab num">{$t('auto.ate')}</span>
            {#each grupos as g (g.nome)}
              <strong class="grupo">{g.nome}</strong>
              {#each g.itens as i (i.chave)}
                {@const ic = iconeSeguro(i.icone)}
                {@const r = cfg.regras[i.chave] ?? { min: 0, alvo: 0 }}
                {@const tem = estoque[i.chave]}
                <span class="item">
                  <span class="ico">{#if ic && !semIcone[i.chave]}<img src={ic} alt="" width="22" height="22" loading="lazy" onerror={() => (semIcone = { ...semIcone, [i.chave]: true })} />{/if}</span>
                  <span class="nome"><span class="txt">{i.nome}</span><small>{fmt(i.preco)} {$t('auto.reserva_b')}</small></span>
                </span>
                <span class="tem num" class:baixo={tem !== undefined && r.min > 0 && tem < r.min} title={$t('auto.tem_dica')}>{tem === undefined ? '—' : fmt(tem)}</span>
                <input type="number" min="0" aria-label="{i.nome}: {$t('auto.abaixo')}" value={r.min} onchange={(e) => regra(i.chave, 'min', e.currentTarget.value)} />
                <input type="number" min="0" aria-label="{i.nome}: {$t('auto.ate')}" value={r.alvo} onchange={(e) => regra(i.chave, 'alvo', e.currentTarget.value)} />
              {/each}
            {/each}
          </div>
        {/if}
      </div>
    {/if}
  </div>
{/if}

<style>
  .autohunt { display: flex; flex-direction: column; gap: 6px; margin: 4px 0 8px 22px; padding-left: 10px; border-left: 2px solid var(--borda, #444); }
  .check { display: flex; flex-direction: row; align-items: center; gap: 6px; color: var(--texto); }
  .compras { display: flex; flex-direction: column; gap: 8px; margin-left: 22px; }
  .reserva { display: flex; flex-direction: row; align-items: center; gap: 8px; color: var(--texto); }
  .reserva input { width: 7em; }
  .mudo { color: var(--texto2); font-size: 12px; }
  /* Uma grade só para todos os grupos: as colunas ficam alinhadas qualquer que seja o tamanho do nome. */
  .tabela { display: grid; grid-template-columns: minmax(0, 1fr) 4.5em 5.5em 5.5em; gap: 4px 8px; align-items: center; }
  .cab { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--texto2); }
  .num { text-align: right; }
  .grupo { grid-column: 1 / -1; margin-top: 6px; font-size: 12px; color: var(--texto); }
  .item { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .ico { width: 22px; height: 22px; flex: none; display: grid; place-items: center; }
  .ico img { width: 22px; height: 22px; object-fit: contain; image-rendering: pixelated; }
  .nome { display: flex; flex-direction: column; min-width: 0; line-height: 1.2; }
  .nome .txt { color: var(--texto); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .nome small { color: var(--texto2); font-size: 11px; }
  .tem { font-variant-numeric: tabular-nums; color: var(--texto); }
  .tem.baixo { color: var(--aviso, #ffb02e); }
  .aviso { color: var(--aviso, #ffb02e); }
  .tabela input { width: 100%; min-width: 0; text-align: right; }
</style>
