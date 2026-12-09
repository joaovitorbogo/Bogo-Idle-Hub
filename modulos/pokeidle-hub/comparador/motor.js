// Comparador PvE — o motor (sem tela).
//
// Porte fiel do "Comparador de melhoria PvE" (comparador.html): o poder PvE no nível
// (`PokeIdlePvePower.calcular/normalizar`, a fórmula do `shared/ginasios.mjs` do jogo), a comparação
// dos dois lados no mesmo nível (`PokeIdleComparator.compare`) e a leitura da ficha (`parseFicha`,
// `validate`). As contas e as mensagens são as de lá; o teste `tests/main/comparador-motor.test.ts`
// roda o motor original e este com as fichas de exemplo e confere o mesmo poder.
//
// O que muda é a origem do catálogo: em vez dos 630 KB de `window.PI_ESPECIES` copiados na página,
// as espécies vêm do catálogo que `PIH.carregarJogo()` monta AO VIVO dos JSONs do jogo, convertidas
// por `especieDoJogo` para o formato compacto que o motor lê ({ id, n, t, b, m }).
(function (root) {
  'use strict';
  const PIH = (root.__pokeidleHunt ??= {});
  if (PIH.comparadorMotor) return;

  const STATS = ['hp', 'atk', 'def', 'spAtk', 'spDef', 'speed'];
  const ROTULOS = [['HP', 'hp'], ['ATK', 'atk'], ['DEF', 'def'], ['SP.ATK', 'spAtk'], ['SP.DEF', 'spDef'], ['SPD', 'speed']];

  // ---- poder PvE no nível (PokeIdlePvePower) ----------------------------------------------
  // A lista de lendários/míticos do comparador original. Na página do jogo a tela troca pela
  // função do próprio jogo (`ehLendarioOuMitico`, de `shared/mistico.mjs`) quando ela carrega.
  const LENDARIOS = new Set([144, 145, 146, 150, 243, 244, 245, 249, 250, 151, 251, 494, 377, 378, 379, 380, 381, 382, 383, 384, 480, 481, 482, 483, 484, 485, 486, 487, 488, 638, 639, 640, 641, 642, 643, 644, 645, 646, 716, 717, 718, 785, 786, 787, 788, 789, 790, 791, 792, 793, 794, 795, 796, 797, 798, 799, 800, 803, 804, 805, 806, 888, 889, 890, 891, 892, 894, 895, 896, 897, 898, 905, 1001, 1002, 1003, 1004, 1007, 1008, 1009, 1010, 1014, 1015, 1016, 1017, 1020, 1021, 1022, 1023, 1024, 385, 386, 489, 490, 491, 492, 493, 647, 648, 649, 719, 720, 721, 801, 802, 807, 808, 809, 893, 1025]);
  const lendarioPadrao = (id) => LENDARIOS.has(id >= 13000 ? id % 1000 : id >= 3000 && id < 4000 ? id - 3000 : id);
  const ligado = (v) => v === true || v === 1 || v === 'true';

  /**
   * Stats, golpe escolhido e poder PvE de `p` no nível `p.level`, com a espécie `e` no formato compacto.
   * `opcoes.ehLendario(id)` troca a lista de lendários. Devolve null com dados inválidos (como o original).
   */
  function calcular(p, e, opcoes = {}) {
    if (!p || !e || !Array.isArray(e.b) || e.b.length !== 6 || !e.b.every(Number.isFinite) || !Number.isInteger(p.level) || p.level < 1 || p.level > 9999
      || !Number.isInteger(p.potencia) || p.potencia < 1 || p.potencia > 5 || !Number.isFinite(p.quality) || p.quality < 0.8 || p.quality > 1.8
      || !STATS.every((k) => Number.isInteger(p.ivs?.[k]) && p.ivs[k] >= 1 && p.ivs[k] <= 32)) return null;
    let refino = p.refino;
    if (typeof refino === 'string') { try { refino = JSON.parse(refino); } catch { return null; } }
    const lendario = opcoes.ehLendario ?? lendarioPadrao;
    const mult = [1, 1.05, 1.1, 1.25, 2][p.potencia - 1] * (ligado(p.shiny) ? 3 : 1) * (lendario(e.id) ? 4 : 1);
    const stats = {};
    for (const [i, k] of STATS.entries()) {
      const ref = k === 'speed' ? 0 : Math.max(0, Math.min(9999, Math.floor(Number(refino?.[k]) || 0)));
      stats[k] = Math.round((e.b[i] + ref + 2 * p.ivs[k]) * (p.level / 100) * Math.pow(p.quality, k === 'hp' || k === 'speed' ? 0.95 : 0.8) * mult);
    }
    const basico = { name: 'Investida', power: 30, cooldownMs: 2000, category: 'PHYSICAL' };
    const golpes = (e.m || []).filter((m) => (m[5] ?? 1) <= p.level)
      .map((m) => ({ name: m[0], type: m[1], category: m[2] === 1 ? 'SPECIAL' : 'PHYSICAL', power: m[3], cooldownMs: m[4] }));
    // TM elemental: 2800 de poder e 60 s de recarga (shared/tm-elemental.mjs). O original sempre a
    // trata como especial; `tmFisico` (só o pokémon em campo informa) segue a regra do jogo.
    if (p.tmElemental) golpes.push({ name: `TM ${p.tmElemental}`, type: p.tmElemental, category: p.tmFisico === true ? 'PHYSICAL' : 'SPECIAL', power: 2800, cooldownMs: 60000 });
    const tipos = e.t || [];
    let golpe = basico, melhor = -1;
    for (const g of golpes) {
      const especial = g.category === 'SPECIAL';
      const atk = especial ? stats.spAtk : stats.atk, def = especial ? stats.spDef : stats.def, stab = tipos.includes(g.type) ? 1.5 : 1;
      const nota = (((2 * p.level / 5 + 2) * (g.power ?? 0) * (atk / Math.max(1, def))) / 50 + 2) * stab;
      if (nota > melhor) { melhor = nota; golpe = g; }
    }
    const dps = ((2 * p.level / 5 + 2) * (golpe.power ?? 30) * Math.max(stats.atk, stats.spAtk)) / 50 / (Math.max(400, golpe.cooldownMs ?? 2000) / 1000);
    const hpCombate = Math.max(24, Math.round(stats.hp * 12));
    const power = Math.max(1, Math.round(dps * hpCombate * ((stats.def + stats.spDef) / 2) / 1e7));
    return { power, stats, combatHP: hpCombate, move: golpe.name };
  }

  /** O poder no nível 100 (referência do original), com o atual ao lado. */
  function normalizar(p, e, opcoes = {}) {
    const atual = calcular(p, e, opcoes);
    if (!atual) return null;
    const norm = p.level === 100 ? atual : calcular({ ...p, level: 100 }, e, opcoes);
    return { ...norm, referenceLevel: 100, currentPower: atual.power, currentLevel: p.level, currentMove: atual.move };
  }

  // ---- os dois lados no mesmo nível (PokeIdleComparator) ----------------------------------
  /** Um lado da comparação projetado no nível `nivel`. `especie` é a do catálogo (formato compacto). */
  function ladoNoNivel(raw, nivel, especie, opcoes = {}) {
    if (!raw || !Number.isInteger(Number(raw.speciesId)) || Number(raw.speciesId) < 1) throw Error('Espécie não identificada.');
    if (!especie || !Array.isArray(especie.b) || especie.b.length !== 6) throw Error('Base da espécie não está no catálogo.');
    if (!Number.isInteger(Number(raw.potency)) || Number(raw.potency) < 1 || Number(raw.potency) > 5) throw Error('Potência ausente ou inválida.');
    if (!Number.isFinite(Number(raw.quality)) || Number(raw.quality) < 0.8 || Number(raw.quality) > 1.8) throw Error('Qualidade ausente ou inválida.');
    if (typeof raw.shiny !== 'boolean') throw Error('Estado shiny não identificado.');
    if (!raw.ivs || !STATS.every((k) => Number.isInteger(Number(raw.ivs[k])) && Number(raw.ivs[k]) >= 1 && Number(raw.ivs[k]) <= 32)) throw Error('Os seis IVs individuais não foram recebidos.');
    const refino = {};
    for (const k of STATS) {
      const n = Number(raw.refino?.[k] ?? 0);
      if (!Number.isFinite(n) || n < 0 || n > 9999) throw Error('Refino inválido.');
      refino[k] = Math.floor(n);
    }
    const entrada = {
      level: nivel, potencia: Number(raw.potency), quality: Number(raw.quality), shiny: raw.shiny,
      ivs: Object.fromEntries(STATS.map((k) => [k, Number(raw.ivs[k])])), refino,
      tmElemental: typeof raw.tmElemental === 'string' ? raw.tmElemental : null, tmFisico: raw.tmFisico === true,
    };
    const r = calcular(entrada, especie, opcoes);
    if (!r) throw Error('Não foi possível projetar os stats.');
    // A recarga dos golpes cai com o Speed base e o IV de SPD (shared/cooldown-golpes.mjs): até 7%.
    const speedBase = Number(especie.b[5]) || 0;
    const potencial = Math.min(7, speedBase <= 120 ? speedBase / 20 : 6 + (speedBase - 120) / 40);
    const descontoPct = potencial * (entrada.ivs.speed / 32);
    return {
      name: String(raw.displayName || raw.name || especie.n), speciesId: especie.id, look: especie.look ?? null,
      level: nivel, types: Array.isArray(especie.t) ? especie.t : [], refino, stats: r.stats,
      totalStats: STATS.reduce((s, k) => s + (Number(r.stats[k]) || 0), 0),
      ivTotal: Object.values(entrada.ivs).reduce((s, v) => s + v, 0), combatHP: r.combatHP, power: r.power,
      powerWithMoveCooldown: Math.round(r.power / (1 - descontoPct / 100)), bestMove: r.move, cooldownDiscountPct: descontoPct,
      ivs: entrada.ivs, potency: entrada.potencia, quality: entrada.quality, shiny: entrada.shiny,
    };
  }

  /**
   * Os dois lados no nível `level`: `especieDe(id)` acha a espécie no catálogo.
   * `powerDeltaPct` = quanto B está acima (+) ou abaixo (−) de A, com a recarga incluída.
   */
  function comparar({ a, b, level }, especieDe, opcoes = {}) {
    const nivel = Number(level);
    if (!Number.isInteger(nivel) || nivel < 1 || nivel > 9999) throw Error('Escolha um nível entre 1 e 9.999.');
    const lado = (raw, rotulo) => {
      try { return ladoNoNivel(raw, nivel, especieDe(Number(raw?.speciesId)), opcoes); } catch (err) { throw Error(`${rotulo}: ${err.message}`); }
    };
    const ladoA = lado(a, 'Pokémon A');
    const ladoB = lado(b, 'Pokémon B');
    return {
      ok: true, level: nivel, a: ladoA, b: ladoB,
      powerDeltaPct: ladoA.powerWithMoveCooldown > 0 ? (ladoB.powerWithMoveCooldown / ladoA.powerWithMoveCooldown - 1) * 100 : null,
    };
  }

  // ---- catálogo -----------------------------------------------------------------------------
  /**
   * Uma espécie do catálogo ao vivo (`(await PIH.carregarJogo()).especies`, formato do creatures.json
   * depois dos ajustes do cliente) no formato compacto do motor. Os valores dos golpes passam crus:
   * o motor tem os mesmos "padrões" do jogo (poder 0, recarga 2 s, aprendido no nível 1) para o que faltar.
   */
  function especieDoJogo(c) {
    if (!c || c.pokeId == null) return null;
    return {
      id: Number(c.pokeId),
      n: String(c.name ?? ''),
      t: [c.type1, c.type2].filter(Boolean),
      b: [c.baseHp, c.baseAtk, c.baseDef, c.baseSpAtk, c.baseSpDef, c.baseSpeed].map((v) => Number(v)),
      m: (c.attacks ?? []).map((a) => [a.name, a.type, a.category === 'SPECIAL' ? 1 : 0, a.power, a.cooldownMs, a.learnLevel ?? 1]),
      look: c.looktype ?? null,
    };
  }

  const norm = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

  /** Índice por id e por nome de uma lista de espécies compactas. */
  function criarCatalogo(lista) {
    const porId = new Map();
    const porNome = new Map();
    for (const e of lista) {
      if (!e) continue;
      porId.set(e.id, e);
      // O original acha o primeiro da lista com o nome: o mesmo aqui.
      const k = norm(e.n);
      if (k && !porNome.has(k)) porNome.set(k, e.id);
    }
    return {
      tamanho: porId.size,
      especie: (id) => porId.get(Number(id)) ?? null,
      /** O `speciesIdFor` do original: o número, se existe no catálogo; senão, o nome. */
      idDe(nome, id) {
        if (Number.isInteger(Number(id)) && porId.has(Number(id))) return Number(id);
        return porNome.get(norm(nome)) ?? null;
      },
      lista: () => [...porId.values()],
    };
  }

  // ---- a ficha colada (parseFicha / validate) -----------------------------------------------
  const APELIDOS = { hp: 'hp', atk: 'atk', attack: 'atk', def: 'def', defense: 'def', spatk: 'spAtk', spattack: 'spAtk', spdef: 'spDef', spdefense: 'spDef', speed: 'speed', spd: 'speed' };

  function numero(valor, decimal = false) {
    if (valor == null || valor === '') return null;
    let s = String(valor).trim().replace(/\s/g, '').replace(/[^\d,.-]/g, '');
    if (!s) return null;
    if (decimal) {
      if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
      else s = s.replace(',', '.');
    } else {
      s = s.replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.');
    }
    const r = Number(s);
    return Number.isFinite(r) ? r : null;
  }

  function normalizarObjeto(raw, catalogo) {
    if (raw.ficha && typeof raw.ficha === 'object') raw = raw.ficha;
    const ivRaw = raw.ivs || raw.IVs || raw.iv;
    const ivs = {};
    if (Array.isArray(ivRaw)) STATS.forEach((k, i) => { ivs[k] = numero(ivRaw[i]); });
    else if (ivRaw && typeof ivRaw === 'object') {
      for (const [k, v] of Object.entries(ivRaw)) { const m = APELIDOS[norm(k)]; if (m) ivs[m] = numero(v); }
    }
    const nomeEspecie = String(raw.speciesName || raw.species || raw.especie || raw.nome || raw.name || '').trim();
    const id = raw.speciesId ?? raw.especieId ?? raw.pokeId;
    const idNoNome = nomeEspecie.match(/#\s*(\d+)/);
    const speciesId = catalogo.idDe(nomeEspecie.replace(/\s*\(#\d+\).*/, '').split(/[—–-]/)[0].trim(), id ?? idNoNome?.[1]);
    const potenciaRaw = raw.potency ?? raw.potencia;
    const potenciaNoTexto = String(potenciaRaw ?? '').match(/[1-5]/);
    const tm = typeof raw.tmElemental === 'string' ? raw.tmElemental : typeof raw.tm?.elemental === 'string' ? raw.tm.elemental : null;
    return {
      name: String(raw.displayName || raw.apelido || raw.nickname || nomeEspecie.replace(/\s*\(#\d+\).*/, '').split(/[—–-]/)[0].trim() || 'Pokémon'),
      speciesId,
      level: numero(raw.level ?? raw.nivel),
      potency: numero(potenciaRaw) ?? (potenciaNoTexto ? Number(potenciaNoTexto[0]) : null),
      quality: numero(raw.quality ?? raw.qualidade, true),
      shiny: typeof raw.shiny === 'boolean' ? raw.shiny : /^(sim|yes|true|1)$/i.test(String(raw.shiny ?? '')) ? true : /^(não|nao|no|false|0)$/i.test(String(raw.shiny ?? '')) ? false : null,
      ivs,
      refino: raw.refino && typeof raw.refino === 'object' ? raw.refino : raw.refinoActual && typeof raw.refinoActual === 'object' ? raw.refinoActual : {},
      tmElemental: tm,
    };
  }

  /** A ficha Markdown do PokeIdle (ou um JSON) no objeto que o comparador lê. */
  function parseFicha(texto, catalogo) {
    const fonte = String(texto || '').replace(/^```(?:markdown|md|text|json)?\s*$/gim, '').replace(/^\s*>\s?/gm, '').trim();
    if (!fonte) throw Error('Cole uma ficha antes de comparar.');
    try { return normalizarObjeto(JSON.parse(fonte), catalogo); } catch (err) { if (!(err instanceof SyntaxError)) throw err; }
    const p = { name: '', speciesId: null, level: null, potency: null, quality: null, shiny: null, ivs: {}, refino: {}, tmElemental: null };
    let nasNotas = false;
    let colIv = null;
    let colRefino = null;
    for (const linha of fonte.split(/\r?\n/)) {
      const s = linha.trim().replace(/^```.*$/, '').replace(/^\s*>\s?/, '').replace(/^[-*•−–—]\s*/, '').trim();
      if (!s) continue;
      const titulo = s.match(/^#+\s*(.*)$/);
      if (titulo && norm(titulo[1]).startsWith('comoojogocalcula')) { nasNotas = true; continue; }
      if (nasNotas) continue;
      if (titulo && !p.name) p.name = titulo[1].split(/\s+[—–-]\s+(?=ficha\b)/i)[0].trim();

      const campo = s.match(/^([^:|]+?)\s*:\s*(.*)$/);
      if (campo) {
        const k = norm(campo[1]), v = campo[2].trim();
        if (k === 'especie' || k === 'species') {
          const idM = v.match(/#\s*(\d+)/);
          const limpo = v.replace(/\s*\(#\s*\d+\)/, '').split(/\s+[—–-]\s+/)[0].trim();
          p.name = limpo || p.name;
          if (idM) p.speciesId = Number(idM[1]);
        } else if (k === 'nivel' || k === 'level' || k === 'lvl') p.level = numero(v.match(/[\d.,]+/)?.[0]);
        else if (k === 'potencia' || k === 'potency') {
          const m = v.match(/^\s*(?:P\s*)?([1-5])(?:\s|$|\()/i);
          if (m) p.potency = Number(m[1]);
        } else if (k === 'qualidade' || k === 'quality' || k === 'q') p.quality = numero(v.match(/[\d.,]+/)?.[0], true);
        else if (k === 'shiny') {
          const resp = norm(v.trim().split(/\s+/)[0].replace(/[.,;!?]+$/, ''));
          if (['sim', 'yes', 'true', '1'].includes(resp)) p.shiny = true;
          else if (['nao', 'no', 'false', '0'].includes(resp)) p.shiny = false;
        } else if (k === 'tmelemental' || k === 'tm') p.tmElemental = v.split(/[,(]/)[0].trim() || null;
        else if (k === 'refino' || k === 'refinamento') {
          for (const item of v.split(/[;,]/)) { const r = item.match(/([A-Za-z. ]+)\s*\+\s*(\d+)/); if (r) { const st = APELIDOS[norm(r[1])]; if (st) p.refino[st] = Number(r[2]); } }
        }
      }
      if (s.startsWith('|')) {
        const cel = s.split('|').map((c) => c.trim()).filter(Boolean);
        const primeira = norm(cel[0] || '');
        if (primeira === 'stat' || primeira === 'atributo') {
          colIv = cel.findIndex((c) => /^iv/.test(norm(c)) && !norm(c).includes('total'));
          colRefino = cel.findIndex((c) => /^(?:refino|refinamento)\b/i.test(norm(c)));
          if (colIv < 0) colIv = 2; // fichas antigas, sem a coluna de refino
          continue;
        }
        if (cel.length >= 3 && !/^[-:]+$/.test(cel[0]) && !/^total$/i.test(cel[0])) {
          const k = APELIDOS[norm(cel[0])];
          if (k) {
            const iv = numero(cel[colIv ?? 2]);
            if (Number.isInteger(iv)) p.ivs[k] = iv;
            if (colRefino >= 0) {
              const ref = numero(cel[colRefino]);
              if (Number.isInteger(ref) && ref >= 0) p.refino[k] = ref;
            }
          }
        }
      }
      const ivLinha = s.match(/^(?:IV\s+)?(HP|ATK|DEF|SP\.?\s*ATK|SP\.?\s*DEF|SPD)\s*[:=]\s*(\d+)/i);
      if (ivLinha) { const st = APELIDOS[norm(ivLinha[1])], iv = s.match(/\bIV\s*[:=]?\s*(\d+)/i); if (st && iv) p.ivs[st] = Number(iv[1]); }
    }
    p.name = p.name.replace(/^#+\s*/, '').replace(/\s+—\s*ficha\b.*$/i, '').trim();
    p.speciesId = catalogo.idDe(p.name, p.speciesId);
    return p;
  }

  /** Lança um erro com tudo o que falta na ficha, como o original. */
  function validar(p, rotulo) {
    const faltam = [];
    if (!p.speciesId) faltam.push('espécie reconhecida');
    if (!Number.isInteger(p.level) || p.level < 1 || p.level > 9999) faltam.push('nível');
    if (!Number.isInteger(p.potency) || p.potency < 1 || p.potency > 5) faltam.push('potência P1–P5');
    if (!Number.isFinite(p.quality) || p.quality < 0.8 || p.quality > 1.8) faltam.push('qualidade entre 0,8 e 1,8');
    if (typeof p.shiny !== 'boolean') faltam.push('Shiny: sim/não');
    const semIv = STATS.filter((k) => !Number.isInteger(p.ivs[k]) || p.ivs[k] < 1 || p.ivs[k] > 32);
    if (semIv.length) faltam.push(`IVs individuais: ${semIv.map((k) => ROTULOS.find((x) => x[1] === k)[0]).join(', ')}`);
    if (faltam.length) throw Error(`${rotulo}: faltam ${faltam.join('; ')}.`);
  }

  // ---- o pokémon do jogo ----------------------------------------------------------------------
  /** Um pokémon de `estado.pokemons` (o que o jogo manda pelo WebSocket) no formato da ficha. */
  function pokemonDoJogo(pk) {
    if (!pk) return null;
    let refino = pk.refino;
    if (typeof refino === 'string') { try { refino = JSON.parse(refino); } catch { refino = null; } }
    const ivs = {};
    for (const k of STATS) ivs[k] = Number(pk.ivs?.[k]);
    return {
      name: String(pk.apelido || pk.nome || ''),
      speciesId: Number(pk.speciesId),
      level: Number(pk.level),
      potency: Number(pk.potencia ?? 1),
      quality: Number(pk.quality ?? pk.qualidade),
      shiny: !!pk.shiny,
      ivs,
      refino: refino && typeof refino === 'object' ? refino : {},
      tmElemental: typeof pk.tmElemental === 'string' && pk.tmElemental ? pk.tmElemental : null,
      tmFisico: pk.tmFisico === true,
    };
  }

  // ---- a lista "Da conta" ordenada ------------------------------------------------------------
  /**
   * Os pokémon da conta (de `estado.pokemons`) ordenados por `criterio`: 'poder' (poder PvE estimado com a recarga,
   * o número que o comparador usa), 'nivel', 'nota' (qualidade), 'iv' (soma dos IVs) ou 'nome'. O poder é o de todos
   * no MESMO nível, como na comparação: o `nivel` dado (o da comparação) ou, em branco, o maior nível da conta. Quem
   * não dá para calcular (espécie fora do catálogo, dados incompletos) fica com poder null e vai para o fim nos dois
   * sentidos. Empate: pelo nome. Devolve `[{ pk, poder }]` (poder só no critério 'poder') com `.nivel` = o nível usado.
   */
  function ordenarConta(pokemons, { criterio = 'poder', desc = true, especieDe, nivel, opcoes } = {}) {
    const nome = (pk) => String(pk.apelido || pk.nome || '');
    const ivTotal = (pk) => STATS.reduce((s, k) => s + (Number(pk.ivs?.[k]) || 0), 0);
    const nivelUsado = Number(nivel) || (pokemons ?? []).reduce((m, pk) => Math.max(m, Math.floor(Number(pk.level)) || 0), 0) || 1;
    const poderDe = (pk) => {
      if (typeof especieDe !== 'function') return null;
      try {
        const raw = pokemonDoJogo(pk);
        const v = ladoNoNivel(raw, nivelUsado, especieDe(raw.speciesId), opcoes).powerWithMoveCooldown;
        return Number.isFinite(v) ? v : null;
      } catch { return null; }
    };
    const valor = {
      poder: (x) => x.poder,
      nivel: (x) => Number(x.pk.level) || 0,
      nota: (x) => Number(x.pk.quality ?? x.pk.qualidade) || 0,
      iv: (x) => ivTotal(x.pk),
    }[criterio];
    const lista = (pokemons ?? []).map((pk) => ({ pk, poder: criterio === 'poder' ? poderDe(pk) : null }));
    const porNome = (a, b) => nome(a.pk).localeCompare(nome(b.pk), 'pt-BR');
    lista.sort((a, b) => {
      if (!valor) return desc ? porNome(b, a) : porNome(a, b);
      const va = valor(a); const vb = valor(b);
      if (va == null || vb == null) return va == null && vb == null ? porNome(a, b) : va == null ? 1 : -1;
      return (desc ? vb - va : va - vb) || porNome(a, b);
    });
    lista.nivel = nivelUsado;
    return lista;
  }

  PIH.comparadorMotor = {
    ordenarConta,
    STATS, ROTULOS, LENDARIOS, lendarioPadrao,
    calcular, normalizar, ladoNoNivel, comparar,
    especieDoJogo, criarCatalogo, parseFicha, validar, pokemonDoJogo, numero,
  };
})(globalThis);
