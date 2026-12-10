// Treinador de XP do PokeIdle — código do Hub (não vem da PokeIdle Hub v1.0.4; ver PATCHES.md, "Arquivos do Hub").
// Usa os postos das casas e o item Exp. Share para subir os pokémons da conta até o nível alvo, na ordem escolhida no
// Hub (`hub_treinador`, src/shared/treinador.ts). Até 3 metas de nível: quando todos os filtrados chegam numa, a fila
// passa para a próxima; depois da última, as vagas ficam com o topo da ordem. Com a rotação da equipe ligada, troca também as últimas vagas da equipe no Centro Pokémon e volta para a
// hunt (`hub_treinador_viagem`). Liga e desliga ao vivo por `hub_treinador_ativo`. Publica `hub_treinador_estado`
// para o editor.
// Roda no mundo da página no document_start, depois do hook.js (estado da conta) e do game.js (catálogo de espécies).
// Conta oculta não tem quadros: tudo por setTimeout e pelo `estado` do WebSocket.
(function () {
  const G = globalThis
  const PIH = G.__pokeidleHunt
  if (!PIH || typeof PIH.on !== 'function' || typeof PIH.enviar !== 'function' || PIH.treinador) return

  const CHAVE_CFG = 'hub_treinador'
  const CHAVE_ATIVO = 'hub_treinador_ativo'
  const CHAVE_ESTADO = 'hub_treinador_estado'
  /** A ida ao Centro em andamento e a última ida: { viagem, ultimaIdaEm } (vai para o disco; muda poucas vezes). */
  const CHAVE_VIAGEM = 'hub_treinador_viagem'
  const FASES_VIAGEM = ['ir', 'trocar', 'voltar']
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
  /** Equipe de até 5 (app.js do jogo: MAX_EQUIPE); vagas `pk.slot` 0..4. */
  const MAX_EQUIPE = 5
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
  /** Ida ao Centro: trocas por no máximo 2 min; a hunt tem 10 min para liberar a saída; 3 recusas encerram um passo. */
  const PRAZO_TROCAR_MS = 120000
  const PRAZO_IR_MS = 600000
  const MAX_FALHAS = 3
  /** Margem sobre a trava de saída da hunt, contra atraso de rede (a mesma do Auto Hunt). */
  const FOLGA_TRAVA_MS = 500
  /** Pokémon de uma troca que o jogo recusou: fora da rotação por 6 h (senão a conta iria ao Centro a cada intervalo). */
  const RECUSA_MS = 6 * 3600000
  /** Ida abandonada com o `centro.ir` já enviado: se a conta aparecer no Centro neste prazo, o Hub a leva de volta. */
  const ABANDONO_MS = 60000
  const agora = () => Date.now()

  // ---------- config ----------

  /** Teto das metas (NIVEL_MAX_TREINADOR): o do jogo vale. */
  const NIVEL_MAX = 1000
  const metaExtra = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 1 ? Math.min(NIVEL_MAX, n) : 0 }
  /** O mesmo que normalizarTreinador (src/shared/treinador.ts). */
  function normalizar(v) {
    const o = v && typeof v === 'object' ? v : {}
    const n = Math.round(Number(o.nivelAlvo))
    const nota = Number(o.notaMin)
    const vagas = Math.round(Number(o.equipeVagas))
    const intervalo = Math.round(Number(o.equipeIntervaloMin))
    return {
      nivelAlvo: Number.isFinite(n) && n >= 1 ? Math.min(NIVEL_MAX, n) : 100,
      nivelAlvo2: metaExtra(o.nivelAlvo2),
      nivelAlvo3: metaExtra(o.nivelAlvo3),
      ordem: ORDENS.includes(o.ordem) ? o.ordem : 'nivel',
      direcao: o.direcao === 'desc' ? 'desc' : 'asc',
      notaMin: Number.isFinite(nota) && nota > 0 ? Math.min(10, Math.round(nota * 10) / 10) : 0,
      shiny: o.shiny === 'so' || o.shiny === 'sem' ? o.shiny : 'todos',
      local: o.local === 'equipe' || o.local === 'colecao' ? o.local : 'ambos',
      postosXp: o.postosXp !== false,
      equipe: o.equipe === true,
      equipeVagas: Number.isFinite(vagas) && vagas > 0 ? Math.min(4, vagas) : 2,
      equipeOrigem: o.equipeOrigem === 'depot' || o.equipeOrigem === 'colecao' ? o.equipeOrigem : 'ambos',
      equipeIntervaloMin: Number.isFinite(intervalo) && intervalo > 0 ? Math.min(240, Math.max(5, intervalo)) : 15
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

  /** Passa nos filtros comuns às duas opções (shiny e nota mínima)? */
  function passaFiltros(pk, c, nota) {
    if (c.shiny === 'so' && !pk.shiny) return false
    if (c.shiny === 'sem' && pk.shiny) return false
    if (c.notaMin > 0) { const n = nota(pk); if (n == null || n < c.notaMin) return false }
    return true
  }
  /** Na ordem da fila: critério e direção da config; empate pelo id. */
  function ordenar(lista, c, nota) {
    const sinal = c.direcao === 'desc' ? -1 : 1
    const valor = new Map(lista.map((pk) => [pk, valorOrdem(pk, c.ordem, nota)]))
    return lista.sort((a, b) => (valor.get(a) - valor.get(b)) * sinal || cmpId(idDe(a.id), idDe(b.id)))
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
      if (passaFiltros(pk, c, nota)) out.push(pk)
    }
    return ordenar(out, c, nota)
  }

  /** id do pokémon → até quando fica fora da rotação (o jogo recusou tirá-lo da vaga ou pô-lo nela). */
  const recusados = new Map()
  /** Está em `recusados` agora? Os vencidos saem do Map. */
  function recusado(id, t) {
    const ate = recusados.get(id)
    if (ate == null) return false
    if (t < ate) return true
    recusados.delete(id)
    return false
  }

  /**
   * As últimas N vagas da equipe (slot 5-N..4), com o ocupante; ficam congeladas a de quem luta e a de quem o jogo não
   * deixou tirar (`recusados`).
   */
  function vagasEquipe(eu, c) {
    const ativoId = idDe(eu.activeId)
    const t = agora()
    const out = []
    for (let slot = MAX_EQUIPE - c.equipeVagas; slot < MAX_EQUIPE; slot++) {
      const pk = (eu.pokemons || []).find((p) => p && p.slot != null && Number(p.slot) === slot)
      const atual = pk ? idDe(pk.id) : null
      out.push({ slot, atual, congelada: atual != null && (atual === ativoId || recusado(atual, t)) })
    }
    return out
  }

  /**
   * Quem pode ocupar uma vaga de treino: os da origem escolhida fora da equipe e os membros em treino (que contam pela
   * origem para onde voltariam: travado = Coleção ★, senão Depot), menos o de batalha, os `excluir` e os `recusados`,
   * com shiny e nota.
   */
  function candidatosEquipe(eu, c, nota, emTreino, excluir) {
    const travados = travadosDe(eu)
    const ativoId = idDe(eu.activeId)
    const t = agora()
    const out = []
    for (const pk of eu.pokemons || []) {
      const id = pk ? idDe(pk.id) : null
      if (id == null || id === ativoId || excluir.has(id) || recusado(id, t)) continue
      if (pk.slot != null && !emTreino.has(id)) continue
      const origem = travados.has(id) ? 'colecao' : 'depot'
      if (c.equipeOrigem !== 'ambos' && origem !== c.equipeOrigem) continue
      if (passaFiltros(pk, c, nota)) out.push(pk)
    }
    return ordenar(out, c, nota)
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
   * Regras a–d (spec "A fila"): (a) quem ocupa e está abaixo de X; (b) os abaixo de X na ordem; (c) quem ocupa e está em
   * X ou acima; (d) o topo da ordem. Devolve quem ficou com vaga (`semLugar`, ainda sem vaga definida) e a prioridade
   * (abaixo de X primeiro, na ordem da fila).
   */
  function escolher(vagas, ids, porId, abaixo) {
    const escolhidos = new Set()
    const usar = (id) => { if (id != null && escolhidos.size < vagas.length) escolhidos.add(id) }
    for (const v of vagas) if (abaixo(v.atual)) usar(v.atual) // a
    for (const id of ids) if (abaixo(id)) usar(id) // b
    for (const v of vagas) if (porId.has(v.atual)) usar(v.atual) // c
    for (const id of ids) usar(id) // d
    const prioridade = [...ids.filter((id) => escolhidos.has(id) && abaixo(id)), ...ids.filter((id) => escolhidos.has(id) && !abaixo(id))]
    return { semLugar: new Set(escolhidos), prioridade }
  }
  /** Quem já ocupa uma vaga e foi escolhido fica nela; as vagas livres recebem os outros, na prioridade. */
  function preencher(lista, semLugar, prioridade) {
    for (const v of lista) if (semLugar.has(v.atual)) { v.desejado = v.atual; semLugar.delete(v.atual) }
    for (const v of lista) {
      if (v.desejado != null) continue
      const id = prioridade.find((x) => semLugar.has(x))
      if (id == null) break
      v.desejado = id
      semLugar.delete(id)
    }
  }
  /** Vaga que sobrou sem candidato fica com quem já está nela: esvaziar não daria XP a ninguém e gastaria um comando. */
  function manterSobra(vagas) { for (const v of vagas) if (v.desejado == null && v.atual != null) v.desejado = v.atual }

  /**
   * A rotação: quem fica em cada vaga de treino (regras a–d) e quem treina nelas na ordem da fila (`treino`, para o Exp.
   * Share). Fora: quem está num posto agora ou vai para um (lá só recebe a fatia da casa).
   */
  function planejarEquipe(eu, c, nota, vagasEq, emTreino, vagasPosto) {
    const noPosto = new Set(vagasPosto.flatMap((v) => [v.atual, v.desejado]).filter((id) => id != null))
    const cand = candidatosEquipe(eu, c, nota, emTreino, noPosto)
    const ids = cand.map((pk) => idDe(pk.id))
    const porId = new Map(cand.map((pk) => [idDe(pk.id), pk]))
    const abaixo = (id) => porId.has(id) && nivelDe(porId.get(id)) < c.nivelAlvo
    const livres = vagasEq.filter((v) => !v.congelada).map((v) => ({ atual: v.atual, desejado: null }))
    const { semLugar, prioridade } = escolher(livres, ids, porId, abaixo)
    preencher(livres, semLugar, prioridade)
    manterSobra(livres)
    let i = 0
    const vagas = vagasEq.map((v) => ({ slot: v.slot, atual: v.atual, desejado: v.congelada ? v.atual : livres[i++].desejado, congelada: v.congelada }))
    const desejados = new Set(vagas.filter((v) => !v.congelada).map((v) => v.desejado))
    return {
      vagas,
      trocas: vagas.filter((v) => v.desejado !== v.atual).length,
      abaixo: vagas.filter((v) => abaixo(v.desejado)).length,
      treino: ids.filter((id) => desejados.has(id))
    }
  }

  /**
   * A atribuição desejada. Postos e Exp. Share (com `postosXp`): quem fica com vaga pelas regras a–d; quem já está num
   * posto fica nele; os postos livres recebem os escolhidos na prioridade, inclusive quem hoje segura Exp. Share; o resto
   * segura Exp. Share. Rotação (com `equipe`): as vagas de treino têm a fila delas; quem treina nelas não disputa posto e
   * recebe o Exp. Share primeiro (na equipe o item vale 10%).
   */
  function planejar(eu, c, nota) {
    const vagasEq = c.equipe ? vagasEquipe(eu, c) : []
    const emTreino = new Set(vagasEq.map((v) => v.atual).filter((id) => id != null))
    const cand = candidatos(eu, c, nota).filter((pk) => !emTreino.has(idDe(pk.id)))
    const ids = cand.map((pk) => idDe(pk.id))
    const porId = new Map(cand.map((pk) => [idDe(pk.id), pk]))
    const abaixo = (id) => porId.has(id) && nivelDe(porId.get(id)) < c.nivelAlvo
    const postos = postosDe(eu)
    const atuaisXp = (eu.pokemons || []).filter(seguraXp).map((pk) => idDe(pk.id))
    const naBolsa = Math.max(0, Math.floor(Number(eu.items && eu.items[XP_SHARE_ID]) || 0))
    const totalXp = naBolsa + atuaisXp.length
    const vagasPosto = postos.map((p) => ({ atual: p.atual, desejado: null }))
    const vagasXp = Array.from({ length: totalXp }, (_, i) => ({ atual: atuaisXp[i] ?? null, desejado: null }))

    if (c.postosXp) {
      const vagas = [...vagasPosto, ...vagasXp]
      const { semLugar, prioridade } = escolher(vagas, ids, porId, abaixo)
      // Postos primeiro: quem segura Exp. Share ainda está em `semLugar` e disputa um posto livre (dá mais XP).
      preencher(vagasPosto, semLugar, prioridade)
      preencher(vagasXp, semLugar, prioridade)
      manterSobra(vagas)
    } else {
      for (const v of [...vagasPosto, ...vagasXp]) v.desejado = v.atual
    }
    let desejadosXp = vagasXp.map((v) => v.desejado).filter((id) => id != null)

    const eq = c.equipe ? planejarEquipe(eu, c, nota, vagasEq, emTreino, vagasPosto) : { vagas: [], trocas: 0, abaixo: 0, treino: [] }
    if (c.postosXp && eq.treino.length && totalXp > 0) {
      // Exp. Share: primeiro quem treina na equipe; depois os de hoje, abaixo de X antes, na ordem da fila.
      const rank = new Map(ids.map((id, k) => [id, k]))
      const pos = (id) => (rank.has(id) ? rank.get(id) : Infinity)
      const resto = desejadosXp.filter((id) => !eq.treino.includes(id))
        .sort((a, b) => Number(abaixo(b)) - Number(abaixo(a)) || pos(a) - pos(b))
      desejadosXp = [...eq.treino, ...resto].slice(0, totalXp)
    }

    return {
      postos: postos.map((p, i) => ({ ...p, desejado: vagasPosto[i].desejado })),
      xpShare: { atuais: atuaisXp, desejados: desejadosXp, total: totalXp, naBolsa },
      abaixo: ids.filter(abaixo).length,
      candidatos: cand.length,
      equipe: { vagas: eq.vagas, trocas: eq.trocas, abaixo: eq.abaixo }
    }
  }

  /** O mesmo que metasTreinador (src/shared/treinador.ts): a 1 sempre; a 2 e a 3 só ligadas e acima da anterior. */
  function metasDe(c) {
    const out = [c.nivelAlvo]
    for (const m of [c.nivelAlvo2, c.nivelAlvo3]) if (m > out[out.length - 1]) out.push(m)
    return out
  }
  /** Quantos ainda estão abaixo da meta nas opções ligadas (postos/Exp. Share e vagas de treino da equipe). */
  const pendentes = (plano, c) => (c.postosXp ? plano.abaixo : 0) + (c.equipe ? plano.equipe.abaixo : 0)

  /**
   * O plano com as metas: a primeira meta com alguém abaixo dela nas opções ligadas; com todos na última, ela mesma
   * (as vagas seguem o topo da ordem). Quem chega numa meta deixa de disputar com quem ainda está abaixo dela, e uma
   * captura nova abaixo da meta 1 faz a fila voltar para a meta 1.
   */
  function planejarMetas(eu, c, nota) {
    const metas = metasDe(c)
    let plano = null
    for (const meta of metas) {
      plano = planejar(eu, { ...c, nivelAlvo: meta }, nota)
      plano.meta = meta
      if (pendentes(plano, c) > 0) break
    }
    return plano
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
    // quem ainda vai entrar numa vaga de treino só recebe o Exp. Share depois da ida ao Centro
    const entrando = new Set(((plano.equipe && plano.equipe.vagas) || [])
      .filter((v) => v.desejado != null && v.desejado !== v.atual).map((v) => v.desejado))
    for (const id of plano.xpShare.desejados) {
      if (seguram.has(id) || emPosto.has(id) || entrando.has(id) || livres <= 0) continue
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

  /** Numa hunt comum, de onde dá para ir ao Centro e voltar para ela depois? */
  function naHuntComum(e) {
    return !!(e && e.huntSlug) && !e.noCentro && !(e.safari && e.safari.dentro) && !(e.casa && e.casa.dentro) &&
      !(e.boss && e.boss.arena) && !e.torre && !e.mistico
  }
  const slotDe = (e, id) => {
    const pk = (e.pokemons || []).find((p) => p && idDe(p.id) === id)
    return pk && pk.slot != null ? Number(pk.slot) : null
  }
  /**
   * A próxima troca da equipe (só no Centro): da última vaga de treino para a primeira, tira o ocupante
   * (`team.move` com `slot: null`; quem é da Coleção ★ continua nela, o resto vai para o Depot) e depois põe o desejado.
   */
  function passoEquipe(eu, plano) {
    const vagas = [...plano.equipe.vagas].sort((a, b) => b.slot - a.slot)
    for (const v of vagas) {
      if (v.congelada || v.desejado === v.atual) continue
      if (v.atual != null) {
        const id = v.atual
        const destino = travadosDe(eu).has(id) ? 'Coleção ★' : 'Depot'
        return {
          chave: 'equipe-tirar:' + id, xp: false,
          msg: { t: 'team.move', pokemonId: id, slot: null },
          confere: (e) => slotDe(e, id) !== v.slot,
          texto: nomeDe(eu, id) + ' saiu da equipe (' + destino + ')'
        }
      }
      if (v.desejado == null) continue
      const id = v.desejado
      return {
        chave: 'equipe-por:' + v.slot + ':' + id, xp: false,
        msg: { t: 'team.move', pokemonId: id, slot: v.slot },
        confere: (e) => slotDe(e, id) === v.slot,
        texto: nomeDe(eu, id) + ' entrou na equipe (vaga ' + (v.slot + 1) + ')'
      }
    }
    return null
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

  /** Última conta recebida pelo `estado` (o hook.js já remonta o delta). */
  let eu = null
  let ultimaMsg = ''
  let ultimoCiclo = 0
  let ultimoEnvio = 0
  let ultimoXp = 0
  /** Envios da última hora (freio de 60 por hora). */
  let envios = []
  /** O passo enviado esperando o estado refletir: { passo, ate }. */
  let pendente = null
  /** chave do passo → { n, ate }: espera crescente depois de cada falha. */
  const falhas = new Map()
  /** A ida ao Centro em andamento (null = nenhuma) e quando terminou a última. */
  let viagem = null
  let ultimaIdaEm = 0
  let voltaAvisada = false
  /** Uma tentativa de troca por visita ao Centro à mão: some quando a conta sai do Centro. */
  let centroTratado = false
  /** O último plano (para publicar o estado durante a volta, que não refaz a fila). */
  let ultimoPlano = null
  /** O `centro.ir` desta ida já foi enviado (para saber se uma ida abandonada ainda pode chegar ao Centro). */
  let irEnviado = false
  /** Ida nossa abandonada com o `centro.ir` enviado: { huntSlug, ate }. */
  let abandono = null

  // A trava de saída da hunt e o campo: copiados do Auto Hunt (auto-capture/src/auto.js, código da extensão vendorizada).
  // As travas vêm no relógio do servidor. Cada estado que chega com um `servidorAgora` novo acerta a diferença para o
  // relógio daqui.
  let desvio = 0
  let ultimoServidorAgora = null
  const agoraServidor = () => agora() + desvio
  /** Alarme para quando a trava de 3 s vence (nessa hora não chega estado nenhum). */
  let alarmeArmado = false
  // O campo da hunt: quais selvagens estão vivos, pelos pacotes `campo.init` e `campo` (as chaves curtas são as do jogo,
  // como em geo.js: `s` slot, `x` morto, `fora` slots que saíram). `viuSelvagem`: só depois de ver selvagem nesta hunt o
  // campo vazio quer dizer "entre ondas"; no Modo Economia do jogo o servidor não manda selvagem nenhum, e o campo vazio
  // não diz nada.
  const vivos = new Map() // slot → vivo?
  let viuSelvagem = false
  const naoSelvagem = (m) => m.bn || m.ti !== undefined || m.cura || m.tm || m.depot || m.tr
  function aplicarCampo(m) {
    for (const x of (m && m.mobs) || []) {
      if (naoSelvagem(x)) continue
      viuSelvagem = true
      if (x.x) vivos.set(x.s, false)
      else if (x.x === false || !vivos.has(x.s)) vivos.set(x.s, true)
    }
    for (const slot of (m && m.fora) || []) vivos.delete(slot)
  }
  const campoSemVivo = () => viuSelvagem && ![...vivos.values()].some(Boolean)
  /**
   * A saída da hunt está liberada agora? A mesma regra do jogo (`huntSaidaLivreAgora` no cliente dele, `saidaLivre` no
   * auto.js): livre na hora entre ondas (nenhum selvagem vivo) e logo depois do respawn, antes do primeiro golpe da onda
   * nova; fora disso, só 3 s depois do último dano trocado. Sem `centroLivreEm` no estado, é livre (manda e confere).
   */
  function saidaLivre() {
    if (campoSemVivo()) return true
    if ((Number(eu.combateOndaSeq) || 0) < (Number(eu.ondaSeq) || 0)) return true
    return agoraServidor() >= (Number(eu.centroLivreEm) || 0) + FOLGA_TRAVA_MS
  }
  /** Ninguém avisa quando os 3 s vencem: faltando menos de 10 s, um alarme roda o ciclo nessa hora. */
  function armarAlarmeTrava() {
    const falta = (Number(eu.centroLivreEm) || 0) + FOLGA_TRAVA_MS - agoraServidor()
    if (falta <= 0 || falta >= 10000 || alarmeArmado) return
    alarmeArmado = true
    setTimeout(() => {
      alarmeArmado = false
      try { ciclo() } catch (e) { console.warn('[Bogo-Idle-Hub] Treinador:', e) }
    }, falta + 50)
  }

  function gravarViagem() {
    try { chrome.storage.local.set({ [CHAVE_VIAGEM]: { viagem, ultimaIdaEm } }) } catch { /* storage indisponível */ }
  }
  function lerViagem(v) {
    const o = v && typeof v === 'object' ? v : {}
    ultimaIdaEm = Number(o.ultimaIdaEm) || 0
    const w = o.viagem
    viagem = w && typeof w === 'object' && FASES_VIAGEM.includes(w.fase)
      ? { fase: w.fase, huntSlug: typeof w.huntSlug === 'string' ? w.huntSlug : null, desde: Number(w.desde) || 0, faseDesde: Number(w.faseDesde) || 0, nossa: !!w.nossa }
      : null
  }
  function iniciarViagem(t, fase, huntSlug, nossa) {
    viagem = { fase, huntSlug, desde: t, faseDesde: t, nossa }
    irEnviado = false
    gravarViagem()
  }
  function mudarFase(fase, t) {
    viagem = { ...viagem, fase, faseDesde: t }
    gravarViagem()
  }
  function fimViagem(t) {
    if (viagem && !viagem.nossa) centroTratado = true
    // Ida nossa encerrada antes de chegar ao Centro com o `centro.ir` já enviado: o servidor ainda pode aplicá-lo.
    abandono = viagem && viagem.nossa && viagem.fase === 'ir' && irEnviado && viagem.huntSlug
      ? { huntSlug: viagem.huntSlug, ate: t + ABANDONO_MS }
      : null
    irEnviado = false
    viagem = null
    ultimaIdaEm = t
    voltaAvisada = false
    // A próxima ida começa sem as esperas de falha desta.
    for (const k of [...falhas.keys()]) if (/^(equipe-|centro:|hunt:)/.test(k)) falhas.delete(k)
    gravarViagem()
  }

  /**
   * O jogo não aceitou a troca deste passo da equipe: o pokémon fica fora da rotação por `RECUSA_MS` (ocupante = vaga
   * congelada; candidato = deixa de ser candidato). Devolve true se ele já estava em `recusados` (o alerta não se repete).
   */
  function recusar(p, t) {
    const id = p && p.msg ? idDe(p.msg.pokemonId) : null
    if (id == null) return false
    const ja = recusado(id, t)
    recusados.set(id, t + RECUSA_MS)
    return ja
  }

  function relatar(tipo, texto) {
    ultimaMsg = texto
    console.info('[Bogo-Idle-Hub] Treinador:', texto)
    try { if (G.idleHub) G.idleHub.report({ tipo, texto: 'Treinador: ' + texto }) } catch { /* sem Hub */ }
  }

  // Nota (shared/nota-pokemon.mjs do jogo) e espécies (game.js): só carregadas quando a config precisa da nota.
  let notaFn = null
  let carregandoNota = false
  let falhasNota = 0
  function usarNota(fn, mapa) { notaFn = typeof fn === 'function' ? fn : null; if (mapa) especies = mapa }
  async function carregarNota() {
    if (carregandoNota || notaFn) return
    carregandoNota = true
    try {
      const jogo = typeof PIH.carregarJogo === 'function' ? await PIH.carregarJogo() : null
      if (jogo && jogo.especies) especies = jogo.especies
      const mod = await import(location.origin + '/shared/nota-pokemon.mjs')
      if (mod && typeof mod.notaDePokemon === 'function') notaFn = mod.notaDePokemon
    } catch (e) {
      console.warn('[Bogo-Idle-Hub] Treinador: nota do jogo indisponível', e)
    } finally {
      if (notaFn) falhasNota = 0
      else if (++falhasNota === 3) relatar('alerta', 'não consegui carregar a nota do jogo; com filtro ou ordem por nota o Treinador fica parado')
      // Falhou: tenta de novo em 1 min (o próximo ciclo depois disso chama de novo).
      setTimeout(() => { carregandoNota = false }, notaFn ? 0 : 60000)
    }
  }
  let especiesPedidas = false
  async function carregarEspecies() {
    if (especiesPedidas || typeof PIH.carregarJogo !== 'function') return
    especiesPedidas = true
    try { const jogo = await PIH.carregarJogo(); if (jogo && jogo.especies) especies = jogo.especies } catch { /* sem catálogo: nomes pelo #id */ }
  }
  /** Nota de cada pokémon, uma vez por ciclo; null = desconhecida. */
  function criarNota() {
    const cache = new Map()
    return (pk) => {
      const id = idDe(pk.id)
      if (cache.has(id)) return cache.get(id)
      let n = null
      try {
        const esp = especies && typeof especies.get === 'function' ? especies.get(pk.speciesId) : null
        const r = notaFn ? notaFn(pk, esp) : null
        const v = typeof r === 'number' ? r : r == null ? NaN : Number(r.nota)
        n = Number.isFinite(v) ? v : null
      } catch { n = null }
      cache.set(id, n)
      return n
    }
  }

  const bloqueado = (chave, t) => { const f = falhas.get(chave); return !!f && t < f.ate }
  function falhar(chave, t) {
    const f = falhas.get(chave) || { n: 0, ate: 0 }
    f.n++
    f.ate = t + Math.min(ESPERA_MAX_MS, ESPERA_MIN_MS * 2 ** (f.n - 1))
    falhas.set(chave, f)
  }

  /** Confere o passo enviado: 'esperando' (sem resposta, dentro do prazo) ou null (confirmado ou vencido: segue). */
  function conferirPendente(t) {
    if (!pendente) return null
    if (pendente.passo.confere(eu)) {
      falhas.delete(pendente.passo.chave)
      relatar('info', pendente.passo.texto)
      pendente = null
      return null
    }
    if (t < pendente.ate) return 'esperando'
    falhar(pendente.passo.chave, t)
    pendente = null
    return null
  }

  /**
   * Manda o passo se os freios deixam; devolve o que o estado deve mostrar ({ proximo, em }). `semLimite`: não conta no
   * limite por hora (a volta para a hunt: a conta não pode ficar parada no Centro).
   */
  function enviarPasso(p, t, semLimite) {
    if (t - ultimoEnvio < INTERVALO_MS) return { proximo: p.texto, em: ultimoEnvio + INTERVALO_MS }
    envios = envios.filter((e) => t - e < 3600000)
    if (!semLimite && envios.length >= MAX_POR_HORA) return { proximo: 'limite de 60 comandos por hora', em: envios[0] + 3600000 }
    if (bloqueado(p.chave, t)) return { proximo: 'esperando para tentar de novo', em: falhas.get(p.chave).ate }
    if (!PIH.enviar(p.msg)) return { proximo: 'sem conexão com o jogo', em: 0 }
    ultimoEnvio = t
    if (!semLimite) envios.push(t)
    if (p.xp) ultimoXp = t
    pendente = { passo: p, ate: t + PRAZO_CONFIRMA_MS }
    return { proximo: 'esperando o jogo confirmar', em: 0 }
  }

  /**
   * A conta saiu do Centro? `noCentro: false`, ou o campo ausente com uma hunt no estado (o estado chega em delta e o
   * jogo pode omitir o campo). Sem o campo e sem hunt, não dá para saber: a ida continua (a conta poderia estar no
   * Centro sem aviso).
   */
  const foraDoCentro = (e) => e.noCentro !== true && (e.noCentro === false || !!e.huntSlug)

  /** Volta para a hunt guardada; confirmado com a conta fora do Centro (qualquer hunt). */
  function voltar(t) {
    if (foraDoCentro(eu)) { fimViagem(t); publicar(ultimoPlano, '', 0); return }
    const slug = viagem.huntSlug
    if (!slug) {
      fimViagem(t)
      relatar('alerta', 'não sei para qual hunt voltar; a conta ficou no Centro')
      publicar(ultimoPlano, '', 0)
      return
    }
    const p = {
      chave: 'hunt:volta', xp: false,
      msg: { t: 'hunt.select', slug },
      confere: foraDoCentro,
      texto: 'de volta à hunt ' + slug
    }
    const f = falhas.get(p.chave)
    if (f && f.n >= MAX_FALHAS && !voltaAvisada) {
      voltaAvisada = true
      relatar('alerta', 'não consegui voltar para a hunt ' + slug + '; a conta está no Centro')
    }
    const r = enviarPasso(p, t, true)
    publicar(ultimoPlano, r.proximo, r.em)
  }

  /**
   * Antes do resto do ciclo: a volta para a hunt sai mesmo com o módulo desligado ou o estado duvidoso. Rotação desligada,
   * trocas passando de 2 min ou a hunt sem liberar a saída por 10 min encerram a ida; um comando ainda sem resposta
   * decide onde a conta está, então é esperado antes. Devolve true quando o ciclo acaba aqui.
   */
  function vigiarViagem(t) {
    // Já no Centro: o prazo das trocas vale mesmo que o ciclo pare antes (estado duvidoso, sem casa, sem nota).
    if (viagem.fase === 'ir' && eu.noCentro) mudarFase('trocar', t)
    if (viagem.fase !== 'voltar') {
      const desligada = !ativo || !cfg.equipe
      const trocasVencidas = viagem.fase === 'trocar' && t - viagem.faseDesde > PRAZO_TROCAR_MS
      const idaVencida = viagem.fase === 'ir' && !eu.noCentro && t - viagem.desde > PRAZO_IR_MS
      if (!desligada && !trocasVencidas && !idaVencida) return false
      const pendEquipe = pendente && /^equipe-/.test(pendente.passo.chave) ? pendente.passo : null
      if (conferirPendente(t) === 'esperando') { publicar(ultimoPlano, 'esperando o jogo confirmar', 0); return true }
      if (!desligada && trocasVencidas) {
        // O pokémon da troca que não andou (a pendente, ou a próxima do último plano) sai da rotação por 6 h.
        const p = pendEquipe || (ultimoPlano ? passoEquipe(eu, ultimoPlano) : null)
        if (!recusar(p, t)) relatar('alerta', viagem.nossa ? 'não consegui trocar a equipe; voltando para a hunt' : 'não consegui trocar a equipe')
      }
      if (!desligada && idaVencida) relatar('alerta', 'a hunt não liberou a ida ao Centro em 10 min; a troca da equipe fica para a próxima')
      if (!(viagem.nossa && eu.noCentro)) { fimViagem(t); return false }
      mudarFase('voltar', t)
    } else if (conferirPendente(t) === 'esperando') {
      publicar(ultimoPlano, 'esperando o jogo confirmar', 0)
      return true
    }
    voltar(t)
    return true
  }

  /** A ida ao Centro para trocar a equipe. Devolve true quando cuidou do ciclo (postos e Exp. Share esperam). */
  function cicloViagem(t, plano) {
    if (!viagem) {
      if (!plano.equipe.trocas) return false
      if (eu.noCentro) {
        if (centroTratado) return false
        envios = envios.filter((e) => t - e < 3600000)
        if (envios.length + 2 * plano.equipe.trocas > MAX_POR_HORA) return false
        iniciarViagem(t, 'trocar', null, false)
      } else {
        if (t < ultimaIdaEm + cfg.equipeIntervaloMin * 60000) return false
        if (!naHuntComum(eu)) return false
        envios = envios.filter((e) => t - e < 3600000)
        if (envios.length + 2 + 2 * plano.equipe.trocas > MAX_POR_HORA) return false
        iniciarViagem(t, 'ir', eu.huntSlug, true)
        relatar('info', 'indo ao Centro para trocar a equipe')
      }
    }
    if (viagem.fase === 'ir') {
      if (!eu.noCentro) {
        // O jogador foi para outro lugar (Safari, casa, arena...): não tira ele de lá.
        if (!naHuntComum(eu)) { fimViagem(t); return false }
        // A mesma trava do jogo para sair da hunt (entre ondas ou 3 s sem dano trocado); sem os campos, manda e confere.
        if (!saidaLivre()) {
          armarAlarmeTrava()
          publicar(plano, 'esperando a hunt liberar a saída para o Centro', 0)
          return true
        }
        const ir = { chave: 'centro:ir', xp: false, msg: { t: 'centro.ir' }, confere: (e) => !!e.noCentro, texto: 'no Centro Pokémon' }
        const r = enviarPasso(ir, t, false)
        if (pendente && pendente.passo === ir) irEnviado = true
        publicar(plano, r.proximo, r.em)
        return true
      }
      mudarFase('trocar', t)
    }
    if (viagem.fase === 'trocar') {
      const p = eu.noCentro ? passoEquipe(eu, plano) : null
      const desistir = !!p && (falhas.get(p.chave) || { n: 0 }).n >= MAX_FALHAS
      if (p && !desistir) {
        const r = enviarPasso(p, t, false)
        publicar(plano, r.proximo, r.em)
        return true
      }
      // Desistiu: o pokémon desse passo sai da rotação por 6 h; o alerta sai só na primeira vez.
      if (desistir && !recusar(p, t)) relatar('alerta', viagem.nossa ? 'não consegui trocar a equipe; voltando para a hunt' : 'não consegui trocar a equipe')
      if (!viagem.nossa) { fimViagem(t); publicar(plano, '', 0); return true }
      mudarFase('voltar', t)
    }
    voltar(t)
    return true
  }

  /**
   * Falha fechado: devolve o motivo (texto pt-BR) para NÃO mexer em nada quando o estado da conta está incompleto ou
   * não é reconhecido; null quando pode agir. Sem isso, "ninguém passa nos filtros" esvaziaria postos e Exp. Share.
   */
  function motivoParaNaoAgir(eu, c, nota) {
    const pokemons = eu && Array.isArray(eu.pokemons) ? eu.pokemons : []
    if (!pokemons.length) return 'esperando a lista de pokémons da conta'
    const porId = new Map(pokemons.filter((pk) => pk && idDe(pk.id) != null).map((pk) => [idDe(pk.id), pk]))
    const travados = travadosDe(eu)
    const ocupantes = postosDe(eu).map((p) => p.atual).filter((id) => id != null)
    if (ocupantes.some((id) => !porId.has(id))) return 'esperando a conta sincronizar (pokémon do posto fora da lista)'
    if (ocupantes.some((id) => localDe(porId.get(id), travados) === 'depot')) return 'não reconheci a Coleção ★ desta conta; nada será trocado'
    if (c.equipe) {
      const slots = pokemons.filter((pk) => pk && pk.slot != null).map((pk) => Number(pk.slot))
      const fora = slots.some((s) => !Number.isInteger(s) || s < 0 || s >= MAX_EQUIPE)
      if (fora || new Set(slots).size !== slots.length) return 'esperando a conta sincronizar (equipe)'
    }
    if (c.notaMin > 0 || c.ordem === 'nota') {
      const ativoId = idDe(eu.activeId)
      const base = pokemons.filter((pk) => pk && idDe(pk.id) != null && idDe(pk.id) !== ativoId && localDe(pk, travados) !== 'depot')
      const semNota = base.filter((pk) => nota(pk) == null).length
      if (semNota > 0 && semNota > base.length / 2) return 'a nota do jogo não veio para estes pokémons; nada será trocado'
    }
    return null
  }

  /** Avisa no Histórico quem estava numa vaga e cruzou uma das metas. */
  const niveis = new Map()
  function avisarNiveis(conta, plano) {
    const naVaga = new Set([
      ...plano.postos.map((p) => p.atual), ...plano.xpShare.atuais, ...plano.equipe.vagas.map((v) => v.atual)
    ].filter((id) => id != null))
    for (const pk of conta.pokemons) {
      if (!pk) continue
      const id = idDe(pk.id)
      const n = nivelDe(pk)
      const antes = niveis.get(id)
      niveis.set(id, n)
      if (antes != null && naVaga.has(id) && metasDe(cfg).some((m) => antes < m && n >= m)) relatar('info', nomeDe(conta, id) + ' chegou ao nível ' + n)
    }
  }
  /**
   * Avisa uma vez quando todos chegam numa meta e a próxima começa; na última, alerta uma vez quando a fila esvazia (de
   * alguém abaixo para ninguém). Conta as opções ligadas: postos/Exp. Share e as vagas de treino da equipe.
   */
  let abaixoAntes = null
  let metaAntes = null
  function avisarFila(plano) {
    const abaixo = pendentes(plano, cfg)
    const vagas = (cfg.postosXp ? plano.postos.length + plano.xpShare.total : 0) + plano.equipe.vagas.length
    const subiu = metaAntes != null && plano.meta > metaAntes
    if (vagas > 0 && subiu && abaixo > 0) {
      relatar('info', 'todos os filtrados chegaram ao nível ' + metaAntes + '; agora a meta é o nível ' + plano.meta)
    } else if (vagas > 0 && (abaixoAntes > 0 || subiu) && abaixo === 0 && plano.candidatos > 0) {
      relatar('alerta', 'todos os filtrados chegaram ao nível ' + plano.meta + '; as vagas ficam com o topo da ordem')
    }
    abaixoAntes = abaixo
    metaAntes = plano.meta
  }

  // Estado para o editor: só quando muda, no máximo a cada 5 s (a última mudança sai no fim da espera).
  let pubJson = ''
  let pubUltimo = 0
  let pubPendente = null
  let pubTimer = 0
  function publicar(plano, proximo, proximoEm) {
    const est = {
      postos: plano ? plano.postos.filter((p) => p.atual != null).length : 0,
      postosTotal: plano ? plano.postos.length : 0,
      xpShare: plano ? plano.xpShare.atuais.length : 0,
      xpShareTotal: plano ? plano.xpShare.total : 0,
      fila: plano ? plano.abaixo : 0,
      msg: ultimaMsg,
      proximo,
      proximoEm: proximoEm || 0,
      equipe: plano && plano.equipe ? plano.equipe.abaixo : 0,
      equipeTotal: plano && plano.equipe ? plano.equipe.vagas.length : 0,
      proximaIdaEm: plano && plano.equipe && plano.equipe.trocas > 0 && !viagem ? ultimaIdaEm + cfg.equipeIntervaloMin * 60000 : 0,
      meta: plano && plano.meta ? plano.meta : 0
    }
    const j = JSON.stringify(est)
    if (j === pubJson) { pubPendente = null; return }
    pubPendente = est
    const t = agora()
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

  function ciclo() {
    const t = agora()
    if (!pronto || !eu) return
    ultimoCiclo = t
    if (!eu.noCentro) centroTratado = false
    // O `centro.ir` de uma ida abandonada chegou atrasado: a conta apareceu no Centro e volta para a hunt guardada
    // (mesmo com o módulo desligado).
    if (abandono && !viagem) {
      if (t >= abandono.ate) abandono = null
      else if (eu.noCentro === true) { iniciarViagem(t, 'voltar', abandono.huntSlug, true); abandono = null }
    }
    // A ida ao Centro vem antes de tudo: a volta para a hunt sai mesmo com o módulo desligado ou o estado duvidoso.
    if (viagem && vigiarViagem(t)) return
    if (!Array.isArray(eu.pokemons)) return
    if (!ativo || !eu.casa) return
    if (!especies) void carregarEspecies()
    if ((cfg.notaMin > 0 || cfg.ordem === 'nota') && !notaFn) {
      void carregarNota()
      publicar(null, 'carregando a nota do jogo', 0)
      return
    }
    const nota = criarNota()
    const motivo = motivoParaNaoAgir(eu, cfg, nota)
    if (motivo) { publicar(null, motivo, 0); return }
    const plano = planejarMetas(eu, cfg, nota)
    ultimoPlano = plano
    avisarNiveis(eu, plano)
    avisarFila(plano)

    if (conferirPendente(t) === 'esperando') { publicar(plano, 'esperando o jogo confirmar', 0); return }
    if (cfg.equipe && cicloViagem(t, plano)) return

    const lista = passos(eu, plano)
    if (!lista.length) { publicar(plano, '', 0); return }
    if (t - ultimoEnvio < INTERVALO_MS) { publicar(plano, lista[0].texto, ultimoEnvio + INTERVALO_MS); return }
    envios = envios.filter((e) => t - e < 3600000)
    if (envios.length >= MAX_POR_HORA) { publicar(plano, 'limite de 60 comandos por hora', envios[0] + 3600000); return }
    const p = proximoPasso(lista, { agora: t, ultimoXp, bloqueado: (c) => bloqueado(c, t) })
    if (!p) {
      const xp = lista.find((x) => x.xp && !bloqueado(x.chave, t))
      publicar(plano, xp ? xp.texto : 'esperando para tentar de novo', xp ? ultimoXp + ESPERA_XP_SHARE_MS : 0)
      return
    }
    const r = enviarPasso(p, t, false)
    publicar(plano, r.proximo, r.em)
  }

  PIH.on('estado', (e) => {
    eu = e
    if (e && e.servidorAgora && e.servidorAgora !== ultimoServidorAgora) {
      ultimoServidorAgora = e.servidorAgora
      desvio = Number(e.servidorAgora) - agora()
    }
    if (agora() - ultimoCiclo >= CICLO_MIN_MS) ciclo()
  })
  /** Os pacotes `campo` chegam várias vezes por segundo: é por eles que a ida pega a janela entre ondas. */
  function aoCampo() {
    if (!viagem || viagem.fase !== 'ir' || !eu || !saidaLivre()) return
    if (agora() - ultimoCiclo >= CICLO_MIN_MS) ciclo()
  }
  PIH.on('campo.init', (m) => {
    vivos.clear()
    viuSelvagem = false
    aplicarCampo(m)
    aoCampo()
  })
  PIH.on('campo', (m) => {
    aplicarCampo(m)
    aoCampo()
  })
  function laco() {
    try { ciclo() } catch (e) { console.warn('[Bogo-Idle-Hub] Treinador:', e) }
    setTimeout(laco, LACO_MS)
  }
  setTimeout(laco, LACO_MS)

  // ---------- storage ----------

  try {
    chrome.storage.local.get([CHAVE_CFG, CHAVE_ATIVO, CHAVE_VIAGEM]).then((r) => {
      cfg = normalizar(r && r[CHAVE_CFG])
      ativo = !!(r && r[CHAVE_ATIVO])
      lerViagem(r && r[CHAVE_VIAGEM])
      pronto = true
      ciclo()
    }).catch(() => { /* storage indisponível */ })
    chrome.storage.onChanged.addListener((ch) => {
      if (!ch[CHAVE_CFG] && !ch[CHAVE_ATIVO]) return
      if (ch[CHAVE_CFG]) { cfg = normalizar(ch[CHAVE_CFG].newValue); abaixoAntes = null; metaAntes = null }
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
      usarNota, pendente: () => pendente, envios: () => envios.slice(), viagem: () => viagem, recusados: () => new Map(recusados),
      idDe, candidatos, vagasEquipe, candidatosEquipe, postosDe, planejar, metasDe, planejarMetas, motivoParaNaoAgir, passos, proximoPasso, naHuntComum, passoEquipe, atualDoPosto, nomeDe,
    }
  }
})()
