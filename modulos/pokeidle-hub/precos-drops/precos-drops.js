// Preços dos drops da sessão de hunt (código do Bogo-Idle-Hub, não da extensão original).
//
// Roda no mundo da página, depois do hook.js. Consulta o Mercado da Comunidade (`market.itens`, o mesmo pedido que
// o Rotom Sniper faz) e o painel de gemas (`orbs.painel`) e grava no localStorage `hub-precos-drops`:
//   { ts, usdPorGema, gemas: { <campo do drop>: menor anúncio em gemas } }
// O preload da conta lê essa chave junto com a sessão do jogo (`sessao-hunt:<nick>`) e o Hub calcula gemas/h e US$/h
// dos drops (src/shared/valor-drops.ts). Só leitura: não compra, não anuncia, não mexe na tela.
(function (root) {
  'use strict';
  const PIH = (root.__pokeidleHunt ??= {});
  if (PIH.precosDrops) return;

  const CHAVE = 'hub-precos-drops';
  const PRIMEIRA_MS = 30_000;
  const PASSO_MS = 10 * 60_000;
  const VIGIA_MS = 5_000;

  // Os drops que o jogo conta na sessão (`DROPS_SESSAO` do sessao-hunt.mjs dele). A lista vem do próprio jogo; esta
  // é só a reserva para quando o import falhar.
  let drops = [
    { campo: 'bossTokens', id: 70000 }, { campo: 'fragChave', id: 70011 }, { campo: 'fragShiny', id: 70012 },
    { campo: 'fragBicicleta', id: 70013 }, { campo: 'ossoSacrificio', id: 70018 }, { campo: 'fragMega', id: 70014 },
    { campo: 'fragMegaShiny', id: 70015 }, { campo: 'tmPeca', id: 59194 }, { campo: 'tmPecaAoe', id: 40530 },
    { campo: 'ticketMistico', id: 70090 }, { campo: 'ticketSafari', id: 70095 }, { campo: 'fragOvoShiny', id: 70017 },
  ];
  const importar = PIH._importar ?? ((url) => import(url));
  Promise.resolve()
    .then(() => importar(`${location.origin}/sessao-hunt.mjs`))
    .then((m) => {
      const lista = (m?.DROPS_SESSAO ?? []).filter((d) => d && typeof d.campo === 'string' && Number(d.id) > 0);
      if (lista.length) drops = lista.map((d) => ({ campo: d.campo, id: Number(d.id) }));
    })
    .catch(() => { /* fica a reserva */ });

  // Página sem localStorage (data: do smoke) lança: tudo em try/catch.
  function ler() {
    try {
      const o = JSON.parse(localStorage.getItem(CHAVE) ?? 'null');
      return o && typeof o === 'object' && o.gemas && typeof o.gemas === 'object' ? o : null;
    } catch { return null; }
  }
  function gravar(o) {
    try { localStorage.setItem(CHAVE, JSON.stringify(o)); } catch { /* sem localStorage */ }
  }

  /** O resumo do Mercado sobre os preços anteriores: item sem anúncio em gemas agora mantém o último preço. */
  function mesclar(anterior, resumo, agora) {
    const gemas = { ...(anterior?.gemas ?? {}) };
    for (const d of drops) {
      const r = resumo[d.id] ?? resumo[String(d.id)];
      const p = Number(r?.minOrb);
      if (Number.isFinite(p) && p > 0) gemas[d.campo] = p;
    }
    return { ts: agora, usdPorGema: anterior?.usdPorGema ?? null, gemas };
  }

  function aoReceber(ev) {
    if (typeof ev.data !== 'string') return;
    const cab = ev.data.slice(0, 40);
    const mercado = cab.includes('"t":"market"');
    if (!mercado && !cab.includes('"t":"orbs"')) return;
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    if (mercado) {
      if (m.aba === 'itens' && m.resumo && typeof m.resumo === 'object') gravar(mesclar(ler(), m.resumo, Date.now()));
      return;
    }
    const saque = Number(m.precos?.saque);
    if (!Number.isFinite(saque) || saque <= 0) return;
    const a = ler();
    gravar({ ts: a?.ts ?? 0, usdPorGema: saque, gemas: a?.gemas ?? {} });
  }

  // O hook.js guarda o socket vivo em PIH.socket (o mais novo depois de uma reconexão).
  let ouvindo = null;
  function vigiar() {
    const ws = PIH.socket;
    if (ws && ws !== ouvindo) {
      ws.addEventListener('message', aoReceber);
      ouvindo = ws;
    }
  }
  function vigiarSempre() {
    vigiar();
    setTimeout(vigiarSempre, VIGIA_MS);
  }

  function consultar() {
    if (typeof PIH.enviar === 'function') {
      PIH.enviar({ t: 'market.itens' });
      PIH.enviar({ t: 'orbs.painel' });
    }
    setTimeout(consultar, PASSO_MS);
  }

  PIH.precosDrops = { chave: CHAVE };
  vigiar();
  setTimeout(vigiarSempre, VIGIA_MS);
  setTimeout(consultar, PRIMEIRA_MS);
})(globalThis);
