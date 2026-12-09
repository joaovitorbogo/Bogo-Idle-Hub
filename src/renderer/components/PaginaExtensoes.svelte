<script lang="ts">
  // Página Extensões: as extensões instaladas e os módulos do PokeIdle, cada um com "Todas" e uma pílula por
  // conta para ligar/desligar. Ao mudar, a conta recarrega (o main compara com o instantâneo da view).
  import { get } from 'svelte/store'
  import type { Profile } from '../../shared/types'
  import { JOGO_POKEIDLE, MODULOS_POKEIDLE, flagsEfetivas, temExtensaoPokeIdle, type ModuloPokeIdle } from '../../shared/modulos'
  import { comExtensao, comModulo, estadoTodas } from '../../shared/extensoes-conta'
  import { dados, estados } from '../lib/stores'
  import { salvarPerfil } from '../lib/api'
  import { t } from '../lib/i18n'
  import { corEstadoConta } from '../lib/visual'
  import Extensoes from './Extensoes.svelte'
  import Icone from './Icone.svelte'

  let erro = $state('')
  let maisFormas = $state(false)
  const perfis = $derived($dados?.perfis ?? [])
  const pokeidle = $derived(perfis.filter((p) => p.gameId === JOGO_POKEIDLE))
  const usadas = $derived($dados?.extensoes.filter((x) => perfis.some((p) => p.extensoes.includes(x.id))).length ?? 0)
  const contasComExt = $derived(perfis.filter((p) => p.extensoes.length > 0).length)

  // Sempre sobre o perfil mais recente da store.
  async function aplicar(ids: string[], mudar: (p: Profile) => Profile): Promise<void> {
    erro = ''
    for (const id of ids) {
      const atual = get(dados)?.perfis.find((p) => p.id === id)
      if (!atual) continue
      try { await salvarPerfil(mudar(atual)) } catch (e) { erro = (e as Error).message; return }
    }
  }
  const extLigada = (extId: string) => (p: Profile) => p.extensoes.includes(extId)
  const modLigado = (m: ModuloPokeIdle) => (p: Profile) => flagsEfetivas(p.modulos)[m]
  const alternarExt = (p: Profile, extId: string) => void aplicar([p.id], (x) => comExtensao(x, extId, !x.extensoes.includes(extId)))
  const todasExt = (extId: string) => {
    const ligar = estadoTodas(perfis, extLigada(extId)) !== 'todas'
    void aplicar(perfis.filter((p) => extLigada(extId)(p) !== ligar).map((p) => p.id), (x) => comExtensao(x, extId, ligar))
  }
  const alternarMod = (p: Profile, m: ModuloPokeIdle) => void aplicar([p.id], (x) => comModulo(x, m, !flagsEfetivas(x.modulos)[m]))
  const todasMod = (m: ModuloPokeIdle) => {
    const ligar = estadoTodas(pokeidle, modLigado(m)) !== 'todas'
    void aplicar(pokeidle.filter((p) => modLigado(m)(p) !== ligar).map((p) => p.id), (x) => comModulo(x, m, ligar))
  }
  const comExtPokeIdle = (p: Profile) => temExtensaoPokeIdle(p, $dados?.extensoes ?? [])
</script>

