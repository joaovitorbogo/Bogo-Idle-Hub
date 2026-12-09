// Roda em idlehub.io/jogo/pokeidle-io. Só age na aba que o próprio hub abriu.
// Não resolve nem contorna o desafio da Cloudflare: espera o Turnstile passar
// sozinho e só então confirma. Se não passar a tempo, traz a aba para a frente
// para você resolver na mão.
const ESPERA_FORM_MS = 20000;
const ESPERA_DESAFIO_MS = 45000;
const ESPERA_CLIQUE_MS = 180000; // PATCH Hub: tempo para a pessoa resolver o desafio com a janela à vista
const ESPERA_RESULTADO_MS = 60000;
const VIGIA_MS = 600000; // PATCH Hub: depois de uma falha com a janela à vista, ainda espera o voto feito à mão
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

// PATCH Hub: no voto certo o site troca a caixa inteira (com o formulário) pelo quadro "Voto registrado ✓"
// (.voto-feito); o .resultado-voto sai da página parado em "Registrando o voto…".
function votoFeito() {
  const f = document.querySelector('.voto-feito');
  if (!f) return null;
  const titulo = f.querySelector('h2')?.textContent.trim() || 'Voto registrado';
  const msg = f.querySelector('p:not([class])')?.textContent.trim();
  return msg && msg !== titulo ? titulo + ' — ' + msg : titulo;
}

// PATCH Hub: a falha deixa a janela à vista; se a pessoa votar nela, o sucesso fecha a janela.
async function falhou(texto) {
  fim(false, texto);
  const feito = await esperar(votoFeito, VIGIA_MS);
  if (feito) fim(true, feito);
}

(async () => {
  const r = await chrome.runtime.sendMessage({ action: 'VOTO_AUTO_PERGUNTA' });
  if (!r || !r.auto) return;

  const form = await esperar(() => document.querySelector('form.form-voto'), ESPERA_FORM_MS);
  if (!form) {
    chrome.runtime.sendMessage({ action: 'VOTO_AUTO_ATENCAO' });
    return falhou('Formulário de voto não apareceu (faça login no IdleHub?)'); // PATCH Hub
  }
  const nick = form.querySelector('input[name="jogador"]');
  // PATCH Hub: o voto vai para a conta do jogo que pediu (o nick lido no jogo vem em ?jogador=), mesmo que o site
  // tenha preenchido o nick do último voto desta conta do idlehub.io.
  const pedido = (new URLSearchParams(location.search).get('jogador') || '').trim();
  if (nick && pedido && nick.value.trim() !== pedido) {
    nick.value = pedido;
    nick.dispatchEvent(new Event('input', { bubbles: true }));
  }
  if (nick && !nick.value.trim()) return falhou('Nick vazio no formulário'); // PATCH Hub

  // PATCH Hub: a pessoa pode votar à mão enquanto o script espera o desafio (o formulário some): conta como feito.
  const token = () => votoFeito() || form.querySelector('input[name="cf-turnstile-response"]')?.value;
  if (!(await esperar(token, ESPERA_DESAFIO_MS))) {
    chrome.runtime.sendMessage({ action: 'VOTO_AUTO_ATENCAO' });
    // PATCH Hub: com a janela à vista, espera a pessoa marcar o "Confirme que é humano" e segue o voto sozinho.
    if (!(await esperar(token, ESPERA_CLIQUE_MS))) return falhou('Desafio da Cloudflare não passou sozinho');
  }
  const jaFeito = votoFeito(); // PATCH Hub
  if (jaFeito) return fim(true, jaFeito);

  const resultado = form.querySelector('.resultado-voto');
  const antes = resultado?.textContent.trim() || '';
  form.querySelector('button[type="submit"]').click();

  // PATCH Hub: sucesso = o quadro "Voto registrado ✓" do site; erro = o resultado com a classe "erro".
  const res = await esperar(() => {
    const feito = votoFeito();
    if (feito) return { ok: true, texto: feito };
    const t = resultado?.textContent.trim() || '';
    if (!t || t === antes || EM_ANDAMENTO.test(t)) return null;
    return { ok: !resultado.classList?.contains('erro'), texto: t };
  }, ESPERA_RESULTADO_MS);
  if (!res) return falhou('Sem resposta do site após votar');
  if (res.ok) return fim(true, res.texto);
  return falhou(res.texto);
})();
