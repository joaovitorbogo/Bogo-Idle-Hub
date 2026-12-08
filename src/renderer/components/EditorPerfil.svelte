<script lang="ts">
  import type { Profile } from '../../shared/types'
  import { get } from 'svelte/store'
  import { dados, jogos } from '../lib/stores'
  import { onDestroy } from 'svelte'
  import { IPC, type EventoTwitchLogin } from '../../shared/ipc'
  import { acaoPerfil, gravarLoginJogo, gravarModulos, kickLogin, lerModulos, ouvir, removerConta, removerPerfil, salvarConta, salvarPerfil, temLoginJogo, twitchLogin, twitchLoginCancelar } from '../lib/api'
  import { JOGO_POKEIDLE, MODULOS_POKEIDLE, flagsEfetivas, jogosNaOrdem, temExtensaoPokeIdle, type ModuloPokeIdle } from '../../shared/modulos'
  import { CHAVE_AUTO_HUNT, mesclarAutoHunt, type AutoHuntCfg } from '../../shared/auto-hunt'
  import { t } from '../lib/i18n'
  import Modal from './Modal.svelte'
  import StatusModulos from './StatusModulos.svelte'
  import AutoHunt from './AutoHunt.svelte'
  import RegrasTroca from './RegrasTroca.svelte'
  import CanaisConta from './CanaisConta.svelte'
  import { contasParaRemover } from '../../shared/canais'

  let { id, onfechar }: { id: string; onfechar: () => void } = $props()

  const existente = $dados?.perfis.find((p) => p.id === id)
  const novo = !existente
  const rascunho: Profile = $state(existente ? structuredClone($state.snapshot(existente)) : {
    id: crypto.randomUUID(), gameId: jogosNaOrdem($jogos)[0]?.id ?? '', apelido: '', cor: '#7c5cff',
    partition: `persist:game-${crypto.randomUUID()}`, extensoes: [], abasExtras: [],
    vinculoConfirmado: { twitch: false, kick: false }, autoRelogin: false, ligado: true
  })
  let erro = $state('')
  let confirmando = $state(false)

  const jogo = $derived($jogos.find((j) => j.id === rascunho.gameId))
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

  async function salvar() {
    if (!rascunho.apelido.trim()) { erro = $t('editor.apelido_obrigatorio'); return }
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
      salvo = true; onfechar()
    } catch (e) { erro = (e as Error).message }
  }
  async function remover() {
    if (!confirmando) { confirmando = true; return }
    try { await removerPerfil(rascunho.id); onfechar() } catch (e) { erro = (e as Error).message }
  }
  // Módulos PokeIdle: liga/desliga por conta (Profile.modulos) e o intervalo do auto capturar (storage dos módulos).
  const ehPokeIdle = $derived(rascunho.gameId === JOGO_POKEIDLE)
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
  const abrirVinculo = (p: 'twitch' | 'kick') => void acaoPerfil({ perfilId: rascunho.id, acao: 'abrirVinculo', arg: p }).catch((e) => { erro = (e as Error).message })
</script>

