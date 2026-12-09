// Comparador PvE — a tela: o botão logo acima do Auto Hunt, no painel "Em campo", e o painel do comparador.
//
// O botão fica no fluxo do `#p-ativo` (que o jogo não redesenha), ANTES do botão Auto Hunt do ui.js; sem o
// Auto Hunt (módulo desligado ou ainda não posto), antes do card `#ativo-card`. A regra de posição é
// "estar antes de", nunca "estar colado em": assim não briga com o reposicionamento do ui.js (Auto Hunt
// antes do card) nem com o do content.js (Auto capturar logo depois do Auto Hunt), que rodam por
// MutationObserver e intervalo. A classe do botão NÃO é `pih-barra`: o content.js procura o Auto Hunt por ela.
//
// As contas são do motor.js (porte do comparador.html). O catálogo de espécies é o que `PIH.carregarJogo()`
// monta ao vivo dos JSONs do jogo, lido só quando o painel abre e guardado enquanto a página viver.
(function (root) {
  'use strict';
  const PIH = (root.__pokeidleHunt ??= {});
  const M = PIH.comparadorMotor;
  if (!M || !PIH.on || PIH.comparadorTela) return;
  PIH.comparadorTela = true;

  let welcome = null;
  let eu = null;

  // ---- formatação ------------------------------------------------------------------------
  const nf = new Intl.NumberFormat('pt-BR');
  const fmt = (v) => nf.format(v);
  const pct1 = (v) => v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const somaIv = (ivs) => (ivs ? Object.values(ivs).reduce((s, x) => s + (Number(x) || 0), 0) : 0);

  const pkAtivo = () => eu?.pokemons?.find((p) => p.id === eu.activeId) ?? null;
  const pkDaConta = (id) => (id === '' || id == null ? null : eu?.pokemons?.find((p) => String(p.id) === String(id)) ?? null);

  // ---- estado da tela (vive enquanto a página estiver aberta) ----------------------------
  const MODOS = { campo: 'Em campo', conta: 'Da conta', ficha: 'Colar ficha' };
  const lados = {
    a: { modo: null, ficha: '', contaId: '' }, // null = "Em campo" se houver, senão ficha (decidido ao abrir)
    b: { modo: 'ficha', ficha: '', contaId: '' },
  };
  let nivelTxt = '';
  // Ordem da lista "Da conta" (a mesma nos dois lados), lembrada nesta página do jogo.
  const ORDENS = { poder: 'Poder estimado', nivel: 'Nível', nota: 'Nota (qualidade)', iv: 'IV total', nome: 'Nome' };
  const CHAVE_ORDEM = 'hub_cmp_ordem';
  let ordem = { criterio: 'poder', desc: true };
  try {
    const o = JSON.parse(localStorage.getItem(CHAVE_ORDEM) || 'null');
    if (o && ORDENS[o.criterio]) ordem = { criterio: o.criterio, desc: o.desc !== false };
  } catch { /* sem storage: fica o padrão */ }
  const gravarOrdem = () => { try { localStorage.setItem(CHAVE_ORDEM, JSON.stringify(ordem)); } catch { /* idem */ } };
  let recolhido = false;
  let resultado = null; // { r, looks, versao }
  let mensagem = { texto: '', erro: false };
  let assinatura = '';

  // ---- catálogo (ao vivo, só ao abrir) ---------------------------------------------------
  let catalogo = null;
  let catPronto = null; // o mesmo catálogo, já carregado (a lista ordenada por poder lê sem esperar)
  function carregarCatalogo() {
    return (catalogo ??= (async () => {
      if (typeof PIH.carregarJogo !== 'function') throw Error('o catálogo do jogo (game.js) não foi carregado');
      const jogo = await PIH.carregarJogo();
      const cat = M.criarCatalogo([...jogo.especies.values()].map(M.especieDoJogo).filter(Boolean));
      // Lendário/mítico pela regra do próprio jogo (a mesma do shared/ginasios.mjs); sem ela, a lista do original.
      let ehLendario;
      try {
        const mis = await import(`${location.origin}/shared/mistico.mjs`);
        if (typeof mis.ehLendarioOuMitico === 'function') ehLendario = (id) => !!mis.ehLendarioOuMitico(id);
      } catch { /* fica a lista do comparador original */ }
      return (catPronto = { cat, ehLendario, versao: jogo.versao ?? null });
    })().catch((err) => { catalogo = null; throw err; }));
  }

  // ---- sprites do próprio jogo -----------------------------------------------------------
  // A página tem CSP (`img-src 'self' data:`): imagem de fora (PokeAPI) não carrega. O sprite vem do
  // módulo de sprites do jogo (o mesmo `spriteAnimado` que o cliente usa, parado); sem ele, a Poké Ball do jogo.
  let sprites = null;
  const carregarSprites = () => (sprites ??= import(`${location.origin}/sprites.mjs`).catch(() => null));
  function bola() {
    const i = new Image();
    i.alt = '';
    i.className = 'pih-cmp-bola';
    i.onerror = () => i.remove();
    i.src = `${location.origin}/assets/site/assets/ui/ball-poke.png`;
    return i;
  }
  /** O looktype do sprite: o da espécie; Shiny, o do welcome (como o cliente), senão o normal. */
  function lookDe(lado, pk) {
    const base = lado.look;
    if (!lado.shiny) return base;
    const id = lado.speciesId;
    const looks = welcome?.shinyLooks;
    // Mesma chave que o engine.js usa no Shiny/h: o pokeId; os clones 13xxx, o número da espécie.
    return (looks && (looks[id] ?? (id >= 13000 ? looks[id % 1000] : undefined))) ?? pk?.lookShiny ?? base;
  }
  async function pintarSprites(alvo) {
    const els = [...alvo.querySelectorAll('.pih-cmp-sprite[data-look]')];
    if (!els.length) return;
    const mod = await carregarSprites();
    for (const el of els) {
      if (!el.isConnected) continue;
      const look = Number(el.dataset.look);
      let sprite = null;
      if (look > 0 && typeof mod?.spriteAnimado === 'function') {
        try { sprite = mod.spriteAnimado(look, 56, 3, bola, null, { parado: true, encaixar: true }); } catch { sprite = null; }
      }
      el.replaceChildren(sprite ?? bola());
    }
  }

  // ---- o botão ---------------------------------------------------------------------------
  const botao = document.createElement('button');
  botao.type = 'button';
  botao.className = 'pih-btn pih-cmp-barra';
  botao.textContent = 'Comparador PvE';
  botao.title = 'Comparador PvE — o poder PvE de dois pokémon no mesmo nível';
  botao.setAttribute('aria-label', botao.title);
  botao.setAttribute('aria-expanded', 'false');
  botao.hidden = true;
  botao.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    alternarPainel();
  });

  /** O botão Auto Hunt do ui.js, no painel (barra) ou flutuando (reserva do "Apontar"). */
  const botaoAutoHunt = () => [...document.querySelectorAll('.pih-btn.pih-barra, .pih-btn.pih-fixo')].find((b) => b !== botao) ?? null;

  // Junta as mutações de uma rodada num posicionamento só. Por timeout e não por requestAnimationFrame:
  // com a conta escondida (outra em foco no Hub) não há quadros, e o botão já fica no lugar ao voltar.
  let agendado = false;
  function posicionarBotao() {
    if (agendado) return;
    agendado = true;
    setTimeout(() => {
      agendado = false;
      const caixa = document.getElementById('p-ativo');
      const card = document.getElementById('ativo-card');
      const auto = botaoAutoHunt();
      if (auto && !auto.hidden && auto.classList.contains('pih-fixo')) {
        // O jogador apontou o pokémon à mão (layout desconhecido): flutua logo acima do Auto Hunt.
        botao.hidden = false;
        botao.classList.remove('pih-cmp-barra');
        botao.classList.add('pih-fixo');
        if (botao.parentElement !== document.body) document.body.appendChild(botao);
        const r = auto.getBoundingClientRect();
        botao.style.left = `${r.left}px`;
        botao.style.top = `${Math.max(4, r.top - botao.offsetHeight - 6)}px`;
        return;
      }
      botao.classList.remove('pih-fixo');
      botao.classList.add('pih-cmp-barra');
      botao.style.left = botao.style.top = '';
      const alvo = auto && !auto.hidden && caixa?.contains(auto) ? auto : card && caixa?.contains(card) ? card : null;
      if (!alvo) { botao.hidden = true; return; }
      botao.hidden = false;
      // Só move se não estiver ANTES do alvo, no mesmo pai: o que os outros encaixam entre nós não importa.
      if (botao.parentElement !== alvo.parentElement || !(botao.compareDocumentPosition(alvo) & Node.DOCUMENT_POSITION_FOLLOWING)) alvo.before(botao);
    });
  }

  // O card do pokémon é redesenhado a cada atualização do estado (várias por segundo em luta): mudança só
  // dentro dele não mexe na nossa posição e não agenda nada.
  function aoMudar(lista) {
    const card = document.getElementById('ativo-card');
    if (card && lista.every((m) => card.contains(m.target))) return;
    posicionarBotao();
  }

  let observador = null;
  let observado = null;
  function vigiar() {
    const alvo = document.getElementById('p-ativo') ?? document.body;
    if (alvo && alvo !== observado) {
      observador?.disconnect();
      observador = new MutationObserver(aoMudar);
      observador.observe(alvo, { childList: true, subtree: true });
      observado = alvo;
    }
    posicionarBotao();
  }
  function iniciar() {
    vigiar();
    addEventListener('resize', posicionarBotao);
    // Rede de segurança (e troca do corpo da página pelo `#p-ativo` quando ele aparecer).
    setInterval(vigiar, 1500);
  }

  // ---- o painel --------------------------------------------------------------------------
  let painel = null;

  function alternarPainel() {
    if (painel) return fecharPainel();
    if (lados.a.modo == null) lados.a.modo = pkAtivo() || !eu ? 'campo' : 'ficha';
    painel = document.createElement('div');
    painel.className = 'pih-painel pih-cmp-painel';
    painel.setAttribute('role', 'dialog');
    painel.setAttribute('aria-label', 'Comparador PvE');
    document.body.append(painel);
    botao.setAttribute('aria-expanded', 'true');
    desenhar();
    addEventListener('keydown', aoTeclar, true);
    setTimeout(() => addEventListener('pointerdown', aoClicarFora, true));
    // Lê o catálogo já (a primeira comparação não espera) e compara se os dois lados já estão prontos.
    carregarCatalogo().then(() => { if (painel && !resultado && prontos()) comparar(true); }, (err) => {
      if (!painel) return;
      mensagem = { texto: `Não consegui ler o catálogo do jogo: ${err?.message ?? err}`, erro: true };
      desenharResultado();
    });
  }
  function fecharPainel() {
    clearTimeout(timerComparar);
    painel?.remove();
    painel = null;
    botao.setAttribute('aria-expanded', 'false');
    removeEventListener('keydown', aoTeclar, true);
    removeEventListener('pointerdown', aoClicarFora, true);
  }
  const aoTeclar = (ev) => { if (ev.key === 'Escape') fecharPainel(); };
  const aoClicarFora = (ev) => { if (painel && !painel.contains(ev.target) && !botao.contains(ev.target)) fecharPainel(); };

  function posicionarPainel() {
    if (!painel) return;
    const base = document.getElementById('p-ativo')?.getBoundingClientRect() ?? botao.getBoundingClientRect();
    const larg = painel.offsetWidth || 760;
    let left = base.right + 10;
    if (left + larg > innerWidth - 8) left = Math.max(8, innerWidth - larg - 8);
    const top = Math.min(Math.max(8, base.top - 60), Math.max(8, innerHeight - painel.offsetHeight - 8));
    painel.style.maxHeight = `${innerHeight - 16}px`;
    painel.style.left = `${left}px`;
    painel.style.top = `${top}px`;
  }

  function rotuloPk(pk) {
    const q = Number(pk.quality ?? pk.qualidade);
    return [`${pk.apelido || pk.nome}${pk.shiny ? ' ✨' : ''}`, `Nv ${fmt(pk.level ?? 1)}`, `P${pk.potencia ?? 1}`,
      Number.isFinite(q) ? `Q ${q.toFixed(3).replace('.', ',')}` : '', `IV ${somaIv(pk.ivs)}`].filter(Boolean).join(' · ');
  }

  function blocoCampo() {
    if (!eu) return '<div class="pih-cmp-info pih-dim">Esperando o jogo conectar…</div>';
    const pk = pkAtivo();
    return pk ? `<div class="pih-cmp-info">${esc(rotuloPk(pk))}</div>`
      : '<div class="pih-cmp-info pih-dim">Nenhum pokémon em campo. Coloque um em campo ou escolha outra opção.</div>';
  }

  /** Nível da comparação digitado (válido), ou null: a lista usa então o maior nível da conta (todos no mesmo nível). */
  const nivelComum = () => { const n = Number(nivelTxt.trim()); return nivelTxt.trim() && Number.isInteger(n) && n >= 1 && n <= 9999 ? n : null; };

  function blocoConta(s) {
    if (!eu) return '<div class="pih-cmp-conta"><div class="pih-cmp-info pih-dim">Esperando o jogo conectar…</div></div>';
    const pks = eu.pokemons ?? [];
    if (!pks.length) return '<div class="pih-cmp-conta"><div class="pih-cmp-info pih-dim">A conta não tem pokémon.</div></div>';
    // Por poder precisa do catálogo: até ele chegar, a lista sai por nível e é refeita quando carregar.
    const porPoder = ordem.criterio === 'poder';
    const esperando = porPoder && !catPronto;
    if (esperando) carregarCatalogo().then(redesenharContas, () => {});
    const nv = nivelComum();
    const lista = M.ordenarConta(pks, {
      criterio: esperando ? 'nivel' : ordem.criterio, desc: ordem.desc,
      especieDe: catPronto?.cat.especie, nivel: nv, opcoes: { ehLendario: catPronto?.ehLendario },
    });
    const ops = lista.map(({ pk, poder }) => `<option value="${esc(pk.id)}" ${String(pk.id) === String(s.contaId) ? 'selected' : ''}>${esc(rotuloPk(pk))}${porPoder && !esperando ? ` · PvE ${poder == null ? '—' : fmt(poder)}` : ''}${pk.id === eu.activeId ? ' (em campo)' : ''}</option>`).join('');
    // O poder é o de todos no nível da comparação; em branco, no maior nível da conta (o mesmo para todos).
    const nvLista = nv ?? (pks.reduce((m, pk) => Math.max(m, Math.floor(Number(pk.level)) || 0), 0) || 1);
    const criterios = Object.entries(ORDENS).map(([c, rot]) => `<option value="${c}" ${c === ordem.criterio ? 'selected' : ''}>${c === 'poder' ? `${rot} (Nv ${fmt(nvLista)}${nv ? '' : ', o maior'})` : rot}</option>`).join('');
    const sentido = ordem.desc ? '↓ maior primeiro' : '↑ menor primeiro';
    return `<div class="pih-cmp-conta">
      <div class="pih-cmp-ordem"><label>Ordenar por <select class="pih-cmp-select" data-ordem>${criterios}</select></label>
        <button type="button" class="pih-cmp-sentido" data-sentido title="Inverter a ordem">${ordem.criterio === 'nome' ? (ordem.desc ? '↓ Z → A' : '↑ A → Z') : sentido}</button>
        ${esperando ? '<small class="pih-dim">calculando o poder…</small>' : ''}</div>
      <select class="pih-cmp-select" data-conta><option value="">Escolha um pokémon… (${fmt(pks.length)})</option>${ops}</select>
    </div>`;
  }

  /** Refaz só as listas "Da conta" (sem tocar no resto do painel nem no foco de quem digita o nível). */
  function redesenharContas() {
    if (!painel) return;
    for (const lado of ['a', 'b']) {
      const s = lados[lado];
      const caixa = painel.querySelector(`[data-lado="${lado}"]`);
      const atual = caixa?.querySelector('.pih-cmp-conta');
      if (s.modo !== 'conta' || !atual) continue;
      atual.outerHTML = blocoConta(s);
      ligarConta(caixa, s);
    }
  }

  function ligarConta(caixa, s) {
    const sel = caixa.querySelector('[data-conta]');
    sel?.addEventListener('change', () => { s.contaId = sel.value; comparar(true); });
    const crit = caixa.querySelector('[data-ordem]');
    crit?.addEventListener('change', () => {
      // Nome começa de A → Z; os números, do maior.
      ordem = { criterio: crit.value, desc: crit.value !== 'nome' };
      gravarOrdem(); redesenharContas();
      painel?.querySelector(`[data-lado="${caixa.dataset.lado}"] [data-ordem]`)?.focus();
    });
    caixa.querySelector('[data-sentido]')?.addEventListener('click', () => {
      ordem = { ...ordem, desc: !ordem.desc };
      gravarOrdem(); redesenharContas();
      painel?.querySelector(`[data-lado="${caixa.dataset.lado}"] [data-sentido]`)?.focus();
    });
  }

  function blocoLado(lado) {
    const s = lados[lado];
    const nome = lado === 'a' ? 'Pokémon A' : 'Pokémon B';
    const selo = lado === 'a' ? 'referência' : 'comparado';
    const seg = Object.entries(MODOS).map(([m, rot]) => `<button type="button" data-modo="${m}" class="${s.modo === m ? 'on' : ''}">${rot}</button>`).join('');
    const corpo = s.modo === 'campo' ? blocoCampo()
      : s.modo === 'conta' ? blocoConta(s)
      : `<textarea class="pih-cmp-ficha" spellcheck="false" placeholder="Cole aqui a ficha completa (Markdown ou JSON), como: # Blastoise — ficha do PokeIdle…">${esc(s.ficha)}</textarea>`;
    return `<div class="pih-vao pih-cmp-lado pih-cmp-${lado}" data-lado="${lado}">
      <div class="pih-cmp-lado-cab"><b>${nome}</b><span class="pih-cmp-selo">${selo}</span><span class="pih-seg">${seg}</span></div>
      ${corpo}
    </div>`;
  }

  function cabecalho() {
    return `<div class="pih-cab">
      <span class="pih-btn" aria-hidden="true">Comparador PvE</span>
      <div class="pih-titulo"><h3>Comparador PvE</h3><small>O poder PvE dos dois no mesmo nível</small></div>
      <button type="button" class="pih-fechar" data-acao="fechar" title="Fechar (Esc)">×</button>
    </div>`;
  }

  function desenhar() {
    if (!painel) return;
    painel.innerHTML = `${cabecalho()}
      <div class="pih-cmp-corpo">
        <div class="pih-cmp-entradas" ${recolhido ? 'hidden' : ''}>${blocoLado('a')}${blocoLado('b')}</div>
        <div class="pih-cmp-ctrl">
          <label>Nível da comparação <input type="number" min="1" max="9999" step="1" data-nivel placeholder="maior nível" value="${esc(nivelTxt)}"></label>
          <button type="button" class="pih-cmp-acao" data-acao="comparar">Comparar</button>
          <button type="button" class="pih-cmp-acao pih-cmp-sec" data-acao="limpar">Limpar</button>
          ${resultado ? `<button type="button" class="pih-cmp-acao pih-cmp-sec" data-acao="recolher" aria-expanded="${!recolhido}">${recolhido ? 'Editar fichas' : 'Recolher fichas'}</button>` : ''}
        </div>
        <div class="pih-cmp-msg" role="status" aria-live="polite"></div>
        <div class="pih-cmp-resultado"></div>
      </div>`;
    ligarEventos();
    desenharResultado();
  }

  function linhaStats(lado, outro) {
    return M.ROTULOS.map(([rot, k]) => {
      const v = Number(lado.stats[k]) || 0;
      const o = Number(outro.stats[k]) || 0;
      const larg = Math.max(v, o) ? Math.max(4, (v / Math.max(v, o)) * 100) : 0;
      return `<div class="pih-cmp-stat"><span>${rot}</span><div><strong class="${v > o ? 'pih-cmp-vant' : v < o ? 'pih-cmp-atras' : ''}">${fmt(v)}</strong><div class="pih-cmp-barra-stat"><i style="width:${larg.toFixed(1)}%"></i></div></div><small>IV ${lado.ivs[k]}</small></div>`;
    }).join('');
  }

  function cartao(lado, outro, tag, pct, look) {
    const papel = tag === 'a' ? 'Pokémon A' : 'Pokémon B';
    const tipos = lado.types.map((t) => `<span class="pih-cmp-tipo">${esc(t)}</span>`).join('');
    const q = Number(lado.quality).toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
    const rodape = tag === 'a'
      ? `Referência para B: ${pct >= 0 ? '—' : `${Math.abs(pct).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% abaixo`}`
      : `Diferença contra A: ${pct > 0 ? '+' : ''}${pct1(pct)}%`;
    return `<article class="pih-cmp-pk pih-cmp-${tag}">
      <header class="pih-cmp-pk-cab">
        <div><div class="pih-cmp-papel">${papel}</div><div class="pih-cmp-nome">${esc(lado.name)}${lado.shiny ? ' ✨' : ''}</div><div class="pih-cmp-tipos">${tipos}</div></div>
        <span class="pih-cmp-sprite" ${look ? `data-look="${esc(look)}"` : ''} aria-hidden="true"></span>
      </header>
      <div class="pih-cmp-poder"><span>Poder PvE estimado</span><strong>${fmt(lado.powerWithMoveCooldown)}</strong><small>melhor golpe: ${esc(lado.bestMove || '—')} · recarga incluída</small></div>
      <div class="pih-cmp-fatos">
        <div><small>Nível calculado</small><b>${fmt(lado.level)}</b></div>
        <div><small>Potência · Qualidade</small><b>P${lado.potency} · ${q}</b></div>
        <div><small>IV total</small><b>${lado.ivTotal}/192</b></div>
        <div><small>HP combate</small><b>${fmt(lado.combatHP)}</b></div>
      </div>
      <div class="pih-cmp-stats">${linhaStats(lado, outro)}</div>
      <p class="pih-cmp-linha">${rodape}</p>
    </article>`;
  }

  function desenharResultado() {
    if (!painel) return;
    const msg = painel.querySelector('.pih-cmp-msg');
    const saida = painel.querySelector('.pih-cmp-resultado');
    if (!msg || !saida) return;
    msg.className = `pih-cmp-msg${mensagem.erro ? ' pih-erro' : ''}`;
    msg.textContent = mensagem.texto;
    if (!resultado) { saida.innerHTML = ''; posicionarPainel(); return; }
    const { r, looks, versao } = resultado;
    const pct = r.powerDeltaPct ?? 0;
    const empate = Math.abs(pct) < 0.05;
    const vencedor = empate ? 'Desempenho praticamente igual' : pct > 0 ? `${r.b.name} tem maior PvE estimado` : `${r.a.name} tem maior PvE estimado`;
    const cls = empate ? 'pih-cmp-empate' : pct > 0 ? 'pih-cmp-ganha-b' : 'pih-cmp-ganha-a';
    const aAcima = pct < 0 ? (r.a.powerWithMoveCooldown / r.b.powerWithMoveCooldown - 1) * 100 : 0;
    const frase = pct > 0 ? `${esc(r.b.name)} é ${pct1(pct)}% acima de ${esc(r.a.name)}.`
      : pct < 0 ? `${esc(r.a.name)} é ${pct1(aAcima)}% acima de ${esc(r.b.name)}.` : 'Os dois índices ficaram iguais.';
    saida.innerHTML = `<div class="pih-vao pih-cmp-cab-res">
        <div><span class="pih-cmp-olho">Comparação no mesmo nível · Nv ${fmt(r.level)}</span><h4 class="${cls}">${esc(vencedor)}</h4><p>${frase}</p></div>
        <div class="pih-cmp-delta ${cls}">${pct > 0 ? '+' : ''}${pct1(pct)}%<small>B em relação a A</small></div>
      </div>
      <div class="pih-cmp-par">${cartao(r.a, r.b, 'a', pct, looks.a)}${cartao(r.b, r.a, 'b', pct, looks.b)}</div>
      <div class="pih-rodape">Cálculo pelo motor PvE do comparador (fórmula do shared/ginasios.mjs do jogo): stats projetados, golpes liberados no nível e recarga pelo SPD/IV. Efeitos situacionais e equipamentos não entram. Catálogo do jogo ${versao ? `v${esc(versao)}` : 'no ar'}, lido ao vivo.</div>`;
    pintarSprites(saida);
    posicionarPainel();
  }

  // ---- comparar ----------------------------------------------------------------------------
  /** O lado como o motor lê (a ficha do pokémon) e o pokémon do jogo de onde veio, se veio. */
  function ladoBruto(lado, rotulo, cat) {
    const s = lados[lado];
    if (s.modo === 'campo' || s.modo === 'conta') {
      if (!eu) throw Error(`${rotulo}: o jogo ainda não conectou.`);
      const pk = s.modo === 'campo' ? pkAtivo() : pkDaConta(s.contaId);
      if (!pk) throw Error(`${rotulo}: ${s.modo === 'campo' ? 'nenhum pokémon em campo.' : 'escolha um pokémon da conta.'}`);
      const raw = M.pokemonDoJogo(pk);
      M.validar(raw, rotulo);
      return { raw, pk };
    }
    const raw = M.parseFicha(s.ficha, cat);
    M.validar(raw, rotulo);
    return { raw, pk: null };
  }

  const prontos = () => ['a', 'b'].every((l) => (lados[l].modo === 'ficha' ? lados[l].ficha.trim() !== '' : lados[l].modo === 'conta' ? lados[l].contaId !== '' : true));

  /** O que, dos pokémon do jogo usados, entra na conta: muda → recalcula com o painel aberto. */
  function assinaturaDos(pks) {
    return JSON.stringify(pks.map((pk) => (pk ? [pk.id, pk.speciesId, pk.level, pk.potencia, pk.quality ?? pk.qualidade, pk.shiny, pk.ivs, pk.refino, pk.tmElemental, pk.tmFisico] : null)));
  }

  let geracao = 0;
  async function comparar(automatico = false) {
    const minha = ++geracao;
    let dados;
    try {
      dados = await carregarCatalogo();
    } catch (err) {
      if (minha !== geracao) return;
      resultado = null;
      mensagem = { texto: `Não consegui ler o catálogo do jogo: ${err?.message ?? err}`, erro: true };
      desenharResultado();
      return;
    }
    if (minha !== geracao) return;
    try {
      const A = ladoBruto('a', 'Pokémon A', dados.cat);
      const B = ladoBruto('b', 'Pokémon B', dados.cat);
      const nivelIn = nivelTxt.trim();
      const level = nivelIn ? Number(nivelIn) : Math.max(A.raw.level, B.raw.level);
      if (!Number.isInteger(level) || level < 1 || level > 9999) throw Error('O nível comum precisa ser um inteiro entre 1 e 9.999.');
      const r = M.comparar({ a: A.raw, b: B.raw, level }, dados.cat.especie, { ehLendario: dados.ehLendario });
      resultado = { r, looks: { a: lookDe(r.a, A.pk), b: lookDe(r.b, B.pk) }, versao: dados.versao };
      assinatura = assinaturaDos([A.pk, B.pk]);
      mensagem = { texto: '', erro: false };
      if (!automatico && !recolhido) { recolhido = true; desenhar(); return; }
    } catch (err) {
      resultado = null;
      assinatura = '';
      mensagem = { texto: String(err?.message ?? err), erro: true };
    }
    desenharResultado();
  }

  let timerComparar = 0;
  let timerContas = 0;
  function agendarComparar() {
    clearTimeout(timerComparar);
    timerComparar = setTimeout(() => { if (painel && prontos()) comparar(true); }, 450);
  }

  function limpar() {
    clearTimeout(timerComparar);
    geracao++;
    lados.a.ficha = lados.b.ficha = '';
    lados.a.contaId = lados.b.contaId = '';
    lados.a.modo = pkAtivo() ? 'campo' : 'ficha';
    lados.b.modo = 'ficha';
    nivelTxt = '';
    resultado = null;
    assinatura = '';
    recolhido = false;
    mensagem = { texto: '', erro: false };
    desenhar();
    painel?.querySelector('.pih-cmp-b .pih-cmp-ficha, .pih-cmp-a .pih-cmp-ficha')?.focus();
  }

  function ligarEventos() {
    if (!painel) return;
    painel.querySelector('[data-acao="fechar"]')?.addEventListener('click', fecharPainel);
    painel.querySelector('[data-acao="comparar"]')?.addEventListener('click', () => comparar(false));
    painel.querySelector('[data-acao="limpar"]')?.addEventListener('click', limpar);
    painel.querySelector('[data-acao="recolher"]')?.addEventListener('click', () => { recolhido = !recolhido; desenhar(); });
    const nivel = painel.querySelector('[data-nivel]');
    nivel?.addEventListener('input', () => {
      nivelTxt = nivel.value;
      agendarComparar();
      // A lista por poder usa o nível da comparação: acompanha (só as listas; o foco fica no campo do nível).
      if (ordem.criterio === 'poder') { clearTimeout(timerContas); timerContas = setTimeout(redesenharContas, 450); }
    });
    for (const caixa of painel.querySelectorAll('[data-lado]')) {
      const s = lados[caixa.dataset.lado];
      for (const b of caixa.querySelectorAll('[data-modo]')) {
        b.addEventListener('click', () => {
          if (s.modo === b.dataset.modo) return;
          s.modo = b.dataset.modo;
          desenhar(); // a caixa antiga sai do DOM: o foco vai para a ficha nova, se o modo for "Colar ficha"
          painel?.querySelector(`[data-lado="${caixa.dataset.lado}"] .pih-cmp-ficha`)?.focus();
          agendarComparar();
        });
      }
      const ficha = caixa.querySelector('.pih-cmp-ficha');
      ficha?.addEventListener('input', () => { s.ficha = ficha.value; agendarComparar(); });
      ficha?.addEventListener('keydown', (ev) => { if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') { ev.preventDefault(); comparar(false); } });
      ligarConta(caixa, s);
    }
  }

  // ---- ligação com o jogo ----------------------------------------------------------------
  PIH.on('welcome', (m) => { welcome = m; });
  PIH.on('estado', (e) => {
    eu = e;
    posicionarBotao();
    if (!painel) return;
    // A linha "Em campo" e a lista da conta acompanham o jogo sem roubar o foco de quem digita.
    for (const lado of ['a', 'b']) {
      const s = lados[lado];
      if (s.modo !== 'campo') continue;
      const info = painel.querySelector(`[data-lado="${lado}"] .pih-cmp-info`);
      const novo = blocoCampo();
      if (info && info.outerHTML !== novo) info.outerHTML = novo;
    }
    if (resultado && assinatura) {
      const usados = ['a', 'b'].map((l) => (lados[l].modo === 'campo' ? pkAtivo() : lados[l].modo === 'conta' ? pkDaConta(lados[l].contaId) : null));
      if (assinaturaDos(usados) !== assinatura) comparar(true);
    }
  });

  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', iniciar, { once: true });
  else iniciar();
})(globalThis);
