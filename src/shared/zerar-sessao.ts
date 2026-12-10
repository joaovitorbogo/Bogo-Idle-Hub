// Zerar a sessão de hunt pelos botões do próprio jogo (PokeIdle 1.537: `#cena-sessao` abre o painel, que só é
// montado aberto; nele, `#sessao-reset` → resetarSessao(), bloqueado por 5 s depois de cada uso). No Modo Economia o
// placar tem o próprio `.eco-reset`. Gravar o localStorage direto não serve: o jogo regrava a sessão da memória.
// Clique de DOM não depende de quadros: funciona com a conta oculta.

export interface SeletoresReset { abrir: string; painel: string; botao: string; eco?: string }
export type ResultadoZerar = 'ok' | 'espera' | 'sem_botao' | 'pulada'

/** Expressão JS (para executeJavaScript na página da conta) que devolve Promise<ResultadoZerar>. */
export function scriptZerarSessao(s: SeletoresReset): string {
  return `(async () => {
  const S = ${JSON.stringify(s)};
  const q = (sel) => (sel ? document.querySelector(sel) : null);
  const cena = q(S.abrir);
  const painel = q(S.painel);
  if (!cena || !painel) {
    const eco = q(S.eco);
    if (!eco) return 'sem_botao';
    if (eco.disabled) return 'espera';
    eco.click();
    return 'ok';
  }
  const estavaAberto = !painel.classList.contains('hidden');
  if (!estavaAberto) cena.click();
  let r = 'sem_botao';
  const botao = q(S.botao);
  if (botao) {
    if (botao.disabled) r = 'espera';
    else { botao.click(); r = 'ok'; }
  }
  if (!estavaAberto) cena.click();
  return r;
})()`
}