<Modal titulo={$t(novo ? 'editor.titulo_novo' : 'editor.titulo_editar')} {onfechar} fecharNoFundo={false}>
  <form onsubmit={(e) => { e.preventDefault(); void salvar() }}>
    <div class="linha2">
      <label>{$t('editor.jogo')}
        <select bind:value={rascunho.gameId} disabled={!novo}>
          {#each jogosNaOrdem($jogos) as j (j.id)}<option value={j.id}>{j.nome}</option>{/each}
        </select>
      </label>
      <label>{$t('editor.apelido')} <!-- svelte-ignore a11y_autofocus --><input bind:value={rascunho.apelido} autofocus maxlength="40" /></label>
      <label class="cor">{$t('editor.cor')} <input type="color" bind:value={rascunho.cor} /></label>
    </div>
    <label class="check"><input type="checkbox" bind:checked={rascunho.ligado} /> {$t('editor.ligada')}</label>

    {#each ['twitch', 'kick'] as const as plat (plat)}
      <fieldset>
        <legend>{$t('editor.' + plat)}</legend>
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
        {/if}
        <div class="linha2">
          <label class="check"><input type="checkbox" bind:checked={rascunho.vinculoConfirmado[plat]} /> {$t('editor.ja_vinculei')}</label>
          <button type="button" disabled={novo || !jogo?.urlVinculo?.[plat]} onclick={() => abrirVinculo(plat)}
            title={novo ? $t('editor.salvar_antes') : jogo?.urlVinculo?.[plat] ? '' : $t('editor.sem_vinculo')}>{$t('editor.abrir_vinculo')}</button>
        </div>
        {#if novo && (plat === 'twitch' ? (conectada || contaTwitch?.userId) : contaKick?.userId)}
          <span class="aviso">{$t('editor.salvar_para_vincular')}</span>
        {/if}
        {#if plat === 'twitch' ? rascunho.twitchId : rascunho.kickId}
          <CanaisConta contaId={(plat === 'twitch' ? rascunho.twitchId : rascunho.kickId) ?? ''} />
          <RegrasTroca contaId={(plat === 'twitch' ? rascunho.twitchId : rascunho.kickId) ?? ''} vinculado={rascunho.vinculoConfirmado[plat]} />
        {/if}
      </fieldset>
    {/each}

    <fieldset>
      <legend>{$t('editor.extensoes')}</legend>
      {#each $dados?.extensoes ?? [] as x (x.id)}
        <label class="check"><input type="checkbox" checked={rascunho.extensoes.includes(x.id)}
          onchange={(e) => { rascunho.extensoes = e.currentTarget.checked ? [...rascunho.extensoes, x.id] : rascunho.extensoes.filter((id) => id !== x.id) }} />
          {x.nome} <span class="mudo">v{x.versao}</span></label>
      {:else}<span class="mudo">{$t('editor.sem_extensoes')}</span>{/each}
      {#if !novo && ($dados?.extensoes.length ?? 0) > 0}<span class="mudo">{$t('editor.ext_recarrega')}</span>{/if}
    </fieldset>

    {#if ehPokeIdle}
      <fieldset>
        <legend>{$t('modulos.titulo')}</legend>
        {#if extPokeIdle}<p class="aviso">{$t('modulos.aviso_ext')}</p>{/if}
        {#each MODULOS_POKEIDLE as m (m.id)}
          <label class="check modulo"><input type="checkbox" role="switch" checked={flags[m.id]}
            onchange={(e) => mudarModulo(m.id, e.currentTarget.checked)} />
            <span><strong>{m.titulo}</strong><span class="mudo">{m.descricao}</span></span></label>
          {#if m.id === 'ondeCacar' && flags.ondeCacar && !extPokeIdle}
            {#if existente}<AutoHunt perfilId={existente.id} />{:else}<AutoHunt perfilId={rascunho.id} onrascunho={acumularAutoHunt} />{/if}
          {/if}
        {/each}
        <label>{$t('modulos.intervalo')}
          <input type="number" min="150" step="50" bind:value={intervalo} disabled={!flags.autoCaptura} /></label>
        <span class="mudo">{$t('modulos.recarrega')}</span>
        {#if existente}<StatusModulos perfilId={existente.id} />{/if}
      </fieldset>
    {/if}

    <fieldset>
      <legend>{$t('editor.abas')}</legend>
      {#each rascunho.abasExtras as aba, i (i)}
        <div class="linha2">
          <input placeholder={$t('editor.aba_titulo')} bind:value={aba.titulo} maxlength="30" />
          <input class="larga" placeholder={$t('editor.aba_url')} bind:value={aba.url} />
          <button type="button" onclick={() => rascunho.abasExtras.splice(i, 1)} aria-label="×">×</button>
        </div>
      {/each}
      <button type="button" onclick={() => rascunho.abasExtras.push({ titulo: '', url: 'https://' })}>{$t('editor.aba_add')}</button>
    </fieldset>

    <fieldset>
      <legend>{$t('editor.relogin_titulo')}</legend>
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
    </fieldset>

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
  fieldset { border: 1px solid var(--borda); border-radius: 8px; margin: 0; padding: 8px 12px 12px; display: flex; flex-direction: column; gap: 8px; }
  fieldset:disabled { opacity: 0.5; }
  legend { font-size: 12px; color: var(--texto2); padding: 0 4px; }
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
  .erro { color: var(--erro); margin: 0; }
  footer { display: flex; gap: 8px; align-items: center; margin-top: 4px; }
  .esp { flex: 1; }
  .perigo { color: var(--erro); border-color: var(--erro); }
  label.modulo { align-items: flex-start; }
  label.modulo input { margin-top: 2px; }
  label.modulo > span { display: flex; flex-direction: column; gap: 2px; }
  .aviso { color: var(--aviso, #f0b429); font-size: 12px; margin: 0; }
  .social { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border-radius: 6px; background: var(--campo); border-left: 3px solid var(--info, #5aa9ff); font-size: 12px; color: var(--texto2); }
  .social strong { color: var(--texto); font-size: 12px; }
  .social ol { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 2px; }
</style>
