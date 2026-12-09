// Automação do One Piece Idle no Bogo-Idle-Hub (código do próprio Hub; a config fica no editor da conta).
// Roda no mundo da página, no document_start, com o shim `chrome` do Hub (storage por conta, chave hub_op_auto).
// - Escuta (só lê) o WebSocket do jogo para saber berries, itens, níveis, tripulação e a ilha da caçada;
// - manda os mesmos comandos que os botões do jogo mandam: "comprar" (Mercador) e "caca-entrar" (Navegador · Zarpar);
// - liga o Modo Economia do jogo clicando no botão dele (#eco-ligar), que só aparece durante a caçada;
// - Vote e Ganhe: lê na API do jogo (com o token do próprio jogo) se o voto no TopIdle e no IdleHub está liberado e
//   avisa o Hub (OP_VOTO), que abre a página de voto numa janela oculta (src/main/modulos/voto.ts).
// Só setTimeout (nada de requestAnimationFrame): a conta oculta no Hub não tem quadros.
;(function () {
  'use strict'
  const G = globalThis
  if (G.__bogoOP) return

  const CHAVE_CFG = 'hub_op_auto'
  const CHAVE_LOJA = 'hub_op_loja'
  const CHAVE_ESTADO = 'hub_op_estado'
  const PASSO_MS = 4000
  /** No porto há menos que isso: a volta automática do jogo ou o jogador mexendo (curar, equipar, loja). */
  const ESPERA_PORTO_MS = 45000
  const INTERVALO_ZARPAR_MS = 120000
  const BLOQUEIO_COMPRA_MS = 10 * 60000
  const PRAZO_CMD_MS = 15000
  const FREIO_ESTADO_MS = 5000
  /** Sem o "wb-fim" (conexão caiu no meio do World Boss), o auto-zarpar volta a valer depois disso. */
  const VALIDADE_WB_MS = 30 * 60000
  /** Vote e Ganhe: o jogo relê a situação a cada 10 min (RELER_PELO_RELOGIO_MS); aqui também, ou logo que um site libera. */
  const VOTO_MAX_MS = 10 * 60000
  const VOTO_MIN_MS = 60000
  const VOTO_FOLGA_MS = 15000
  /** A API do jogo e a chave da sessão dele no localStorage (SRV.token / TOKEN_KEY no script do jogo). */
  const API_JOGO = 'https://api.oneidlepiece.com'
  const CHAVE_SESSAO = 'gli-sessao'

  /** Cópia de reserva das ilhas (ZONAS do jogo em 09/12/2026); a lista de verdade vem do script do jogo. */
  const ILHAS_PADRAO = [
    { id: 'foosha', n: 'Vila Foosha', min: 1, max: 10 },
    { id: 'shells', n: 'Shells Town', min: 8, max: 16 },
    { id: 'orange', n: 'Orange Town', min: 14, max: 22 },
    { id: 'syrup', n: 'Syrup Village', min: 20, max: 28 },
    { id: 'baratie', n: 'Restaurante Baratie', min: 26, max: 34 },
    { id: 'arlong', n: 'Cocoyasi · Arlong Park', min: 32, max: 40 },
    { id: 'logue', n: 'Loguetown', min: 38, max: 46 },
    { id: 'whisky', n: 'Whisky Peak', min: 44, max: 52 },
    { id: 'drum', n: 'Reino de Drum', min: 50, max: 58 },
    { id: 'alabasta', n: 'Alabasta', min: 56, max: 70 }
  ]
  /** Cópia de reserva da loja do Mercador (CURA, REVIVE e FRASCOS do jogo, sem os de diamante). */
  const LOJA_PADRAO = [
    { nome: 'Onigiri', preco: 30, grupo: 'Comida', ic: '🍙' },
    { nome: 'Carne', preco: 60, grupo: 'Comida', ic: '🍖' },
    { nome: 'Carne Grande', preco: 120, grupo: 'Comida', ic: '🍗' },
    { nome: 'Banquete', preco: 250, grupo: 'Comida', ic: '🍱' },
    { nome: 'Banquete do Baratie', preco: 600, grupo: 'Comida', ic: '🍲' },
    { nome: 'Carne de Rei do Mar', preco: 1500, grupo: 'Comida', ic: '🥩' },
    { nome: 'Remédio do Chopper', preco: 600, grupo: 'Revives', ic: '💊' },
    { nome: 'Elixir da Doutora', preco: 5000, grupo: 'Revives', ic: '🧪' },
    { nome: 'Frasco de Sombra', preco: 5, grupo: 'Frascos' },
    { nome: 'Frasco Reforçado', preco: 60, grupo: 'Frascos' },
    { nome: 'Frasco de Kairoseki', preco: 250, grupo: 'Frascos' },
    { nome: 'Frasco Real', preco: 750, grupo: 'Frascos' }
  ]

  const agora = () => Date.now()
  const ehObjeto = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
  const inteiro = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0 }

  /** Mesma validação de src/shared/onepiece.ts (normalizarOpAuto). */
  function normalizar(v) {
    const o = ehObjeto(v) ? v : {}
    const regras = {}
    for (const [k, r] of Object.entries(ehObjeto(o.regras) ? o.regras : {})) {
      if (!ehObjeto(r)) continue
      const min = inteiro(r.min)
      regras[k] = { min, alvo: Math.max(min, inteiro(r.alvo)) }
    }
    const margem = Math.round(Number(o.margem))
    return {
      comprar: !!o.comprar, zarpar: !!o.zarpar, economia: !!o.economia, votar: !!o.votar,
      base: o.base === 'maior' ? 'maior' : 'menor',
      margem: Number.isFinite(margem) ? Math.max(-10, Math.min(10, margem)) : 0,
      reserva: inteiro(o.reserva), regras
    }
  }

  // ---------- espelho do estado (o que o servidor manda ao jogo) ----------

  function estadoVazio() {
    return { pronto: false, berries: null, itens: {}, piratas: {}, trip: [], ilhaMax: null, ilha: undefined, grupo: false, wb: false, wbDesde: 0 }
  }
  const st = estadoVazio()

  function aplicarItens(itens, parcial) {
    if (!parcial) st.itens = {}
    for (const [nome, q] of Object.entries(itens)) {
      const n = Math.floor(Number(q))
      if (n > 0) st.itens[nome] = n
      else delete st.itens[nome]
    }
  }
  function aplicarPiratas(ps, parcial) {
    if (!parcial) st.piratas = {}
    for (const [chave, p] of Object.entries(ps)) {
      const id = String(parcial ? chave : (p && p.id != null ? p.id : chave))
      if (!p) { delete st.piratas[id]; continue }
      const lvl = Number(p.lvl)
      const antes = st.piratas[id]
      st.piratas[id] = { lvl: Number.isFinite(lvl) ? lvl : (antes ? antes.lvl : 0), hp: typeof p.hp === 'number' ? p.hp : null }
    }
  }
  function aplicarSecoes(m, parcial) {
    if (ehObjeto(m.conta)) {
      const b = Number(m.conta.berries)
      if (m.conta.berries != null && Number.isFinite(b)) st.berries = b
      if (typeof m.conta.ilhaMax === 'string') st.ilhaMax = m.conta.ilhaMax
    }
    if (ehObjeto(m.itens)) aplicarItens(m.itens, parcial)
    if (ehObjeto(m.piratas)) aplicarPiratas(m.piratas, parcial)
    if (Array.isArray(m.tripulacao)) st.trip = m.tripulacao.map(String)
  }

  function receber(m) {
    switch (m.t) {
      case 'estado': if (!m.novo) { aplicarSecoes(m, false); st.pronto = true } break
      case 'estado-delta': aplicarSecoes(m, true); break
      case 'caca-ret':
        if (ehObjeto(m.est)) aplicarSecoes(m.est, true)
        if ('ilha' in m) st.ilha = typeof m.ilha === 'string' && m.ilha ? m.ilha : null
        break
      case 'ola': case 'grupo': st.grupo = !!m.grupo; break
      case 'wb-inicio': case 'wb-sala': st.wb = true; st.wbDesde = agora(); break
      case 'wb-fim': case 'wbsair': case 'wb-sala-fim': st.wb = false; break
      case 'cmd-ok': case 'cmd-recusa': resposta(m); break
    }
  }

  const TIPOS = new Set(['estado', 'estado-delta', 'caca-ret', 'ola', 'grupo', 'wb-inicio', 'wb-sala', 'wb-fim', 'wbsair', 'wb-sala-fim', 'cmd-ok', 'cmd-recusa'])
  /** Filtra pelo texto antes do JSON.parse: o caca-ret chega várias vezes por segundo e quase sempre não interessa. */
  function aoMensagem(e) {
    const d = e && e.data
    if (typeof d !== 'string') return
    const t = /"t":"([a-z-]+)"/.exec(d.slice(0, 300))
    // Sem o tipo no começo (chave fora de ordem): só o estado interessa o bastante para ler a mensagem inteira.
    if (!t) { if (d.indexOf('"t":"estado') < 0) return }
    else if (!TIPOS.has(t[1])) return
    else if (t[1] === 'caca-ret' && d.indexOf('"ilha"') < 0 && d.indexOf('"est"') < 0) return
    let m
    try { m = JSON.parse(d) } catch { return }
    if (ehObjeto(m)) receber(m)
  }

  // ---------- WebSocket do jogo ----------

  let sock = null
  const ehDoJogo = (url) => /^wss?:\/\/([a-z0-9-]+\.)*oneidlepiece\.com(:\d+)?\/ws/i.test(String(url))
  const Nativo = G.WebSocket
  if (typeof Nativo === 'function') {
    class WsHub extends Nativo {
      constructor(url, protocolos) {
        if (protocolos === undefined) super(url)
        else super(url, protocolos)
        try {
          if (ehDoJogo(url)) { sock = this; this.addEventListener('message', aoMensagem) }
        } catch { /* nunca atrapalhar a conexão do jogo */ }
      }
    }
    G.WebSocket = WsHub
  }

  let seq = 0
  const pendentes = new Map()
  /** O mesmo formato do jogo ({ t: 'cmd', id, op, ...campos }); a resposta vem em cmd-ok/cmd-recusa com o id. */
  function comando(op, campos) {
    return new Promise((ok) => {
      if (!sock || sock.readyState !== 1) { ok({ ok: false, motivo: 'sem conexão com o servidor' }); return }
      const id = 'c' + agora().toString(36) + '-h' + (++seq)
      const prazo = setTimeout(() => { pendentes.delete(id); ok({ ok: false, motivo: 'o servidor não respondeu' }) }, PRAZO_CMD_MS)
      pendentes.set(id, { ok, prazo })
      try { sock.send(JSON.stringify(Object.assign({ t: 'cmd', id, op }, campos))) } catch {
        clearTimeout(prazo); pendentes.delete(id); ok({ ok: false, motivo: 'falha ao enviar' })
      }
    })
  }
  function resposta(m) {
    const p = pendentes.get(m.id)
    if (!p) return // comando do próprio jogo
    pendentes.delete(m.id)
    clearTimeout(p.prazo)
    p.ok(m.t === 'cmd-ok' ? { ok: true } : { ok: false, motivo: String(m.motivo || 'recusado') })
  }

  // ---------- decisões (funções puras sobre o estado) ----------

  /** Nível de referência: o menor (todos podem lutar na ilha) ou o maior da tripulação; sem tripulação, de todos. */
  function nivelRef(s, base) {
    let lvls = s.trip.map((id) => s.piratas[id]).filter(Boolean).map((p) => p.lvl).filter((n) => n > 0)
    if (!lvls.length) lvls = Object.values(s.piratas).map((p) => p.lvl).filter((n) => n > 0)
    if (!lvls.length) return 0
    return base === 'maior' ? Math.max(...lvls) : Math.min(...lvls)
  }
  const nivelMax = (s) => Math.max(1, ...Object.values(s.piratas).map((p) => p.lvl || 0))
  /** Regra do jogo (zonaLiberada): a primeira ilha, ou algum pirata no mínimo dela, ou a conta já chegou lá. */
  function liberada(i, ilhasL, s) {
    if (i === 0) return true
    const z = ilhasL[i]
    if (!z) return false
    if (nivelMax(s) >= z.min) return true
    const mx = s.ilhaMax ? ilhasL.findIndex((x) => x.id === s.ilhaMax) : -1
    return mx >= i
  }
  /** Regra do jogo (ilhaSugerida): a última ilha liberada com mínimo <= nível de referência + margem. */
  function ilhaSugerida(s, ilhasL, c) {
    const n = nivelRef(s, c.base)
    if (!n) return -1
    const alvo = n + (c.margem || 0)
    let melhor = -1
    ilhasL.forEach((z, i) => { if (z.min <= alvo && liberada(i, ilhasL, s)) melhor = i })
    return melhor
  }

  /** x = { local: 'porto' | 'caca' | null, portoDesde, agora, modal, ultimoZarpar }. */
  function decidirZarpar(s, ilhasL, c, x) {
    if (!c.zarpar || !s.pronto || s.grupo || s.wb || x.modal) return null
    if (x.agora - x.ultimoZarpar < INTERVALO_ZARPAR_MS) return null
    const i = ilhaSugerida(s, ilhasL, c)
    if (i < 0) return null
    if (x.local === 'porto') {
      if (x.agora - x.portoDesde < ESPERA_PORTO_MS) return null
    } else if (x.local === 'caca') {
      // Só sobe de ilha: uma ilha mais difícil escolhida à mão continua valendo.
      const atual = s.ilha ? ilhasL.findIndex((z) => z.id === s.ilha) : -1
      if (atual < 0 || atual >= i) return null
    } else return null
    return { ilha: ilhasL[i].id, nome: ilhasL[i].n }
  }

  /** O primeiro item da loja abaixo do mínimo: compra até o alvo, sem passar da reserva de berries. */
  function proximaCompra(s, c, lojaL, bloqueados, t) {
    if (!c.comprar || !s.pronto || typeof s.berries !== 'number') return null
    const livre = s.berries - (c.reserva || 0)
    for (const it of lojaL) {
      const r = c.regras[it.nome]
      if (!r || !(r.min > 0) || (bloqueados[it.nome] || 0) > t) continue
      const tem = s.itens[it.nome] || 0
      if (tem >= r.min) continue
      const qtd = Math.min(r.alvo - tem, Math.floor(livre / it.preco))
      if (qtd >= 1) return { item: it.nome, qtd }
    }
    return null
  }

  // ---------- ilhas e loja lidas do script do jogo ----------

  function extrairIlhas(js) {
    const re = /\{id:"([a-z0-9_]+)",n:"([^"]+)",reg:"[a-z0-9_]+",min:(\d+),max:(\d+)/g
    const out = []
    let m
    while ((m = re.exec(js))) out.push({ id: m[1], n: m[2], min: Number(m[3]), max: Number(m[4]) })
    return out
  }
  function extrairLoja(js) {
    const out = []
    for (const [tabela, grupo] of [['CURA', 'Comida'], ['REVIVE', 'Revives'], ['FRASCOS', 'Frascos']]) {
      const bloco = new RegExp('\\b' + tabela + '=\\{((?:[^{}]|\\{[^{}]*\\})*)\\}').exec(js)
      if (!bloco) continue
      const re = /(?:"([^"]+)"|([A-Za-z_$À-ÿ][\w$À-ÿ]*)):\{([^{}]*)\}/g
      let m
      while ((m = re.exec(bloco[1]))) {
        const corpo = m[3]
        const preco = Number((/(?:^|,)preco:([\d.e+]+)/.exec(corpo) || [])[1])
        if (!(preco > 0) || /(?:^|,)(?:diam|raro):(?:1|!0)/.test(corpo)) continue
        const ic = (/(?:^|,)ic:"([^"]{1,8})"/.exec(corpo) || [])[1]
        const item = { nome: m[1] || m[2], preco, grupo }
        if (ic) item.ic = ic
        out.push(item)
      }
    }
    return out
  }

  // ---------- ciclo ----------

  let cfg = normalizar({})
  let ilhas = ILHAS_PADRAO.slice()
  let loja = LOJA_PADRAO.slice()
  let aguardando = false
  let ultimoZarpar = -1e12
  let portoDesde = 0
  let localAntes = null
  let ecoPausado = false
  const bloqueados = {}
  let ultimaMsg = ''
  let ultimoEstado = ''
  let estadoEm = -1e12
  let lojaPublicada = false

  const doc = () => G.document
  function local() {
    const b = doc() && doc().body
    if (!b) return null
    return b.classList.contains('na-caca') ? 'caca' : 'porto'
  }
  const modalAberto = () => !!(doc() && doc().querySelector('#modal:not(.hidden)'))

  function nota(texto, historico) {
    ultimaMsg = texto
    console.info('[Bogo-Idle-Hub] One Piece:', texto)
    try { if (historico && G.idleHub) G.idleHub.report({ tipo: 'info', texto: 'One Piece: ' + texto }) } catch { /* sem Hub */ }
  }

  function comprar(c) {
    aguardando = true
    comando('comprar', { item: c.item, qtd: c.qtd }).then((r) => {
      aguardando = false
      if (r.ok) {
        // Até o delta do servidor chegar, conta o que já foi comprado (não compra duas vezes).
        st.itens[c.item] = (st.itens[c.item] || 0) + c.qtd
        const it = loja.find((x) => x.nome === c.item)
        if (it && typeof st.berries === 'number') st.berries -= it.preco * c.qtd
        nota('comprou ' + c.qtd + '× ' + c.item, true)
      } else {
        bloqueados[c.item] = agora() + BLOQUEIO_COMPRA_MS
        nota('compra de ' + c.item + ' recusada: ' + r.motivo, false)
      }
    })
  }

  function zarpar(z, l) {
    aguardando = true
    ultimoZarpar = agora()
    comando('caca-entrar', { ilha: z.ilha }).then((r) => {
      aguardando = false
      if (r.ok) { nota('zarpou para ' + z.nome, true); return }
      nota('não zarpou para ' + z.nome + ': ' + r.motivo, false)
      // No porto, o motivo mais comum é a tripulação nocauteada: a Dr. Kureha cura e a próxima tentativa vai.
      if (l === 'porto') comando('caca-curar', {})
    })
  }

  function economia(l) {
    if (!cfg.economia || ecoPausado || l !== 'caca') return
    const bt = doc().getElementById('eco-ligar')
    if (!bt || bt.classList.contains('hidden') || doc().body.classList.contains('modo-eco')) return
    bt.click()
  }

  function publicar(l, t) {
    try {
      if (!lojaPublicada) { lojaPublicada = true; chrome.storage.local.set({ [CHAVE_LOJA]: loja }) }
      if (!st.pronto) return
      const nomes = new Set(loja.map((x) => x.nome))
      const itens = {}
      for (const [n, q] of Object.entries(st.itens)) if (nomes.has(n)) itens[n] = q
      const i = ilhaSugerida(st, ilhas, cfg)
      const ilha = st.ilha ? ilhas.find((z) => z.id === st.ilha) : null
      const e = { berries: st.berries, nivel: nivelRef(st, cfg.base), itens, local: l || undefined,
        ilha: l === 'caca' && ilha ? ilha.n : undefined, sugerida: i >= 0 ? ilhas[i].n : undefined, msg: ultimaMsg || undefined }
      const txt = JSON.stringify(e)
      if (txt === ultimoEstado || t - estadoEm < FREIO_ESTADO_MS) return
      ultimoEstado = txt
      estadoEm = t
      chrome.storage.local.set({ [CHAVE_ESTADO]: Object.assign(e, { em: t }) })
    } catch { /* storage indisponível */ }
  }

  function ciclo() {
    try {
      const t = agora()
      if (st.wb && t - st.wbDesde > VALIDADE_WB_MS) st.wb = false
      const l = local()
      if (l !== localAntes) {
        if (l === 'porto') portoDesde = t
        if (l !== 'caca') ecoPausado = false
        localAntes = l
      }
      economia(l)
      if (!aguardando) {
        const c = proximaCompra(st, cfg, loja, bloqueados, t)
        if (c) comprar(c)
        else {
          const z = decidirZarpar(st, ilhas, cfg, { local: l, portoDesde, agora: t, modal: modalAberto(), ultimoZarpar })
          if (z) zarpar(z, l)
        }
      }
      publicar(l, t)
    } catch (e) { console.warn('[Bogo-Idle-Hub] One Piece:', e) }
  }
  function laco() { ciclo(); setTimeout(laco, PASSO_MS) }

  // ---------- Vote e Ganhe (TopIdle e IdleHub) ----------

  let conta = null
  /** Pedido à API do jogo com o token da sessão dele (o mesmo Authorization do pedirApi do jogo). */
  function api(rota, token) {
    return G.fetch(API_JOGO + rota, { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' })
      .then((r) => (r && r.ok ? r.json() : null)).catch(() => null)
  }
  function situacaoVoto(s) {
    if (!ehObjeto(s)) return undefined
    const proximo = Number(s.proximo)
    const out = { ligado: s.ligado === true, proximo: Number.isFinite(proximo) && proximo > 0 ? proximo : 0 }
    if (typeof s.url === 'string' && s.url) out.url = s.url
    return out
  }
  /** id da conta (vai no playerIdentifier do TopIdle), nick e a situação dos dois sites; null sem sessão no jogo. */
  async function lerVoto() {
    let token = null
    try { token = G.localStorage.getItem(CHAVE_SESSAO) } catch { /* sem localStorage */ }
    if (!token) return null
    if (!conta) {
      const eu = await api('/api/eu', token)
      if (eu && typeof eu.usuario === 'string' && eu.usuario) conta = { id: eu.usuario.toLowerCase(), nick: String(eu.nick || eu.usuario) }
    }
    if (!conta) return null
    const [ti, ih] = await Promise.all([api('/api/topidle', token), api('/api/idlehub', token)])
    const info = { id: conta.id, nick: conta.nick }
    const t = situacaoVoto(ti), h = situacaoVoto(ih)
    if (t) info.topidle = t
    if (h) info.idlehub = h
    return info
  }
  /** Até 10 min; se um site ligado libera antes disso, logo depois dele (nunca antes de 1 min). */
  function esperaVoto(info, t) {
    let espera = VOTO_MAX_MS
    for (const s of info ? [info.topidle, info.idlehub] : []) {
      if (s && s.ligado && s.proximo > t) espera = Math.min(espera, s.proximo - t + VOTO_FOLGA_MS)
    }
    return Math.max(VOTO_MIN_MS, espera)
  }
  let ultimaInfoVoto = null
  async function checarVoto() {
    if (!cfg.votar) return
    const info = await lerVoto()
    ultimaInfoVoto = info
    if (info) try { chrome.runtime.sendMessage(Object.assign({ action: 'OP_VOTO' }, info)) } catch { /* Hub recarregado */ }
  }
  let timerVoto = null
  function agendarVoto(ms) {
    clearTimeout(timerVoto)
    timerVoto = setTimeout(() => {
      checarVoto().catch(() => {}).then(() => agendarVoto(esperaVoto(ultimaInfoVoto, agora())))
    }, ms)
  }

  /** Lê ilhas e loja do script do jogo (já em cache): ilha nova entra sem atualizar o Hub. */
  function lerDoJogo() {
    try {
      const s = [...(doc().scripts || [])].map((x) => x.src).find((src) => /\/assets\/js\/jogo-[^/]*\.js/.test(src || ''))
      if (!s || typeof G.fetch !== 'function') return
      G.fetch(s).then((r) => r.text()).then((js) => {
        const i = extrairIlhas(js)
        if (i.length) ilhas = i
        const l = extrairLoja(js)
        if (l.length) { loja = l; lojaPublicada = false }
      }).catch(() => { /* fica com a cópia de reserva */ })
    } catch { /* idem */ }
  }

  try {
    chrome.storage.local.get(CHAVE_CFG).then((r) => { cfg = normalizar(r && r[CHAVE_CFG]) }).catch(() => {})
    chrome.storage.onChanged.addListener((ch) => {
      if (!ch || !ch[CHAVE_CFG]) return
      const votava = cfg.votar
      cfg = normalizar(ch[CHAVE_CFG].newValue)
      if (cfg.votar && !votava) agendarVoto(2000) // acabou de ligar: confere já
    })
  } catch { /* sem storage: tudo desligado */ }
  try {
    // "Testar voto agora" no painel do Hub: responde mesmo com o votar desligado.
    chrome.runtime.onMessage.addListener((msg, _sender, responder) => {
      if (!msg || msg.action !== 'VOTO_INFO') return
      lerVoto().then((info) => responder(info)).catch(() => responder(null))
      return true
    })
  } catch { /* sem runtime */ }
  agendarVoto(20000)

  try {
    // O jogador desligou o Modo Economia: respeita até sair da caçada.
    doc().addEventListener('click', (e) => {
      const t = e && e.target
      if (t && t.closest && t.closest('#eco-sair')) ecoPausado = true
    }, true)
    const depois = () => setTimeout(lerDoJogo, 8000)
    if (doc().readyState === 'loading') doc().addEventListener('DOMContentLoaded', depois, { once: true })
    else depois()
  } catch { /* sem document */ }
  setTimeout(laco, PASSO_MS)

  G.__bogoOP = {
    _interno: {
      st, ILHAS_PADRAO, LOJA_PADRAO, estadoVazio, nivelRef, liberada, ilhaSugerida, decidirZarpar, proximaCompra,
      extrairIlhas, extrairLoja, ciclo, checarVoto, esperaVoto,
      cfg: () => cfg, ultimaMsg: () => ultimaMsg, desligouEco: () => { ecoPausado = true }
    }
  }
})()
