<script lang="ts">
  import type { Profile } from '../../shared/types'
  import { get } from 'svelte/store'
  import { dados, jogos } from '../lib/stores'
  import { onDestroy } from 'svelte'
  import { IPC, type EventoTwitchLogin } from '../../shared/ipc'
  import { adicionarJogo, gravarLoginJogo, gravarModulos, kickLogin, kickToken, lerModulos, ouvir, removerConta, removerPerfil, salvarConta, salvarPerfil, temLoginJogo, twitchLogin, twitchLoginCancelar } from '../lib/api'
  import { JOGO_OUTRO } from '../../shared/jogo-link'
  import { JOGO_POKEIDLE, MODULOS_POKEIDLE, flagsEfetivas, jogosNaOrdem, temExtensaoPokeIdle, type ModuloPokeIdle } from '../../shared/modulos'
  import { CHAVE_AUTO_HUNT, mesclarAutoHunt, type AutoHuntCfg } from '../../shared/auto-hunt'
  import { CHAVE_OP_AUTO, JOGO_ONEPIECE, type OpAutoCfg } from '../../shared/onepiece'
  import { CHAVE_RI_AUTO, JOGO_RUBINIDLE, type RiAutoCfg } from '../../shared/rubinidle'
  import { t } from '../lib/i18n'
  import Modal from './Modal.svelte'
  import StatusModulos from './StatusModulos.svelte'
  import AutoHunt from './AutoHunt.svelte'
  import TreinadorXp from './TreinadorXp.svelte'
  import ChocadeiraAuto from './ChocadeiraAuto.svelte'
  import AutoOnePiece from './AutoOnePiece.svelte'
  import AutoRubinidle from './AutoRubinidle.svelte'
  import RegrasTroca from './RegrasTroca.svelte'
  import Secao from './Secao.svelte'
  import CanaisConta from './CanaisConta.svelte'
  import { contasParaRemover } from '../../shared/canais'
  import { chavesModulosReplicadas, planoReplicacao } from '../../shared/replicar'

  // `onpassar` fecha o editor e abre a janela "Passar para o jogo" no lugar dele.
  let { id, onfechar, onpassar }: { id: string; onfechar: () => void; onpassar: () => void } = $props()

  const existente = $dados?.perfis.find((p) => p.id === id)
  const novo = !existente
  const rascunho: Profile = $state(existente ? structuredClone($state.snapshot(existente)) : {
    id: crypto.randomUUID(), gameId: jogosNaOrdem($jogos)[0]?.id ?? '', apelido: '', cor: '#7c5cff',
    partition: `persist:game-${crypto.randomUUID()}`, extensoes: [], abasExtras: [],
    vinculoConfirmado: { twitch: false, kick: false }, autoRelogin: false, ligado: true
  })
  let erro = $state('')
  let confirmando = $state(false)

  const contas = (plat: 'twitch' | 'kick') => $dados?.contas.filter((c) => c.plataforma === plat) ?? []

  // Login Twitch por device code
  type Login = { fase: 'codigo' | 'aguardando'; userCode?: string; expiraEm?: number }
  let login = $state<Login | null>(null)
  let conectada = $state('')
  let agora = $state(Date.now())
  let copiado = $state(false)
  const restante = $derived(login?.expiraEm ? Math.max(0, Math.round((login.expiraEm - agora) / 1000)) : 0)
  const relogio = setInterval(() => { agora = Date.now() }, 1000)
  const parar = ouvir(IPC.twitchCodigo, (e: EventoTwitchLogin) => {
    if (e.contaId !== rascunho.twitchId) return
    if (e.tipo === 'codigo') login = { fase: 'codigo', userCode: e.userCode, expiraEm: e.expiraEm }
    else if (e.tipo === 'ok') { login = null; conectada = e.usuario; void vincularJa('twitch', e.contaId) }
    else { login = null; erro = `${$t('twitch.falhou')}: ${e.erro}` }
  })
  onDestroy(() => {
    clearInterval(relogio); parar()
    if (login && rascunho.twitchId) void twitchLoginCancelar(rascunho.twitchId).catch(() => {})
    // Contas criadas nesta sessão e não usadas pelo perfil salvo viram órfãs: remove. A que já fez login fica
    // (o editor pode ter fechado sem salvar; ela continua na lista para ser escolhida depois).
    const conectadas = new Set((get(dados)?.contas ?? []).filter((c) => c.userId).map((c) => c.id))
    for (const cid of contasParaRemover(criadas, { salvo, usadas: [rascunho.twitchId, rascunho.kickId], conectadas }))
      void removerConta(cid).catch(() => {})
  })
  // Login do jogo (auto-relogin): vai direto para o cofre cifrado do main; a senha nunca volta para a tela.
  let loginEmail = $state(''); let loginSenha = $state(''); let loginSalvo = $state(false)
  if (existente) void temLoginJogo(existente.id).then((v) => { loginSalvo = v }).catch(() => {})
  async function removerLogin() {
    if (!existente) return
    try { await gravarLoginJogo(existente.id); loginSalvo = false } catch (e) { erro = (e as Error).message }
  }
  let criadas: string[] = []
  let salvo = false
  let criando = $state(false)
  const contaTwitch = $derived($dados?.contas.find((c) => c.id === rascunho.twitchId))
  async function conectarTwitch() {
    if (!rascunho.twitchId) return
    erro = ''; conectada = ''; login = { fase: 'aguardando' }
    try { await twitchLogin(rascunho.twitchId) } catch (e) { login = null; erro = (e as Error).message }
  }
  async function cancelarTwitch() {
    const id = rascunho.twitchId; login = null
    if (id) await twitchLoginCancelar(id).catch(() => {})
  }
  async function novaContaTwitch() {
    const c = { id: crypto.randomUUID(), plataforma: 'twitch' as const, usuario: $t('twitch.nova_nome'),
      partition: `persist:twitch-${crypto.randomUUID()}`, canais: [], regras: [] }
    if (criando) return
    criando = true
    try { await salvarConta(c); criadas.push(c.id); rascunho.twitchId = c.id } catch (e) { erro = (e as Error).message } finally { criando = false }
  }
  // Kick: login normal (2FA/captcha) numa janela com a partition da conta; o main lê o usuário e fecha.
  let kickAberta = $state(false)
  const contaKick = $derived($dados?.contas.find((c) => c.id === rascunho.kickId))
  async function novaContaKick() {
    const c = { id: crypto.randomUUID(), plataforma: 'kick' as const, usuario: $t('kick.nova_nome'),
      partition: `persist:kick-${crypto.randomUUID()}`, canais: [], regras: [] }
    if (criando) return
    criando = true
    try { await salvarConta(c); criadas.push(c.id); rascunho.kickId = c.id } catch (e) { erro = (e as Error).message } finally { criando = false }
  }
  $effect(() => ouvir(IPC.kickFechou, (v: { contaId: string }) => { if (v?.contaId === rascunho.kickId) kickAberta = false }))
  let kickPediu = false
  async function conectarKick() {
    if (!rascunho.kickId) return
    erro = ''
    try { await kickLogin(rascunho.kickId); kickAberta = true; kickPediu = true } catch (e) { erro = (e as Error).message }
  }
  // Kick sem Google: session_token copiado do navegador de verdade (o main confere e só guarda no cookie da conta).
  let tokenAberto = $state(false); let tokenKick = $state(''); let tokenOcupado = $state(false)
  async function entrarComToken() {
    if (!rascunho.kickId || !tokenKick.trim() || tokenOcupado) return
    erro = ''; tokenOcupado = true
    try { await kickToken(rascunho.kickId, tokenKick); tokenKick = ''; tokenAberto = false; kickPediu = true }
    catch (e) { erro = (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }
    finally { tokenOcupado = false }
  }
  // O main grava o usuário da Kick na conta ao ler o login; aí o vínculo entra como na Twitch.
  $effect(() => { if (kickPediu && contaKick?.userId) { kickPediu = false; void vincularJa('kick', contaKick.id) } })
  // Perfil já existente: o login que acabou de dar certo vincula a conta NA HORA (sem depender do Salvar),
  // sobre o perfil mais recente da store. Perfil novo ainda não existe: o vínculo vai junto no Salvar.
  async function vincularJa(plat: 'twitch' | 'kick', contaId: string) {
    if (novo) return
    const atual = get(dados)?.perfis.find((p) => p.id === rascunho.id)
    const campo = plat === 'twitch' ? 'twitchId' : 'kickId'
    if (!atual || atual[campo] === contaId) return
    try { await salvarPerfil({ ...atual, [campo]: contaId }) } catch (e) { erro = (e as Error).message }
  }
  async function copiar() {
    try { await navigator.clipboard.writeText(login?.userCode ?? ''); copiado = true; setTimeout(() => { copiado = false }, 1500) } catch { /* sem permissão de área de transferência */ }
  }

  // "Outros": jogo fora dos sugeridos (sem automação), pelo link. Vira um jogo do catálogo ao salvar.
  let linkJogo = $state('')
  /** `fechar` só é chamado com tudo salvo; com erro o editor fica aberto. */
  async function salvar(fechar = onfechar) {
    if (!rascunho.apelido.trim()) { erro = $t('editor.apelido_obrigatorio'); return }
    if (novo && rascunho.gameId === JOGO_OUTRO) {
      if (!linkJogo.trim()) { erro = $t('editor.link_obrigatorio'); return }
      try {
        const g = await adicionarJogo(linkJogo)
        jogos.update((l) => (l.some((x) => x.id === g.id) ? l : [...l, g]))
        rascunho.gameId = g.id
      } catch (e) { erro = (e as Error).message; return }
    }
    rascunho.apelido = rascunho.apelido.trim()
    rascunho.abasExtras = rascunho.abasExtras.filter((a) => a.url.trim())
    const editado = $state.snapshot(rascunho) as Profile
    // Existente: aplica só os campos editados sobre o perfil MAIS RECENTE da store (não sobre o instantâneo da abertura).
    const atual = novo ? undefined : get(dados)?.perfis.find((p) => p.id === editado.id)
    if (!novo && !atual) { erro = $t('editor.removido'); return }
    const final: Profile = atual
      ? { ...atual, apelido: editado.apelido, cor: editado.cor, ligado: editado.ligado, twitchId: editado.twitchId, kickId: editado.kickId,
          vinculoConfirmado: editado.vinculoConfirmado, abasExtras: editado.abasExtras, extensoes: editado.extensoes, autoRelogin: editado.autoRelogin,
          modulos: editado.modulos }
      : editado
    // Extensão removida com o editor aberto não volta para o perfil.
    const instaladas = new Set(get(dados)?.extensoes.map((x) => x.id))
    final.extensoes = final.extensoes.filter((x) => instaladas.has(x))
    try {
      await salvarPerfil(final)
      // E-mail e senha preenchidos gravam no cofre; em branco mantém o que já estava salvo.
      if (loginEmail.trim() && loginSenha) await gravarLoginJogo(final.id, loginEmail, loginSenha)
      // Mesma regra do popup da extensão: max(150, n || 800).
      const ms = Math.max(150, Number(intervalo) || INTERVALO_PADRAO)
      if (final.gameId === JOGO_POKEIDLE && ms !== intervaloLido) await gravarModulos(final.id, { intervalMs: ms })
      // Perfil novo: o Auto Hunt configurado no rascunho só vai para o storage agora, junto com o perfil.
      if (novo && final.gameId === JOGO_POKEIDLE && autoHuntPendente) await gravarModulos(final.id, { [CHAVE_AUTO_HUNT]: autoHuntPendente })
      if (novo && final.gameId === JOGO_ONEPIECE && opPendente) await gravarModulos(final.id, { [CHAVE_OP_AUTO]: opPendente })
      if (novo && final.gameId === JOGO_RUBINIDLE && riPendente) await gravarModulos(final.id, { [CHAVE_RI_AUTO]: riPendente })
      salvo = true; fechar()
    } catch (e) { erro = (e as Error).message }
  }
  async function remover() {
    if (!confirmando) { confirmando = true; return }
    try { await removerPerfil(rascunho.id); onfechar() } catch (e) { erro = (e as Error).message }
  }
  // Módulos PokeIdle: liga/desliga por conta (Profile.modulos) e o intervalo do auto capturar (storage dos módulos).
  const ehPokeIdle = $derived(rascunho.gameId === JOGO_POKEIDLE)
  const ehOnePiece = $derived(rascunho.gameId === JOGO_ONEPIECE)
  const ehRubinidle = $derived(rascunho.gameId === JOGO_RUBINIDLE)
  // Perfil novo do One Piece ou do Rubinidle: a automação configurada no rascunho só vai para o storage ao salvar.
  let opPendente: OpAutoCfg | null = null
  let riPendente: RiAutoCfg | null = null
  const flags = $derived(flagsEfetivas(rascunho.modulos))
  const extPokeIdle = $derived(temExtensaoPokeIdle(rascunho, $dados?.extensoes ?? []))
  const INTERVALO_PADRAO = 800
  let intervalo = $state(INTERVALO_PADRAO)
  let intervaloLido = INTERVALO_PADRAO
  if (existente) void lerModulos(existente.id, { intervalMs: INTERVALO_PADRAO }).then((r) => {
    const v = Number(r.intervalMs); intervalo = intervaloLido = Number.isFinite(v) ? v : INTERVALO_PADRAO
  }).catch(() => {})
  function mudarModulo(id: ModuloPokeIdle, ligado: boolean) { rascunho.modulos = { ...rascunho.modulos, [id]: ligado } }
  // Perfil novo ainda não tem storage: o Auto Hunt acumula o que mudou e grava ao salvar (cancelar não deixa nada no disco).
  let autoHuntPendente: Partial<AutoHuntCfg> | null = null
  const acumularAutoHunt = (campos: Partial<AutoHuntCfg>) => { autoHuntPendente = mesclarAutoHunt(autoHuntPendente, campos) }
  // "Replicar para todas as outras contas": canais e regras nas contas de stream vinculadas de cada outra
  // conta (sem trocar o vínculo) e, no mesmo jogo, módulos, extensões, abas e o Auto Hunt. Usa o que está
  // no editor agora (inclusive o que ainda não foi salvo).
  let confirmarRep = $state(false)
  let replicando = $state(false)
  let msgRep = $state('')
  const outrasContas = $derived(($dados?.perfis.length ?? 0) - 1)
  async function replicar() {
    if (!confirmarRep) { confirmarRep = true; return }
    confirmarRep = false; replicando = true; msgRep = ''; erro = ''
    try {
      const d = get(dados)
      if (!d) return
      const origem = $state.snapshot(rascunho) as Profile
      const plano = planoReplicacao(d, origem, () => crypto.randomUUID())
      for (const c of plano.contas) await salvarConta(c)
      for (const p of plano.perfis) await salvarPerfil(p)
      // Config que vive no storage dos módulos (Auto Hunt, Treinador de XP com a rotação, automação do One Piece).
      const chaves = chavesModulosReplicadas(origem.gameId)
      if (plano.perfisMesmoJogo.length && (chaves.length || origem.gameId === JOGO_POKEIDLE)) {
        const r = chaves.length ? await lerModulos(origem.id, chaves) : {}
        const copia: Record<string, unknown> = {}
        for (const c of chaves) if (r[c] !== undefined) copia[c] = r[c]
        if (origem.gameId === JOGO_POKEIDLE) copia.intervalMs = Math.max(150, Number(intervalo) || INTERVALO_PADRAO)
        if (Object.keys(copia).length) for (const id of plano.perfisMesmoJogo) await gravarModulos(id, copia)
      }
      const nome = (id: string) => d.perfis.find((p) => p.id === id)?.apelido ?? id
      const sem = plano.semConta.map((x) => `${nome(x.perfilId)} (${x.plataforma === 'twitch' ? 'Twitch' : 'Kick'})`)
      msgRep = $t('replicar.feito', { perfis: plano.perfisMesmoJogo.length, contas: plano.contas.length })
        + (sem.length ? ' ' + $t('replicar.sem_conta', { lista: sem.join(', ') }) : '')
    } catch (e) { erro = (e as Error).message } finally { replicando = false }
  }
  // Resumos dos cabeçalhos das seções (o que está dentro, sem precisar abrir).
  const resumoPlat = (plat: 'twitch' | 'kick') => {
    const c = plat === 'twitch' ? contaTwitch : contaKick
    if (!c) return $t('editor.nenhuma')
    const n = c.canais.length
    return `${c.usuario}${c.userId ? ' ✓' : ''} · ${$t('canais.resumo_n', { n })}`
  }
  const resumoModulos = $derived(`${MODULOS_POKEIDLE.filter((m) => flags[m.id]).length}/${MODULOS_POKEIDLE.length} ${$t('editor.ligados')}`)
</script>

<Modal titulo={$t(novo ? 'editor.titulo_novo' : 'editor.titulo_editar')} {onfechar} fecharNoFundo={false} largura={1120}>
  <form onsubmit={(e) => { e.preventDefault(); void salvar() }}>
    <div class="linha2">
      <label>{$t('editor.jogo')}
        <select bind:value={rascunho.gameId} disabled={!novo}>
          {#each jogosNaOrdem($jogos) as j (j.id)}<option value={j.id}>{j.nome}</option>{/each}
          {#if novo}<option value={JOGO_OUTRO}>{$t('editor.jogo_outro')}</option>{/if}
        </select>
      </label>
      <label>{$t('editor.apelido')} <!-- svelte-ignore a11y_autofocus --><input bind:value={rascunho.apelido} autofocus maxlength="40" /></label>
      <label class="cor">{$t('editor.cor')} <input type="color" bind:value={rascunho.cor} /></label>
    </div>
    {#if novo && rascunho.gameId === JOGO_OUTRO}
      <label class="link-jogo">{$t('editor.link_jogo')}
        <input type="url" bind:value={linkJogo} placeholder="https://..." maxlength="2000" />
        <span class="mudo">{$t('editor.link_dica')}</span>
      </label>
    {/if}
    <label class="check"><input type="checkbox" bind:checked={rascunho.ligado} /> {$t('editor.ligada')}</label>

    <!-- Duas colunas: streams (Twitch/Kick, canais e resgates) à esquerda; o resto da conta à direita. -->
    <div class="colunas">
    <div class="col">
    {#each ['twitch', 'kick'] as const as plat (plat)}
      <Secao titulo={$t('editor.' + plat)} chave={plat} resumo={resumoPlat(plat)}>
        <div class="linha2">
          <select value={(plat === 'twitch' ? rascunho.twitchId : rascunho.kickId) ?? ''}
            onchange={(e) => { const v = e.currentTarget.value || undefined; if (plat === 'twitch') rascunho.twitchId = v; else rascunho.kickId = v }}>
            <option value="">{$t('editor.nenhuma')}</option>
            {#each contas(plat) as c (c.id)}<option value={c.id}>{c.usuario}</option>{/each}
          </select>
          <button type="button" disabled={criando} onclick={plat === 'twitch' ? novaContaTwitch : novaContaKick}>{$t('editor.nova_conta')}</button>
        </div>
        {#if plat === 'twitch' && rascunho.twitchId}
          <div class="linha2">
            <button type="button" disabled={!!login} onclick={conectarTwitch}>{$t('twitch.conectar')}</button>
            {#if login}<button type="button" onclick={cancelarTwitch}>{$t('twitch.cancelar')}</button>{/if}
            {#if conectada}<span class="ok">{$t('twitch.conectada')} {conectada}</span>
            {:else if !login && contaTwitch?.userId}<span class="ok">{$t('twitch.conectada')} {contaTwitch.usuario}</span>{/if}
          </div>
          {#if login?.fase === 'aguardando'}<span class="mudo">{$t('twitch.aguardando')}</span>{/if}
          {#if login?.fase === 'codigo'}
            <div class="codigo">
              <span class="mudo">{$t('twitch.digite')}</span>
              <div class="linha2"><strong>{login.userCode}</strong>
                <button type="button" onclick={copiar}>{copiado ? $t('twitch.copiado') : $t('twitch.copiar')}</button></div>
              <span class="mudo">{$t('twitch.restante')} {Math.floor(restante / 60)}:{String(restante % 60).padStart(2, '0')}</span>
            </div>
          {/if}
        {/if}
        {#if plat === 'kick' && rascunho.kickId}
          <div class="linha2">
            <button type="button" onclick={conectarKick}>{$t('kick.conectar')}</button>
            {#if contaKick?.userId}<span class="ok">{$t('kick.conectada')} {contaKick.usuario}</span>{/if}
          </div>
          {#if kickAberta && !contaKick?.userId}<span class="mudo">{$t('kick.aguardando')}</span>{/if}
          {#if !contaKick?.userId}<p class="aviso">{$t('kick.sem_google')}</p>{/if}
          <button type="button" class="link" onclick={() => { tokenAberto = !tokenAberto }}>{tokenAberto ? '▾' : '▸'} {$t('kick.token_titulo')}</button>
          {#if tokenAberto}
            <div class="token">
              <ol class="mudo">
                <li>{$t('kick.token_1')}</li><li>{$t('kick.token_2')}</li><li>{$t('kick.token_3')}</li>
              </ol>
              <div class="linha2">
                <input type="password" autocomplete="off" spellcheck="false" placeholder="session_token" bind:value={tokenKick}
                  onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void entrarComToken() } }} />
                <button type="button" class="primario" disabled={tokenOcupado || !tokenKick.trim()} onclick={entrarComToken}>{tokenOcupado ? $t('kick.token_testando') : $t('kick.token_entrar')}</button>
              </div>
              <span class="mudo">{$t('kick.token_seguro')}</span>
            </div>
          {/if}
        {/if}
        {#if novo && (plat === 'twitch' ? (conectada || contaTwitch?.userId) : contaKick?.userId)}
          <span class="aviso">{$t('editor.salvar_para_vincular')}</span>
        {/if}
        {#if plat === 'twitch' ? rascunho.twitchId : rascunho.kickId}
          <CanaisConta contaId={(plat === 'twitch' ? rascunho.twitchId : rascunho.kickId) ?? ''} />
          <RegrasTroca contaId={(plat === 'twitch' ? rascunho.twitchId : rascunho.kickId) ?? ''} />
        {/if}
      </Secao>
    {/each}
    </div>
    <div class="col">

    <Secao titulo={$t('editor.extensoes')} chave="extensoes" resumo={$t('editor.n_ligadas', { n: rascunho.extensoes.length })}>
      {#each $dados?.extensoes ?? [] as x (x.id)}
        <label class="check"><input type="checkbox" checked={rascunho.extensoes.includes(x.id)}
          onchange={(e) => { rascunho.extensoes = e.currentTarget.checked ? [...rascunho.extensoes, x.id] : rascunho.extensoes.filter((id) => id !== x.id) }} />
          {x.nome} <span class="mudo">v{x.versao}</span></label>
      {:else}<span class="mudo">{$t('editor.sem_extensoes')}</span>{/each}
      {#if !novo && ($dados?.extensoes.length ?? 0) > 0}<span class="mudo">{$t('editor.ext_recarrega')}</span>{/if}
    </Secao>

    {#if ehOnePiece}
      <Secao titulo={$t('op.titulo')} chave="onepiece">
        {#if existente}<AutoOnePiece perfilId={existente.id} />{:else}<AutoOnePiece perfilId={rascunho.id} onrascunho={(c) => { opPendente = c }} />{/if}
      </Secao>
    {/if}

    {#if ehRubinidle}
      <Secao titulo={$t('ri.titulo')} chave="rubinidle">
        {#if existente}<AutoRubinidle perfilId={existente.id} />{:else}<AutoRubinidle perfilId={rascunho.id} onrascunho={(c) => { riPendente = c }} />{/if}
      </Secao>
    {/if}

    {#if ehPokeIdle}
      <Secao titulo={$t('modulos.titulo')} chave="modulos" resumo={resumoModulos}>
        {#if extPokeIdle}<p class="aviso">{$t('modulos.aviso_ext')}</p>{/if}
        <!-- Salva e fecha antes de abrir: a janela desliga módulos desta conta, e o Salvar daqui os religaria com o rascunho.
             `type="button"` para o Enter dos campos continuar sendo o Salvar do rodapé. -->
        {#if existente}
          <div class="passar">
            <span class="mudo">{$t('pj.botao_dica')}</span>
            <button type="button" onclick={(e) => { if (e.currentTarget.form?.reportValidity()) void salvar(onpassar) }}>{$t('pj.salvar_e_passar')}</button>
          </div>
        {/if}
        {#each MODULOS_POKEIDLE as m (m.id)}
          <label class="check modulo"><input type="checkbox" role="switch" checked={flags[m.id]}
            onchange={(e) => mudarModulo(m.id, e.currentTarget.checked)} />
            <span><strong>{m.titulo}</strong><span class="mudo">{m.descricao}</span></span></label>
          {#if m.id === 'ondeCacar' && flags.ondeCacar && !extPokeIdle}
            {#if existente}<AutoHunt perfilId={existente.id} />{:else}<AutoHunt perfilId={rascunho.id} onrascunho={acumularAutoHunt} />{/if}
          {/if}
          {#if m.id === 'treinador' && flags.treinador && !extPokeIdle}
            {#if existente}<TreinadorXp perfilId={existente.id} />{:else}<span class="mudo">{$t('treinador.novo')}</span>{/if}
          {/if}
          {#if m.id === 'chocadeira' && flags.chocadeira && !extPokeIdle}
            {#if existente}<ChocadeiraAuto perfilId={existente.id} />{:else}<span class="mudo">{$t('chocadeira.novo')}</span>{/if}
          {/if}
        {/each}
        <label>{$t('modulos.intervalo')}
          <input type="number" min="150" step="50" bind:value={intervalo} disabled={!flags.autoCaptura} /></label>
        <span class="mudo">{$t('modulos.recarrega')}</span>
        {#if existente}<StatusModulos perfilId={existente.id} />{/if}
      </Secao>
    {/if}

    <Secao titulo={$t('editor.abas')} chave="abas" resumo={String(rascunho.abasExtras.length)} aberta={false}>
      {#each rascunho.abasExtras as aba, i (i)}
        <div class="linha2">
          <input placeholder={$t('editor.aba_titulo')} bind:value={aba.titulo} maxlength="30" />
          <input class="larga" placeholder={$t('editor.aba_url')} bind:value={aba.url} />
          <button type="button" onclick={() => rascunho.abasExtras.splice(i, 1)} aria-label="×">×</button>
        </div>
      {/each}
      <button type="button" onclick={() => rascunho.abasExtras.push({ titulo: '', url: 'https://' })}>{$t('editor.aba_add')}</button>
    </Secao>

    <Secao titulo={$t('editor.relogin_titulo')} chave="relogin" resumo={rascunho.autoRelogin ? $t('editor.relogin_on') : $t('editor.relogin_off')} aberta={false}>
      <div class="social">
        <strong>{$t('editor.social_titulo')}</strong>
        <ol>
          <li>{$t('editor.social_1')}</li>
          <li>{$t('editor.social_2')}</li>
          <li>{$t('editor.social_3')}</li>
        </ol>
        <span>{$t('editor.social_relogin')}</span>
      </div>
      <label class="check"><input type="checkbox" bind:checked={rascunho.autoRelogin} /> {$t('editor.relogin')}</label>
      <div class="linha2">
        <input type="email" placeholder={$t('editor.email')} autocomplete="off" bind:value={loginEmail} />
        <input type="password" placeholder={$t('editor.relogin_senha_ph')} autocomplete="new-password" bind:value={loginSenha} />
      </div>
      <span class="mudo">{loginSalvo ? $t('editor.relogin_tem') : $t('editor.relogin_aviso')}</span>
      {#if rascunho.autoRelogin && !loginSalvo && !(loginEmail.trim() && loginSenha)}<p class="aviso">{$t('editor.relogin_sem_cred')}</p>{/if}
      {#if loginSalvo}<button type="button" onclick={removerLogin}>{$t('editor.relogin_remover')}</button>{/if}
    </Secao>

    {#if !novo && outrasContas > 0}
      <Secao titulo={$t('replicar.titulo')} chave="replicar" aberta={false}>
        <span class="mudo">{$t('replicar.dica')}</span>
        <div class="linha2">
          <button type="button" disabled={replicando} onclick={replicar}>{replicando ? $t('replicar.replicando') : confirmarRep ? $t('replicar.confirmar', { n: outrasContas }) : $t('replicar.botao')}</button>
          {#if confirmarRep}<button type="button" onclick={() => { confirmarRep = false }}>{$t('editor.cancelar')}</button>{/if}
        </div>
        {#if msgRep}<span class="ok">{msgRep}</span>{/if}
      </Secao>
    {/if}

    </div>
    </div>

    {#if erro}<p class="erro">{erro}</p>{/if}
    <footer>
      {#if !novo}
        <button type="button" class="perigo" onclick={remover}>{confirmando ? $t('editor.confirmar_remover') : $t('editor.remover')}</button>
      {/if}
      <span class="esp"></span>
      <button type="button" onclick={onfechar}>{$t('editor.cancelar')}</button>
      <button type="submit" class="primario">{$t('editor.salvar')}</button>
    </footer>
  </form>
</Modal>

<style>
  form { display: flex; flex-direction: column; gap: 12px; }
  .colunas { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 12px; align-items: start; }
  .col { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
  @media (max-width: 1000px) { .colunas { grid-template-columns: minmax(0, 1fr); } }
  label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--texto2); flex: 1; }
  label.check { flex-direction: row; align-items: center; gap: 6px; color: var(--texto); flex: none; }
  label.cor { flex: none; }
  .linha2 { display: flex; gap: 8px; align-items: flex-end; }
  .linha2 select, .linha2 input:not([type='checkbox']):not([type='color']) { flex: 1; min-width: 0; }
  .larga { flex: 2 !important; }
  .codigo { display: flex; flex-direction: column; gap: 4px; align-items: flex-start; }
  .codigo strong { font-size: 32px; letter-spacing: 6px; font-family: monospace; }
  .ok { color: var(--ok, #3ddc84); font-size: 12px; align-self: center; }
  .mudo { color: var(--texto2); font-size: 12px; }
  .link-jogo { display: flex; flex-direction: column; gap: 4px; }
  .erro { color: var(--erro); margin: 0; }
  footer { display: flex; gap: 8px; align-items: center; margin-top: 4px; position: sticky; bottom: -16px; padding: 10px 0; background: var(--painel); border-top: 1px solid var(--borda); }
  .esp { flex: 1; }
  .perigo { color: var(--erro); border-color: var(--erro); }
  label.modulo { align-items: flex-start; }
  label.modulo input { margin-top: 2px; }
  label.modulo > span { display: flex; flex-direction: column; gap: 2px; }
  .aviso { color: var(--aviso, #f0b429); font-size: 12px; margin: 0; }
  .passar { display: flex; align-items: center; gap: 12px; padding: 8px 10px; border: 1px solid var(--borda); border-radius: 8px; }
  .passar .mudo { flex: 1; min-width: 0; }
  .passar button { flex: none; }
  .social { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border-radius: 6px; background: var(--campo); border-left: 3px solid var(--info, #5aa9ff); font-size: 12px; color: var(--texto2); }
  .social strong { color: var(--texto); font-size: 12px; }
  .social ol { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 2px; }
  .link { background: none !important; border: none !important; color: var(--acento) !important; padding: 2px 0 !important; text-align: left; }
  .token { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; border: 1px solid var(--borda); border-radius: 8px; }
  .token ol { margin: 0; padding-left: 18px; font-size: 12px; }
  .token input { flex: 1; min-width: 0; }
</style>
