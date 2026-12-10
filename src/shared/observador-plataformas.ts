// Observador dos buffs e parceiros da Twitch/Kick no PokeIdle, no mundo da página (contextBridge.executeInMainWorld,
// no corpo do preload: antes do jogo abrir o WebSocket). Só ACRESCENTA um ouvinte de mensagem ao socket do jogo:
// nada é alterado nem enviado. O estado chega em delta; a remontagem é a do próprio jogo
// (`/shared/estado-delta.mjs`), como no hook dos módulos. De `eu` só sai o recorte de `twitch`, `kick` e do evento de XP (`evento`), quando muda
// e no máximo a cada 10 s, pela função `__bogoPlataformas` que o preload expõe (o main saneia tudo de novo).
// A função é serializada: nada de import nem variável de fora dela.
export function instalarObservadorPlataformas(): void {
  const w = window as unknown as Record<string, any>
  if (w.__bogoPlataformasOk) return
  w.__bogoPlataformasOk = true
  const INTERVALO = 10_000
  let mesclar: ((parcial: unknown) => any) | null = null
  const fila: unknown[] = []
  let ultimo = ''
  let pendente: string | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let ultimoEnvio = 0

  const enviar = () => {
    timer = undefined
    if (pendente === null) return
    const s = pendente
    pendente = null
    ultimoEnvio = Date.now()
    try { w.__bogoPlataformas?.(s) } catch { /* preload ausente */ }
  }
  const recorte = (x: any, campo: 'login' | 'slug') => {
    if (!x || typeof x !== 'object') return undefined
    const oficiais = Array.isArray(x.oficiais)
      ? x.oficiais.slice(0, 100).map((o: any) => ({ [campo]: o?.[campo], nome: o?.nome, aoVivo: o?.aoVivo, espectadores: o?.espectadores, ativo: o?.ativo }))
      : undefined
    return { bonus: x.bonus, minutos: x.minutos, vinculado: x.vinculado, oficiais }
  }
  const entregar = (parcial: unknown) => {
    if (!mesclar) { if (fila.length < 1000) fila.push(parcial); return }
    let eu: any
    try { eu = mesclar(parcial) } catch { return }
    if (!eu || typeof eu !== 'object' || (!eu.twitch && !eu.kick)) return
    const ev = eu.evento && typeof eu.evento === 'object'
      ? { xpTreinadorPct: eu.evento.xpTreinadorPct, xpPokemonPct: eu.evento.xpPokemonPct, terminaEm: eu.evento.terminaEm }
      : undefined
    const s = JSON.stringify({ twitch: recorte(eu.twitch, 'login'), kick: recorte(eu.kick, 'slug'), evento: ev })
    if (s === ultimo) return
    ultimo = s
    pendente = s
    timer ??= setTimeout(enviar, Math.max(0, INTERVALO - (Date.now() - ultimoEnvio)))
  }
  import(/* @vite-ignore */ `${location.origin}/shared/estado-delta.mjs`)
    .then((m: any) => {
      mesclar = m.criarMescladorDeEstado()
      for (const p of fila.splice(0)) entregar(p)
    })
    .catch(() => { /* jogo sem o módulo: nada a observar */ })
  // Sem mudança o recorte é reenviado a cada 5 min: a leitura continua "fresca" para o farm (que ignora leitura velha).
  setInterval(() => {
    if (!ultimo || pendente !== null) return
    pendente = ultimo
    timer ??= setTimeout(enviar, 0)
  }, 5 * 60_000)

  const aoReceber = (ev: MessageEvent) => {
    if (typeof ev.data !== 'string') return
    const cab = ev.data.slice(0, 40)
    const welcome = cab.includes('"t":"welcome"')
    if (!welcome && !cab.includes('"t":"estado"')) return
    let m: any
    try { m = JSON.parse(ev.data) } catch { return }
    if (!m?.estado) return
    entregar(welcome ? { ...m.estado, cheio: true } : m.estado)
  }
  const Original = w.WebSocket
  function WebSocketObservado(this: unknown, ...args: unknown[]) {
    const ws = new Original(...args)
    try {
      if (new URL(String(args[0]), location.href).host === location.host) ws.addEventListener('message', aoReceber)
    } catch { /* URL estranha: não é o socket do jogo */ }
    return ws
  }
  WebSocketObservado.prototype = Original.prototype
  for (const k of ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED']) (WebSocketObservado as any)[k] = Original[k]
  w.WebSocket = WebSocketObservado
}
