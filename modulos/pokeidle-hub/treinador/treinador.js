// Treinador de XP do PokeIdle — código do Hub (não vem da PokeIdle Hub v1.0.4; ver PATCHES.md, "Arquivos do Hub").
// Usa os postos das casas e o item Exp. Share para subir os pokémons da conta até o nível alvo, na ordem escolhida no
// Hub (`hub_treinador`, src/shared/treinador.ts). Sem ninguém dos filtrados abaixo do alvo, as vagas ficam com o topo
// da ordem. Liga e desliga ao vivo por `hub_treinador_ativo`. Publica `hub_treinador_estado` para o editor.
// Roda no mundo da página no document_start, depois do hook.js (estado da conta) e do game.js (catálogo de espécies).
// Conta oculta não tem quadros: tudo por setTimeout e pelo `estado` do WebSocket.
(function () {
  const G = globalThis
  const PIH = G.__pokeidleHunt
  if (!PIH || typeof PIH.on !== 'function' || typeof PIH.enviar !== 'function' || PIH.treinador) return

  const CHAVE_CFG = 'hub_treinador'
  const CHAVE_ATIVO = 'hub_treinador_ativo'
  const CHAVE_ESTADO = 'hub_treinador_estado'
  /** Item Exp. Share (shared/xp-share-held.mjs do jogo). */
  const XP_SHARE_ID = 70050
  /** shared/casas.mjs do jogo: % do XP da hunt que cada posto recebe e quantos postos a casa tem. */
  const CASAS = {
    comum: { pct: 25, postos: 1, nome: 'Comum' },
    incomum: { pct: 40, postos: 1, nome: 'Incomum' },
    rara: { pct: 75, postos: 1, nome: 'Rara' },
    mitica: { pct: 100, postos: 1, nome: 'Mítica' },
    lendaria: { pct: 100, postos: 2, nome: 'Lendária' }
  }
  const ORDENS = ['nivel', 'nota', 'qualidade', 'potencia', 'iv', 'recentes']
  /** Freios (como o Auto Hunt): 3 s entre comandos e 60 por hora; o jogo pede 1 min entre mexidas no Exp. Share. */
  const INTERVALO_MS = 3000
  const MAX_POR_HORA = 60
  const ESPERA_XP_SHARE_MS = 61000
  /** Depois de enviar: espera o estado refletir; senão o passo espera 5 s, 10 s, 20 s… até 5 min. */
  const PRAZO_CONFIRMA_MS = 15000
  const ESPERA_MIN_MS = 5000
  const ESPERA_MAX_MS = 300000
  /** Ciclo a cada `estado` (no máximo 1×/s) e num laço de setTimeout. */
  const CICLO_MIN_MS = 1000
  const LACO_MS = 10000
  /** O estado para o editor vai para o disco: no máximo a cada 5 s. */
  const FREIO_ESTADO_MS = 5000
  const agora = () => Date.now()

  // ---------- config ----------

  /** O mesmo que normalizarTreinador (src/shared/treinador.ts). */
  function normalizar(v) {
    const o = v && typeof v === 'object' ? v : {}
    const n = Math.round(Number(o.nivelAlvo))
    const nota = Number(o.notaMin)
    return {
      nivelAlvo: Number.isFinite(n) && n >= 1 ? Math.min(200, n) : 100,
      ordem: ORDENS.includes(o.ordem) ? o.ordem : 'nivel',
      direcao: o.direcao === 'desc' ? 'desc' : 'asc',
      notaMin: Number.isFinite(nota) && nota > 0 ? Math.min(10, Math.round(nota * 10) / 10) : 0,
      shiny: o.shiny === 'so' || o.shiny === 'sem' ? o.shiny : 'todos',
      local: o.local === 'equipe' || o.local === 'colecao' ? o.local : 'ambos'
    }
  }

  let cfg = normalizar({})
  let ativo = false
  /** Config e liga/desliga lidos do storage: antes disso nada é enviado. */
  let pronto = false

  // ---------- fila ----------

  /** Id do jogo: número quando é número (ou texto só de dígitos), senão texto. Comparações e Sets usam esta forma. */
  function idDe(v) {
    if (v == null || v === '') return null
    if (typeof v === 'number') return v
    return /^\d+$/.test(String(v)) ? Number(v) : String(v)
  }
  const cmpId = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b)))
  const nivelDe = (pk) => Number(pk && pk.level) || 0
  const seguraXp = (pk) => !!pk && Number(pk.heldItemId) === XP_SHARE_ID

  /** Coleção ★ = os pokémons travados (lista de ids ou objeto { id: true }). */
  function travadosDe(eu) {
    const l = eu && eu.automation && eu.automation.pokemonTravado
    const ids = Array.isArray(l) ? l : l && typeof l === 'object' ? Object.keys(l).filter((k) => l[k]) : []
    return new Set(ids.map(idDe))
  }
  function localDe(pk, travados) {
    if (pk.slot != null) return 'equipe'
    return travados.has(idDe(pk.id)) ? 'colecao' : 'depot'
  }
  function ivTotal(pk) {
    const v = pk.ivs != null ? pk.ivs : pk.iv
    if (v && typeof v === 'object') return Object.values(v).reduce((s, x) => s + (Number(x) || 0), 0)
    return Number(v) || 0
  }
  function valorOrdem(pk, ordem, nota) {
    switch (ordem) {
      case 'nota': { const n = nota(pk); return n == null ? -1 : n }
      case 'qualidade': return Number(pk.quality ?? pk.qualidade) || 0
      case 'potencia': return Number(pk.potencia) || 0
      case 'iv': return ivTotal(pk)
      case 'recentes': { const id = idDe(pk.id); return typeof id === 'number' ? id : 0 }
      default: return nivelDe(pk)
    }
  }

  /** Os pokémons que podem receber vaga (Equipe/Coleção ★ conforme o local, menos o de batalha), na ordem da fila. */
  function candidatos(eu, c, nota) {
    const travados = travadosDe(eu)
    const ativoId = idDe(eu.activeId)
    const out = []
    for (const pk of eu.pokemons || []) {
      if (!pk || idDe(pk.id) == null || idDe(pk.id) === ativoId) continue
      const l = localDe(pk, travados)
      if (l === 'depot' || (c.local !== 'ambos' && l !== c.local)) continue
      if (c.shiny === 'so' && !pk.shiny) continue
      if (c.shiny === 'sem' && pk.shiny) continue
      if (c.notaMin > 0) { const n = nota(pk); if (n == null || n < c.notaMin) continue }
      out.push(pk)
    }
    const sinal = c.direcao === 'desc' ? -1 : 1
    const valor = new Map(out.map((pk) => [pk, valorOrdem(pk, c.ordem, nota)]))
    return out.sort((a, b) => (valor.get(a) - valor.get(b)) * sinal || cmpId(idDe(a.id), idDe(b.id)))
  }

  /** Postos das casas em uso (não anunciadas nem guardadas), da casa de maior % para a menor; empate pelo id e slot. */
  function postosDe(eu) {
    const lista = eu && eu.casa && Array.isArray(eu.casa.lista) ? eu.casa.lista : []
    const out = []
    for (const c of lista) {
      if (!c || c.anunciada || c.emUso === false) continue
      const info = CASAS[c.raridade]
      if (!info) continue
      const ocupantes = Array.isArray(c.postos) ? c.postos : []
      for (let slot = 0; slot < info.postos; slot++) {
        out.push({ casaId: c.id, raridade: c.raridade, nome: info.nome, slot, pct: info.pct, atual: idDe(ocupantes[slot]) })
      }
    }
    return out.sort((a, b) => b.pct - a.pct || cmpId(idDe(a.casaId), idDe(b.casaId)) || a.slot - b.slot)
  }

  /**
   * A atribuição desejada. Quem fica com vaga (spec, "A fila", a–d): (a) quem ocupa e está abaixo de X; (b) os abaixo de X
   * na ordem; (c) quem ocupa e está em X ou acima; (d) o topo da ordem. Onde: quem já está num posto fica nele; os postos
   * livres recebem os escolhidos na prioridade (abaixo de X primeiro), inclusive quem hoje segura Exp. Share; o resto
   * segura Exp. Share (quem já segura continua).
   */
  function planejar(eu, c, nota) {
    const cand = candidatos(eu, c, nota)
    const ids = cand.map((pk) => idDe(pk.id))
    const porId = new Map(cand.map((pk) => [idDe(pk.id), pk]))
    const abaixo = (id) => porId.has(id) && nivelDe(porId.get(id)) < c.nivelAlvo
    const postos = postosDe(eu)
    const atuaisXp = (eu.pokemons || []).filter(seguraXp).map((pk) => idDe(pk.id))
    const naBolsa = Math.max(0, Math.floor(Number(eu.items && eu.items[XP_SHARE_ID]) || 0))
    const totalXp = naBolsa + atuaisXp.length
    const vagasPosto = postos.map((p) => ({ atual: p.atual, desejado: null }))
    const vagasXp = Array.from({ length: totalXp }, (_, i) => ({ atual: atuaisXp[i] ?? null, desejado: null }))
    const vagas = [...vagasPosto, ...vagasXp]

    const escolhidos = new Set()
    const usar = (id) => { if (id != null && escolhidos.size < vagas.length) escolhidos.add(id) }
    for (const v of vagas) if (abaixo(v.atual)) usar(v.atual) // a
    for (const id of ids) if (abaixo(id)) usar(id) // b
    for (const v of vagas) if (porId.has(v.atual)) usar(v.atual) // c
    for (const id of ids) usar(id) // d

    const prioridade = [...ids.filter((id) => escolhidos.has(id) && abaixo(id)), ...ids.filter((id) => escolhidos.has(id) && !abaixo(id))]
    const semLugar = new Set(escolhidos)
    const preencher = (lista) => {
      for (const v of lista) if (semLugar.has(v.atual)) { v.desejado = v.atual; semLugar.delete(v.atual) }
      for (const v of lista) {
        if (v.desejado != null) continue
        const id = prioridade.find((x) => semLugar.has(x))
        if (id == null) break
        v.desejado = id
        semLugar.delete(id)
      }
    }
    // Postos primeiro: quem segura Exp. Share ainda está em `semLugar` e disputa um posto livre (dá mais XP).
    preencher(vagasPosto)
    preencher(vagasXp)

    return {
      postos: postos.map((p, i) => ({ ...p, desejado: vagasPosto[i].desejado })),
      xpShare: { atuais: atuaisXp, desejados: vagasXp.map((v) => v.desejado).filter((id) => id != null), total: totalXp, naBolsa },
      abaixo: ids.filter(abaixo).length,
      candidatos: cand.length
    }
  }

  // ---------- passos ----------

  /** Catálogo de espécies do game.js (nome e bases para a nota); carregado no ciclo. */
  let especies = null

  function nomeDe(eu, id) {
    const pk = (eu.pokemons || []).find((p) => p && idDe(p.id) === id)
    if (!pk) return '#' + id
    const esp = especies && typeof especies.get === 'function' ? especies.get(pk.speciesId) : null
    return pk.apelido || pk.nome || (esp && esp.name) || '#' + id
  }
  const nomePosto = (p) => 'Casa #' + p.casaId + ' (' + p.nome + ', ' + p.pct + '%)'

  function atualDoPosto(eu, casaId, slot) {
    const lista = eu && eu.casa && Array.isArray(eu.casa.lista) ? eu.casa.lista : []
    const c = lista.find((x) => x && idDe(x.id) === idDe(casaId))
    return c && Array.isArray(c.postos) ? idDe(c.postos[slot]) : null
  }
  const segura = (eu, id) => (eu.pokemons || []).some((pk) => pk && idDe(pk.id) === id && seguraXp(pk))

  /**
   * Os comandos para chegar no plano, na ordem: postos (do maior % para o menor), Exp. Share a remover, a equipar.
   * Postos: desejado vazio → esvazia; desejado noutro posto → esvazia aquele antes; desejado segura Exp. Share → remove
   * o item antes; senão põe o desejado (o ocupante anterior sai junto).
   */
  function passos(eu, plano) {
    const out = []
    const seguram = new Set(plano.xpShare.atuais)
    const devem = new Set(plano.xpShare.desejados)
    const esvaziar = (p) => ({
      chave: 'esvaziar:' + p.casaId + ':' + p.slot, xp: false,
      msg: { t: 'xpshare.escolher', casaId: p.casaId, slot: p.slot, pokemonId: null },
      confere: (e) => atualDoPosto(e, p.casaId, p.slot) == null,
      texto: nomeDe(eu, p.atual) + ' saiu do posto da ' + nomePosto(p)
    })
    const remover = (id) => ({
      chave: 'xp-remover:' + id, xp: true,
      msg: { t: 'xpshareheld.remover', pokemonId: id },
      confere: (e) => !segura(e, id),
      texto: 'Exp. Share tirado de ' + nomeDe(eu, id)
    })
    for (const p of plano.postos) {
      if (p.atual === p.desejado) continue
      if (p.desejado == null) { out.push(esvaziar(p)); continue }
      const outro = plano.postos.find((o) => o !== p && o.atual === p.desejado)
      if (outro) { out.push(esvaziar(outro)); continue }
      if (seguram.has(p.desejado)) { out.push(remover(p.desejado)); continue }
      const id = p.desejado
      out.push({
        chave: 'posto:' + p.casaId + ':' + p.slot + ':' + id, xp: false,
        msg: { t: 'xpshare.escolher', casaId: p.casaId, slot: p.slot, pokemonId: id },
        confere: (e) => atualDoPosto(e, p.casaId, p.slot) === id,
        texto: nomeDe(eu, id) + ' entrou no posto da ' + nomePosto(p)
      })
    }
    for (const id of plano.xpShare.atuais) if (!devem.has(id)) out.push(remover(id))
    // Quem vai para um posto e ainda segura o item só recebe o Exp. Share de volta depois; equipar exige item na mochila.
    let livres = plano.xpShare.naBolsa
    // o jogo recusa equipar em quem está num posto; volta no ciclo seguinte, depois que o posto for trocado
    const emPosto = new Set(plano.postos.map((p) => p.atual).filter((id) => id != null))
    for (const id of plano.xpShare.desejados) {
      if (seguram.has(id) || emPosto.has(id) || livres <= 0) continue
      livres--
      out.push({
        chave: 'xp-equipar:' + id, xp: true,
        msg: { t: 'xpshareheld.equipar', pokemonId: id },
        confere: (e) => segura(e, id),
        texto: 'Exp. Share em ' + nomeDe(eu, id)
      })
    }
    const vistos = new Set()
    return out.filter((p) => !vistos.has(p.chave) && vistos.add(p.chave))
  }

  /** O primeiro passo que pode sair agora: fora da espera de falha e, no Exp. Share, 61 s depois do último. */
  function proximoPasso(lista, rel) {
    const xpLivre = rel.agora - rel.ultimoXp >= ESPERA_XP_SHARE_MS
    for (const p of lista) {
      if (rel.bloqueado(p.chave)) continue
      if (p.xp && !xpLivre) continue
      return p
    }
    return null
  }

  // ---------- ciclo ----------

  function ciclo() {}

  // ---------- storage ----------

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
      if (ch[CHAVE_ATIVO]) ativo = !!ch[CHAVE_ATIVO].newValue
      ciclo()
    })
  } catch { /* sem chrome.storage */ }

  // ---------- exportação ----------

  PIH.treinador = {
    ciclo,
    _interno: {
      normalizar,
      cfg: () => cfg,
      ativo: () => ativo,
      pronto: () => pronto,
      idDe, candidatos, postosDe, planejar, passos, proximoPasso, atualDoPosto, nomeDe,
    }
  }
})()
