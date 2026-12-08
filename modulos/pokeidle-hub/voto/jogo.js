// Roda em pokeidle.io: quando o botão de voto indica voto disponível, avisa o
// background, que (se o Voto automático estiver ligado) abre a página do IdleHub.
const CHECA_A_CADA_MS = 60 * 1000;

function checar() {
  const btn = document.getElementById('btn-votar');
  const nick = document.getElementById('tr-nick')?.textContent.trim();
  if (!btn || !nick || !btn.classList.contains('tem-voto')) return;
  try {
    chrome.runtime.sendMessage({ action: 'VOTO_DISPONIVEL', nick });
  } catch (e) { /* extensão recarregada: a próxima carga da página reinjeta */ }
}

setTimeout(checar, 5000);
setInterval(checar, CHECA_A_CADA_MS);
