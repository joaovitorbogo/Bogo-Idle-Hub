<script lang="ts">
  // Canais que UMA conta de stream assiste (ordem = prioridade; o farm assiste até 2 ao vivo de cada vez).
  // Cada mudança é gravada na hora na conta (sobre a conta mais recente da store), como as regras de troca.
  import type { CanalFarm, StreamAccount } from '../../shared/types'
  import { get } from 'svelte/store'
  import { dados, estadosStream, plataformas } from '../lib/stores'
  import { parceirosMaisRecentes, parceirosNovos } from '../../shared/buffs'
  import { salvarConta } from '../lib/api'
  import { adicionarCanais, moverCanal, slugsDeTexto } from '../../shared/canais'
  import { t } from '../lib/i18n'
  import Secao from './Secao.svelte'

  let { contaId }: { contaId: string } = $props()

  const conta = $derived($dados?.contas.find((c) => c.id === contaId))
  const canais = $derived(conta?.canais ?? [])
  const status = $derived(new Map(($estadosStream[contaId]?.canais ?? []).map((c) => [c.slug, c])))
  const vivos = $derived(canais.filter((c) => status.get(c.slug)?.aoVivo).length)
  const assistindo = $derived(canais.filter((c) => status.get(c.slug)?.assistindo).map((c) => c.slug))
  const resumo = $derived(canais.length
    ? [$t('canais.resumo_n', { n: canais.length }), vivos ? $t('canais.resumo_vivos', { n: vivos }) : '', assistindo.length ? `▶ ${assistindo.join(', ')}` : ''].filter(Boolean).join(' · ')
    : $t('canais.resumo_vazio'))
  // Parceiros da plataforma lidos do jogo (a lista é a mesma para todo jogador: vale a leitura mais recente).
  const parceiros = $derived(conta ? parceirosMaisRecentes(Object.values($plataformas), conta.plataforma) : [])
  const novos = $derived(parceirosNovos(parceiros, canais))
  let texto = $state('')
  let erro = $state('')

  async function gravarConta(muda: (c: StreamAccount) => StreamAccount) {
    const atual = get(dados)?.contas.find((c) => c.id === contaId)
    if (!atual) return
    erro = ''
    try { await salvarConta(muda({ ...atual, canais: atual.canais.map((c) => ({ ...c })) })) } catch (e) { erro = (e as Error).message }
  }
  const gravar = (muda: (l: CanalFarm[]) => CanalFarm[]) => gravarConta((c) => ({ ...c, canais: muda(c.canais) }))
  // A sincronização em si roda no main (também com o editor fechado), a cada leitura dos parceiros do jogo.
  const seguir = (v: boolean) => gravarConta((c) => ({ ...c, seguirParceiros: v }))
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

<Secao titulo={$t('canais.titulo')} chave="canais" {resumo} nivel={2}>
  <span class="mudo">{$t('canais.dica')}</span>
  <label class="check seguir" title={$t('canais.seguir_dica')}>
    <input type="checkbox" checked={conta?.seguirParceiros === true} onchange={(e) => void seguir(e.currentTarget.checked)} />
    {$t('canais.seguir')}
  </label>
  {#if conta?.seguirParceiros}<span class="mudo">{parceiros.length ? $t('canais.seguir_ok', { n: parceiros.filter((p) => p.ativo).length }) : $t('canais.seguir_sem')}</span>{/if}
  <div class="grade">
  {#each canais as c, i (c.slug)}
    {@const st = status.get(c.slug)}
    <div class="canal" class:off={!c.ativo}>
      <span class="pos">{i + 1}</span>
      <label class="check"><input type="checkbox" checked={c.ativo} title={$t('canais.ativo')}
        onchange={(e) => { const v = e.currentTarget.checked; void gravar((l) => l.map((x) => (x.slug === c.slug ? { ...x, ativo: v } : x))) }} />
        <span class="slug" title={c.parceiro ? $t('canais.eh_parceiro') : undefined}>{c.slug}</span></label>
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
  </div>
  <div class="add">
    <textarea rows="3" placeholder={$t('canais.placeholder')} bind:value={texto} maxlength="4000"
      onkeydown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void adicionar() } }}></textarea>
    <div class="botoes">
      <button type="button" disabled={!texto.trim()} onclick={adicionar}>{$t('canais.adicionar')}</button>
      {#if novos.length && !conta?.seguirParceiros}
        <button type="button" title={$t('canais.parceiros_dica', { lista: novos.map((p) => p.nome).join(', ') })}
          onclick={() => gravar((l) => adicionarCanais(l, novos.map((p) => p.canal)))}>{$t('canais.parceiros', { n: novos.length })}</button>
      {/if}
    </div>
  </div>
  {#if erro}<span class="erro">{erro}</span>{/if}
</Secao>

<style>
  /* Em grade: com dezenas de canais a lista usa a largura do editor em vez de virar uma coluna comprida.
     A ordem (prioridade) corre da esquerda para a direita, linha a linha. */
  .grade { display: grid; grid-template-columns: repeat(auto-fill, minmax(215px, 1fr)); gap: 4px; max-height: 360px; overflow-y: auto; padding-right: 2px; }
  .canal { min-width: 0; display: flex; align-items: center; gap: 6px; border: 1px solid var(--borda); border-radius: 6px; padding: 3px 6px; }
  .canal.off { opacity: 0.55; }
  .pos { width: 1.4em; text-align: center; color: var(--texto2); font-size: 11px; font-variant-numeric: tabular-nums; }
  label.check { display: flex; flex-direction: row; align-items: center; gap: 6px; color: var(--texto); font-size: 13px; min-width: 0; }
  label.seguir { align-self: flex-start; }
  .slug { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tag { flex: none; white-space: nowrap; font-size: 11px; border-radius: 4px; padding: 0 5px; }
  .tag.vivo { color: var(--erro); border: 1px solid var(--erro); }
  .tag.assistindo { color: var(--ok); border: 1px solid var(--ok); }
  .esp { flex: 1; }
  .mini { padding: 0 6px !important; }
  .add { display: flex; gap: 8px; align-items: flex-start; }
  .add textarea { flex: 1; min-width: 0; resize: vertical; font: inherit; color: var(--texto); background: var(--campo); border: 1px solid var(--borda); border-radius: 6px; padding: 5px 8px; }
  .add textarea:focus-visible { outline: 2px solid var(--acento); outline-offset: 1px; }
  .botoes { display: flex; flex-direction: column; gap: 6px; }
  .mudo { color: var(--texto2); font-size: 12px; }
  .aviso { color: var(--aviso, #e6b450); font-size: 12px; }
  .erro { color: var(--erro); font-size: 12px; }
</style>
