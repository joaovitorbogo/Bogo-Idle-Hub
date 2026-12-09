import { describe, it, expect } from 'vitest'
import vm from 'node:vm'
import { instalarLimitadorFps } from '../../src/shared/limitador-fps'

/** Animação falsa no formato da Web Animations API. */
function anim(iterations: number, inicio = 0) {
  return {
    playState: 'running' as string, currentTime: inicio as number | null, playbackRate: 1,
    effect: { getTiming: () => ({ iterations }) },
    pause() { this.playState = 'paused' }, play() { this.playState = 'running' }
  }
}

/** Roda o texto da função num contexto isolado, como o contextBridge faz ao serializá-la para a página. */
function carregar(animacoes: ReturnType<typeof anim>[]) {
  let agora = 0
  const intervalos = new Map<number, () => void>()
  let seq = 0
  const quadros: ((t: number) => void)[] = []
  const win: Record<string, unknown> = {
    requestAnimationFrame: (cb: (t: number) => void) => { quadros.push(cb); return quadros.length }, cancelAnimationFrame: () => {},
    document: { getAnimations: () => animacoes.filter((a) => a.playState !== 'idle') },
    performance: { now: () => agora },
    setInterval: (fn: () => void) => { intervalos.set(++seq, fn); return seq },
    clearInterval: (id: number) => { intervalos.delete(id) },
    Map, Set, Number, Infinity
  }
  win.window = win
  win.globalThis = win
  vm.createContext(win)
  vm.runInContext(`(${instalarLimitadorFps.toString()})()`, win)
  const setFps = (n: number) => (win.__bogoSetFps as (n: number) => void)(n)
  const tick = (ms: number) => { agora += ms; for (const f of [...intervalos.values()]) f() }
  /** Roda os quadros pedidos ao navegador até aqui (um "frame"). */
  const quadro = (t: number) => { for (const f of quadros.splice(0)) f(t) }
  const raf = (cb: (t: number) => void) => (win.requestAnimationFrame as (cb: (t: number) => void) => number)(cb)
  return { setFps, tick, intervalos, quadro, raf, quadros }
}

describe('instalarLimitadorFps: animações CSS infinitas andam no fps limitado', () => {
  it('pausa a infinita e avança o tempo dela a cada passo, pelo tempo real decorrido', () => {
    const a = anim(Infinity, 1000)
    const { setFps, tick } = carregar([a])
    setFps(10)
    tick(100)
    expect(a.playState).toBe('paused')
    tick(100)
    expect(a.currentTime).toBe(1100)
    tick(150)
    expect(a.currentTime).toBe(1250)
  })

  it('não mexe em animação com fim (transições e afins: os eventos de fim continuam saindo)', () => {
    const f = anim(1, 0)
    const { setFps, tick } = carregar([f])
    setFps(10)
    tick(100); tick(100)
    expect(f.playState).toBe('running')
    expect(f.currentTime).toBe(0)
  })

  it('pega animações novas a cada passo e esquece as que a página removeu', () => {
    const lista = [anim(Infinity)]
    const { setFps, tick } = carregar(lista)
    setFps(5)
    tick(200)
    const nova = anim(Infinity, 0)
    lista.push(nova)
    tick(200)
    expect(nova.playState).toBe('paused')
    lista[0].playState = 'idle'
    tick(200)
    expect(lista[0].currentTime).toBe(200)
  })

  it('60 ou mais solta tudo: devolve as animações ao navegador e para o relógio', () => {
    const a = anim(Infinity)
    const { setFps, tick, intervalos } = carregar([a])
    setFps(15)
    tick(70)
    expect(a.playState).toBe('paused')
    setFps(60)
    expect(a.playState).toBe('running')
    expect(intervalos.size).toBe(0)
  })
})

describe('instalarLimitadorFps: 0 fps (economia máxima, conta oculta há 2 min)', () => {
  it('pausa as infinitas sem fazer o tempo andar e não deixa relógio rodando', () => {
    const a = anim(Infinity, 500)
    const { setFps, tick, intervalos } = carregar([a])
    setFps(0)
    expect(a.playState).toBe('paused')
    tick(10_000)
    expect(a.currentTime).toBe(500)
    expect(intervalos.size).toBeLessThanOrEqual(1) // no máximo o vigia lento de animações novas
  })
  it('segura os callbacks de rAF (nem pede quadro ao navegador) e solta ao voltar', () => {
    const { setFps, quadro, raf, quadros } = carregar([])
    setFps(0)
    let rodou = 0
    raf(() => { rodou++ })
    quadro(16); quadro(32)
    expect(rodou).toBe(0)
    expect(quadros.length).toBe(0)
    setFps(60)
    quadro(48)
    expect(rodou).toBe(1)
  })
  it('voltar de 0 para um fps limitado retoma o passo normal das animações', () => {
    const a = anim(Infinity, 0)
    const { setFps, tick } = carregar([a])
    setFps(0); tick(5000)
    setFps(10); tick(100)
    expect(a.currentTime).toBe(100)
  })
})
