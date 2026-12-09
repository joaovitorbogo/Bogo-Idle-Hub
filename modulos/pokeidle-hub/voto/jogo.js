// Roda em pokeidle.io: quando o botão de voto indica voto disponível, avisa o
// background, que (se o Voto automático estiver ligado) abre a página do IdleHub.
const CHECA_A_CADA_MS = 60 * 1000;

// PATCH Hub: o nick do voto e o link vêm do próprio jogo, pelo mesmo pedido que o modal "Votar" faz
// (POST /idlehub/me → { identificador, url, ativo, esperaMs }). O nick do topo (#tr-nick) pode não ser o
// identificador que o idlehub.io espera; ele só vale de reserva quando o pedido falha.
const nickDoTopo = () => document.getElementById('tr-nick')?.textContent.trim() || '';

async function painelVoto() {
  try {
    let sessao = null;
    try { sessao = JSON.parse(localStorage.getItem('sessao') || 'null'); } catch (e) { /* sem localStorage */ }
    if (!sessao || !sessao.token) return null;
    const r = await fetch('/idlehub/me', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: sessao.token }),
    });
    return r.ok ? await r.json() : null;
  } catch (e) {
    return null;
  }
}

async function checar() {
  const btn = document.getElementById('btn-votar');
  if (!btn || !btn.classList.contains('tem-voto')) return;
  const p = await painelVoto(); // PATCH Hub
  const nick = (p && typeof p.identificador === 'string' && p.identificador.trim()) || nickDoTopo();
  if (!nick || (p && (!p.ativo || p.esperaMs > 0))) return;
  try {
    chrome.runtime.sendMessage({ action: 'VOTO_DISPONIVEL', nick, url: p && p.url });
  } catch (e) { /* extensão recarregada: a próxima carga da página reinjeta */ }
}

// PATCH Hub: "Testar voto agora" no painel do Hub pergunta o nick e o link do voto desta conta.
chrome.runtime.onMessage.addListener((msg, _sender, responder) => {
  if (!msg || msg.action !== 'VOTO_INFO') return;
  painelVoto().then((p) => responder({
    nick: (p && typeof p.identificador === 'string' && p.identificador.trim()) || nickDoTopo() || null,
    url: (p && p.url) || null,
  }));
  return true;
});

setTimeout(checar, 5000);
setInterval(checar, CHECA_A_CADA_MS);
