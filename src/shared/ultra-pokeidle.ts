/** Modo ULTRA Economia do próprio PokeIdle (Configurações → Desempenho), por conta. */
export interface EstadoUltra {
  /** Preferência do jogo ligada (localStorage `cfg-ultra` = '1' na partition da conta). */
  ligado: boolean
  /** O jogo já trocou a tela pela caixa do modo (classe `modo-ultra` no <html>; só com a conta carregada). */
  naTela: boolean
}
export type AcaoUltra = 'estado' | 'alternar'

/**
 * Script (uma expressão que devolve Promise<EstadoUltra>) para rodar no mundo da página do PokeIdle. As funções do
 * jogo ficam presas no módulo dele, então o script usa os próprios botões, como a pessoa faria:
 * - ligar: engrenagem (#btn-config) → #cfg-ultra; o jogo fecha o modal sozinho ao ligar;
 * - desligar: "Voltar ao jogo" (#ultra-sair) da caixa do modo; sem a caixa (conta ainda carregando), pelas
 *   Configurações, e fecha o modal (#modal-fechar).
 * Usa setTimeout e nunca requestAnimationFrame: conta oculta não tem quadros.
 */
export function scriptUltra(acao: AcaoUltra): string {
  return `(async () => {
  const pref = () => { try { return localStorage.getItem('cfg-ultra') === '1' } catch (e) { return false } };
  const estado = () => ({ ligado: pref(), naTela: document.documentElement.classList.contains('modo-ultra') });
  const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
  const esperar = async (fn, limite) => { for (let t = 0; t <= limite; t += 100) { const v = fn(); if (v) return v; await dorme(100); } return null; };
  if (${JSON.stringify(acao)} === 'estado') return estado();
  const sair = document.getElementById('ultra-sair');
  if (pref() && sair) {
    sair.click();
  } else {
    const engrenagem = document.getElementById('btn-config');
    if (!engrenagem) throw new Error('O jogo ainda não carregou nesta conta (sem o botão de Configurações).');
    const ligando = !pref();
    engrenagem.click();
    const chave = await esperar(() => document.getElementById('cfg-ultra'), 4000);
    if (!chave) throw new Error('As Configurações do jogo não abriram.');
    chave.click();
    if (!ligando) { const x = document.getElementById('modal-fechar'); if (x) x.click(); }
  }
  await dorme(300);
  return estado();
})()`
}
