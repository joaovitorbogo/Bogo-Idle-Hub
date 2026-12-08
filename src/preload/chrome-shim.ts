import { CANAL_MODULOS, type MensagemParaView } from '../shared/ipc'

/** Como o shim fala com o main (no preload: ipcRenderer.invoke/on; nos testes: um transporte falso). */
export interface TransporteShim {
  invoke(canal: string, arg: unknown): Promise<any>
  on(canal: string, cb: (v: any) => void): void
}

type Cb = (...a: any[]) => void
type OuvinteMensagem = (msg: unknown, sender: { id: string }, sendResponse: (r?: unknown) => void) => unknown

/**
 * O `chrome` mínimo que os scripts da PokeIdle Hub usam: storage.local (get/set/remove + onChanged) e
 * runtime (id, lastError, getURL, sendMessage, onMessage). Cada chamada aceita callback opcional e devolve
 * Promise, como no MV3. Os dados ficam no main, no storage dos módulos do perfil desta view.
 * Função pura: o preload a expõe no mundo da página como `__bogoChrome`.
 */
export function criarChromeShim(t: TransporteShim, opts: { extensaoId: string }) {
  const sender = { id: opts.extensaoId }
  const ouvintesStorage = new Set<Cb>()
  const ouvintesMsg = new Set<OuvinteMensagem>()

  /** Com callback, a falha só vai para o console (como o lastError ignorado); sem callback, a Promise rejeita. */
  const chamar = (canal: string, arg: unknown, cb: unknown, comValor: boolean): Promise<any> => {
    const p = t.invoke(canal, arg)
    if (typeof cb !== 'function') return p
    return p.then((v) => { if (comValor) cb(v); else cb(); return v },
      (e) => { console.error(`[Bogo-Idle-Hub] ${canal}:`, e) })
  }

  t.on(CANAL_MODULOS.storageMudou, (changes: unknown) => {
    for (const cb of [...ouvintesStorage]) {
      try { cb(changes, 'local') } catch (e) { console.error('[Bogo-Idle-Hub] storage.onChanged:', e) }
    }
  })

  t.on(CANAL_MODULOS.paraView, ({ id, msg }: MensagemParaView) => {
    let respondeu = false
    const sendResponse = (resposta?: unknown) => {
      if (respondeu) return
      respondeu = true
      t.invoke(CANAL_MODULOS.resposta, { id, resposta }).catch(() => { /* o main desistiu de esperar */ })
    }
    let assincrono = false
    for (const cb of [...ouvintesMsg]) {
      try { if (cb(msg, sender, sendResponse) === true) assincrono = true } catch (e) { console.error('[Bogo-Idle-Hub] runtime.onMessage:', e) }
    }
    // Ninguém respondeu nem prometeu responder (return true): o main não fica esperando.
    if (!assincrono && !respondeu) sendResponse(undefined)
  })

  return {
    storage: {
      local: {
        get: (chaves?: unknown, cb?: unknown) => {
          if (typeof chaves === 'function') { cb = chaves; chaves = null }
          return chamar(CANAL_MODULOS.storageGet, chaves ?? null, cb, true)
        },
        set: (itens: Record<string, unknown>, cb?: unknown) => chamar(CANAL_MODULOS.storageSet, itens, cb, false).then(() => undefined),
        remove: (chaves: string | string[], cb?: unknown) => chamar(CANAL_MODULOS.storageRemove, chaves, cb, false).then(() => undefined)
      },
      onChanged: {
        addListener: (cb: Cb) => { ouvintesStorage.add(cb) },
        removeListener: (cb: Cb) => { ouvintesStorage.delete(cb) },
        hasListener: (cb: Cb) => ouvintesStorage.has(cb)
      }
    },
    runtime: {
      id: opts.extensaoId,
      lastError: undefined,
      getURL: (p: string) => 'bogo-modulos://' + String(p).replace(/^\/+/, ''),
      sendMessage: (msg: unknown, cb?: unknown) => chamar(CANAL_MODULOS.mensagem, msg, cb, true),
      onMessage: {
        addListener: (cb: OuvinteMensagem) => { ouvintesMsg.add(cb) },
        removeListener: (cb: OuvinteMensagem) => { ouvintesMsg.delete(cb) },
        hasListener: (cb: OuvinteMensagem) => ouvintesMsg.has(cb)
      }
    }
  }
}
