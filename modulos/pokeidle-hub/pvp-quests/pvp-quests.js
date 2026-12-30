// Resgate automático das recompensas do PvP — código do Hub (não vem da PokeIdle Hub v1.0.4; ver PATCHES.md, "Arquivos do Hub").
// Com o módulo ligado (`hub_pvp_auto`), manda o mesmo comando do botão "Resgatar tudo" da aba Quests do PvP
// (`pvp.quest.resgatarTudo`: diárias, semanais, bônus e desafios de temporada) quando há quest pronta. Quem diz o que está
// pronto é a regra do próprio jogo (`resgataveis` do shared/pvp-quests.mjs), sobre o `eu.pvpQuests` do estado da conta.
// Os prêmios de ranking (semanal e Top Mensal) o jogo já credita sozinho. Grava `hub_pvp_ultimo` para o editor.
// Roda no mundo da página no document_start, depois do hook.js. Conta oculta não tem quadros: tudo por setTimeout.
(function () {
  const G = globalThis
  const PIH = G.__pokeidleHunt
  if (!PIH || typeof PIH.on !== 'function' || typeof PIH.enviar !== 'function' || PIH.pvpQuests) return

  const CHAVE_ATIVO = 'hub_pvp_auto'
  const CHAVE_ULTIMO = 'hub_pvp_ultimo'
  /** Freios: 5 s entre comandos e 20 por hora (são 15 quests e 2 bônus, e um comando leva todas as prontas). */
  const INTERVALO_MS = 5000
  const MAX_POR_HORA = 20
  /** Sem confirmação em 15 s, ou com recusa: espera 5 s, 10 s, 20 s… até 5 min e tenta de novo. */
  const PRAZO_CONFIRMA_MS = 15000
  const ESPERA_MIN_MS = 5000
  const ESPERA_MAX_MS = 300000
  const REGRA_DE_NOVO_MS = 60000
  /** O aviso de prêmio pode estar na fila atrás de outro: procura por ele até 10 min. */
  const PRAZO_AVISO_MS = 600000
  const LACO_MS = 10000
  const LACO_AVISO_MS = 1000
  const CICLO_MIN_MS = 1000
  const agora = () => Date.now()
  const avisarErro = (e) => console.warn('[Bogo-Idle-Hub] Quests de PvP:', e)

  let ativo = false
  let eu = null
  /** Hora local menos hora do servidor: a virada das quests é pela hora do servidor. */
  let desvio = 0
  let ultimoCiclo = 0

  // ---------- regra do jogo ----------

  let regra = null
  let regraEm = -Infinity
  /** Importa ao vivo o módulo do jogo; `_importar` existe para os testes. */
  function carregarRegra(t) {
    if (t - regraEm < REGRA_DE_NOVO_MS) return
    regraEm = t
    const nome = 'shared/pvp-quests.mjs'
    Promise.resolve(PIH._importar ? PIH._importar(nome) : import(location.origin + '/' + nome)).then((m) => {
      if (typeof m.resgataveis !== 'function' || typeof m.questsNovas !== 'function') throw new Error('formato novo')
      regra = m
      ciclo()
    }).catch((e) => {
      avisarErro(e)
      gravarUltimo(false, 'não consegui ler as quests de PvP do jogo')
    })
  }

  /** Há quest pronta e não resgatada? Como o `vista` do jogo: grupo que falta ou é de outro período conta como novo. */
  function temPronta() {
    const veio = eu.pvpQuests
    if (!veio || typeof veio !== 'object') return false
    const t = agora() - desvio
    const novas = regra.questsNovas(t)
    const de = (l) => (veio[l] && veio[l].k === novas[l].k ? veio[l] : novas[l])
    return regra.resgataveis({ u: 0, d: de('d'), s: de('s'), m: de('m') }, t, (eu.loja && eu.loja.ownedOutfits) || []).length > 0
  }

  // ---------- envio ----------

  /** Hora do comando enviado e ainda não confirmado (0 = nenhum). */
  let pendente = 0
  let ultimoEnvio = -Infinity
  let envios = []
  let falhas = 0
  let esperaAte = 0

  function falhou(t) {
    pendente = 0
    falhas++
    esperaAte = t + Math.min(ESPERA_MAX_MS, ESPERA_MIN_MS * 2 ** (falhas - 1))
  }

  function ciclo() {
    const t = agora()
    if (!ativo || !eu) return
    ultimoCiclo = t
    if (!regra) return carregarRegra(t)
    if (pendente && t - pendente > PRAZO_CONFIRMA_MS) falhou(t)
    if (pendente || t < esperaAte || t - ultimoEnvio < INTERVALO_MS) return
    // A verificação de humano é da pessoa: com ela na tela, nada é enviado.
    if (document.getElementById('desafio-humano')) return
    envios = envios.filter((e) => t - e < 3600000)
    if (envios.length >= MAX_POR_HORA || !temPronta()) return
    if (!PIH.enviar({ t: 'pvp.quest.resgatarTudo' })) return
    ultimoEnvio = t
    envios.push(t)
    pendente = t
  }

  // ---------- resposta ----------

  const ITENS = { 70000: 'Boss Token', 70095: 'Safari Ticket', 70091: 'Mystery Egg P2', 70092: 'Mystery Egg P3', 70093: 'Mystery Egg P4' }
  const SKINS = { typeCollector: 'Type Collector', kantoVeteran: 'Kanto Veteran' }
  const milhar = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, '.')

  /** "10.000.000 de ouro, 1× Boss Token": os prêmios iguais somados, na ordem em que vieram. */
  function textoDosPremios(premios) {
    const somas = new Map()
    for (const p of premios) {
      const k = `${p.tipo}:${p.id ?? p.titulo ?? ''}`
      const qtd = Math.floor(Number(p.tipo === 'vip' ? p.dias : p.qtd)) || 1
      somas.set(k, { p, qtd: qtd + (somas.has(k) ? somas.get(k).qtd : 0) })
    }
    return [...somas.values()].map(({ p, qtd }) => {
      if (p.tipo === 'coins') return `${milhar(qtd)} de ouro`
      if (p.tipo === 'vip') return `VIP de ${qtd} ${qtd === 1 ? 'dia' : 'dias'}`
      if (p.tipo === 'bola') return `${qtd}× Beast Ball`
      if (p.tipo === 'outfit') return `título e skin ${SKINS[p.titulo] || p.titulo || ''}`.trim()
      return `${qtd}× ${ITENS[p.id] || 'item ' + p.id}`
    }).join(', ')
  }

  function gravarUltimo(ok, texto) {
    try { chrome.storage.local.set({ [CHAVE_ULTIMO]: { quando: agora(), ok, texto } }) } catch { /* storage indisponível */ }
  }

  function resgatou(r) {
    pendente = 0
    falhas = 0
    esperaAte = 0
    const quests = Array.isArray(r.quests) ? r.quests : []
    const premios = (Array.isArray(r.premios) ? r.premios : []).filter((p) => p && typeof p === 'object')
    const n = quests.length
    const skins = premios.filter((p) => p.tipo === 'outfit').length
    const texto = `${n} ${n === 1 ? 'quest resgatada' : 'quests resgatadas'}: ${textoDosPremios(premios)}`
    gravarUltimo(true, texto)
    try { if (G.idleHub) G.idleHub.report({ tipo: skins ? 'conquista' : 'info', texto: `PvP: ${texto}.` }) } catch { /* sem Hub */ }
    // Os avisos que o jogo abre (o `grande` e o `festejar` da tela dele): um com os itens e um por skin; prêmio pequeno só mostra um toast.
    const grande = n > 1 || premios.some((p) => p.tipo === 'outfit' || p.tipo === 'vip' || p.ovo === 'p4')
    if (!grande) return
    avisos = { faltam: skins + (premios.length > skins ? 1 : 0), ate: agora() + PRAZO_AVISO_MS }
    if (!lacoAviso) lacoAviso = setTimeout(lacoDosAvisos, LACO_AVISO_MS)
  }

  /** Pacote cru do socket: só interessa a resposta de um resgate nosso (o feito à mão é da pessoa). */
  function aoMensagem(dado) {
    if (typeof dado !== 'string' || !pendente) return
    if (!dado.includes('"questResgate"') && !dado.includes('"pq.')) return
    const m = JSON.parse(dado)
    if (m.t === 'pvp' && m.questResgate) resgatou(m.questResgate)
    else if (m.t === 'erro' && typeof m.chave === 'string' && m.chave.startsWith('pq.')) falhou(agora())
  }

  // ---------- aviso de prêmio ----------

  let avisos = { faltam: 0, ate: 0 }
  let lacoAviso = 0

  /** Clica no OK do aviso aberto se ele é das quests de PvP e veio de um resgate nosso. */
  function fecharAvisos() {
    if (!ativo || agora() > avisos.ate) avisos.faltam = 0
    if (!avisos.faltam) return
    const el = document.querySelector('#recompensa')
    const ok = document.querySelector('#rc-ok')
    if (!el || !ok || el.classList.contains('hidden') || !el.classList.contains('rc-quests')) return
    avisos.faltam--
    ok.click()
  }
  function lacoDosAvisos() {
    lacoAviso = 0
    try { fecharAvisos() } catch (e) { avisarErro(e) }
    if (avisos.faltam) lacoAviso = setTimeout(lacoDosAvisos, LACO_AVISO_MS)
  }

  // ---------- ligações ----------

  /** O hook.js guarda em PIH.socket o socket mais novo do jogo (muda na reconexão): escuta cada um uma vez. */
  let socketVisto = null
  function vigiarSocket() {
    const ws = PIH.socket
    if (!ws || ws === socketVisto || typeof ws.addEventListener !== 'function') return
    socketVisto = ws
    ws.addEventListener('message', (ev) => { try { aoMensagem(ev && ev.data) } catch (e) { avisarErro(e) } })
  }

  PIH.on('estado', (e) => {
    eu = e
    if (Number(e && e.servidorAgora) > 0) desvio = agora() - Number(e.servidorAgora)
    vigiarSocket()
    if (agora() - ultimoCiclo >= CICLO_MIN_MS) ciclo()
  })
  PIH.on('welcome', vigiarSocket)
  function laco() {
    try { vigiarSocket(); ciclo() } catch (e) { avisarErro(e) }
    setTimeout(laco, LACO_MS)
  }
  setTimeout(laco, LACO_MS)

  function ligar(v) {
    ativo = v === true
    if (!ativo) { pendente = 0; avisos.faltam = 0 }
    ciclo()
  }
  try {
    chrome.storage.local.get([CHAVE_ATIVO]).then((r) => ligar(r && r[CHAVE_ATIVO])).catch(avisarErro)
    chrome.storage.onChanged.addListener((ch) => { if (ch[CHAVE_ATIVO]) ligar(ch[CHAVE_ATIVO].newValue) })
  } catch { /* sem chrome.storage */ }

  PIH.pvpQuests = { ciclo, fecharAvisos }
})()
