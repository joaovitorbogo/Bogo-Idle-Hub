<script lang="ts">
  // Automação do One Piece Idle (modulos/onepiece/auto.js): Modo Economia, zarpar para a ilha do nível, Vote e Ganhe
  // e repor a loja. Grava a config inteira em `hub_op_auto` (só o editor escreve nela); a página publica loja e estado.
  import { onDestroy } from 'svelte'
  import { gravarModulos, lerModulos, ouvir } from '../lib/api'
  import { AVISOS_SOMBRA_OP, BASES_NIVEL_OP, CHAVE_OP_AUTO, CHAVE_OP_ESTADO, CHAVE_OP_LOJA, LOJA_OP_PADRAO, estadoOpDe, lojaOpDe, normalizarOpAuto, type AvisoSombraOp, type BaseNivelOp, type EstadoOp, type ItemLojaOp, type OpAutoCfg } from '../../shared/onepiece'
  import { IPC } from '../../shared/ipc'
  import { t } from '../lib/i18n'
  import VotoOnePiece from './VotoOnePiece.svelte'

  // `onrascunho`: perfil ainda não salvo (o main recusa storage de perfil inexistente); o editor grava ao salvar.
  let { perfilId, onrascunho }: { perfilId: string; onrascunho?: (cfg: OpAutoCfg) => void } = $props()

  let cfg = $state<OpAutoCfg>(normalizarOpAuto({}))
  let lojaLida = $state<ItemLojaOp[]>([])
  let estado = $state<EstadoOp>({ itens: {} })
  let pronto = $state(false)
  const fmt = (n: number) => n.toLocaleString('pt-BR')
  const loja = $derived(lojaLida.length ? lojaLida : [...LOJA_OP_PADRAO])
  const grupos = $derived([...new Set(loja.map((i) => i.grupo))].map((g) => ({ nome: g, itens: loja.filter((i) => i.grupo === g) })))
  // Frascos para as sombras: os da loja e o já escolhido (mesmo que a loja lida não traga, ex.: frasco de diamante).
  const frascos = $derived([...new Set([...loja.filter((i) => i.grupo === 'Frascos').map((i) => i.nome), cfg.frasco])])
  const BASES: readonly BaseNivelOp[] = BASES_NIVEL_OP

  function carregar() {
    if (onrascunho) { pronto = true; return }
    void lerModulos(perfilId, { [CHAVE_OP_AUTO]: null, [CHAVE_OP_LOJA]: [], [CHAVE_OP_ESTADO]: null }).then((r) => {
      cfg = normalizarOpAuto(r[CHAVE_OP_AUTO])
      lojaLida = lojaOpDe(r[CHAVE_OP_LOJA])
      estado = estadoOpDe(r[CHAVE_OP_ESTADO])
      pronto = true
    }).catch(() => { pronto = true })
  }
  carregar()

  // A página publica a loja e o estado (berries, itens, ilha) enquanto o jogo está aberto.
  const parar = ouvir(IPC.modulosMudou, (v: { perfilId: string; changes: Record<string, { newValue?: unknown }> }) => {
    if (v?.perfilId !== perfilId) return
    const c = v.changes ?? {}
    if (c[CHAVE_OP_AUTO]) cfg = normalizarOpAuto(c[CHAVE_OP_AUTO].newValue)
    if (c[CHAVE_OP_LOJA]) lojaLida = lojaOpDe(c[CHAVE_OP_LOJA].newValue)
    if (c[CHAVE_OP_ESTADO]) estado = estadoOpDe(c[CHAVE_OP_ESTADO].newValue)
  })
  onDestroy(parar)

  function salvar(campos: Partial<OpAutoCfg>) {
    cfg = normalizarOpAuto({ ...cfg, ...campos, regras: { ...cfg.regras, ...campos.regras } })
    const snap = $state.snapshot(cfg) as OpAutoCfg
    if (onrascunho) onrascunho(snap)
    else void gravarModulos(perfilId, { [CHAVE_OP_AUTO]: snap })
  }
  function regra(nome: string, campo: 'min' | 'alvo', valor: string) {
    const r = { ...(cfg.regras[nome] ?? { min: 0, alvo: 0 }) }
    r[campo] = Math.max(0, Math.round(Number(valor) || 0))
    r.alvo = Math.max(r.min, r.alvo)
    salvar({ regras: { [nome]: r } })
  }
  const local = $derived(estado.local === 'caca' && estado.ilha ? $t('op.local_caca', { ilha: estado.ilha }) : estado.local === 'porto' ? $t('op.local_porto') : '')
