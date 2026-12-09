// Roda em idlehub.io/jogo/pokeidle-io. Só age na aba que o próprio hub abriu.
// Não resolve nem contorna o desafio da Cloudflare: espera o Turnstile passar
// sozinho e só então confirma. Se não passar a tempo, traz a aba para a frente
// para você resolver na mão.
const ESPERA_FORM_MS = 20000;
const ESPERA_DESAFIO_MS = 45000;
const ESPERA_CLIQUE_MS = 180000; // PATCH Hub: tempo para a pessoa resolver o desafio com a janela à vista
const ESPERA_RESULTADO_MS = 60000;
const EM_ANDAMENTO = /registrando|enviando|aguarde|carregando|…|\.\.\.$/i;
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));

async function esperar(fn, limite) {
  const fim = Date.now() + limite;
  while (Date.now() < fim) {
    const v = fn();
    if (v) return v;
    await dorme(500);
  }
  return null;
}

function fim(ok, texto) {
  chrome.runtime.sendMessage({ action: 'VOTO_AUTO_FIM', ok, texto });
}

(async () => {
  const r = await chrome.runtime.sendMessage({ action: 'VOTO_AUTO_PERGUNTA' });
  if (!r || !r.auto) return;

  const form = await esperar(() => document.querySelector('form.form-voto'), ESPERA_FORM_MS);
  if (!form) {
    chrome.runtime.sendMessage({ action: 'VOTO_AUTO_ATENCAO' });
    return fim(false, 'Formulário de voto não apareceu (faça login no IdleHub?)');
  }
  const nick = form.querySelector('input[name="jogador"]');
  // PATCH Hub: o voto vai para a conta do jogo que pediu (o nick lido no jogo vem em ?jogador=), mesmo que o site
  // tenha preenchido o nick do último voto desta conta do idlehub.io.
  const pedido = (new URLSearchParams(location.search).get('jogador') || '').trim();
  if (nick && pedido && nick.value.trim() !== pedido) {
    nick.value = pedido;
    nick.dispatchEvent(new Event('input', { bubbles: true }));
  }
  if (nick && !nick.value.trim()) return fim(false, 'Nick vazio no formulário');

  const token = () => form.querySelector('input[name="cf-turnstile-response"]')?.value;
  if (!(await esperar(token, ESPERA_DESAFIO_MS))) {
    chrome.runtime.sendMessage({ action: 'VOTO_AUTO_ATENCAO' });
    // PATCH Hub: com a janela à vista, espera a pessoa marcar o "Confirme que é humano" e segue o voto sozinho.
    if (!(await esperar(token, ESPERA_CLIQUE_MS))) return fim(false, 'Desafio da Cloudflare não passou sozinho');
  }

  const resultado = form.querySelector('.resultado-voto');
  const antes = resultado?.textContent.trim() || '';
  form.querySelector('button[type="submit"]').click();

  const novo = await esperar(() => {
    const t = resultado?.textContent.trim() || '';
    return t && t !== antes && !EM_ANDAMENTO.test(t) ? t : null;
  }, ESPERA_RESULTADO_MS);
  fim(!!novo, novo || 'Sem resposta do site após votar');
})();
