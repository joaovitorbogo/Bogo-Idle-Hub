<script lang="ts">
  // "Passar para o jogo": mostra, conta por conta, o que das automações do Hub vai para a janela Automações do PokeIdle,
  // e só manda no clique. A prévia e o envio fazem o mesmo caminho no main (src/main/modulos/para-o-jogo.ts).
  import { onMount } from 'svelte'
  import { JOGO_POKEIDLE } from '../../shared/modulos'
  import { COINS_MAX, GRUPOS_PARA_O_JOGO, TETO_DIA_PADRAO, type Frase, type GrupoParaOJogo, type PlanoGrupo, type RelatorioParaOJogo } from '../../shared/para-o-jogo'
  import { paraOJogo } from '../lib/api'
  import { idioma, t } from '../lib/i18n'
  import { textoDaFrase } from '../lib/para-o-jogo'
  import { dados } from '../lib/stores'
  import Modal from './Modal.svelte'

  let { onfechar }: { onfechar: () => void } = $props()

  const contas = $derived(($dados?.perfis ?? []).filter((p) => p.gameId === JOGO_POKEIDLE))
  const ligadas = $derived(contas.filter((p) => p.ligado))
  const desligadas = $derived(contas.filter((p) => !p.ligado))

  // O Radar compra com Coins e gemas: só vai para o jogo se for marcado.
  let marcado = $state<Record<GrupoParaOJogo, boolean>>({ compras: true, treino: true, chocadeira: true, captura: true, radar: false })
  let deFora = $state<Record<string, boolean>>({})
  let tetoDia = $state<number | null>(null)
  let desligar = $state(true)
  let relatorios = $state<Record<string, Partial<RelatorioParaOJogo> & { erro?: string }>>({})
  let fazendo = $state<Record<string, 'lendo' | 'passando' | undefined>>({})

  const passando = $derived(Object.values(fazendo).includes('passando'))
  const temOQuePassar = (id: string) => (relatorios[id]?.planos ?? []).some((p) => marcado[p.grupo] && (p.situacao === 'vai' || p.situacao === 'igual'))
  const alvos = $derived(ligadas.filter((c) => !deFora[c.id] && temOQuePassar(c.id)))

  const fila: Record<string, Promise<void>> = {}
  /** Um pedido por vez em cada conta (o main recusa o segundo): quem clica em passar durante a leitura espera por ela. */
  function pedir(perfilId: string, enviar: boolean): void {
    const pedido = { perfilId, enviar, grupos: GRUPOS_PARA_O_JOGO.filter((g) => marcado[g]), tetoDia: tetoDia ?? undefined, desligar }
    fila[perfilId] = (fila[perfilId] ?? Promise.resolve()).then(async () => {
      fazendo[perfilId] = enviar ? 'passando' : 'lendo'
      try { relatorios[perfilId] = await paraOJogo(pedido) } catch (e) { relatorios[perfilId] = { erro: (e as Error).message } }
      fazendo[perfilId] = undefined
    })
  }
  const ler = () => { for (const c of ligadas) pedir(c.id, false) }
  const passar = () => { for (const c of alvos) pedir(c.id, true) }
  onMount(ler)

  const texto = (f: Frase) => textoDaFrase(f, $t, $idioma)
  /** O que aconteceu (ou vai acontecer) com o grupo nesta conta, e a cor disso. */
  function etiqueta(id: string, p: PlanoGrupo): { texto: string; cor: string } {
    const r = relatorios[id]?.resultados?.find((x) => x.grupo === p.grupo)
    if (r?.ok) return { texto: $t(r.desligou ? 'pj.r.desligou' : 'pj.r.ok'), cor: 'ok' }
    if (r) return { texto: $t('pj.r.falhou', { motivo: $t(`pj.m.${r.motivo}`) }), cor: 'erro' }
    if (!marcado[p.grupo]) return { texto: $t('pj.p.fora'), cor: '' }
    return { texto: $t(`pj.p.${p.situacao}`), cor: p.situacao === 'vai' ? 'vai' : p.situacao === 'igual' ? 'ok' : p.situacao === 'semVip' ? 'aviso' : '' }
  }
</script>

