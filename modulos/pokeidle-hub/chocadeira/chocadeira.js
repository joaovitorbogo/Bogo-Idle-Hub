// Chocadeira automática do PokeIdle — código do Hub (não vem da PokeIdle Hub v1.0.4; ver PATCHES.md, "Arquivos do Hub").
// Com o módulo ligado (`hub_chocadeira_ativo`), põe os ovos da Bolsa nas chocadeiras livres com o mesmo comando do botão
// "Chocar aqui" do jogo (`chocadeira.colocar` { slot, ovo }), do mais valioso ao mais barato, só os tipos permitidos na
// config (`hub_chocadeira`, src/shared/chocadeira.ts). O servidor choca sozinho quando o tempo acaba e manda o evento
// `ovoChocou` (dentro de um pacote `batalha`); o jogo abre o aviso de recompensa e, com "fechar o aviso" ligado, este
// script clica no OK dele. Publica `hub_chocadeira_estado` para o editor.
// Roda no mundo da página no document_start, depois do hook.js (estado da conta e PIH.enviar).
// Conta oculta não tem quadros: tudo por setTimeout e pelo `estado` do WebSocket.
(function () {
  const G = globalThis
  const PIH = G.__pokeidleHunt
  if (!PIH || typeof PIH.on !== 'function' || typeof PIH.enviar !== 'function' || PIH.chocadeira) return

  const CHAVE_CFG = 'hub_chocadeira'
  const CHAVE_ATIVO = 'hub_chocadeira_ativo'
  const CHAVE_ESTADO = 'hub_chocadeira_estado'
  /** shared/chocadeira.mjs do jogo (OVOS e OVO_SHINY), na ordem de prioridade do Hub: do mais valioso ao mais barato. */
  const OVOS = [
    { id: 'shiny', itemId: 70094, nome: 'Shiny Egg' },
    { id: 'p4', itemId: 70093, nome: 'Mystery Egg P4' },
    { id: 'p3', itemId: 70092, nome: 'Mystery Egg P3' },
    { id: 'p2', itemId: 70091, nome: 'Mystery Egg P2' }
  ]
  const OVO_POR_ID = new Map(OVOS.map((o) => [o.id, o]))
  /** CHOCADEIRAS_GRATIS e CHOCADEIRAS_MAX do jogo. */
  const GRATIS = 1
  const MAXIMO = 6
  /** Freios: 3 s entre comandos e 30 por hora (6 chocadeiras e ovos de 6 h ou mais: sobra muito). */
  const INTERVALO_MS = 3000
  const MAX_POR_HORA = 30
  /** Depois de enviar: espera o estado mostrar o ovo; senão espera 5 s, 10 s, 20 s… até 5 min e tenta de novo. */
  const PRAZO_CONFIRMA_MS = 15000
  const ESPERA_MIN_MS = 5000
  const ESPERA_MAX_MS = 300000
  /** O aviso "ovo chocou" pode estar na fila atrás de outro: procura por ele até 10 min. */
  const PRAZO_AVISO_MS = 600000
  const CICLO_MIN_MS = 1000
  const LACO_MS = 10000
  const LACO_AVISO_MS = 1000
  const FREIO_ESTADO_MS = 5000
  const agora = () => Date.now()

  // ---------- config ----------

  /** O mesmo que normalizarChocadeiraCfg (src/shared/chocadeira.ts). */
  function normalizar(v) {
    const o = v && typeof v === 'object' ? v : {}
    const ovos = o.ovos && typeof o.ovos === 'object' && !Array.isArray(o.ovos) ? o.ovos : {}
    return {
      ovos: Object.fromEntries(OVOS.map((x) => [x.id, ovos[x.id] !== false])),
      fecharAviso: o.fecharAviso !== false
    }
  }

  let cfg = normalizar({})
  let ativo = false
  let pronto = false

  // ---------- plano ----------

  /** A chocadeira da conta como o normalizarChocadeira do jogo a vê: total liberado e os ovos por slot. */
  function lerChocadeira(eu) {
    const b = eu && eu.chocadeira && typeof eu.chocadeira === 'object' ? eu.chocadeira : {}
    const total = Math.max(GRATIS, Math.min(MAXIMO, Math.floor(Number(b.total)) || GRATIS))
    const usados = new Set()
    const ovos = []
    for (const o of Array.isArray(b.ovos) ? b.ovos : []) {
      const slot = Math.floor(Number(o && o.slot))
      if (!OVO_POR_ID.has(String(o && o.ovo)) || !Number.isInteger(slot) || slot < 0 || slot >= total || usados.has(slot)) continue
      usados.add(slot)
      ovos.push({ slot, ovo: String(o.ovo), fim: Number(o.fim) || 0 })
    }
    return { total, ovos, usados }
  }
  const naBolsa = (eu, ovo) => Math.max(0, Math.floor(Number(eu.items[ovo.itemId])) || 0)

  /** O próximo ovo a pôr: a primeira chocadeira livre e o ovo permitido mais valioso que ainda tem na Bolsa. */
  function planejar(eu, c) {
    if (!eu || !eu.items || typeof eu.items !== 'object') return null
    const est = lerChocadeira(eu)
    let slot = -1
    for (let s = 0; s < est.total; s++) if (!est.usados.has(s)) { slot = s; break }
    if (slot < 0) return null
    const ovo = OVOS.find((o) => c.ovos[o.id] && naBolsa(eu, o) > 0)
    return ovo ? { slot, ovo: ovo.id } : null
  }

  // ---------- envio ----------

  let eu = null
  let ultimoCiclo = 0
  let ultimoEnvio = 0
  let envios = []
  /** O comando enviado e ainda não visto no estado: { slot, ovo, em, qtd }. */
  let pendente = null
  let falhas = 0
  let esperaAte = 0

  function falhou(t) {
    pendente = null
    falhas++
    esperaAte = t + Math.min(ESPERA_MAX_MS, ESPERA_MIN_MS * 2 ** (falhas - 1))
  }

  /** O ovo enviado apareceu na chocadeira (ou saiu da Bolsa)? Vencido o prazo, conta como falha. */
  function conferirPendente(t) {
    if (!pendente) return
    const est = lerChocadeira(eu)
    const ovo = OVO_POR_ID.get(pendente.ovo)
    if (est.usados.has(pendente.slot) || (eu.items && naBolsa(eu, ovo) < pendente.qtd)) {
      pendente = null
      falhas = 0
      return
    }
    if (t - pendente.em > PRAZO_CONFIRMA_MS) falhou(t)
  }

  function ciclo() {
    const t = agora()
    if (!pronto || !eu) return
    ultimoCiclo = t
    publicar(t)
    if (!ativo) return
    conferirPendente(t)
    if (pendente || t < esperaAte || t - ultimoEnvio < INTERVALO_MS) return
    envios = envios.filter((e) => t - e < 3600000)
    if (envios.length >= MAX_POR_HORA) return
    const p = planejar(eu, cfg)
    if (!p) return
    if (!PIH.enviar({ t: 'chocadeira.colocar', slot: p.slot, ovo: p.ovo })) return
    ultimoEnvio = t
    envios.push(t)
    pendente = { ...p, em: t, qtd: naBolsa(eu, OVO_POR_ID.get(p.ovo)) }
  }

  // ---------- estado para o editor ----------

  let pubJson = ''
  let pubUltimo = 0
  let pubPendente = null
  let pubTimer = 0

  function motivo(t) {
    if (!ativo) return ''
    if (envios.filter((e) => t - e < 3600000).length >= MAX_POR_HORA) return 'limite de 30 comandos por hora'
    if (t < esperaAte) return 'o jogo recusou: tentando de novo em instantes'
    return ''
  }
  function publicar(t) {
    const est = lerChocadeira(eu)
    let proximoFim = 0
    for (const o of est.ovos) if (o.fim > 0 && (!proximoFim || o.fim < proximoFim)) proximoFim = o.fim
    const itens = eu.items && typeof eu.items === 'object' ? eu : { items: {} }
    const e = {
      total: est.total,
      ocupados: est.ovos.length,
      proximoFim,
      bolsa: Object.fromEntries(OVOS.map((o) => [o.id, naBolsa(itens, o)])),
      proximo: motivo(t)
    }
    const j = JSON.stringify(e)
    if (j === pubJson) { pubPendente = null; return }
    pubPendente = e
    if (t - pubUltimo >= FREIO_ESTADO_MS) gravarEstado()
    else if (!pubTimer) pubTimer = setTimeout(() => { pubTimer = 0; gravarEstado() }, FREIO_ESTADO_MS - (t - pubUltimo))
  }
  function gravarEstado() {
    if (!pubPendente) return
    pubJson = JSON.stringify(pubPendente)
    pubUltimo = agora()
    const est = { em: pubUltimo, ...pubPendente }
    pubPendente = null
    try { chrome.storage.local.set({ [CHAVE_ESTADO]: est }) } catch { /* storage indisponível */ }
  }

  // ---------- o ovo chocou ----------

  /** Avisos "ovo chocou" esperando o OK: { nome, ate }. */
  let avisos = []
  let lacoAviso = 0

  function relatar(tipo, texto) {
    try { if (G.idleHub) G.idleHub.report({ tipo, texto: 'Chocadeira: ' + texto }) } catch { /* sem Hub */ }
  }

  /** Pacote cru do socket: só o `ovoChocou` (dentro do `batalha`) e os erros da chocadeira interessam. */
  function aoMensagem(dado) {
    if (typeof dado !== 'string' || !ativo) return
    const chocou = dado.includes('"ovoChocou"')
    if (!chocou && !dado.includes('"chocadeira.')) return
    let m
    try { m = JSON.parse(dado) } catch { return }
    if (!m || typeof m !== 'object') return
    if (m.t === 'erro' && typeof m.chave === 'string' && m.chave.startsWith('chocadeira.')) {
      if (pendente) falhou(agora())
      return
    }
    if (m.t !== 'batalha' || !Array.isArray(m.ev)) return
    for (const e of m.ev) {
      if (!e || e.k !== 'ovoChocou') continue
      const pk = e.pokemon && typeof e.pokemon === 'object' ? e.pokemon : {}
      const nome = typeof pk.nome === 'string' ? pk.nome.trim() : ''
      const ovo = OVO_POR_ID.get(String(e.ovo))
      const shiny = !!pk.shiny || (ovo && ovo.id === 'shiny')
      const deOnde = ovo ? ` (${ovo.nome})` : ''
      if (shiny) relatar('conquista', `chocou ${nome || 'um pokémon'} shiny${deOnde}!`)
      else relatar('info', `chocou ${nome || 'um pokémon'}${deOnde}.`)
      if (cfg.fecharAviso && nome) avisos.push({ nome, ate: agora() + PRAZO_AVISO_MS })
    }
    if (avisos.length) {
      // O jogo abre o aviso no mesmo pacote; o OK vai no próximo giro (e de novo enquanto ele estiver na fila).
      setTimeout(fecharAvisos, 300)
      if (!lacoAviso) lacoAviso = setTimeout(lacoDosAvisos, LACO_AVISO_MS)
    }
  }

  /** Clica no OK do aviso aberto se ele é de um ovo que acabou de chocar (o nome vem com o prefixo shiny do jogo). */
  function fecharAvisos() {
    const t = agora()
    avisos = avisos.filter((a) => a.ate > t)
    if (!avisos.length || !cfg.fecharAviso || !ativo) return
    let el, nome
    try {
      el = document.querySelector('#recompensa')
      if (!el || el.classList.contains('hidden')) return
      nome = String((document.querySelector('#rc-nome') || {}).textContent || '').trim()
    } catch { return }
    const i = avisos.findIndex((a) => nome.endsWith(a.nome))
    if (i < 0) return
    const ok = document.querySelector('#rc-ok')
    if (!ok) return
    avisos.splice(i, 1)
    ok.click()
  }
  function lacoDosAvisos() {
    lacoAviso = 0
    try { fecharAvisos() } catch (e) { console.warn('[Bogo-Idle-Hub] Chocadeira:', e) }
    if (avisos.length) lacoAviso = setTimeout(lacoDosAvisos, LACO_AVISO_MS)
  }

  /** O hook.js guarda o socket do jogo em PIH.socket (o mais novo, depois de uma reconexão): escuta cada um uma vez. */
  let socketVisto = null
  function vigiarSocket() {
    const ws = PIH.socket
    if (!ws || ws === socketVisto || typeof ws.addEventListener !== 'function') return
    socketVisto = ws
    ws.addEventListener('message', (ev) => { try { aoMensagem(ev && ev.data) } catch (e) { console.warn('[Bogo-Idle-Hub] Chocadeira:', e) } })
  }

  // ---------- ligações ----------

  PIH.on('estado', (e) => {
    eu = e
    vigiarSocket()
    // Com um comando pendente, cada estado pode ser a confirmação: confere na hora.
    if (pendente || agora() - ultimoCiclo >= CICLO_MIN_MS) ciclo()
  })
  PIH.on('welcome', vigiarSocket)
  function laco() {
    try { vigiarSocket(); ciclo() } catch (e) { console.warn('[Bogo-Idle-Hub] Chocadeira:', e) }
    setTimeout(laco, LACO_MS)
  }
  setTimeout(laco, LACO_MS)

  try {
    chrome.storage.local.get([CHAVE_CFG, CHAVE_ATIVO]).then((r) => {
      cfg = normalizar(r && r[CHAVE_CFG])
      ativo = !!(r && r[CHAVE_ATIVO])
      pronto = true
      ciclo()
    }).catch(() => { /* storage indisponível */ })
    chrome.storage.onChanged.addListener((ch) => {
      if (!ch[CHAVE_CFG] && !ch[CHAVE_ATIVO]) return
      if (ch[CHAVE_CFG]) cfg = normalizar(ch[CHAVE_CFG].newValue)
      if (ch[CHAVE_ATIVO]) {
        ativo = !!ch[CHAVE_ATIVO].newValue
        if (!ativo) { pendente = null; avisos = [] }
      }
      ciclo()
    })
  } catch { /* sem chrome.storage */ }

  PIH.chocadeira = {
    ciclo,
    _interno: {
      normalizar, lerChocadeira, planejar, ciclo, aoMensagem, fecharAvisos, vigiarSocket,
      cfg: () => cfg,
      ativo: () => ativo,
      pronto: () => pronto,
      pendente: () => pendente,
      envios: () => envios.slice(),
      avisos: () => avisos.slice()
    }
  }
})()
