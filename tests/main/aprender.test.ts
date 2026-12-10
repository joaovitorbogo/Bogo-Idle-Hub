import { describe, it, expect, vi } from 'vitest'
vi.mock('electron', () => ({}))
import { extrairMolde, exigeIntegridade, ModoAprender } from '../../src/main/redeem/aprender'

describe('extrairMolde', () => {
  it('Twitch: troca valores por marcadores e guarda só headers úteis', () => {
    const corpo = JSON.stringify([{ operationName: 'RedeemCustomReward', variables: { input: { channelID: '777', cost: 1000, prompt: null, rewardID: 'R1', title: 'Pokébola', transactionID: 'abc' } }, extensions: { persistedQuery: { version: 1, sha256Hash: 'H' } } }])
    const m = extrairMolde('twitch', { method: 'POST', url: 'https://gql.twitch.tv/gql', headers: { 'Client-Id': 'web', 'Client-Integrity': 'INT', Cookie: 'x', 'User-Agent': 'ua' }, corpo }, { rewardId: 'R1', cost: 1000, channelId: '777', title: 'Pokébola' })!
    expect(m.headers).toEqual({ 'Client-Id': 'web', 'Client-Integrity': 'INT' })
    const v = JSON.parse(m.body)[0].variables.input
    expect(v).toEqual({ channelID: '{{channelId}}', cost: '{{cost}}', prompt: '{{prompt}}', rewardID: '{{rewardId}}', title: '{{title}}', transactionID: '{{transactionId}}' })
  })
  it('Kick: transaction_id capturado vira marcador (a Kick recusa id repetido)', () => {
    const m = extrairMolde('kick', { method: 'POST', url: 'https://kick.com/api/v2/channels/canal/rewards/55/redeem', headers: {}, corpo: '{"transaction_id":"01JABCDEFGHJKMNPQRSTVWXYZ0","message":null}' }, { rewardId: '55', cost: 100 })!
    expect(JSON.parse(m.body)).toEqual({ transaction_id: '{{transactionId}}', message: null })
  })
  it('Kick: id na URL vira marcador', () => {
    const m = extrairMolde('kick', { method: 'POST', url: 'https://kick.com/api/v2/channels/canal/rewards/55/redeem', headers: {}, corpo: '{}' }, { rewardId: '55', cost: 100 })!
    expect(m.url).toBe('https://kick.com/api/v2/channels/canal/rewards/{{rewardId}}/redeem')
  })
  it('ignora requisição que não é troca', () => {
    expect(extrairMolde('twitch', { method: 'POST', url: 'https://gql.twitch.tv/gql', headers: {}, corpo: '{"operationName":"ChannelPointsContext"}' }, { rewardId: 'R1', cost: 1 })).toBeNull()
  })
})

describe('extrairMolde — extras', () => {
  it('Twitch: objeto único, rewardID de outra recompensa não casa', () => {
    const op = { operationName: 'RedeemCustomReward', variables: { input: { channelID: '1', cost: 5, prompt: null, rewardID: 'OUTRA', title: 't', transactionID: 'x' } } }
    expect(extrairMolde('twitch', { method: 'POST', url: 'https://gql.twitch.tv/gql', headers: {}, corpo: JSON.stringify(op) }, { rewardId: 'R1', cost: 5 })).toBeNull()
    const m = extrairMolde('twitch', { method: 'POST', url: 'https://gql.twitch.tv/gql', headers: { authorization: 'OAuth W', 'X-Device-Id': 'D', 'Content-Length': '9' }, corpo: JSON.stringify({ ...op, variables: { input: { ...op.variables.input, rewardID: 'R1' } } }) }, { rewardId: 'R1', cost: 5 })!
    expect(JSON.parse(m.body).variables.input.rewardID).toBe('{{rewardId}}')
    expect(m.headers).toEqual({ authorization: 'OAuth W', 'X-Device-Id': 'D' })
    expect(exigeIntegridade(m)).toBe(false)
  })
  it('Twitch: só a operação de troca fica no lote', () => {
    const corpo = JSON.stringify([{ operationName: 'Outra' }, { operationName: 'RedeemCustomReward', variables: { input: { rewardID: 'R1', cost: 5 } } }])
    const m = extrairMolde('twitch', { method: 'POST', url: 'https://gql.twitch.tv/gql', headers: { 'Client-Integrity': 'I' }, corpo }, { rewardId: 'R1', cost: 5 })!
    expect(JSON.parse(m.body)).toHaveLength(1)
    expect(exigeIntegridade(m)).toBe(true)
  })
  it('Kick: id no corpo, custo marcado, Authorization/Cookie fora', () => {
    const m = extrairMolde('kick', { method: 'POST', url: 'https://kick.com/api/v2/channels/canal55/rewards/redeem', headers: { Authorization: 'Bearer X', Cookie: 'c', 'X-XSRF-TOKEN': 'x', Accept: 'a' }, corpo: '{"reward_id":"55","cost":100}' }, { rewardId: '55', cost: 100 })!
    expect(m.url).toBe('https://kick.com/api/v2/channels/canal55/rewards/redeem')
    expect(JSON.parse(m.body)).toEqual({ reward_id: '{{rewardId}}', cost: '{{cost}}' })
    expect(m.headers).toEqual({ 'X-XSRF-TOKEN': 'x', Accept: 'a' })
  })
  it('Kick: fora de kick.com ou sem "reward" não casa', () => {
    expect(extrairMolde('kick', { method: 'POST', url: 'https://evil.com/rewards/55', headers: {}, corpo: '' }, { rewardId: '55', cost: 1 })).toBeNull()
    expect(extrairMolde('kick', { method: 'POST', url: 'https://kick.com/api/v2/chat/55', headers: {}, corpo: '' }, { rewardId: '55', cost: 1 })).toBeNull()
  })
})

