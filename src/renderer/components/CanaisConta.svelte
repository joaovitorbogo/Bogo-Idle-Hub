<script lang="ts">
  // Canais que UMA conta de stream assiste (ordem = prioridade; o farm assiste até 2 ao vivo de cada vez).
  // Cada mudança é gravada na hora na conta (sobre a conta mais recente da store), como as regras de troca.
  import type { CanalFarm, StreamAccount } from '../../shared/types'
  import { get } from 'svelte/store'
  import { dados, estadosStream } from '../lib/stores'
  import { salvarConta } from '../lib/api'
  import { adicionarCanais, moverCanal, slugsDeTexto } from '../../shared/canais'
  import { t } from '../lib/i18n'

  let { contaId }: { contaId: string } = $props()

  const conta = $derived($dados?.contas.find((c) => c.id === contaId))
  const canais = $derived(conta?.canais ?? [])
  const status = $derived(new Map(($estadosStream[contaId]?.canais ?? []).map((c) => [c.slug, c])))
  let texto = $state('')
  let erro = $state('')

  async function gravar(muda: (l: CanalFarm[]) => CanalFarm[]) {
    const atual = get(dados)?.contas.find((c) => c.id === contaId)
    if (!atual) return
    erro = ''
    const nova: StreamAccount = { ...atual, canais: muda(atual.canais.map((c) => ({ ...c }))) }
    try { await salvarConta(nova) } catch (e) { erro = (e as Error).message }
  }
  // Vários de uma vez (um por linha). Os válidos entram; os que não são nome de canal ficam na caixa,
  // com o aviso, para a pessoa corrigir só eles.
  async function adicionar() {
    if (!conta) return
    const { validos, invalidos } = slugsDeTexto(texto, conta.plataforma)
    if (!validos.length && !invalidos.length) return
    texto = invalidos.join('\n')
    if (validos.length) await gravar((l) => adicionarCanais(l, validos))
    if (invalidos.length) erro = $t('canais.invalidos', { lista: invalidos.join(', ') })
  }
</script>

<div class="canais">
  <span class="titulo">{$t('canais.titulo')}</span>
  <span class="mudo">{$t('canais.dica')}</span>
  {#each canais as c, i (c.slug)}
    {@const st = status.get(c.slug)}
    <div class="canal" class:off={!c.ativo}>
      <span class="pos">{i + 1}</span>
      <label class="check"><input type="checkbox" checked={c.ativo} title={$t('canais.ativo')}
        onchange={(e) => { const v = e.currentTarget.checked; void gravar((l) => l.map((x) => (x.slug === c.slug ? { ...x, ativo: v } : x))) }} />
        <span class="slug">{c.slug}</span></label>
      {#if st?.assistindo}<span class="tag assistindo">{$t('canais.assistindo')}</span>
      {:else if st?.aoVivo}<span class="tag vivo">{$t('canais.ao_vivo')}</span>{/if}
      <span class="esp"></span>
      <button type="button" class="mini" disabled={i === 0} onclick={() => gravar((l) => moverCanal(l, i, -1))} title={$t('canais.subir')} aria-label={$t('canais.subir')}>↑</button>
      <button type="button" class="mini" disabled={i === canais.length - 1} onclick={() => gravar((l) => moverCanal(l, i, 1))} title={$t('canais.descer')} aria-label={$t('canais.descer')}>↓</button>
      <button type="button" class="mini" onclick={() => gravar((l) => l.filter((x) => x.slug !== c.slug))} title={$t('canais.remover')} aria-label={$t('canais.remover')}>×</button>
    </div>
  {:else}
    <span class="aviso">{$t('canais.vazio')}</span>
  {/each}
  <div class="add">
    <textarea rows="3" placeholder={$t('canais.placeholder')} bind:value={texto} maxlength="4000"
      onkeydown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void adicionar() } }}></textarea>
    <button type="button" disabled={!texto.trim()} onclick={adicionar}>{$t('canais.adicionar')}</button>
  </div>
  {#if erro}<span class="erro">{erro}</span>{/if}
</div>

<style>
  .canais { display: flex; flex-direction: column; gap: 6px; border-top: 1px dashed var(--borda); padding-top: 8px; }
  .titulo { font-size: 12px; color: var(--texto2); }
  .canal { display: flex; align-items: center; gap: 6px; border: 1px solid var(--borda); border-radius: 6px; padding: 3px 6px; }
  .canal.off { opacity: 0.55; }
  .pos { width: 1.4em; text-align: center; color: var(--texto2); font-size: 11px; font-variant-numeric: tabular-nums; }
  label.check { display: flex; flex-direction: row; align-items: center; gap: 6px; color: var(--texto); font-size: 13px; min-width: 0; }
  .slug { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tag { font-size: 11px; border-radius: 4px; padding: 0 5px; }
  .tag.vivo { color: var(--erro); border: 1px solid var(--erro); }
  .tag.assistindo { color: var(--ok); border: 1px solid var(--ok); }
  .esp { flex: 1; }
  .mini { padding: 0 8px !important; }
  .add { display: flex; gap: 8px; align-items: flex-start; }
  .add textarea { flex: 1; min-width: 0; resize: vertical; font: inherit; }
  .mudo { color: var(--texto2); font-size: 12px; }
  .aviso { color: var(--aviso, #e6b450); font-size: 12px; }
  .erro { color: var(--erro); font-size: 12px; }
</style>