<Modal titulo={$t('pj.botao')} {onfechar} largura={760} fecharNoFundo={false}>
  <div class="tela">
    <p class="mudo">{$t('pj.intro')}</p>

    <fieldset disabled={passando}>
      <legend>{$t('pj.o_que')}</legend>
      {#each GRUPOS_PARA_O_JOGO as g (g)}
        <label class="opcao"><input type="checkbox" bind:checked={marcado[g]} /> <span><strong>{$t(`pj.g.${g}`)}</strong> <span class="mudo">{$t(`pj.g.${g}_dica`)}</span></span></label>
      {/each}
      <label class="teto">{$t('pj.teto_a')}
        <input type="number" min="1" max={COINS_MAX} step="1" placeholder={TETO_DIA_PADRAO.toLocaleString($idioma)} bind:value={tetoDia} onchange={ler} />
        {$t('pj.teto_b')}</label>
      <span class="mudo recuo">{$t('pj.teto_dica', { padrao: TETO_DIA_PADRAO.toLocaleString($idioma) })}</span>
      <label class="opcao separada"><input type="checkbox" bind:checked={desligar} /> <span><strong>{$t('pj.desligar')}</strong> <span class="mudo">{$t('pj.desligar_dica')}</span></span></label>
    </fieldset>

    <h3>{$t('pj.contas')}</h3>
    {#if !ligadas.length}<p class="mudo">{$t('pj.sem_contas')}</p>{/if}
    {#each ligadas as c (c.id)}
      {@const r = relatorios[c.id]}
      {@const planos = (r?.planos ?? []).filter((p) => p.situacao !== 'desligada')}
      {@const desligados = (r?.planos ?? []).filter((p) => p.situacao === 'desligada')}
      <section class="conta" class:apagada={deFora[c.id]}>
        <label class="cab"><input type="checkbox" checked={!deFora[c.id]} disabled={passando} onchange={(e) => { deFora[c.id] = !e.currentTarget.checked }} />
          <strong>{c.apelido}</strong>
          {#if r?.situacao === 'ok'}<span class="selo" class:aviso={!r.vip}>{$t(r.vip ? 'pj.vip' : 'pj.sem_vip')}</span>{/if}
          {#if fazendo[c.id]}<span class="mudo" role="status">{$t(fazendo[c.id] === 'lendo' ? 'pj.lendo' : 'pj.passando')}</span>{/if}
        </label>
        {#if r?.erro}<p class="erro">{r.erro}</p>
        {:else if r && r.situacao !== 'ok'}<p class="aviso">{$t(`pj.s.${r.situacao}`)}</p>
        {:else if r}
          {#if !r.vip && planos.length}<p class="aviso">{$t('pj.a.sem_vip')}</p>{/if}
          {#each planos as p (p.grupo)}
            {@const e = etiqueta(c.id, p)}
            <div class="grupo" class:apagado={!marcado[p.grupo]}>
              <span class="nome">{$t(`pj.g.${p.grupo}`)}</span> <span class="etiqueta {e.cor}">{e.texto}</span>
              {#if p.frases.length}<p class="mudo">{p.frases.map(texto).join(' · ')}</p>{/if}
              {#each p.avisos as a (a.chave)}<p class="aviso">{texto(a)}</p>{/each}
            </div>
          {:else}<p class="mudo">{$t('pj.nada')}</p>
          {/each}
          {#if planos.length && desligados.length}<p class="mudo">{$t('pj.desligadas', { nomes: desligados.map((p) => $t(`pj.g.${p.grupo}`)).join(', ') })}</p>{/if}
        {/if}
      </section>
    {/each}
    {#if desligadas.length}<p class="mudo">{$t('pj.contas_fora', { nomes: desligadas.map((c) => c.apelido).join(', ') })}</p>{/if}
    <p class="mudo">{$t('pj.continua')}</p>
  </div>
  <footer>
    <button type="button" onclick={ler} disabled={passando || !ligadas.length}>{$t('pj.reler')}</button>
    <span class="esp"></span>
    <button type="button" onclick={onfechar}>{$t('pj.fechar')}</button>
    <button type="button" class="primario" onclick={passar} disabled={passando || !alvos.length}>{passando ? $t('pj.passando') : $t('pj.enviar', { n: alvos.length })}</button>
  </footer>
</Modal>

<style>
  .tela { display: flex; flex-direction: column; gap: 10px; }
  p, h3 { margin: 0; }
  h3 { font-size: 13px; font-weight: 600; margin-top: 4px; }
  fieldset { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 10px 14px 12px; border: 1px solid var(--borda); border-radius: 8px; }
  legend { padding: 0 6px; font-weight: 600; }
  .opcao { display: flex; align-items: flex-start; gap: 8px; }
  .opcao input { margin-top: 3px; flex: none; }
  .separada { margin-top: 6px; padding-top: 10px; border-top: 1px solid var(--borda); }
  .teto { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 4px 0 0 22px; }
  .teto input { width: 11em; text-align: right; }
  .recuo { margin-left: 22px; }
  .mudo { color: var(--texto2); font-size: 12px; }
  .aviso { color: var(--aviso); font-size: 12px; }
  .erro { color: var(--erro); font-size: 12px; }
  .conta { display: flex; flex-direction: column; gap: 8px; padding: 10px 14px 12px; background: var(--cartao); border: 1px solid var(--borda); border-radius: 8px; }
  .cab { display: flex; align-items: center; gap: 8px; }
  .selo { padding: 0 6px; border: 1px solid var(--borda2); border-radius: 6px; color: var(--texto2); font-size: 11px; }
  .selo.aviso { color: var(--aviso); }
  .grupo { margin-left: 22px; overflow-wrap: anywhere; }
  .grupo .nome { font-weight: 600; }
  .conta > p { margin-left: 22px; }
  .etiqueta { margin-left: 6px; color: var(--texto2); font-size: 12px; }
  .etiqueta.vai { color: var(--info); }
  .etiqueta.ok { color: var(--ok); }
  .etiqueta.aviso { color: var(--aviso); }
  .etiqueta.erro { color: var(--erro); }
  .apagado, .apagada > :not(.cab) { opacity: 0.5; }
  footer { position: sticky; bottom: -16px; display: flex; align-items: center; gap: 8px; margin: 14px -16px -16px; padding: 12px 16px; background: var(--painel); border-top: 1px solid var(--borda); }
  .esp { flex: 1; }
  /* O botão que envia não pode parecer igual ao Fechar. */
  .primario { background: var(--acento) !important; border-color: var(--acento) !important; color: #fff !important; }
  .primario:disabled { opacity: 0.5; }
</style>
