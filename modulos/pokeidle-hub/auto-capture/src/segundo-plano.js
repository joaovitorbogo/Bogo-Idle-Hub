// Mantém a aba do jogo "viva" quando ela não está à vista.
//
// O jogo pinta a lista de capturáveis com `setInterval(pintarCaidos, 250)`. Em aba oculta o
// Chrome limita qualquer timer a 1 disparo por segundo e, depois de ~5 min, a 1 por MINUTO
// (intensive throttling): o pokémon cai, some do chão e a lista nunca chega a mostrá-lo. O
// timer do clicador sofre o mesmo. O CSP do jogo barra Worker por blob, então a saída é pedir
// as isenções que o próprio Chrome oferece:
//   - um Web Lock mantido para sempre (páginas com lock aberto ficam fora do intensive throttling);
//   - um áudio contínuo e inaudível (aba "tocando som" não é limitada nem congelada).
(function (root) {
  'use strict';
  const PIH = (root.__pokeidleHunt ??= {});
  if (PIH.segundoPlano) return;
  PIH.segundoPlano = true;

  try {
    navigator.locks?.request('pokeidle-hunt-segundo-plano', () => new Promise(() => {}));
  } catch { /* sem Web Locks: só o áudio */ }

  let ctx = null;
  function ligarAudio() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
    const Ctor = root.AudioContext ?? root.webkitAudioContext;
    if (!Ctor) return;
    try {
      ctx = new Ctor();
      const osc = ctx.createOscillator();
      const ganho = ctx.createGain();
      ganho.gain.value = 0.00005; // abaixo do que se ouve, mas não é zero absoluto
      osc.frequency.value = 20;
      osc.connect(ganho).connect(ctx.destination);
      osc.start();
    } catch { ctx = null; }
  }

  // Autoplay: o áudio só liga depois de um gesto do jogador (o primeiro clique/tecla no jogo).
  const gestos = ['pointerdown', 'keydown', 'touchstart'];
  const aoGesto = () => {
    ligarAudio();
    if (ctx?.state === 'running') for (const g of gestos) removeEventListener(g, aoGesto, true);
  };
  for (const g of gestos) addEventListener(g, aoGesto, true);
  // O Chrome suspende o contexto em certas trocas de aba; religa quando o estado cair.
  setInterval(() => { if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); }, 5000);
})(globalThis);