{#snippet pilulas(lista: Profile[], ligado: (p: Profile) => boolean, alternar: (p: Profile) => void, todas: () => void, bloqueada?: (p: Profile) => boolean)}
  {@const est = estadoTodas(lista, ligado)}
  <div class="pilulas">
    <button class="chave" class:on={est === 'todas'} class:meio={est === 'algumas'} onclick={todas} role="switch" aria-checked={est === 'todas'} title={$t('ext.todas_dica')}>
      <i></i><span>{$t('ext.todas')}</span>
    </button>
    {#each lista as p (p.id)}
      {@const on = ligado(p)}
      <button class="pilula" class:on disabled={bloqueada?.(p)} onclick={() => alternar(p)} aria-pressed={on}
        title={bloqueada?.(p) ? $t('modulos.aviso_ext') : $t(on ? 'ext.desligar_em' : 'ext.ligar_em', { conta: p.apelido })}>
        <i style:background={on ? corEstadoConta[$estados[p.id] ?? 'desligada'] : 'transparent'}></i>{p.apelido}
      </button>
    {/each}
  </div>
{/snippet}

<div class="pagina">
  <section class="faixa">
    <Icone nome="peca" tamanho={18} />
    <span><b>{$t('ext.n_instaladas', { n: $dados?.extensoes.length ?? 0 })}</b> · {$t('ext.em_uso', { n: usadas, c: contasComExt })}</span>
    <span class="esp"></span>
    <button class="link" onclick={() => { maisFormas = !maisFormas }}>{maisFormas ? '▾' : '▸'} {$t('ext.instalar')}</button>
  </section>
  {#if maisFormas}<section class="instalar"><Extensoes /></section>{/if}

  <h2>{$t('ext.instaladas')} <small>{$dados?.extensoes.length ?? 0}</small></h2>
  <p class="dica">{$t('ext.pagina_dica')}</p>
  <div class="lista">
    {#each $dados?.extensoes ?? [] as x (x.id)}
      <div class="linha">
        <div class="info"><strong>{x.nome}</strong> <small>{x.versao}</small><span class="pasta" title={x.pasta}>{x.pasta}</span></div>
        {@render pilulas(perfis, extLigada(x.id), (p) => alternarExt(p, x.id), () => todasExt(x.id))}
      </div>
    {:else}
      <p class="vazio">{$t('editor.sem_extensoes')}</p>
    {/each}
  </div>

  {#if pokeidle.length}
    <h2>{$t('ext.modulos')} <small>{MODULOS_POKEIDLE.length}</small></h2>
    <p class="dica">{$t('ext.modulos_dica')}</p>
    <div class="lista">
      {#each MODULOS_POKEIDLE as m (m.id)}
        <div class="linha">
          <div class="info"><strong>{m.titulo}</strong><span class="desc">{m.descricao}</span></div>
          {@render pilulas(pokeidle, modLigado(m.id), (p) => alternarMod(p, m.id), () => todasMod(m.id), comExtPokeIdle)}
        </div>
      {/each}
    </div>
  {/if}
  {#if erro}<p class="erro">{erro}</p>{/if}
</div>

<style>
  .pagina { height: 100%; overflow-y: auto; padding: 0 0 28px; }
  .faixa { display: flex; align-items: center; gap: 10px; padding: 18px 32px; border-bottom: 1px solid var(--borda); background: var(--painel); color: var(--texto2); }
  .faixa b { color: var(--texto); }
  .esp { flex: 1; }
  .link { background: none !important; border: none !important; color: var(--texto2) !important; padding: 2px 0 !important; }
  .link:hover { color: var(--texto) !important; }
  .instalar { padding: 14px 32px; border-bottom: 1px solid var(--borda); }
  h2 { margin: 26px 32px 2px; font-size: 20px; font-weight: 650; }
  h2 small { color: var(--texto2); font-weight: 400; font-size: 14px; margin-left: 4px; }
  .dica { margin: 0 32px 12px; color: var(--texto2); font-size: 13px; }
  .lista { margin: 0 32px; border: 1px solid var(--borda); border-radius: 14px; background: var(--cartao); overflow: hidden; }
  .linha { display: grid; grid-template-columns: minmax(220px, 1fr) minmax(0, 1.6fr); gap: 16px; padding: 14px 18px; align-items: center; }
  .linha + .linha { border-top: 1px solid var(--borda); }
  @media (max-width: 900px) { .linha { grid-template-columns: 1fr; } }
  .info { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .info small { color: var(--texto2); }
  .pasta, .desc { color: var(--texto2); font-size: 12px; overflow: hidden; text-overflow: ellipsis; }
  .pasta { white-space: nowrap; }
  .pilulas { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .chave { display: inline-flex; align-items: center; gap: 7px; background: none !important; border: none !important; padding: 2px 8px 2px 0 !important; color: var(--texto) !important; }
  .chave i { position: relative; width: 30px; height: 17px; border-radius: 9px; background: var(--campo); border: 1px solid var(--borda2); transition: background 0.12s; }
  .chave i::after { content: ''; position: absolute; top: 2px; left: 2px; width: 11px; height: 11px; border-radius: 50%; background: var(--texto2); transition: left 0.12s; }
  .chave.on i { background: var(--acento); border-color: var(--acento); }
  .chave.on i::after { left: 15px; background: #fff; }
  .chave.meio i::after { left: 8.5px; background: var(--texto); }
  .pilula { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px !important; border-radius: 7px !important; font-size: 12.5px; color: var(--texto2) !important; background: var(--fundo) !important; }
  .pilula i { width: 7px; height: 7px; border-radius: 50%; border: 1px solid var(--texto2); }
  .pilula.on { color: var(--texto) !important; background: var(--selecao) !important; border-color: var(--borda2) !important; }
  .pilula.on i { border-color: transparent; }
  .pilula:disabled { opacity: 0.4; }
  .vazio { color: var(--texto2); padding: 14px 18px; margin: 0; }
  .erro { color: var(--erro); margin: 12px 32px; }
</style>