</script>

{#if pronto}
  <div class="op">
    {#if estado.em}
      <p class="agora">
        {#if local}<span>{local}</span>{/if}
        {#if estado.grupo === 'lider'}<span>{$t('op.grupo_lider')}</span>{:else if estado.grupo === 'membro'}<span>{$t('op.grupo_membro')}</span>{/if}
        {#if estado.nivel}<span>{$t('op.nivel', { n: estado.nivel })}</span>{/if}
        {#if estado.sugerida}<span>{$t('op.sugerida', { ilha: estado.sugerida })}</span>{/if}
        {#if estado.berries !== undefined}<span>฿ {fmt(estado.berries)}</span>{/if}
        {#if estado.msg}<span class="msg">{$t('op.ultima', { msg: estado.msg })}</span>{/if}
      </p>
    {:else if !onrascunho}
      <p class="mudo">{$t('op.sem_estado')}</p>
    {/if}

    <label class="check"><input type="checkbox" role="switch" checked={cfg.entrar} onchange={(e) => salvar({ entrar: e.currentTarget.checked })} />
      <span><strong>{$t('op.entrar')}</strong><span class="mudo">{$t('op.entrar_dica')}</span></span></label>

    <label class="check"><input type="checkbox" role="switch" checked={cfg.economia} onchange={(e) => salvar({ economia: e.currentTarget.checked })} />
      <span><strong>{$t('op.economia')}</strong><span class="mudo">{$t('op.economia_dica')}</span></span></label>

    <label class="check"><input type="checkbox" role="switch" checked={cfg.zarpar} onchange={(e) => salvar({ zarpar: e.currentTarget.checked })} />
      <span><strong>{$t('op.zarpar')}</strong><span class="mudo">{$t('op.zarpar_dica')}</span></span></label>
    {#if cfg.zarpar}
      <div class="sub">
        <label class="linha">{$t('op.base')}
          <select value={cfg.base} onchange={(e) => salvar({ base: e.currentTarget.value as BaseNivelOp })}>
            {#each BASES as b (b)}<option value={b}>{$t(`op.base_${b}`)}</option>{/each}
          </select></label>
        {#if cfg.base === 'ativo'}<span class="mudo">{$t('op.base_ativo_dica')}</span>{/if}
        <label class="linha">{$t('op.margem')}
          <input type="number" min="-10" max="10" value={cfg.margem} onchange={(e) => salvar({ margem: Number(e.currentTarget.value) })} /></label>
        <span class="mudo">{$t('op.margem_dica')}</span>
      </div>
    {/if}

    <label class="check"><input type="checkbox" role="switch" checked={cfg.selar} onchange={(e) => salvar({ selar: e.currentTarget.checked })} />
      <span><strong>{$t('op.selar')}</strong><span class="mudo">{$t('op.selar_dica')}</span></span></label>
    {#if cfg.selar}
      <div class="sub">
        <label class="linha">{$t('op.frasco')}
          <select value={cfg.frasco} onchange={(e) => salvar({ frasco: e.currentTarget.value })}>
            {#each frascos as f (f)}
              {@const tem = estado.em ? (estado.itens[f] ?? 0) : undefined}
              <option value={f}>{f}{tem === undefined ? '' : ` (${fmt(tem)})`}</option>
            {/each}
          </select></label>
      </div>
    {/if}
    <div class="sub">
      <label class="linha">{$t('op.aviso_sombra')}
        <select value={cfg.avisoSombra} onchange={(e) => salvar({ avisoSombra: e.currentTarget.value as AvisoSombraOp })}>
          {#each AVISOS_SOMBRA_OP as a (a)}<option value={a}>{$t(`op.aviso_${a}`)}</option>{/each}
        </select></label>
      <span class="mudo">{$t('op.aviso_sombra_dica')}</span>
    </div>

    <label class="check"><input type="checkbox" role="switch" checked={cfg.votar} onchange={(e) => salvar({ votar: e.currentTarget.checked })} />
      <span><strong>{$t('op.votar')}</strong><span class="mudo">{$t('op.votar_dica')}</span></span></label>
    {#if cfg.votar && !onrascunho}
      <div class="sub"><VotoOnePiece {perfilId} /></div>
    {/if}

    <label class="check"><input type="checkbox" role="switch" checked={cfg.comprar} onchange={(e) => salvar({ comprar: e.currentTarget.checked })} />
      <span><strong>{$t('op.comprar')}</strong><span class="mudo">{$t('op.comprar_dica')}</span></span></label>
    {#if cfg.comprar}
      <div class="sub">
        <label class="linha">{$t('op.reserva_a')}
          <input type="number" min="0" step="100" value={cfg.reserva} onchange={(e) => salvar({ reserva: Number(e.currentTarget.value) })} />
          {$t('op.reserva_b')}</label>
        <span class="mudo">{$t('auto.dica')}</span>
        <div class="tabela">
          <span class="cab">{$t('auto.col_item')}</span>
          <span class="cab num" title={$t('auto.tem_dica')}>{$t('auto.col_tem')}</span>
          <span class="cab num">{$t('auto.abaixo')}</span>
          <span class="cab num">{$t('auto.ate')}</span>
          {#each grupos as g (g.nome)}
            <strong class="grupo">{g.nome}</strong>
            {#each g.itens as i (i.nome)}
              {@const r = cfg.regras[i.nome] ?? { min: 0, alvo: 0 }}
              {@const tem = estado.em ? (estado.itens[i.nome] ?? 0) : undefined}
              <span class="item"><span class="ico">{i.ic ?? '⚗️'}</span>
                <span class="nome"><span class="txt">{i.nome}</span><small>฿ {fmt(i.preco)}</small></span></span>
              <span class="tem num" class:baixo={tem !== undefined && r.min > 0 && tem < r.min} title={$t('auto.tem_dica')}>{tem === undefined ? '—' : fmt(tem)}</span>
              <input type="number" min="0" aria-label="{i.nome}: {$t('auto.abaixo')}" value={r.min} onchange={(e) => regra(i.nome, 'min', e.currentTarget.value)} />
              <input type="number" min="0" aria-label="{i.nome}: {$t('auto.ate')}" value={r.alvo} onchange={(e) => regra(i.nome, 'alvo', e.currentTarget.value)} />
            {/each}
          {/each}
        </div>
      </div>
    {/if}
  </div>
{/if}

<style>
  .op { display: flex; flex-direction: column; gap: 8px; }
  .agora { display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 0; padding: 6px 10px; border-radius: 8px; background: var(--campo); border: 1px solid var(--borda); font-size: 12px; color: var(--texto); }
  .agora .msg { color: var(--texto2); }
  .check { display: flex; flex-direction: row; align-items: flex-start; gap: 8px; color: var(--texto); }
  .check > span { display: flex; flex-direction: column; gap: 2px; }
  .mudo { color: var(--texto2); font-size: 12px; }
  .sub { display: flex; flex-direction: column; gap: 8px; margin-left: 26px; padding-left: 10px; border-left: 2px solid var(--borda, #444); }
  .linha { display: flex; flex-direction: row; align-items: center; gap: 8px; color: var(--texto); }
  .linha input { width: 7em; }
  .tabela { display: grid; grid-template-columns: minmax(0, 1fr) 4.5em 5.5em 5.5em; gap: 4px 8px; align-items: center; }
  .cab { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--texto2); }
  .num { text-align: right; }
  .grupo { grid-column: 1 / -1; margin-top: 6px; font-size: 12px; color: var(--texto); }
  .item { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .ico { width: 22px; flex: none; text-align: center; }
  .nome { display: flex; flex-direction: column; min-width: 0; line-height: 1.2; }
  .nome .txt { color: var(--texto); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .nome small { color: var(--texto2); font-size: 11px; }
  .tem { font-variant-numeric: tabular-nums; color: var(--texto); }
  .tem.baixo { color: var(--aviso, #ffb02e); }
  .tabela input { width: 100%; min-width: 0; text-align: right; }
</style>
