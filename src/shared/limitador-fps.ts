/**
 * Limitador de fps instalado no mundo da página do jogo (o preload passa esta função ao
 * contextBridge.executeInMainWorld, que a serializa): NÃO pode usar nada de fora dela, nem imports.
 * O main controla o fps por window.__bogoSetFps(n); 60 ou mais = sem limite; 0 = congelada (economia máxima:
 * conta oculta há um tempo; nada anda nem pede quadro até o fps voltar).
 *
 * Duas frentes, porque o pokeidle.io quase não usa requestAnimationFrame:
 * - rAF: os callbacks só rodam no ritmo do fps;
 * - animações CSS/Web Animations INFINITAS (brilhos, varreduras, selos pulando): o Chromium as redesenha no
 *   ritmo do monitor (160 Hz numa tela de 160 Hz). Aqui elas ficam pausadas e o tempo delas anda à mão a cada
 *   passo, pelo tempo real decorrido (a velocidade não muda, só os quadros). Medido no jogo: só pausar essas
 *   animações levou a CPU da página de 6,9% para 1,1% e a memória dela de 313 MB para 170 MB.
 *   Animações com fim (transições, entradas) ficam com o navegador: os eventos de fim delas continuam saindo.
 */
export function instalarLimitadorFps(): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const w = window as any
  const original = w.requestAnimationFrame.bind(w)
  const cancelOriginal = w.cancelAnimationFrame.bind(w)
  let fps = 60, ultimo = 0, seq = 0
  const pendentes = new Map<number, number>()
  // Com 0 fps os callbacks esperam aqui, sem pedir quadro ao navegador; voltam para o rAF quando o fps sobe.
  const congelados = new Map<number, (t: number) => void>()
  w.requestAnimationFrame = (cb: FrameRequestCallback) => {
    const id = ++seq
    const tick = (t: number) => {
      if (fps <= 0) { pendentes.delete(id); congelados.set(id, tick); return }
      // Todos os callbacks de um mesmo quadro recebem o mesmo t: liberar o quadro inteiro
      // (t === ultimo) evita que um laço de rAF deixe os outros sem nenhum quadro.
      // A folga de 2 ms evita perder o quadro por ruído de arredondamento (30 fps virando 20).
      if (fps >= 60 || t === ultimo || t - ultimo >= 1000 / fps - 2) { ultimo = t; pendentes.delete(id); cb(t) }
      else pendentes.set(id, original(tick))
    }
    if (fps <= 0) congelados.set(id, tick)
    else pendentes.set(id, original(tick))
    return id
  }
  w.cancelAnimationFrame = (id: number) => { const r = pendentes.get(id); if (r) cancelOriginal(r); pendentes.delete(id); congelados.delete(id) }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const nossas = new Set<any>() // as animações que este limitador pausou e faz andar
  let relogio: number | undefined
  let antes = 0
  const passo = () => {
    const agora = w.performance.now()
    const dt = agora - antes
    antes = agora
    for (const a of nossas) {
      // Retomada, cancelada ou removida pela página: deixa de ser nossa.
      if (a.playState !== 'paused') { nossas.delete(a); continue }
      a.currentTime = (Number(a.currentTime) || 0) + dt * (a.playbackRate || 1)
    }
    for (const a of w.document.getAnimations()) {
      if (a.playState === 'running' && a.effect?.getTiming?.().iterations === Infinity) { a.pause(); nossas.add(a) }
    }
  }
  // Congelada: só pausa as infinitas novas, de vez em quando, sem fazer o tempo delas andar.
  const pausarNovas = () => {
    for (const a of w.document.getAnimations()) {
      if (a.playState === 'running' && a.effect?.getTiming?.().iterations === Infinity) { a.pause(); nossas.add(a) }
    }
  }
  w.__bogoSetFps = (n: number) => {
    fps = n
    if (relogio !== undefined) { w.clearInterval(relogio); relogio = undefined }
    if (n > 0 && congelados.size) {
      for (const [id, tick] of congelados) pendentes.set(id, original(tick))
      congelados.clear()
    }
    if (n <= 0) {
      pausarNovas()
      relogio = w.setInterval(pausarNovas, 5000)
      return
    }
    if (n >= 60) {
      for (const a of nossas) if (a.playState === 'paused') a.play()
      nossas.clear()
      return
    }
    antes = w.performance.now()
    relogio = w.setInterval(passo, 1000 / n)
  }
}
