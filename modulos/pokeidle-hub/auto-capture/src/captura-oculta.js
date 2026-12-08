// Auto capturar com a aba oculta ou minimizada.
//
// Com a aba escondida o jogo não redesenha a lista de capturáveis (timer limitado a 1/s ou 1/min),
// então não há botão para o content.js clicar. O socket, porém, continua entregando pacotes; aqui
// cada pacote `campo` decide se vale arremessar bola, falando direto com o servidor
// (`ball.throw`, o mesmo comando do clique). Só age com `document.hidden`: à vista, quem captura
// é o clicador do content.js, que imita o clique do jogador.
//
// O content.js (mundo isolado) avisa se o Auto capturar está ligado pelos atributos
// `data-pih-captura` e `data-pih-intervalo` do <html>.
(function (root) {
  'use strict';
  const PIH = (root.__pokeidleHunt ??= {});
  if (PIH.capturaOculta) return;
  PIH.capturaOculta = true;

  const TEMPO_CHAO_MS = 30000;
  const TEMPO_MINIMO_MS = TEMPO_CHAO_MS * 0.04; // abaixo disso o pokémon está sumindo
  const COOLDOWN_SLOT_MS = 2200;
  const BLOQUEIO_AVISO_MS = 6000;

  let welcome = null;
  let eu = null;
  const corpos = new Map(); // slot -> { expiraEm }
  const ate = new Map();    // slot -> até quando fica de fora
  let ultimoSlot = null;
  let proximoEm = 0;

  PIH.on('welcome', (m) => { welcome = m; corpos.clear(); });
  PIH.on('estado', (e) => { eu = e; });
  PIH.on('campo.init', () => { corpos.clear(); });
  PIH.on('campo', (m) => {
    const agora = Date.now();
    for (const mob of m.mobs ?? []) {
      if (mob.x !== undefined && !mob.x) { corpos.delete(mob.s); continue; }
      const c = corpos.get(mob.s);
      if (mob.x) {
        if (c) { if (mob.xr !== undefined) c.expiraEm = agora + mob.xr; }
        else corpos.set(mob.s, { expiraEm: agora + (mob.xr ?? TEMPO_CHAO_MS) });
      } else if (c && mob.xr !== undefined) c.expiraEm = agora + mob.xr;
    }
    for (const s of m.fora ?? []) corpos.delete(s);
    tentar();
  });

  /** A bola que o jogo escolhe sozinho: a mais fraca que o jogador tem. */
  function bola() {
    const tem = (id) => (Number(eu?.balls?.[id]) || 0) > 0;
    return (welcome?.catalogoBolas ?? []).find((b) => tem(b.id))?.id ?? null;
  }

  function atraso() {
    const base = Number(document.documentElement.dataset.pihIntervalo) || 800;
    let a = base * (0.6 + Math.random() * 0.9);
    if (Math.random() < 0.08) a += 800 + Math.random() * 2200;
    return Math.max(150, a);
  }

  function tentar() {
    if (!document.hidden || document.documentElement.dataset.pihCaptura !== '1') return;
    const agora = Date.now();
    if (agora < proximoEm) return;
    const id = bola();
    if (id == null) return;
    const lista = [...corpos]
      .filter(([slot, c]) => c.expiraEm - agora > TEMPO_MINIMO_MS && (ate.get(slot) || 0) <= agora)
      .sort((a, b) => a[1].expiraEm - b[1].expiraEm);
    if (!lista.length) return;
    const [slot] = lista[Math.random() < 0.8 ? 0 : Math.floor(Math.random() * lista.length)];
    if (!PIH.enviar({ t: 'ball.throw', ballId: id, slot })) return;
    ultimoSlot = slot;
    ate.set(slot, agora + COOLDOWN_SLOT_MS);
    proximoEm = agora + atraso();
  }

  // O jogo avisa quando o pokémon já saiu: bloqueia o slot, como faz o clicador.
  PIH.on('welcome', () => {
    const ws = PIH.socket;
    if (!ws || ws.__pihAviso) return;
    ws.__pihAviso = true;
    ws.addEventListener('message', (ev) => {
      if (typeof ev.data !== 'string' || !ultimoSlot) return;
      if (/não está mais no chão|nao esta mais no chao|no longer on the ground|not on the ground/i.test(ev.data)) {
        ate.set(ultimoSlot, Date.now() + BLOQUEIO_AVISO_MS);
      }
    });
  });

  // Rede de segurança: sem pacote por um tempo, o timer (mesmo limitado) ainda dá a sua chance.
  setInterval(() => {
    const agora = Date.now();
    for (const [s, c] of corpos) if (c.expiraEm <= agora) corpos.delete(s);
    for (const [s, t] of ate) if (t <= agora) ate.delete(s);
    tentar();
  }, 1000);
})(globalThis);
