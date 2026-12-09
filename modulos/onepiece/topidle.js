// Voto do One Piece Idle no TopIdle (código do Hub). Roda em topidle.com só na janela de voto que o Hub abriu, com
// ?votar=1&playerIdentifier=<conta>: com esses parâmetros o próprio site abre o voto ao carregar (Turnstile,
// conferência e registro). Este script só confere o login e lê o resultado.
// Não resolve nem contorna verificação nenhuma: Turnstile que não passa sozinho, hCaptcha, a "pergunta rápida"
// anti-robô, o login e a defesa contra várias contas na mesma rede ficam para a pessoa, com a janela à vista.
const PASSO_MS = 500
const ESPERA_INICIO_MS = 30000 // o site abrir o voto sozinho
const ESPERA_DESAFIO_MS = 45000 // o Turnstile passar sozinho
const ESPERA_PESSOA_MS = 180000 // com a janela à vista (login, captcha)
const ESPERA_RESULTADO_MS = 120000 // conferência do TopIdle (jogos sem plano esperam alguns segundos) e registro
const CHECA_LOGIN_MS = 3000
const VIGIA_MS = 600000 // depois de uma falha com a janela à vista, ainda espera o voto confirmado à mão
const JA_VOTOU = /pr[óo]ximo voto|j[áa] votou|votar novamente/i
const dorme = (ms) => new Promise((r) => setTimeout(r, ms))

const aberto = (id) => !!document.querySelector('#' + id + '[open]')
const texto = (id) => ((document.querySelector('#' + id) || {}).textContent || '').trim()
function visivel(id) {
  const e = document.querySelector('#' + id)
  return !!e && !e.classList.contains('hidden')
}

async function fim(ok, txt, mostrar) {
  const m = { action: 'VOTO_AUTO_FIM', ok, texto: txt }
  if (mostrar === false) m.mostrar = false
  chrome.runtime.sendMessage(m)
  if (ok || mostrar === false) return
  // A falha deixa a janela à vista: se a pessoa confirmar o voto nela, o sucesso fecha a janela.
  const limite = Date.now() + VIGIA_MS
  while (Date.now() < limite) {
    await dorme(PASSO_MS)
    const s = situacao()
    if (s.fim && s.ok) return fim(true, s.texto)
  }
}
const atencao = () => chrome.runtime.sendMessage({ action: 'VOTO_AUTO_ATENCAO' })

async function logado() {
  try {
    const r = await fetch('/api/me', { credentials: 'same-origin', cache: 'no-store' })
    const j = r.ok ? await r.json() : null
    return !!(j && j.user)
  } catch (e) {
    return false
  }
}

/** A página atual veio do link de voto (o site só abre o voto sozinho com esses parâmetros)? */
function veioDoLink(alvo) {
  try {
    const nav = performance.getEntriesByType('navigation')[0]
    const url = (nav && nav.name) || ''
    return url === alvo || /[?&](votar|vote|playerIdentifier)=/.test(url)
  } catch (e) {
    return true
  }
}

/** O que a página mostra agora (diálogos do site e o aviso #toast). */
function situacao() {
  const titulo = texto('action-success-title')
  if (aberto('action-success-dialog') && /voto/i.test(titulo)) {
    const recibo = texto('vote-receipt-code')
    return { fim: true, ok: true, texto: recibo ? titulo + ' (' + recibo + ')' : titulo }
  }
  const aviso = texto('toast')
  if (/^voto registrado/i.test(aviso)) return { fim: true, ok: true, texto: aviso }
  if (aberto('bot-defense-dialog')) {
    return { fim: true, ok: false, texto: 'O TopIdle segurou o voto: várias contas votando da mesma rede (defesa contra robôs). Dá para pedir a liberação no próprio site.' }
  }
  if (aberto('auth-dialog') || aberto('captcha-dialog') || (aberto('security-dialog') && visivel('human-challenge'))) return { pessoa: true, aviso }
  if (aberto('security-dialog')) return { desafio: true, aviso }
  if (aberto('vote-wait-dialog')) return { andando: true, aviso }
  return { aviso }
}

;(async () => {
  const r = await chrome.runtime.sendMessage({ action: 'VOTO_AUTO_PERGUNTA' })
  if (!r || !r.auto) return
  const alvo = typeof r.url === 'string' ? r.url : ''

  if (!(await logado())) {
    // Sem login o site só mostra o "Entrar no TopIdle": a pessoa entra na própria janela e o voto segue.
    atencao()
    const limite = Date.now() + ESPERA_PESSOA_MS
    while (Date.now() < limite) {
      await dorme(CHECA_LOGIN_MS)
      if (await logado()) {
        if (alvo) location.href = alvo
        else location.reload()
        return
      }
    }
    return fim(false, 'Entre no TopIdle nesta conta para o voto automático (botão "Entrar no TopIdle" na conta)')
  }
  // Logado, mas numa página que não veio do link (volta do login do Discord): abre o link do voto de novo.
  if (alvo && !veioDoLink(alvo)) {
    location.href = alvo
    return
  }

  let limite = Date.now() + ESPERA_INICIO_MS
  let comecou = false
  let pediu = false
  let desafioDesde = 0
  let avisoAntes = texto('toast')
  const pedirPessoa = () => {
    if (pediu) return
    pediu = true
    atencao()
    limite = Math.max(limite, Date.now() + ESPERA_PESSOA_MS)
  }
  while (Date.now() < limite) {
    const s = situacao()
    if (s.fim) return fim(s.ok, s.texto)
    if (s.pessoa || s.desafio || s.andando) {
      if (!comecou) { comecou = true; limite = Math.max(limite, Date.now() + ESPERA_RESULTADO_MS) }
    }
    if (s.pessoa) pedirPessoa()
    if (s.desafio) {
      if (!desafioDesde) desafioDesde = Date.now()
      else if (Date.now() - desafioDesde > ESPERA_DESAFIO_MS) pedirPessoa()
    } else desafioDesde = 0
    // Aviso novo do site: depois que o voto começou é o resultado (erro); antes, só conta o "já votou".
    if (s.aviso && s.aviso !== avisoAntes) {
      avisoAntes = s.aviso
      if (comecou) return fim(false, s.aviso)
      if (JA_VOTOU.test(s.aviso)) return fim(false, s.aviso, false)
    }
    await dorme(PASSO_MS)
  }
  if (comecou) return fim(false, 'O TopIdle não confirmou o voto a tempo')
  // Nada aconteceu: o site não abre o voto quando a conta do TopIdle ainda está no intervalo (já votou hoje).
  return fim(false, 'O TopIdle não abriu o voto (já votou hoje nesta conta do TopIdle?)', false)
})()
