// Botão "Passar para o jogo" — código do Hub (não vem da PokeIdle Hub v1.0.4; ver PATCHES.md, "Arquivos do Hub").
// Não é um módulo: fica fora do manifesto e não roda sozinho. O main (src/main/modulos/para-o-jogo.ts) põe este arquivo na
// página só no clique do botão e chama uma das duas funções:
// - ler(pede): o retrato da conta e do que já está gravado na janela Automações (FotoConta, src/shared/para-o-jogo.ts);
// - enviar(comandos): manda os comandos da janela Automações, um por vez, no ritmo da tela do jogo. Cada um passa antes
//   pelo validador do próprio jogo e só conta como feito quando o jogo confirma.
// Diante do desafio de humano para e avisa: quem responde é o jogador.
(function () {
  const G = globalThis
  const PIH = G.__pokeidleHunt
  if (!PIH || typeof PIH.on !== 'function' || typeof PIH.enviar !== 'function' || PIH.paraOJogo) return

  const XP_SHARE_ID = 70050
  const OVOS = { p2: 70091, p3: 70092, p4: 70093 }
  /** O ritmo da tela do jogo (fila-xp-tela.mjs, automacoes-rascunho.mjs): 2 s entre envios, repete em 4 s sem resposta. */
  const ENTRE_MS = 2000
  const REENVIO_MS = 4000
  const PRAZO_MS = 8000

  const lista = (v) => (Array.isArray(v) ? v : [])
  const num = (v) => Number(v) || 0
  const espera = (ms) => new Promise((r) => setTimeout(r, ms))
  /** Os módulos são os do jogo no ar; `_importar` existe para os testes. */
  const importar = async (nome) => (PIH._importar ? PIH._importar('shared/' + nome) : import(location.origin + '/shared/' + nome))
  const ouNada = (promessa) => promessa.catch(() => null)
  /** O último `estado` ou `welcome` que o hook.js guardou. */
  function ultimo(tipo) { let v = null; PIH.on(tipo, (m) => { v = m })(); return v }

  /** Por que não dá para falar com o jogo agora ('' = dá). */
  function impedimento() {
    if (G.document && G.document.getElementById('desafio-humano')) return 'humano'
    return PIH.socket && PIH.socket.readyState === 1 && ultimo('estado') ? '' : 'sem_conexao'
  }
  async function especiesDoJogo() {
    const jogo = typeof PIH.carregarJogo === 'function' ? await ouNada(PIH.carregarJogo()) : null
    return (jogo && jogo.especies) || null
  }
  /** Os itens que o jogo negocia no RMT ([] = não veio no `welcome`: sem como conferir). */
  const itensDoRmt = () => { const w = ultimo('welcome'); return lista(w && w.mercado && w.mercado.catalogo).map((i) => i.id) }

  // ---------- retrato ----------

  /** Coleção ★ = os pokémons travados (lista de ids ou objeto { id: true }), como no treinador.js. */
  function travadosDe(auto) {
    const l = auto.pokemonTravado
    return new Set((Array.isArray(l) ? l : Object.keys(l || {}).filter((k) => l[k])).map(Number))
  }
  function somaIvs(pk) {
    const v = pk.ivs != null ? pk.ivs : pk.iv
    return v && typeof v === 'object' ? Object.values(v).reduce((s, x) => s + num(x), 0) : num(v)
  }
  function notaDe(pk, notas, especies) {
    try {
      const r = notas.notaDePokemon(pk, especies.get(pk.speciesId))
      const n = typeof r === 'number' ? r : Number(r.nota)
      return Number.isFinite(n) ? n : null
    } catch { return null }
  }

  async function ler(pede) {
    const situacao = impedimento()
    if (situacao) return { situacao }
    const itens = lista(pede.itens), especiesPedidas = lista(pede.especies)
    const [reposicao, notas, especies] = await Promise.all([
      ouNada(importar('reposicao.mjs')),
      pede.nota ? ouNada(importar('nota-pokemon.mjs')) : null,
      pede.nota || especiesPedidas.length ? especiesDoJogo() : null
    ])
    const eu = ultimo('estado')
    const auto = eu.automation || {}
    const travados = travadosDe(auto)
    const casas = lista(eu.casa && eu.casa.lista).filter((c) => c && !c.anunciada && c.emUso !== false)
    const nosPostos = new Set(casas.flatMap((c) => lista(c.postos)).map(Number))
    const rmt = itensDoRmt()
    const boasVindas = ultimo('welcome') || {}
    return {
      situacao: 'ok',
      vip: num(eu.loja && eu.loja.vipAte) > (num(eu.servidorAgora) || Date.now()),
      gold: num(eu.gold),
      refs: reposicao && Array.isArray(reposicao.ITENS_DE_REPOSICAO) ? reposicao.ITENS_DE_REPOSICAO.map((i) => i.ref) : null,
      bolas: lista(boasVindas.catalogoBolas).filter((b) => b && b.compravel).map((b) => b.id),
      pokemons: lista(eu.pokemons).filter((pk) => pk && (pk.slot != null || travados.has(Number(pk.id)))).map((pk) => ({
        id: Number(pk.id), nivel: num(pk.level), local: pk.slot != null ? 'equipe' : 'colecao', shiny: !!pk.shiny,
        nota: pede.nota ? notaDe(pk, notas, especies) : null,
        qualidade: num(pk.quality != null ? pk.quality : pk.qualidade), potencia: num(pk.potencia), iv: somaIvs(pk),
        comXp: Number(pk.heldItemId) === XP_SHARE_ID, noPosto: nosPostos.has(Number(pk.id))
      })),
      casas: casas.length,
      chocadeiras: num(eu.chocadeira && eu.chocadeira.total),
      ovos: Object.fromEntries(Object.entries(OVOS).map(([k, id]) => [k, num(eu.items && eu.items[id])])),
      auto: {
        semParar: !!auto.autoBallSemParar || (!!auto.autoBall && !auto.autoBallAteCapturar), bolasMarcadas: lista(auto.ballIds),
        reposicao: auto.reposicao, filaXp: auto.filaXp, filaCasa: auto.filaCasa, chocaAuto: auto.chocaAuto, radar: auto.radar
      },
      desconhecidos: {
        itens: rmt.length ? itens.filter((id) => !rmt.includes(id)) : [],
        especies: especies ? especiesPedidas.filter((id) => !especies.has(id)) : []
      }
    }
  }

  // ---------- envio ----------

  const iguais = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const idsEPrecos = (r) => lista(r && r.buscas).map((b) => [b.id, b.precoGold, b.precoOrb])
  /** Número dos pedidos de fila, longe do contador da tela do jogo (que começa em 1): a confirmação de um não serve ao outro. */
  let pedido = 1000000 + Math.floor(Date.now() / 1000) % 1000000

  /**
   * Cada automação do jogo: `valida` devolve a config como o jogo a lê (null = formato recusado); `evento`, a resposta
   * dele; `erro`, o começo das chaves de erro que são deste comando; `gravou`, se a automação nova do estado já tem tudo.
   */
  const AUTOMACOES = {
    compras: {
      valida: async (m) => (await importar('reposicao.mjs')).comprasValidas(m),
      evento: 'comprasAuto', erro: /^rep\./, campo: 'reposicao'
    },
    chocadeira: {
      valida: async (m) => (await importar('reposicao.mjs')).chocadeiraAutoValida(m),
      evento: 'chocaAuto', erro: /^chocaAuto\./, campo: 'chocaAuto'
    },
    expShare: {
      valida: async (m) => (await importar('fila-xp.mjs')).pedidoDeFilaXp(m),
      evento: 'filaXp', erro: /^xpf\./, campo: 'filaXp', numerado: true
    },
    casa: {
      valida: async (m) => (await importar('fila-xp.mjs')).pedidoDeFilaXp(m),
      evento: 'filaCasa', erro: /^xp[cf]\./, campo: 'filaCasa', numerado: true
    },
    pokebola: {
      // O jogo espera os outros campos junto (pacoteAutoSet): sem eles, mexeria nas poções e nos Revives.
      monta: async ({ t: _t, ...campos }) => (await importar('auto-set.mjs')).pacoteAutoSet(ultimo('estado').automation, campos),
      valida: async (m) => m,
      erro: /^autos\./, gravou: (auto) => !!auto.autoBallSemParar && !auto.autoBallAteCapturar
    },
    radar: {
      valida: async (m) => {
        const [{ radarValido }, especies] = await Promise.all([importar('radar-mercado.mjs'), especiesDoJogo()])
        const rmt = itensDoRmt()
        return radarValido(m.radar, { temItem: (id) => !rmt.length || rmt.includes(id), temEspecie: (id) => !especies || especies.has(id) })
      },
      // Uma busca pode comprar no mesmo instante em que é salva: `on` e a quantidade já voltam diferentes.
      erro: /^radar\./, gravou: (auto, cfg) => iguais(idsEPrecos(auto.radar), idsEPrecos(cfg))
    }
  }

  /** O que esta mensagem do jogo diz sobre o comando: { recusa }, { ok, cfg? } ou null (não é com ele). */
  function respostaDe(a, n, m) {
    if (m.t === 'erro') return a.erro.test(String(m.chave)) ? { recusa: String(m.chave) } : null
    for (const e of lista(m.ev)) {
      if (!a.evento || !e || e.k !== a.evento) continue
      if (e.recusa) return { recusa: String(e.recusa) }
      if (e.tipo === 'recusa') return { recusa: String(e.msg) }
      // O mesmo evento avisa cada compra e cada pausa: só a config gravada (ou o número do pedido) é a resposta.
      if (a.numerado ? e.tipo === 'salvo' && e.n === n : e.cfg) return { ok: true, cfg: e.cfg }
    }
    return null
  }

  async function mandar({ id, msg: pedida }) {
    const a = AUTOMACOES[id]
    let msg, cfg
    try {
      msg = a.monta ? await a.monta(pedida) : pedida
      cfg = await a.valida(msg)
    } catch { return { ok: false, motivo: 'jogo_mudou' } }
    if (!cfg) return { ok: false, motivo: 'invalido' }
    const n = ++pedido
    if (a.numerado) msg = { ...msg, n }
    const antes = ultimo('estado').automation
    const ws = PIH.socket
    return new Promise((fim) => {
      const relogios = []
      let pararEstado = () => {}
      const acabar = (r) => {
        ws.removeEventListener('message', ouvir)
        pararEstado()
        for (const t of relogios) clearTimeout(t)
        fim(r)
      }
      function ouvir(ev) {
        if (typeof ev.data !== 'string' || !(ev.data.includes('"erro"') || (a.evento && ev.data.includes('"' + a.evento + '"')))) return
        let r = null
        try { r = respostaDe(a, n, JSON.parse(ev.data)) } catch { return }
        if (!r) return
        if (r.recusa) { acabar({ ok: false, motivo: /soVip|erroVip/i.test(r.recusa) ? 'sem_vip' : 'recusado', detalhe: r.recusa }); return }
        // O jogo guarda a config que veio no evento (reposicao-tela.mjs); o estado pode não vir de novo, então aqui também.
        const auto = ultimo('estado').automation
        if (r.cfg && auto) auto[a.campo] = r.cfg
        acabar({ ok: true })
      }
      const enviar = () => { if (PIH.socket !== ws || !PIH.enviar(msg)) acabar({ ok: false, motivo: 'sem_conexao' }) }
      ws.addEventListener('message', ouvir)
      // Só uma `automation` nova conta: a guardada pelo hook.js ainda é a de antes do pedido.
      pararEstado = PIH.on('estado', (e) => {
        const auto = e.automation
        if (auto && auto !== antes && (a.gravou ? a.gravou(auto, cfg) : iguais(auto[a.campo], cfg))) acabar({ ok: true })
      })
      relogios.push(setTimeout(enviar, REENVIO_MS), setTimeout(() => acabar({ ok: false, motivo: 'sem_resposta' }), PRAZO_MS))
      enviar()
    })
  }

  async function enviar(comandos) {
    const out = []
    let saiu = false
    for (const c of comandos) {
      if (saiu) await espera(ENTRE_MS)
      const motivo = impedimento()
      const r = motivo ? { ok: false, motivo } : await mandar(c)
      saiu = r.motivo !== 'invalido' && r.motivo !== 'jogo_mudou' && !motivo
      out.push({ id: c.id, ...r })
    }
    return out
  }

  PIH.paraOJogo = { ler, enviar }
})()
