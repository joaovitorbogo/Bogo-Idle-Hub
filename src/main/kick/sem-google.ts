// Login da Kick sem o Google: o Google recusa login em navegador embutido de propósito (e a regra do Hub é não
// burlar). A janela de login da Kick troca a página do Google por um guia: criar uma senha na Kick ("Forgot
// password?") ou entrar com o token copiado do navegador de verdade.
import { HOSTS_LOGIN_EXATOS } from '../views/popups'

/** A URL é uma página de login do Google (host exato, nunca "contém google"). */
export function ehLoginGoogle(url: string): boolean {
  try {
    const u = new URL(url)
    return (u.protocol === 'https:' || u.protocol === 'http:') && HOSTS_LOGIN_EXATOS.includes(u.hostname.toLowerCase())
  } catch { return false }
}

const HTML = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Kick — entrar sem o Google</title>
<style>
body{margin:0;background:#0e0e10;color:#ededf0;font:15px/1.55 system-ui,'Segoe UI',sans-serif;display:flex;justify-content:center}
main{max-width:620px;padding:40px 28px}
h1{font-size:22px;margin:0 0 8px}
p{color:#b4b4bc;margin:0 0 14px}
ol{margin:0 0 18px;padding-left:22px}li{margin:6px 0}
b{color:#fff}code{background:#232327;border-radius:5px;padding:1px 6px}
.card{background:#1b1b1e;border:1px solid #2a2a2f;border-radius:12px;padding:18px 20px;margin:16px 0}
a.botao{display:inline-block;background:#53fc18;color:#000;font-weight:700;text-decoration:none;padding:9px 18px;border-radius:8px}
small{color:#8e8e96}
</style></head><body><main>
<h1>O Google não deixa entrar por aqui</h1>
<p>O Google bloqueia login com conta Google em janelas embutidas de aplicativos (como esta). Não é um erro do Hub
e não há como contornar com segurança. Use um destes caminhos:</p>
<div class="card"><b>1. Criar uma senha na Kick</b> (recomendado)
<ol>
<li>Volte ao login da Kick e clique em <b>Forgot password?</b>.</li>
<li>Digite o e-mail da sua conta Google (o mesmo da conta da Kick).</li>
<li>Abra o e-mail da Kick, crie uma senha e entre aqui com <b>e-mail e senha</b>.</li>
</ol>
<a class="botao" href="https://kick.com/login">Voltar ao login da Kick</a></div>
<div class="card"><b>2. Entrar com o token do seu navegador</b>
<ol>
<li>Entre na Kick normalmente no Chrome/Edge (com o Google, se quiser).</li>
<li>Aperte <b>F12</b> → <b>Application</b> → <b>Cookies</b> → <code>https://kick.com</code>.</li>
<li>Copie o valor de <code>session_token</code>.</li>
<li>Feche esta janela e, no Hub, edite a conta Kick → <b>Entrar com token do navegador</b> → cole e clique em Entrar.</li>
</ol>
<small>O token fica só nos cookies desta conta no seu computador. Não compartilhe com ninguém: ele dá acesso à sua conta da Kick.</small></div>
</main></body></html>`

/** Página-guia (data:, sem script) que a janela da Kick mostra no lugar do Google. */
export function paginaSemGoogle(): string {
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(HTML)
}

/**
 * Valida o session_token colado pelo usuário e devolve o valor como fica no cookie (codificado, ex. `123%7Cabc`),
 * ou undefined. Aceita colado já codificado (como o DevTools mostra) ou decodificado (`123|abc`).
 */
export function tokenKickValido(bruto: unknown): string | undefined {
  if (typeof bruto !== 'string') return undefined
  const t = bruto.trim()
  let decodificado: string
  try { decodificado = t.includes('%') ? decodeURIComponent(t) : t } catch { return undefined }
  if (decodificado.length < 20 || decodificado.length > 2000) return undefined
  if (!/^[\x21-\x7e]+$/.test(decodificado) || /[;,"\\]/.test(decodificado)) return undefined
  return encodeURIComponent(decodificado)
}
