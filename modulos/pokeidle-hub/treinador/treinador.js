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

  // ---------- passos ----------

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
      pronto: () => pronto
    }
  }
})()
