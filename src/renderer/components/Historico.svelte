<script lang="ts">
  import type { EventoHub } from '../../shared/types'
  import { TIPOS_EVENTO, TIPOS_PONTOS, textoAtividade, tiposDaAba, type AbaAtividade } from '../../shared/atividade'
  import { atualizacao, dados, eventos } from '../lib/stores'
  import { exportarAtividade, recentes } from '../lib/api'
  import { t } from '../lib/i18n'
  import { horaLocal } from '../lib/visual'
  import Modal from './Modal.svelte'

  let { onfechar, embutido = false }: { onfechar: () => void; embutido?: boolean } = $props()

  // Os pontos por assistir na Twitch/Kick chegam aos montes: ficam numa aba separada dos avisos.
  let aba = $state<AbaAtividade>('avisos')
  let perfilId = $state('')
  let tipo = $state('')
  const tiposDaLista = $derived(TIPOS_EVENTO.filter((x) => TIPOS_PONTOS.has(x) === (aba === 'pontos')))

  function trocarAba(a: AbaAtividade) { aba = a; tipo = '' }
  let lista = $state<EventoHub[]>([])

  // Recarrega quando o filtro muda ou chega evento novo.
  $effect(() => {
    void $eventos.length
    const filtro = { perfilId: perfilId || undefined, tipos: tiposDaAba(aba, tipo), limite: 500 }
    let vivo = true
    recentes(filtro).then((r) => { if (vivo) lista = r }).catch(() => {})
    return () => { vivo = false }
  })

  const apelido = (id?: string) => $dados?.perfis.find((p) => p.id === id)?.apelido ?? ''
  function nomeConta(id?: string): string | undefined {
    const c = $dados?.contas.find((x) => x.id === id)
    return c ? `${c.plataforma === 'twitch' ? 'Twitch' : 'Kick'} ${c.usuario}` : undefined
  }

  // Exporta o que o filtro mostra (até 5000 eventos), com o detalhe técnico das trocas que falharam.
  let exportando = $state(false)
  let avisoExport = $state('')
  async function exportar() {
    exportando = true
    avisoExport = ''
    try {
      const lista = await recentes({ perfilId: perfilId || undefined, tipos: tiposDaAba(aba, tipo), limite: 5000 })
      const agora = Date.now()
      const texto = textoAtividade(lista, {
        perfil: (id) => apelido(id) || undefined, conta: nomeConta, rotulo: (x) => $t('tipo.' + x),
        geradoEm: agora, versao: $atualizacao?.versaoAtual ?? ''
      })
      const d = new Date(agora)
      const dois = (n: number) => String(n).padStart(2, '0')
      const nome = `atividade-${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}-${dois(d.getHours())}${dois(d.getMinutes())}.txt`
      const r = await exportarAtividade(nome, texto)
      if (r.ok) avisoExport = $t('hist.exportado', { n: lista.length })
      else if (!r.cancelou) avisoExport = $t('hist.exportar_falhou', { erro: r.erro ?? '' })
    } catch (e) {
      avisoExport = $t('hist.exportar_falhou', { erro: (e as Error).message })
    } finally {
      exportando = false
    }
  }
</script>

<Modal titulo={embutido ? $t('nav.atividade') : $t('hist.titulo')} {onfechar} {embutido} largura={760}>
  <div class="abas" role="tablist">
    <button role="tab" aria-selected={aba === 'avisos'} class:on={aba === 'avisos'} onclick={() => trocarAba('avisos')}>{$t('hist.aba_avisos')}</button>
    <button role="tab" aria-selected={aba === 'pontos'} class:on={aba === 'pontos'} onclick={() => trocarAba('pontos')}>{$t('hist.aba_pontos')}</button>
  </div>
  <div class="filtros">
    <label>{$t('hist.perfil')}
      <select bind:value={perfilId}>
        <option value="">{$t('hist.todas')}</option>
        {#each $dados?.perfis ?? [] as p (p.id)}<option value={p.id}>{p.apelido}</option>{/each}
      </select>
    </label>
    <label>{$t('hist.tipo')}
      <select bind:value={tipo}>
        <option value="">{$t('hist.todos')}</option>
        {#each tiposDaLista as x (x)}<option value={x}>{$t('tipo.' + x)}</option>{/each}
      </select>
    </label>
    <div class="exportar">
      {#if avisoExport}<span class="mudo">{avisoExport}</span>{/if}
      <button onclick={exportar} disabled={exportando} title={$t('hist.exportar_dica')}>{$t('hist.exportar')}</button>
    </div>
  </div>
  <div class="lista">
    {#each lista as e (e.ts + e.tipo + e.texto + (e.perfilId ?? ''))}
      <div class="ev">
        <time>{horaLocal(e.ts)}</time>
        <span class={'tipo ' + e.tipo}>{$t('tipo.' + e.tipo)}</span>
        <span class="quem">{apelido(e.perfilId)}</span>
        <span class="texto" class:com-detalhe={!!e.detalhe} title={e.detalhe}>{e.texto}</span>
      </div>
    {:else}<p class="mudo">{$t('hist.vazio')}</p>{/each}
  </div>
</Modal>

<style>
  .abas { display: flex; gap: 4px; margin-bottom: 10px; border-bottom: 1px solid var(--borda); }
  .abas button { background: none; border: none; border-bottom: 2px solid transparent; padding: 6px 12px; color: var(--texto2); cursor: pointer; font: inherit; }
  .abas button.on { color: var(--texto); border-bottom-color: var(--acento); }
  .filtros { display: flex; gap: 12px; margin-bottom: 10px; align-items: flex-end; }
  .exportar { margin-left: auto; display: flex; gap: 8px; align-items: center; font-size: 12px; }
  .com-detalhe { cursor: help; text-decoration: underline dotted var(--texto2); text-underline-offset: 3px; }
  label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--texto2); }
  .lista { max-height: 55vh; overflow-y: auto; border: 1px solid var(--borda); border-radius: 6px; font-size: 12.5px; }
  .ev { display: grid; grid-template-columns: 72px 130px 110px 1fr; gap: 8px; padding: 5px 10px; border-bottom: 1px solid var(--borda); }
  .ev:last-child { border-bottom: none; }
  time { color: var(--texto2); font-variant-numeric: tabular-nums; }
  .quem { color: var(--texto2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tipo.caiu, .tipo.erro, .tipo.precisa_atencao, .tipo.troca_falhou { color: var(--erro); }
  .tipo.recarregou, .tipo.relogar { color: var(--aviso); }
  .tipo.conectada, .tipo.voltou, .tipo.troca_ok { color: var(--ok); }
  p.mudo { color: var(--texto2); padding: 12px; margin: 0; }
  span.mudo { color: var(--texto2); }
</style>