describe('ModoAprender', () => {
  function falsos() {
    const ouvintes: Record<string, any> = {}
    const ses = { webRequest: {
      onBeforeRequest: (f: any) => { ouvintes.antes = f },
      onBeforeSendHeaders: (f: any) => { ouvintes.headers = f }
    } }
    const eventos: Record<string, () => void> = {}
    const w = {
      destruida: false, url: '',
      loadURL: vi.fn(async function (this: any, u: string) { w.url = u }),
      isDestroyed: () => w.destruida, setTitle() {}, focus() {},
      close: vi.fn(() => { w.destruida = true; eventos.closed?.() }),
      on: (ev: string, f: () => void) => { eventos[ev] = f },
      webContents: { id: 7, on() {}, executeJavaScript: vi.fn(async () => {}), isDestroyed: () => false }
    }
    return { ses, w, ouvintes }
  }
  const conta = { id: 'c1', plataforma: 'twitch' as const, usuario: 'eu', partition: 'persist:twitch-x', canais: [], regras: [] }
  const corpo = JSON.stringify({ operationName: 'RedeemCustomReward', variables: { input: { rewardID: 'R1', cost: 5 } } })
  const enviar = (o: any, d: any) => new Promise<void>((ok) => o.antes({ id: 1, method: 'POST', url: 'https://gql.twitch.tv/gql', uploadData: [{ bytes: Buffer.from(corpo) }], ...d }, () => ok()))
  const headers = (o: any, d: any) => new Promise<void>((ok) => o.headers({ id: 1, url: 'https://gql.twitch.tv/gql', requestHeaders: { 'Client-Id': 'web' }, ...d }, () => ok()))

  it('captura a troca feita na janela, grava o molde e fecha', async () => {
    const { ses, w, ouvintes } = falsos()
    const aoMolde = vi.fn(); const aoFim = vi.fn()
    new ModoAprender({ sessao: () => ses as any, janela: () => w as any }).iniciar(conta, { canal: 'pokeidle', rewardId: 'R1', cost: 5, title: 'Pokébola' }, aoMolde, aoFim)
    expect(w.url).toBe('https://www.twitch.tv/pokeidle')
    await enviar(ouvintes, { webContentsId: 7 }); await headers(ouvintes, { webContentsId: 7 })
    expect(aoMolde).toHaveBeenCalledWith(expect.objectContaining({ plataforma: 'twitch', headers: { 'Client-Id': 'web' } }))
    await new Promise((r) => setImmediate(r))
    expect(w.close).toHaveBeenCalled()
    expect(aoFim).toHaveBeenCalledWith(true)
  })
  it('ignora requisições de outros webContents (ex.: a ponte)', async () => {
    const { ses, w, ouvintes } = falsos()
    const aoMolde = vi.fn()
    new ModoAprender({ sessao: () => ses as any, janela: () => w as any }).iniciar(conta, { canal: 'pokeidle', rewardId: 'R1', cost: 5 }, aoMolde)
    await enviar(ouvintes, { webContentsId: undefined }); await headers(ouvintes, { webContentsId: undefined })
    expect(aoMolde).not.toHaveBeenCalled()
  })
  it('recusa canal com caracteres estranhos', () => {
    const { ses, w } = falsos()
    expect(() => new ModoAprender({ sessao: () => ses as any, janela: () => w as any }).iniciar(conta, { canal: '../x', rewardId: 'R1', cost: 5 }, () => {})).toThrow()
  })
  it('cancelar(contaId) fecha a janela aberta e não captura mais nada (conta removida)', async () => {
    const { ses, w, ouvintes } = falsos()
    const aoMolde = vi.fn(); const aoFim = vi.fn()
    const m = new ModoAprender({ sessao: () => ses as any, janela: () => w as any })
    m.iniciar(conta, { canal: 'pokeidle', rewardId: 'R1', cost: 5 }, aoMolde, aoFim)
    m.cancelar('c1')
    expect(w.close).toHaveBeenCalled()
    expect(aoFim).toHaveBeenCalledWith(false)
    m.cancelar('inexistente') // sem janela: não faz nada
  })
})
