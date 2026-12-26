// Automação do Rubinidle (rubini.live) no Bogo-Idle-Hub (código do próprio Hub; a config fica no editor da conta).
// Roda no mundo da página, no document_start, com o shim `chrome` do Hub (storage por conta, chave hub_ri_auto).
// O Rubinidle roda no servidor: a página desenha, manda comandos e, a cada ~20 s, recebe o estado inteiro de volta.
// Este script lê a visão do jogo (RI.jogo.v) e manda os mesmos comandos dos botões, um por vez:
// - pega o que aparece na faixa e some em segundos (baú perdido, brilho azul, altar, ladrão, monstro raro), entra na
//   Raid e usa a Fúria;
// - abre bags e baús, recebe as missões, veste o melhor e vende ou desmancha o que sobra;
// - gasta os pontos (árvore e Legacy), monta o grupo e compra o que ajuda;
// - caça na fase mais alta, na que o jogo indica para farmar ou nas duas (mista), e busca o Baú do boss recarregado;
// - evolui os itens (status, Lucky Stone, tier), só se o usuário marcar: gasta recurso que não volta;
// - pega o Baú da live. A Palavra da live (só aparece no vídeo) e a pergunta "Ainda está aí?" vão para o usuário;
// - quando a sessão do jogo cai, entra de novo pelo botão da Twitch (só em conta que já tinha entrado antes);
// - grava um pulso por minuto (hub_pulso) para o Hub perceber quando a automação parou (src/shared/pulso.ts);
// - soma XP, moedas, abates e Legendary da sessão para o Resumo do Hub, mesmo com a automação desligada.
// O resto nasce ligado (src/shared/rubinidle.ts). Só setTimeout (nada de requestAnimationFrame): conta oculta não tem quadros.
;(function () {
  'use strict'
  const G = globalThis
  if (G.__bogoRI) return

  const CHAVE_CFG = 'hub_ri_auto'
  const CHAVE_ESTADO = 'hub_ri_estado'
  const PASSO_MS = 2000
  const MIN = 60000
  const FREIO_ESTADO_MS = 15000
  /** O jogador clicou na página: a gestão (vestir, vender, comprar, trocar de fase) espera isso; a coleta não. */
  const PAUSA_MS = 20000
  /** O mesmo comando, aceito e sem efeito, tantas vezes em 5 min: a parte dele para por 10 min. */
  const REPETE_MAX = 40
  const REPETE_JANELA_MS = 5 * MIN
  const REPETE_BLOQUEIO_MS = 10 * MIN
  /** Depois de uma recusa do jogo, quanto esperar para tentar a mesma parte (dobra a cada recusa seguida, até 10 min). */
  const ESPERA_RECUSA_MS = { bolsa_cheia: 10000, no_boss: 10000, na_raid: 10000, golpe_em_espera: 5000, sem_evento: 5000, sem_raro: 5000 }
  const ESPERA_RECUSA_PADRAO_MS = 60000
  const ESPERA_RECUSA_MAX_MS = 10 * MIN
  /** Bolsa sem lugar por mais que isso: avisa (no máximo a cada 6 h). */
  const BOLSA_CHEIA_MS = 10 * MIN
  const REAVISAR_BOLSA_MS = 6 * 60 * MIN
  /** Fúria pronta e nenhum boss por esse tempo (grupo farmando): usa na onda comum mesmo. */
  const FURIA_PARADA_MS = 5 * MIN
  /** Fatias das moedas livres que cada compra pode levar. */
  const FATIA = 0.25
  const FATIA_TIER = 0.3
  /** Status sorteado abaixo disso (5%) é fraco: sorteia de novo. */
  const STATUS_FRACO = 0.05
  /** Hunt indicada ou mista: quem caiu ao abrir a fase nova tenta de novo tantas vezes mais forte, ou depois desse tempo. */
  const ABRIR_FORCA = 1.05
  const ABRIR_ESPERA_MS = 30 * MIN
  /** Longe da fase mais alta, o Baú do Campeão espera até juntar tantos (a grade dos itens vem da fase atual). */
  const CAMPEAO_GUARDA = 5
  /** Baú do boss: prazo de cada ida e descanso entre uma e outra. */
  const VIAGEM_MAX_MS = 15 * MIN
  const VIAGEM_DESCANSO_MS = 30 * MIN
  /** Painéis que o jogo deixa abertos (resumo de volta, achados) somem depois disso. */
  const PAINEL_MS = 15000
  /** O estado do jogo está velho para achar o que dura 30 s na faixa (o pulso normal do jogo é de 20 s). */
  const ESTADO_VELHO_MS = 22000
  /** Baú da live: espera entre tentativas e teto por baú. */
  const LIVE_ESPERA_MS = 15000
  const LIVE_TENTATIVAS = 8
  /** Espalha os pedidos quando várias contas veem o mesmo baú no mesmo instante. */
  const LIVE_SORTEIO_MS = 5000
  /** Comando sem resposta por mais que isso: conta como "sem o servidor do jogo" no pulso. */
  const FILA_PRESA_MS = 3 * MIN
  const CHAVE_PULSO = 'hub_pulso'
  const PULSO_MS = MIN
  /** Entrar de novo: a conta já jogou logada; quando foi a última tentativa. Ficam no localStorage da conta. */
  const CHAVE_ENTROU = 'hub_ri_entrou'
  const CHAVE_VOLTA = 'hub_ri_volta'
  const ENTRAR_ESPERA_MS = 10 * MIN
  /** Sessão do Resumo (src/shared/sessao-jogo.ts): o preload da conta lê esta chave do localStorage. */
  const CHAVE_SESSAO = 'hub-ri-sessao'
  /** Página fechada por mais que isso: começa outra sessão. */
  const SESSAO_PARADA_MS = 30 * MIN
  /** Relógio do jogo que volta mais que isso é outro jogo salvo (temporada nova), não uma correção do servidor. */
  const RELOGIO_VOLTA_S = 300
  const LOGIN_AVISO_MS = 3 * MIN

  /** O que fazer com o que sobra na bolsa, por raridade (as grades secretas não têm escolha: nunca saem sozinhas). */
  const GRADES_SOBRA = ['comum', 'incomum', 'raro', 'epico', 'dourado']
  const SOBRAS = ['auto', 'vender', 'desmanchar', 'guardar']
  /** Itens por comando de vender ou desmanchar. */
  const LISTA_MAX = 60

  const PARTES = ['ligado', 'entrar', 'chao', 'abrir', 'equipar', 'missoes', 'pontos', 'grupo', 'comprar', 'bencaos', 'bags', 'bauBoss', 'bauLive',
    'raid', 'avisoLive']
  const HUNTS = ['forte', 'mista', 'indicada', 'livre']
  const RAMOS = {
    Knight: ['lamina', 'muralha', 'furia'], Paladin: ['mira', 'saraivada', 'cacador'], Sorcerer: ['fogo', 'energia', 'gelo'],
    Druid: ['companheiro', 'cura', 'terra'], Monk: ['punhos', 'vento', 'espirito']
  }
  const VOCACOES = Object.keys(RAMOS)
  const TRIO = ['Knight', 'Sorcerer', 'Druid']
  /** Grades do jogo, da mais comum para a mais rara (dourado aparece como Legendary; as duas últimas são secretas). */
  const GRADES = ['comum', 'incomum', 'raro', 'epico', 'dourado', 'sanguine', 'grand_sanguine']
  const NOME_GRADE = { comum: 'Common', incomum: 'Uncommon', raro: 'Rare', epico: 'Epic', dourado: 'Legendary', sanguine: 'Sanguine', grand_sanguine: 'Grand Sanguine' }
  const FAMILIAS = ['xp', 'dano', 'velocidade', 'critico', 'moedas', 'sorte', 'vida', 'defesa']
  const LADOS = ['bravura', 'journey', 'fortune', 'arsenal']
  /** Melhorias que rendem com a automação ligada (abrir e vender sozinho ficam de fora: tirariam a escolha por raridade). */
  const MELHORIAS = ['bau_rapido_1', 'bau_rapido_2', 'bau_rapido_3', 'rally_rapido_1', 'rally_rapido_2', 'fora_12h']
  const NOME_EVENTO = { ladrao: 'moedas do ladrão', altar: 'o altar', bau_perdido: 'o baú perdido', poeira: 'Mystic Dust' }

  const agora = () => Date.now()
  const ehObjeto = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  const umDe = (v, lista, padrao) => (lista.includes(v) ? v : padrao)
  const grau = (g) => GRADES.indexOf(g)

  /** Mesma validação de src/shared/rubinidle.ts (normalizarRiAuto): só o `false` desliga, e evoluir só liga com `true`. */
  function normalizar(v) {
    const o = ehObjeto(v) ? v : {}
    const c = {}
    for (const k of PARTES) c[k] = o[k] !== false
    c.evoluir = o.evoluir === true
    c.hunt = umDe(o.hunt, HUNTS, o.avancar === false ? 'livre' : 'forte')
    const reserva = Math.round(Number(o.reserva))
    const pedido = Array.isArray(o.trio) ? o.trio.filter((x) => VOCACOES.includes(x)) : []
    const ramo = ehObjeto(o.ramo) ? o.ramo : {}
    const sobraDe = ehObjeto(o.sobra) ? o.sobra : {}
    c.sobra = {}
    for (const g of GRADES_SOBRA) c.sobra[g] = umDe(sobraDe[g], SOBRAS, 'auto')
    c.furia = umDe(o.furia, ['boss', 'sempre', 'desligada'], 'boss')
    c.avisoItem = umDe(o.avisoItem, ['desligado', 'epico', 'dourado', 'sanguine'], 'dourado')
    c.reserva = Number.isFinite(reserva) && reserva > 0 ? reserva : 0
    c.trio = [...new Set([...pedido, ...TRIO])].slice(0, 3)
    c.ramo = {}
    for (const voc of VOCACOES) c.ramo[voc] = umDe(ramo[voc], RAMOS[voc], RAMOS[voc][0])
    return c
  }
  /** O ramo escolhido primeiro e os outros dois na ordem padrão (ordemDosRamosRi). */
  function ordemDosRamos(voc, primeiro) {
    const r = RAMOS[voc] || []
    return r.includes(primeiro) ? [primeiro, ...r.filter((x) => x !== primeiro)] : [...r]
  }

  // ---------- memória da automação ----------

  const memVazia = () => ({
    /** A última tentativa de abrir foi recusada por falta de lugar; cheiaDesde = quando a bolsa encheu e não abriu mais. */
    cheia: false, cheiaDesde: 0,
    furiaDesde: 0,
    /** Ida ao mapa do Baú do boss: { regiao, fase, volta, ate }; viagemEm = quando a última acabou. */
    viagem: null, viagemEm: -Infinity,
    /** A última queda ao tentar abrir uma fase nova, na hunt indicada ou mista: { fase, forca, garra, em }. */
    caiu: null
  })
  let mem = memVazia()
  let cfg = normalizar({})
  let cfgLida = false
  /** jogando | login | espera (o jogo ainda não abriu ou o servidor dele não respondeu). */
  let situacao = 'espera'
  let mexeuEm = -Infinity
  let ultimaMsg = ''
  const feito = { chao: 0, raros: 0, abertos: 0, vendidos: 0, desmanchados: 0, missoes: 0, raids: 0, live: 0 }
  const bloqueadas = {} // parte -> até quando
  const recusas = {} // parte -> { n, em }
  let repetidos = [] // { chave, em }
  /** O comando nosso que ainda não voltou do servidor. */
  let esperando = null
  let filaDesde = 0
  const pausado = (t) => t - mexeuEm < PAUSA_MS

  // ---------- as decisões (cada parte: a visão do jogo -> um comando, ou nada) ----------

  /** x = { v: visão do jogo, e: estado do jogo, N: números do jogo, cfg, mem, t, pausado, meta: a Meta da live (ou null) }. */
  const livre = (x) => Math.max(0, num(x.v.conta && x.v.conta.moedas) - x.cfg.reserva)
  const lista = (v) => v || []
  function vestidos(v) {
    const out = []
    for (const voc of v.em_campo || Object.keys(v.herois)) {
      const h = v.herois[voc]
      if (!h || h.em_campo === false) continue
      for (const s of lista(h.equip)) if (s && s.item) out.push(s.item)
    }
    return out
  }
  /**
   * Item que não serve para ninguém (a mesma conta do "resto" do jogo). A lista de vender ou desmanchar só leva estes: o
   * jogo, com uma lista, só recusaria o único e o com cadeado, e aceitaria até um item melhor que o vestido.
   */
  const doTier = (i) => num(i.tier) > 0
  /**
   * A venda vai com `perguntou` (sem isso o jogo recusa os Epic para cima e os já mexidos: "pede_certeza"), então o que a
   * pergunta protegia fica de fora aqui: item de um conjunto salvo e o do sorteio que espera a escolha.
   */
  function protegidos(v) {
    const ids = new Set(v.sorteio_pendente ? [v.sorteio_pendente.id] : [])
    for (const voc of Object.keys(v.herois)) for (const c of lista(v.herois[voc] && v.herois[voc].conjuntos)) for (const id of lista(c && c.itens)) ids.add(id)
    return ids
  }
  const sobra = (i) => !i.melhor_que_o_vestido && !i.escondida && !i.unico && !i.travado
  /**
   * O jogo guarda um igual para cada peça vestida (subir tier gasta um), o que serve a herói fora do grupo e todo Legendary.
   * O igual só interessa com "evoluir": sem isso ninguém sobe tier, e ele enchia a bolsa. Legendary só sai com escolha explícita.
   */
  function guardado(x, i) {
    if (!i.guardado_pelo_tier && !i.reservado_para_tier) return false
    return x.cfg.evoluir || !!i.serve_a_quem_esta_fora || (i.raridade === 'dourado' && x.cfg.sobra.dourado === 'auto')
  }
  const missaoAberta = (v, tarefa) => lista(v.missoes && v.missoes.diarias).some((m) => m.tarefa === tarefa && !m.fechada)
  /** No automático o Common vira moeda: é a raridade que rende menos pó pelo que vale. Só a missão do dia muda isso. */
  const vendeComum = (x) => x.cfg.sobra.comum === 'vender' || (x.cfg.sobra.comum === 'auto' && !missaoAberta(x.v, 'desmanchar'))
  /** Mystic Dust que falta para encher o slot vazio mais barato do que está vestido (0 = nenhum vazio). */
  function poDoSlotVazio(v) {
    const custos = vestidos(v).filter((i) => lista(i.status).includes(null)).map((i) => num(i.custo_do_sorteio))
    return custos.length ? Math.min(...custos) : 0
  }
  /** Cargas do Baú do boss de um mapa agora: as guardadas mais as que o tempo de jogo já devolveu. */
  function cargasDoBau(x, regiao) {
    const b = x.e.bau_do_boss, r = b && b.regioes && b.regioes[String(regiao)]
    if (!r) return 0
    const n = (x.N && x.N.bau_do_boss) || {}
    const recarga = (num(n.recarga_horas) || 4) * 3600
    return Math.min(num(n.cargas_maximas) || 3, num(r.cargas) + Math.floor(Math.max(0, num(b.relogio_s) - num(r.marca_s)) / recarga))
  }
  /** O candidato de menor nota (listas comparadas campo a campo). */
  function menor(cands, nota) {
    let m = null, nm = null
    for (const c of cands) {
      const n = nota(c)
      const k = nm ? n.findIndex((q, i) => q !== nm[i]) : 0
      if (!m || (k >= 0 && n[k] < nm[k])) { m = c; nm = n }
    }
    return m
  }

  const REGRAS = {
    // ----- com hora para acabar -----
    raid: (x) => (x.v.raid && x.v.raid.aberta && x.v.raid.aberta.pode_entrar ? { tipo: 'entrar_na_raid' } : null),
    /** O que aparece na faixa e some em 30 s: baú perdido, brilho azul (Mystic Dust), altar e ladrão. */
    chao: (x) => (x.v.eventos && x.v.eventos.ativo ? { tipo: 'clicar_evento' } : null),
    raro(x) {
      const l = x.e.luta
      if (!l || l.fase !== 'lutando' || !l.onda || l.onda.raro_clicado) return null
      return lista(l.onda.monstros).some((m) => m.tipo === 'raro' && m.vida > 0) ? { tipo: 'clicar_no_raro' } : null
    },
    furia(x) {
      if (x.cfg.furia === 'desligada' || !x.v.golpe || !x.v.golpe.pronto) return null
      const usa = { tipo: 'usar_golpe' }
      const raid = x.v.raid && x.v.raid.aberta
      if (raid && raid.entrou) return raid.fase === 'luta' ? usa : null // na entrada da Raid, guarda para a luta
      const l = x.e.luta, f = x.v.fase
      if (!l || l.fase !== 'lutando' || !l.onda) return null
      // Cada uso da Fúria soma para a Meta da live, que liga o Berserk para todos.
      if (x.meta && !(x.v.frenesi && x.v.frenesi.ligado)) return usa
      const semBoss = !f.auto || num(f.farmando) > 0 || (x.mem.furiaDesde && x.t - x.mem.furiaDesde > FURIA_PARADA_MS)
      return x.cfg.furia === 'sempre' || l.onda.tipo === 'boss' || semBoss ? usa : null
    },

    // ----- abrir e receber -----
    bau: (x) => (x.v.bau_espera && x.v.bau_espera.prontos > 0 ? { tipo: 'abrir_bau_de_espera' } : null),
    bauSub: (x) => (x.v.sub && x.v.sub.pode_abrir_bau ? { tipo: 'abrir_bau_de_sub' } : null),
    /** Os pedaços de chave dos Campeões: o jogo sorteia a grade pela fase em que o grupo está. */
    bauCampeao(x) {
      const n = num(x.v.campeao && x.v.campeao.baus_prontos), f = x.v.fase
      if (!n || x.mem.viagem) return null
      return f.atual >= f.maxima - 1 || n >= CAMPEAO_GUARDA ? { tipo: 'abrir_bau_do_campeao' } : null
    },
    bags: (x) => (x.v.bags && lista(x.v.bags.fila).length ? { tipo: 'abrir_bag', todas: true } : null),
    missoes: (x) => (x.v.missoes && x.v.missoes.a_receber > 0 ? { tipo: 'receber_missoes' } : null),
    /**
     * A missão do dia que ia ficar aberta e custar o bônus de fechar todas (o jogo deixa trocar uma por dia): a de
     * desmanchar, quando nenhuma raridade escolhida vira pó (Epic e Legendary caem pouco demais para ela), a de sortear um
     * status, quando evoluir os itens está desligado, e a de vestir algo melhor, quando é a única que falta.
     */
    trocaMissao(x) {
      const m = x.v.missoes
      if (!m || !m.troca || !m.troca.pode || num(m.troca.preco) > FATIA * livre(x)) return null
      const abertas = lista(m.diarias).filter((q) => !q.fechada)
      const desmancha = ['comum', 'incomum', 'raro'].some((g) => x.cfg.sobra[g] === 'auto' || x.cfg.sobra[g] === 'desmanchar')
      const presa = abertas.find((q) => (q.tarefa === 'desmanchar' && !desmancha) || (q.tarefa === 'sortear' && !x.cfg.evoluir) ||
        (q.tarefa === 'equipar' && abertas.length === 1))
      return presa ? { tipo: 'trocar_missao', id: presa.id } : null
    },

    // ----- o grupo -----
    espacoHeroi(x) {
      const s = x.v.conta.espacos
      return s && s.pode_comprar && num(s.preco_do_proximo) <= livre(x) ? { tipo: 'comprar_espaco' } : null
    },
    /** Só preenche espaço vazio: cada herói tem o próprio level, trocar quem já joga jogaria fora o que ele subiu. */
    heroi(x) {
      const elenco = lista(x.e.elenco), tem = num(x.v.conta.espacos && x.v.conta.espacos.tem)
      for (let i = 1; i < tem; i++) {
        if (elenco[i]) continue
        const voc = x.cfg.trio.concat(VOCACOES).find((q) => !elenco.includes(q))
        return voc ? { tipo: 'trocar_heroi', espaco: i, vocacao: voc } : null
      }
      return null
    },
    pontos(x) {
      for (const voc of Object.keys(x.v.herois)) {
        const h = x.v.herois[voc]
        if (!h || h.em_campo === false || !(h.pontos_livres > 0)) continue
        for (const ramo of ordemDosRamos(voc, x.cfg.ramo[voc]).concat(Object.keys(h.nos || {}))) {
          if (h.nos[ramo] && h.nos[ramo].some((n) => n.pode_ligar)) return { tipo: 'gastar_ponto', vocacao: voc, ramo }
        }
      }
      return null
    },
    vestir: (x) => (x.v.vestir && x.v.vestir.todos === null ? { tipo: 'vestir_o_melhor' } : null),
    /** O item novo ficou com o lugar do antigo, que tinha tier: leva o tier junto. */
    levarTier(x) {
      for (const i of x.v.bolsa) {
        if (!(i.tier > 0)) continue
        const t = lista(i.transferencias).find((q) => q.heroi && num(q.preco) <= livre(x))
        if (t) return { tipo: 'transferir_tier', de: i.id, para: t.para }
      }
      return null
    },

    // ----- a bolsa -----
    /**
     * O jogo também vende sozinho o que chega (de fábrica, todo Common), antes de a automação ver o item. Fica ligado só
     * até a raridade em que a escolha aqui também é vender.
     */
    vendaDoJogo(x) {
      const s = x.v.vender_sozinho
      if (!s) return null
      let ate = null
      for (const g of s.pode_ate ? lista(s.grades) : []) {
        if (g === 'comum' ? !vendeComum(x) : x.cfg.sobra[g] !== 'vender') break
        ate = g
        if (g === s.pode_ate) break
      }
      return ate === s.ate ? null : { tipo: 'ajustar', vender_sozinho_ate: ate }
    },
    /** Com a melhoria "abrir sozinho", o jogo vende tudo o que não veste, até Legendary: quem abre é a automação. */
    aberturaDoJogo(x) {
      const tem = lista(x.v.loja && x.v.loja.melhorias).some((m) => m.id === 'abrir_sozinho' && m.tem)
      if (!tem || !(x.v.ajustes && x.v.ajustes.abrir_sozinho) || GRADES_SOBRA.every((g) => x.cfg.sobra[g] === 'vender')) return null
      return { tipo: 'ajuste', chave: 'abrir_sozinho', valor: false }
    },
    /** Os itens "de valor" só servem para vender. */
    valiosos: (x) => (lista(x.v.valiosos).length ? { tipo: 'vender_valiosos' } : null),
    /** Cada item que sobra sai (ou fica) como o usuário escolheu para a raridade dele. O que tem tier é com levarTier e soTier. */
    resto(x) {
      const faltaPo = x.cfg.evoluir && num(x.v.conta.po) < poDoSlotVazio(x.v)
      const auto = faltaPo || missaoAberta(x.v, 'desmanchar') ? 'desmanchar' : 'vender'
      const ids = { vender: [], desmanchar: [] }, fora = protegidos(x.v)
      for (const i of x.v.bolsa) {
        const escolha = !sobra(i) || guardado(x, i) || doTier(i) || fora.has(i.id) ? null : i.raridade === 'comum' && vendeComum(x) ? 'vender' : x.cfg.sobra[i.raridade]
        const destino = ids[escolha === 'auto' ? auto : escolha]
        if (destino) destino.push(i.id)
      }
      if (ids.desmanchar.length) return { tipo: 'desmanchar_lista', ids: ids.desmanchar.slice(0, LISTA_MAX), perguntou: true }
      return ids.vender.length ? { tipo: 'vender_lista', ids: ids.vender.slice(0, LISTA_MAX), perguntou: true } : null
    },
    /** Item com tier que não passa para ninguém: só ocupa lugar (ao sair, devolve a maior parte do que foi gasto no tier). */
    soTier(x) {
      if (num(x.v.espaco.livres) > num(x.v.espaco.casas) * 0.4) return null
      const sai = (q) => (x.cfg.sobra[q.raridade] || 'guardar') !== 'guardar'
      const fora = protegidos(x.v)
      const i = x.v.bolsa.find((q) => doTier(q) && !fora.has(q.id) && sai(q) && !q.melhor_que_o_vestido && !q.unico && !q.escondida && !q.travado && !lista(q.transferencias).some((t) => t.heroi))
      return i ? { tipo: x.cfg.sobra[i.raridade] === 'vender' ? 'vender' : 'desmanchar', id: i.id } : null
    },
    /** Linha nova da bolsa: sem lugar, com o que tiver; senão, só quando sai barata. */
    linha(x) {
      const s = x.v.espaco
      if (!s || !s.pode_comprar) return null
      return num(s.preco_da_proxima) <= (x.mem.cheia ? 1 : FATIA) * livre(x) ? { tipo: 'comprar_linha' } : null
    },

    // ----- ficar mais forte -----
    legacy(x) {
      const l = x.v.legacy
      if (!l || !(l.pontos_livres > 0)) return null
      const acesas = {}
      for (const c of l.casas) if (c.acesa) acesas[c.lado] = (acesas[c.lado] || 0) + 1
      const m = menor(l.casas.filter((c) => c.pode_acender), (c) => [acesas[c.lado] || 0, LADOS.indexOf(c.lado), num(c.custo), c.i])
      return m ? { tipo: 'acender_casa', i: m.i } : null
    },
    ordem(x) {
      const g = x.v.grupo
      if (!g || !g.pode_trocar) return null
      const t = menor(lista(g.trocas).filter((q) => q.forca_depois > q.forca_antes * 1.001), (q) => [-q.forca_depois])
      return t ? { tipo: 'trocar_lugar', a: t.a, b: t.b } : null
    },
    /** Sorteio feito esperando a escolha: fica com o bônus maior. */
    pendente(x) {
      const s = x.v.sorteio_pendente
      return s ? { tipo: 'escolher_status', fica: num(s.novo && s.novo.bonus) > num(s.antigo && s.antigo.bonus) ? 'novo' : 'antigo' } : null
    },
    /** Lucky Stone (rara) só em Legendary ou mais: item menor sai de uso logo. */
    pedra(x) {
      if (!(x.v.conta.lucky_stones >= 1)) return null
      const i = menor(vestidos(x.v).filter((q) => q.pode_abrir_slot && grau(q.raridade) >= grau('dourado')), (q) => [-num(q.forca)])
      return i ? { tipo: 'usar_lucky_stone', id: i.id } : null
    },
    /** Sanguine no tier máximo com a peça do último boss na conta: vira Grand Sanguine e guarda o tier e os status. */
    transformar(x) {
      const i = menor(vestidos(x.v).filter((q) => q.pode_transformar), (q) => [-num(q.forca)])
      return i ? { tipo: 'transformar_sanguine', id: i.id } : null
    },
    tier(x) {
      const teto = FATIA_TIER * livre(x)
      const cabe = vestidos(x.v).filter((i) => i.pode_subir_tier && num(i.custo_do_tier && i.custo_do_tier.moedas) <= teto)
      const i = menor(cabe, (q) => [-(num(q.chance_do_tier) * num(q.forca)) / Math.max(1, num(q.custo_do_tier && q.custo_do_tier.po))])
      return i ? { tipo: 'subir_tier', id: i.id } : null
    },
    slot(x) {
      const i = menor(vestidos(x.v).filter((q) => lista(q.status).includes(null) && num(q.custo_do_sorteio) <= num(x.v.conta.po)), (q) => [num(q.custo_do_sorteio)])
      return i ? { tipo: 'sortear_status', id: i.id, slot: i.status.indexOf(null) } : null
    },
    /** Sorteia de novo o status mais fraco: abaixo de 5%, ou qualquer um quando a missão do dia é sortear. */
    fraco(x) {
      const teto = missaoAberta(x.v, 'sortear') ? Infinity : STATUS_FRACO
      const cands = []
      for (const i of vestidos(x.v)) {
        if (num(i.custo_do_sorteio) > num(x.v.conta.po) || i.pode_sortear === false) continue
        lista(i.status).forEach((s, k) => { if (s && num(s.bonus) < teto) cands.push({ id: i.id, slot: k, bonus: num(s.bonus) }) })
      }
      const m = menor(cands, (q) => [q.bonus])
      return m ? { tipo: 'sortear_status', id: m.id, slot: m.slot } : null
    },
    vestirOutfit(x) {
      const m = menor(lista(x.v.loja && x.v.loja.outfits).filter((o) => o.tenho), (o) => [-num(o.bonus_agora), FAMILIAS.indexOf(o.familia)])
      if (!m) return null
      const voc = Object.keys(x.v.herois).find((q) => x.v.herois[q] && x.v.herois[q].em_campo !== false && x.v.herois[q].outfit_ativa !== m.id)
      return voc ? { tipo: 'ativar_outfit', vocacao: voc, outfit: m.id } : null
    },

    // ----- comprar -----
    /** O mais barato entre outfit nova, addon de outfit em uso e melhoria útil. */
    loja(x) {
      const op = []
      for (const o of lista(x.v.loja && x.v.loja.outfits)) {
        if (!o.tenho) { if (!o.da_raid && !o.da_temporada) op.push([num(o.preco), { tipo: 'comprar_outfit', outfit: o.id }]) }
        else if (lista(o.ativa_em).length && o.addons < o.addons_max) op.push([num(o.preco_do_addon), { tipo: 'comprar_addon', outfit: o.id }])
      }
      for (const m of lista(x.v.loja && x.v.loja.melhorias)) {
        if (MELHORIAS.includes(m.id) && !m.tem && !m.falta_a_anterior) op.push([num(m.preco), { tipo: 'comprar_melhoria', id: m.id }])
      }
      const m = menor(op, (q) => [q[0]])
      return m && m[0] <= livre(x) ? m[1] : null
    },
    /** Fichas da Raid: primeiro a outfit (dá bônus para sempre); com ela na conta, a Lucky Stone da semana. */
    raidLoja(x) {
      const l = lista(x.v.raid && x.v.raid.loja)
      const outfit = l.find((q) => q.id === 'outfit_da_raid'), pedra = l.find((q) => q.id === 'lucky_stone')
      if (outfit && outfit.pode) return { tipo: 'comprar_na_raid', id: outfit.id }
      return pedra && pedra.pode && (!outfit || outfit.motivo === 'ja_tem') ? { tipo: 'comprar_na_raid', id: pedra.id } : null
    },
    bencao(x) {
      const b = x.v.bencaos
      if (!b || !b.aberta) return null
      const m = lista(b.lista).find((q) => q.pode && num(q.resta_s) < 30 && num(q.preco) <= FATIA * livre(x))
      return m ? { tipo: 'comprar_bencao', id: m.id } : null
    },
    bagLoja(x) {
      const l = x.v.loja_de_bags
      return l && l.pode && num(l.preco) <= FATIA * livre(x) && num(x.v.espaco.livres) >= 5 ? { tipo: 'comprar_bag' } : null
    },

    // ----- fases -----
    /**
     * Seguir a mais forte: a fase mais alta, com o "avançar sozinho" ligado (o jogo já sabe avançar, recuar para farmar e
     * tentar de novo). Ficar na indicada: a "melhor fase para farmar" do jogo, a que dá mais XP por minuto entre as que o
     * grupo vence sem cair. O jogo só indica entre as já vencidas: quando ela é a última delas, o grupo tenta abrir a
     * próxima e, se cair, volta e espera ficar mais forte (ou a Garra subir: ela enfraquece aquela fase). Mista: sempre
     * tenta as próximas, mesmo com a indicada bem atrás, e farma nela a cada queda. Ir para uma fase recomeça as ondas dela: nunca no meio de um boss.
     */
    hunt(x) {
      const f = x.v.fase, p = x.v.parede || {}, l = x.e.luta, c = x.mem.caiu
      if (!f || x.cfg.hunt === 'livre' || x.mem.viagem) return null
      const noBoss = l && l.onda && l.onda.tipo === 'boss'
      const mista = x.cfg.hunt === 'mista'
      const naIndicada = (mista || x.cfg.hunt === 'indicada') && !!p.melhor_fase, indicada = p.melhor_fase
      const recuou = f.auto && f.alvo
      const cedo = c && c.fase === f.maxima && x.t - c.em < ABRIR_ESPERA_MS && num(p.forca) < c.forca * ABRIR_FORCA && num(p.garra) <= num(c.garra)
      if (naIndicada && ((!mista && indicada < f.maxima - 1) || recuou || cedo)) {
        const muda = recuou ? { caiu: { fase: f.maxima, forca: num(p.forca), garra: num(p.garra), em: x.t } } : {}
        if (f.atual !== indicada) return noBoss ? null : { cmd: { tipo: 'ir_para_melhor_fase' }, mem: muda, diz: `fui para a hunt indicada (fase ${indicada})` }
        return f.auto ? { cmd: { tipo: 'avancar_sozinho', ligado: false }, mem: muda, diz: `fiquei na hunt indicada (fase ${indicada})` } : null
      }
      if (f.auto !== false) return null
      const diz = naIndicada ? `estou tentando abrir a fase ${f.maxima}` : `fui para a fase mais alta (${f.maxima})`
      if (f.atual === f.maxima) return { cmd: { tipo: 'avancar_sozinho', ligado: true }, diz }
      return noBoss ? null : { cmd: { tipo: 'ir_para_fase', fase: f.maxima }, diz }
    },
    /**
     * O boss do fim de cada mapa solta um baú garantido, que recarrega (uma carga a cada 4 h). Vai ao mapa mais alto que
     * o grupo aguenta e tem carga, fica até ela acabar e volta para onde estava.
     */
    bauBoss(x) {
      const f = x.v.fase, v = x.mem.viagem, l = x.e.luta
      if (l && l.onda && l.onda.tipo === 'boss') return null
      if (v) {
        if (cargasDoBau(x, v.regiao) >= 1 && x.t <= v.ate) return f.atual === v.fase ? null : { tipo: 'ir_para_fase', fase: v.fase }
        const fim = { viagem: null, viagemEm: x.t }
        return { cmd: f.atual !== v.volta && v.volta <= f.maxima ? { tipo: 'ir_para_fase', fase: v.volta } : null, mem: fim }
      }
      if (x.t - x.mem.viagemEm < VIAGEM_DESCANSO_MS) return null
      for (let r = Math.floor((f.maxima - 1) / f.por_regiao); r >= 1; r--) {
        const p = lista(x.v.parede && x.v.parede.por_regiao).find((q) => q.regiao === r)
        if (!p || !(p.fracao >= 1) || cargasDoBau(x, r) < 1) continue
        const fase = r * f.por_regiao
        // Avançando sozinho, o lugar dele é a fase mais alta (ou a do boss que vai tentar de novo); senão, a que estava.
        const volta = f.auto ? f.alvo || f.maxima : f.atual
        return { cmd: { tipo: 'ir_para_fase', fase }, mem: { viagem: { regiao: r, fase, volta, ate: x.t + VIAGEM_MAX_MS } } }
      }
      return null
    }
  }

  /** A opção do editor que liga cada parte (a fúria, a bolsa e a hunt têm escolha própria). */
  const OPCAO = {
    raid: 'raid', chao: 'chao', raro: 'chao', aberturaDoJogo: 'abrir', bau: 'abrir', bauSub: 'abrir', bauCampeao: 'abrir', bags: 'abrir', missoes: 'missoes', trocaMissao: 'missoes',
    espacoHeroi: 'grupo', heroi: 'grupo', ordem: 'grupo', pontos: 'pontos', legacy: 'pontos', vestir: 'equipar', vestirOutfit: 'equipar',
    levarTier: 'evoluir', soTier: 'evoluir', pendente: 'evoluir', pedra: 'evoluir', transformar: 'evoluir', tier: 'evoluir', slot: 'evoluir', fraco: 'evoluir',
    linha: 'comprar', loja: 'comprar', raidLoja: 'comprar', bencao: 'bencaos', bagLoja: 'bags', bauBoss: 'bauBoss'
  }
  const ORDEM = ['raid', 'chao', 'raro', 'furia', 'vendaDoJogo', 'aberturaDoJogo', 'espacoHeroi', 'heroi', 'pontos', 'vestir', 'levarTier', 'bau', 'bauSub',
    'bauCampeao', 'bags', 'missoes', 'valiosos', 'resto', 'soTier', 'linha', 'legacy', 'ordem', 'pendente', 'pedra', 'transformar', 'tier', 'slot', 'fraco', 'vestirOutfit',
    'loja', 'raidLoja', 'trocaMissao', 'bencao', 'bagLoja', 'hunt', 'bauBoss']
  /** Continuam mesmo com o jogador clicando na página. */
  const COLETA = ['raid', 'chao', 'raro', 'furia', 'vendaDoJogo', 'aberturaDoJogo', 'bau', 'bauSub', 'bauCampeao', 'bags', 'missoes']

  /** O mesmo comando muitas vezes em pouco tempo: o jogo aceita e nada muda (ou o formato mudou). */
  function repetiuDemais(chave, t) {
    repetidos = repetidos.filter((r) => t - r.em < REPETE_JANELA_MS)
    return repetidos.filter((r) => r.chave === chave).length >= REPETE_MAX
  }

  /**
   * O próximo comando: { regra, cmd, mem, diz } (mem = o que muda na memória se o jogo aceitar; diz = o que fez, quando a
   * frase() não sabe), ou null. O mesmo comando só sai duas vezes seguidas se nenhuma outra parte tiver o que fazer: uma
   * parte presa não deixa as de baixo esperando.
   */
  function proximo(x) {
    let deNovo = null
    for (const regra of ORDEM) {
      if (OPCAO[regra] && !x.cfg[OPCAO[regra]]) continue
      if ((bloqueadas[regra] || 0) > x.t || (x.pausado && !COLETA.includes(regra))) continue
      let r = null
      try { r = REGRAS[regra](x) } catch (err) { quebrou(regra, err, x.t); continue }
      if (!r) continue
      const { cmd, mem: muda, diz } = 'cmd' in r ? r : { cmd: r }
      if (!cmd) { Object.assign(x.mem, muda); continue }
      const chave = JSON.stringify(cmd)
      if (repetiuDemais(chave, x.t)) { bloqueadas[regra] = x.t + REPETE_BLOQUEIO_MS; continue }
      const a = { regra, cmd, mem: muda, diz }
      if (repetidos.length && repetidos[repetidos.length - 1].chave === chave) { deNovo = deNovo || a; continue }
      return a
    }
    return deNovo
  }

  // ---------- mandar para o jogo ----------

  /**
   * Estes o jogo sorteia no servidor e, pelo botão, mostra a cena de abertura, abre o painel de achados e troca a aba
   * para a Bolsa a cada bag. RI.mandaOSorteio manda o mesmo comando sem nada disso.
   */
  const SEM_CENA = ['abrir_bag', 'abrir_bau_de_espera', 'abrir_bau_de_sub', 'abrir_bau_do_campeao', 'receber_missoes']

  function manda(RI, a, t) {
    const pedido = (esperando = { regra: a.regra, em: t })
    repetidos.push({ chave: JSON.stringify(a.cmd), em: t })
    const fim = (r) => {
      if (pedido.pronto) return
      pedido.pronto = true
      if (esperando === pedido) esperando = null
      try { respondeu(a, r, agora()) } catch (err) { console.warn('Rubinidle (Hub):', err) }
    }
    if (SEM_CENA.includes(a.cmd.tipo) && typeof RI.mandaOSorteio === 'function') {
      RI.mandaOSorteio(a.cmd, {
        chegou: (d) => {
          const ok = !!(d && d.ok)
          const r = { do_servidor: true, ok, motivo: (d && d.motivo) || (ok ? null : 'erro'), eventos: d && Array.isArray(d.eventos) ? d.eventos : [] }
          // Os mesmos ouvintes que o jogo chama pelo caminho do botão (o tutorial anda por eles).
          for (const f of lista(RI.ouvintesDeComando)) { try { f(a.cmd, r, RI.jogo) } catch { /* ouvinte do jogo */ } }
          for (const ev of r.eventos) olhaEvento(ev)
          fim(r)
        }
      })
      return
    }
    const r = RI.jogo.cmd(a.cmd, true)
    if (r && r.pendente && typeof r.quandoChegar === 'function') r.quandoChegar(fim)
    else fim(r)
  }

  /** Abriu lugar na bolsa: o que estava esperando por isso pode tentar já. */
  function abriuLugar() {
    mem.cheia = false
    for (const k of ['bau', 'bauSub', 'bauCampeao', 'bags', 'missoes']) { delete bloqueadas[k]; delete recusas[k] }
  }

  function respondeu(a, r, t) {
    if (!r || !r.ok) {
      const motivo = (r && r.motivo) || 'erro'
      const antes = recusas[a.regra]
      const n = antes && t - antes.em < ESPERA_RECUSA_MAX_MS * 2 ? antes.n + 1 : 1
      recusas[a.regra] = { n, em: t }
      bloqueadas[a.regra] = t + Math.min(ESPERA_RECUSA_MAX_MS, (ESPERA_RECUSA_MS[motivo] || ESPERA_RECUSA_PADRAO_MS) * 2 ** (n - 1))
      if (motivo === 'bolsa_cheia') { mem.cheia = true; if (!mem.cheiaDesde) mem.cheiaDesde = t }
      return
    }
    delete recusas[a.regra]
    if (a.mem) Object.assign(mem, a.mem)
    if (['resto', 'soTier', 'linha', 'valiosos'].includes(a.regra)) abriuLugar()
    if (['bau', 'bauSub', 'bauCampeao', 'bags'].includes(a.regra)) { mem.cheia = false; mem.cheiaDesde = 0; feito.abertos++ }
    if (a.regra === 'resto' || a.regra === 'soTier') feito[a.cmd.tipo.startsWith('vender') ? 'vendidos' : 'desmanchados'] += a.cmd.ids ? a.cmd.ids.length : 1
    if (a.regra === 'chao') feito.chao++
    if (a.regra === 'raro') feito.raros++
    if (a.regra === 'missoes') feito.missoes++
    if (a.regra === 'raid') feito.raids++
    ultimaMsg = frase(a)
    if (a.regra === 'transformar') alerta(ultimaMsg)
  }

  /** O que a automação fez, para a linha "Última ação" do editor. */
  function frase(a) {
    if (a.diz) return a.diz
    const c = a.cmd
    const itens = c.ids ? (c.ids.length === 1 ? '1 item' : `${c.ids.length} itens`) : ''
    const f = {
      raid: 'entrei na Raid', chao: `peguei ${NOME_EVENTO[eventoVisto] || 'o que caiu no chão'}`, raro: 'cliquei no monstro raro', furia: 'usei a Fúria',
      vendaDoJogo: 'ajustei o "Vender sozinho" do jogo', aberturaDoJogo: 'desliguei o "abrir sozinho" do jogo',
      bau: 'abri o baú', bauSub: 'abri o baú de sub', bauCampeao: 'abri o Baú do Campeão', bags: 'abri as bags', missoes: 'recebi as missões', trocaMissao: 'troquei uma missão do dia',
      espacoHeroi: 'comprei um espaço de herói',
      heroi: `pus ${c.vocacao} no grupo`, pontos: `gastei um ponto de ${c.vocacao}`, vestir: 'vesti o melhor', levarTier: 'passei o tier para o item novo',
      valiosos: 'vendi os itens de valor', resto: c.tipo === 'vender_lista' ? `vendi ${itens}` : `desmanchei ${itens}`, soTier: 'tirei um item com tier sem uso',
      linha: 'comprei uma linha da bolsa', legacy: 'acendi uma casa da Legacy', ordem: 'arrumei a ordem do grupo', pendente: 'escolhi o melhor status',
      pedra: 'usei uma Lucky Stone', transformar: 'transformei um Sanguine em Grand Sanguine', tier: 'tentei subir um tier',
      slot: 'sorteei um status', fraco: 'sorteei de novo um status fraco',
      vestirOutfit: `troquei a outfit de ${c.vocacao}`, loja: 'comprei na loja', raidLoja: 'comprei na loja da Raid', bencao: 'comprei uma bênção',
      bagLoja: 'comprei uma bag', bauBoss: a.mem && a.mem.viagem ? `fui buscar o Baú do boss na fase ${c.fase}` : `voltei para a fase ${c.fase}`
    }
    return f[a.regra] || ''
  }

  // ---------- avisos para o Hub ----------

  function reportar(tipo, texto) {
    try { if (G.idleHub) G.idleHub.report({ tipo, texto: 'Rubinidle: ' + texto }) } catch { /* sem Hub */ }
  }
  /** Vai para o Histórico. */
  function nota(texto) { ultimaMsg = texto; reportar('info', texto) }
  /** Vai para o Histórico e para as notificações. */
  function alerta(texto) { ultimaMsg = texto; reportar('alerta', texto) }

  let avisouQuebra = false
  /** Uma parte não entendeu o que o jogo mostrou: ela descansa, as outras seguem, e o usuário fica sabendo uma vez. */
  function quebrou(regra, err, t) {
    bloqueadas[regra] = t + REPETE_BLOQUEIO_MS
    console.warn(`Rubinidle (Hub): a parte "${regra}" falhou:`, err)
    if (avisouQuebra) return
    avisouQuebra = true
    alerta(`a parte "${regra}" da automação parou: o jogo pode ter mudado`)
  }

  const avisados = new Set()
  function deveAvisarItem(i) {
    if (cfg.avisoItem === 'desligado' || !i) return false
    return i.unico === true || grau(i.raridade) >= grau(cfg.avisoItem)
  }
  /** Eventos do jogo (pelo RI.aoEvento) e os das bags abertas sem cena. */
  function olhaEvento(ev) {
    if (!cfg.ligado || !ev || ev.tipo !== 'item' || ev.origem === 'bolsa' || !deveAvisarItem(ev.item) || avisados.has(ev.item.id)) return
    if (avisados.size > 300) avisados.clear()
    avisados.add(ev.item.id)
    alerta(`caiu ${ev.item.nome || nomeNaBolsa(ev.item.id) || 'um item'} (${ev.item.unico ? 'único, ' : ''}${NOME_GRADE[ev.item.raridade] || ev.item.raridade})`)
  }
  function nomeNaBolsa(id) {
    try {
      const v = janela().RI.jogo.v
      const i = v.bolsa.concat(vestidos(v)).find((q) => q.id === id)
      return i && i.nome
    } catch { return null }
  }

  let raidVista
  /** Resultado da Raid no Histórico (o que já estava lá quando a página abriu não conta). */
  function olhaRaid(v) {
    const u = v.raid && v.raid.ultima
    const id = u ? u.id : null
    if (raidVista !== undefined && id !== null && id !== raidVista && u.resultado !== 'nao_entrou') {
      nota(`Raid: ${u.venceu ? 'vitória' : 'o boss escapou'}${u.lugar ? `, ${u.lugar}º em dano` : ''}`)
    }
    raidVista = id
  }

  let avisouBolsa = -Infinity
  function olhaBolsa(t) {
    if (!mem.cheiaDesde || t - mem.cheiaDesde < BOLSA_CHEIA_MS || t - avisouBolsa < REAVISAR_BOLSA_MS) return
    avisouBolsa = t
    alerta('a bolsa está cheia e as bags pararam de abrir (com a fila delas cheia, o jogo também segura o boss): libere espaço ou deixe a automação vender o que sobra')
  }

  // ---------- a live ----------

  const live = { noAr: null, baus: new Map(), avisadas: new Set(), pedindo: false }
  function avisarUmaVez(chave, texto) {
    if (!cfg.avisoLive || live.avisadas.has(chave)) return
    live.avisadas.add(chave)
    alerta(texto)
  }
  function passoLive(srv, t) {
    const l = srv && typeof srv.live === 'function' ? srv.live() : null
    if (!l) return
    const noAr = !!l.ligada
    if (cfg.avisoLive && live.noAr !== null && noAr !== live.noAr) nota(noAr ? 'a live do Rubini começou' : 'a live do Rubini acabou')
    live.noAr = noAr
    const idade = l.recebido_em ? (t - l.recebido_em) / 1000 : 0
    const valendo = (q) => !!q && q.id != null && (typeof q.resta_s !== 'number' || q.resta_s - idade > 0)
    if (cfg.bauLive && valendo(l.bau) && !l.bau.pego) pegarBau(srv, String(l.bau.id), t)
    // Estas duas são para uma pessoa: a palavra só aparece no vídeo, e a pergunta quer saber se há alguém olhando.
    if (valendo(l.palavra) && !l.palavra.acertou) avisarUmaVez('palavra:' + l.palavra.id, 'tem Palavra da live valendo: ela aparece no vídeo da Twitch e se digita no jogo')
    if (l.prova && l.prova.id != null) avisarUmaVez('prova:' + l.prova.id, 'o jogo perguntou "Ainda está aí?": clique em confirmar na conta para continuar ganhando os pontos da live')
  }
  function pegarBau(srv, id, t) {
    let p = live.baus.get(id)
    if (!p) live.baus.set(id, (p = { n: 0, em: t + Math.random() * LIVE_SORTEIO_MS }))
    if (live.pedindo || p.n >= LIVE_TENTATIVAS || t < p.em) return
    p.n++
    p.em = t + LIVE_ESPERA_MS
    live.pedindo = true
    Promise.resolve(srv.pegaOBau(id)).then((r) => {
      live.pedindo = false
      if (!r || (!r.ok && r.motivo !== 'ja_pegou')) return
      p.n = LIVE_TENTATIVAS
      if (!r.ok) return
      feito.live++
      nota('peguei o Baú da live' + (r.ganhou > 0 ? ` (+${r.ganhou} pontos)` : ''))
    }).catch(() => { live.pedindo = false })
  }

  // ---------- conta fora da tela: o jogo só anda quando chega o pulso do servidor ----------

  const evento = { em: Infinity, vistos: null }
  let eventoVisto = null
  /** O relógio do último estado que chegou, e quando ele chegou (ou foi pedido). */
  const recebido = { relogio: null, em: -Infinity }
  /**
   * O que cai na faixa some em 30 s. O pulso normal (20 s) sempre o vê; se o servidor espaçar os pulsos, um estado mais
   * velho que ESTADO_VELHO_MS na hora do próximo evento faz a página pedir outro.
   */
  function vigiaEvento(RI, j, t) {
    const ev = j.v.eventos
    if (!cfg.chao || !ev || ev.ligado === false) return
    const relogio = num(j.e && j.e.contadores && j.e.contadores.tempo_de_jogo_s)
    if (relogio !== recebido.relogio) { recebido.relogio = relogio; recebido.em = t }
    if (ev.vistos !== evento.vistos) { evento.vistos = ev.vistos; evento.em = Infinity }
    if (ev.ativo) { eventoVisto = ev.ativo.tipo; return }
    evento.em = Math.min(evento.em, t + num(ev.proximo_em_s) * 1000)
    if (t < evento.em || t - recebido.em < ESTADO_VELHO_MS || typeof RI.pedeUmPulso !== 'function') return
    recebido.em = t
    RI.pedeUmPulso()
  }

  let voltaDesde = 0, recomecoDesde = 0
  function fecharPaineis(j, srv, t) {
    if (pausado(t)) return
    // O jogo zerou para todos: o painel fica por cima até alguém clicar, e segura os presentes atrás dele.
    if (!srv || typeof srv.recomecou !== 'function' || !(srv.recomecou() > 0)) recomecoDesde = 0
    else if (!recomecoDesde) recomecoDesde = t
    else if (t - recomecoDesde > PAINEL_MS && typeof srv.viuORecomeco === 'function') {
      recomecoDesde = 0
      srv.viuORecomeco()
      nota('o jogo recomeçou do zero para todos (temporada ou versão nova)')
    }
    if (!j.v.resumo_de_volta) voltaDesde = 0
    else if (!voltaDesde) voltaDesde = t
    else if (t - voltaDesde > PAINEL_MS && typeof j.fechaVolta === 'function') { voltaDesde = 0; j.fechaVolta() }
    const achado = j.ui && j.ui.achado
    if (achado && t - (achado.mostrado_em || 0) > PAINEL_MS && typeof j.fechaAchado === 'function') j.fechaAchado()
  }

  // ---------- entrar de novo pela Twitch ----------

  const lerLocal = (k) => { try { return G.localStorage.getItem(k) } catch { return null } }
  const gravarLocal = (k, v) => { try { if (v === null) G.localStorage.removeItem(k); else G.localStorage.setItem(k, v) } catch { /* página sem localStorage */ } }
  let loginDesde = 0, avisouLogin = false
  /** A sessão do jogo caiu: a Twitch da conta costuma continuar logada, então o botão "entrar" do jogo resolve sozinho. */
  function passoLogin(w, t) {
    if (!loginDesde) loginDesde = t
    if (!cfg.entrar || !lerLocal(CHAVE_ENTROU)) {
      if (t - loginDesde > LOGIN_AVISO_MS && !avisouLogin) { avisouLogin = true; alerta('a conta está na tela de login: entre com a Twitch nela para a automação começar') }
      return
    }
    let v = {}
    try { v = JSON.parse(lerLocal(CHAVE_VOLTA)) || {} } catch { /* começa de novo */ }
    if (v.em && t - v.em < ENTRAR_ESPERA_MS) return
    const botao = w.document.getElementById('portao-login-entrar')
    if (!botao) return
    const n = num(v.n) + 1
    gravarLocal(CHAVE_VOLTA, JSON.stringify({ em: t, n }))
    if (n === 1) alerta('a sessão do jogo caiu: entrando de novo com a Twitch (se a conta parar na tela da Twitch, entre por lá)')
    else if (n === 2) alerta('não consegui voltar para o jogo sozinho: entre com a Twitch nesta conta')
    botao.click()
  }
  let marcouEntrou = false
  function entrou() {
    loginDesde = 0
    avisouLogin = false
    if (marcouEntrou) return
    marcouEntrou = true
    gravarLocal(CHAVE_ENTROU, '1')
    gravarLocal(CHAVE_VOLTA, null)
  }

  // ---------- a sessão para o Resumo do Hub ----------

  const sessao = { soma: null, antes: null, gravadaEm: -Infinity }
  function nickDoSite(w) {
    try { const s = w.SITE.sessao.estado(); return s && s.de_verdade && typeof s.nick === 'string' ? s.nick : undefined } catch { return undefined }
  }
  /**
   * O jogo não guarda uma sessão. Moedas e XP caem (compra, level novo), então cada leitura soma só o que entrou desde a
   * anterior. A primeira leitura, e as que mostram o resumo de volta, são só ponto de partida: o que rendeu com o jogo
   * fechado não conta.
   */
  function somaSessao(w, j, t) {
    const v = j.v, c = j.e.contadores
    if (!c) return
    const le = { tempo: num(c.tempo_de_jogo_s), lendas: num(c.legendary_encontrados), monstros: num(v.conta.monstros), moedas: num(v.conta.moedas), herois: {} }
    for (const voc of Object.keys(v.herois)) {
      const h = v.herois[voc]
      if (h) le.herois[voc] = { level: num(h.level), xp: num(h.xp), cheio: num(h.xp_do_level) }
    }
    if (!sessao.soma) {
      let g = null
      try { g = JSON.parse(lerLocal(CHAVE_SESSAO)) } catch { /* começa outra */ }
      sessao.soma = g && g.ri === 1 && t - num(g.em) < SESSAO_PARADA_MS ? g : { ri: 1, ms: 0, xpTreinador: 0, gold: 0, abates: 0, shinies: 0 }
    }
    const s = sessao.soma, a = sessao.antes
    if (v.resumo_de_volta) sessao.antes = null
    else if (!a || a.tempo - le.tempo > RELOGIO_VOLTA_S) sessao.antes = le
    else if (le.tempo > a.tempo) {
      // Relógio igual ou um pouco atrás (o servidor corrigiu a página): espera passar do que já foi contado.
      sessao.antes = le
      const dt = le.tempo - a.tempo
      s.ms = num(s.ms) + Math.round(dt * 1000)
      s.abates = num(s.abates) + Math.max(0, le.monstros - a.monstros)
      s.shinies = num(s.shinies) + Math.max(0, le.lendas - a.lendas)
      // Gastou mais do que entrou: vale a renda que o jogo estima para o intervalo.
      s.gold = num(s.gold) + (le.moedas >= a.moedas ? le.moedas - a.moedas : num(v.renda_por_minuto) / 60 * dt)
      for (const voc of Object.keys(le.herois)) {
        const h = le.herois[voc], q = a.herois[voc]
        if (q && h.level >= q.level) s.xpTreinador = num(s.xpTreinador) + Math.max(0, h.level === q.level ? h.xp - q.xp : q.cheio - q.xp + h.xp)
      }
    }
    if (t - sessao.gravadaEm < FREIO_ESTADO_MS) return
    sessao.gravadaEm = t
    gravarLocal(CHAVE_SESSAO, JSON.stringify(Object.assign(s, { em: t, nivel: num(v.level_da_conta), nick: nickDoSite(w) })))
  }

  // ---------- o que o editor do Hub mostra ----------

  let publicado = '', publicadoEm = -Infinity, situacaoPublicada = ''
  function publicar(j, t) {
    const est = { situacao, live: live.noAr === true, feito: { ...feito } }
    if (ultimaMsg) est.msg = ultimaMsg
    try {
      const v = j && j.v
      if (v) {
        Object.assign(est, { fase: num(v.fase.atual), faseMaxima: num(v.fase.maxima), power: Math.round(num(v.parede.forca)), level: num(v.level_da_conta),
          moedas: Math.floor(num(v.conta.moedas)), po: Math.floor(num(v.conta.po)) })
        if (v.parede.melhor_fase) est.indicada = v.parede.melhor_fase
        if (v.parede.garra_fase) {
          Object.assign(est, { garra: num(v.parede.garra), garraDe: num(v.parede.garra_de) })
          if (v.parede.garra_parada) est.garraParada = true
        }
      }
    } catch { /* o jogo mudou de formato: publica o que deu */ }
    const s = JSON.stringify(est)
    if (s === publicado || (situacao === situacaoPublicada && t - publicadoEm < FREIO_ESTADO_MS)) return
    publicado = s; publicadoEm = t; situacaoPublicada = situacao
    est.em = t
    try { chrome.storage.local.set({ [CHAVE_ESTADO]: est }) } catch { /* Hub recarregado */ }
  }

  // ---------- o laço ----------

  /** A janela do jogo: a própria página, ou o quadro onde a /jogos/ do site a embute. */
  function janela() {
    if (G.RI && G.RI.jogo) return G
    try {
      const q = G.document.querySelector('iframe.jogo-quadro')
      if (q && q.contentWindow && q.contentWindow.SITE) return q.contentWindow
    } catch { /* outra origem ou página sem quadro */ }
    return G
  }
  const ouvidos = new Set()
  function ouvir(RI) {
    if (ouvidos.has(RI) || typeof RI.aoEvento !== 'function') return
    ouvidos.add(RI)
    RI.aoEvento((ev) => { try { olhaEvento(ev) } catch { /* evento de formato novo */ } })
  }

  function ciclo() {
    const t = agora()
    const w = janela()
    const RI = w.RI || {}, j = RI.jogo
    const srv = w.SITE && w.SITE.jogoNoServidor
    const modo = srv && typeof srv.modo === 'function' ? srv.modo() : 'desligado'
    // 'desligado' com o jogo aberto = o site rodando sem servidor (o jogo guarda tudo no navegador).
    situacao = modo === 'sem_login' || modo === 'sessao_caiu' ? 'login' : j && j.v && !j.parado && (modo === 'servidor' || modo === 'desligado') ? 'jogando' : 'espera'
    const presos = situacao === 'jogando' && srv && typeof srv._fila === 'function' ? srv._fila().length : 0
    if (!presos) filaDesde = 0
    else if (!filaDesde) filaDesde = t
    publicar(j, t)
    if (situacao === 'jogando') { try { somaSessao(w, j, t) } catch { /* o jogo mudou de formato: fica sem o Resumo */ } }
    if (!cfgLida || !cfg.ligado) return
    if (situacao === 'login') return passoLogin(w, t)
    if (situacao !== 'jogando') return
    if (modo === 'servidor') entrou()
    ouvir(RI)
    passoLive(srv, t)
    olhaRaid(j.v)
    olhaBolsa(t)
    vigiaEvento(RI, j, t)
    fecharPaineis(j, srv, t)
    if (!(j.v.golpe && j.v.golpe.pronto)) mem.furiaDesde = 0
    else if (!mem.furiaDesde) mem.furiaDesde = t
    // Um comando por vez: a resposta traz o estado novo, e só com ele dá para decidir o próximo.
    if (presos || esperando) return
    const a = proximo({ v: j.v, e: j.e, N: j.N, cfg, mem, t, pausado: pausado(t), meta: srv && typeof srv.metaDaLive === 'function' ? srv.metaDaLive() : null })
    if (a) manda(RI, a, t)
  }
  let falhasSeguidas = 0
  function laco() {
    try { ciclo(); falhasSeguidas = 0 } catch (err) {
      if (!falhasSeguidas++) console.warn('Rubinidle (Hub):', err)
    }
    setTimeout(laco, PASSO_MS)
  }

  // ---------- pulso para o Hub (MonitorPulso) ----------

  let semJogoDesde = 0
  /** Na tela de login não há o que vigiar: recarregar não ajuda. */
  function pulso() {
    const t = agora()
    const ativo = cfgLida && cfg.ligado && situacao !== 'login'
    const preso = !!filaDesde && t - filaDesde > FILA_PRESA_MS
    if (!ativo || (situacao === 'jogando' && !preso && falhasSeguidas < 30)) semJogoDesde = 0
    else if (!semJogoDesde) semJogoDesde = t
    try { chrome.storage.local.set({ [CHAVE_PULSO]: { em: t, ativo, semJogoDesde } }) } catch { /* Hub recarregado */ }
  }
  function lacoPulso() { pulso(); setTimeout(lacoPulso, PULSO_MS) }

  try {
    chrome.storage.local.get(CHAVE_CFG).then((r) => { if (!cfgLida) cfg = normalizar(r && r[CHAVE_CFG]); cfgLida = true })
      .catch(() => { /* sem o Hub não há como saber o que o usuário desligou: fica parado */ })
    chrome.storage.onChanged.addListener((ch) => {
      if (!ch || !ch[CHAVE_CFG]) return
      cfg = normalizar(ch[CHAVE_CFG].newValue)
      cfgLida = true
    })
  } catch { /* sem storage: parado */ }
  try {
    G.document.addEventListener('pointerdown', (e) => { if (e && e.isTrusted) mexeuEm = agora() }, true)
  } catch { /* sem document */ }
  setTimeout(laco, PASSO_MS)
  setTimeout(lacoPulso, PULSO_MS / 2)

  G.__bogoRI = { _interno: { normalizar, ordemDosRamos, memVazia, proximo, pausado, ciclo, REGRAS, ORDEM, OPCAO, cfg: () => cfg, mem: () => mem } }
})()
