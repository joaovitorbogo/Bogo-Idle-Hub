// Trocadores da Twitch e da Kick: classificação de erro (protocolo x comum) e uso do molde.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ContaTwitch, classificarTrocaTwitch } from '../../src/farm/twitch/twitch-account'
import { ContaKick, classificarTrocaKick } from '../../src/farm/kick/kick-account'
import { aplicarMolde } from '../../src/farm/redeem/molde'
import { RelogioFalso } from '../../src/shared/relogio'
import { TwitchWatcher } from '../../src/farm/twitch/watcher'

const rec = { id: 'R1', titulo: 'Poké "bola"', custo: 1000, ativa: true, pausada: false, emEstoque: true, pedeTexto: false }
const contaT = { id: 'c1', plataforma: 'twitch' as const, usuario: 'eu', canais: [{ slug: 'pokeidle', ativo: true }], regras: [], podeTrocar: true, twitch: { token: 'TV', deviceId: 'D', userId: 'U' } }

describe('classificarTrocaTwitch', () => {
  it('sucesso', () => {
    expect(classificarTrocaTwitch(200, JSON.stringify({ data: { redeemCommunityPointsCustomReward: { error: null, redemption: { id: 'x' } } } }))).toMatchObject({ ok: true })
  })
  it('erro do canal é falha comum com o código', () => {
    expect(classificarTrocaTwitch(200, JSON.stringify({ data: { redeemCommunityPointsCustomReward: { error: { code: 'NOT_ENOUGH_POINTS' } } } })))
      .toMatchObject({ ok: false, erro: 'NOT_ENOUGH_POINTS (saldo insuficiente)', protocolo: false })
    expect(classificarTrocaTwitch(200, JSON.stringify({ data: { redeemCommunityPointsCustomReward: { error: { code: 'PROPERTIES_MISMATCH' } } } })))
      .toMatchObject({ ok: false, erro: expect.stringMatching(/^PROPERTIES_MISMATCH \(.*descrição/), protocolo: false })
    expect(classificarTrocaTwitch(200, JSON.stringify({ data: { redeemCommunityPointsCustomReward: { error: { code: 'OUTRO' } } } })))
      .toMatchObject({ erro: 'OUTRO' })
  })
  it.each([
    [200, '{"errors":[{"message":"PersistedQueryNotFound"}]}'],
    [200, '[{"errors":[{"message":"failed integrity check"}],"data":{"redeemCommunityPointsCustomReward":null}}]'],
    [200, '{"errors":[{"message":"unknown operation"}]}'],
    [400, 'bad'],
    [200, '<html>']
  ])('protocolo: HTTP %i %s', (status, corpo) => {
    expect(classificarTrocaTwitch(status, corpo)).toMatchObject({ ok: false, protocolo: true })
  })
  it('401/403 e GQL unauthorized não são protocolo (levam a relogar, não ao modo aprender)', () => {
    expect(classificarTrocaTwitch(401, '{}')).toMatchObject({ ok: false, protocolo: false, transitorio: true })
    expect(classificarTrocaTwitch(403, '')).toMatchObject({ ok: false, protocolo: false, transitorio: true })
    expect(classificarTrocaTwitch(200, '{"errors":[{"message":"unauthorized"}]}')).toMatchObject({ ok: false, protocolo: false })
  })
  it('GQL unauthorized (HTTP 200) é problema de login: transitório, não conta para desativar a regra', () => {
    const corpo = JSON.stringify([{ errors: [{ message: 'unauthorized' }] }])
    expect(classificarTrocaTwitch(200, corpo)).toMatchObject({ ok: false, protocolo: false, transitorio: true })
    expect(classificarTrocaTwitch(200, corpo)).toMatchObject({ erro: expect.stringMatching(/relog/i) })
  })
  it('429 e 5xx são falhas comuns; bruto vem junto', () => {
    expect(classificarTrocaTwitch(429, '')).toMatchObject({ ok: false, protocolo: false })
    expect(classificarTrocaTwitch(503, 'x')).toMatchObject({ ok: false, protocolo: false, bruto: expect.stringContaining('503') })
  })
})

describe('aplicarMolde', () => {
  it('cost vira número, textos escapados', () => {
    const p = aplicarMolde({ plataforma: 'twitch', method: 'POST', url: 'https://gql.twitch.tv/gql', headers: { A: '1' },
      body: '{"input":{"cost":"{{cost}}","rewardID":"{{rewardId}}","title":"{{title}}","channelID":"{{channelId}}","transactionID":"{{transactionId}}"}}' },
    { rewardId: 'R1', cost: 1000, transactionId: 'T', channelId: '777', title: 'Poké "bola"' })
    expect(JSON.parse(p.body)).toEqual({ input: { cost: 1000, rewardID: 'R1', title: 'Poké "bola"', channelID: '777', transactionID: 'T' } })
  })
  it('prompt vira texto JSON ou null (a Twitch compara com a descrição da recompensa)', () => {
    const m = { plataforma: 'twitch' as const, method: 'POST', url: 'https://gql.twitch.tv/gql', headers: {}, body: '{"prompt":"{{prompt}}"}' }
    expect(JSON.parse(aplicarMolde(m, { rewardId: 'R', cost: 1, transactionId: 'T', prompt: 'Diz "oi"' }).body)).toEqual({ prompt: 'Diz "oi"' })
    expect(JSON.parse(aplicarMolde(m, { rewardId: 'R', cost: 1, transactionId: 'T' }).body)).toEqual({ prompt: null })
  })
})

async function contaTwitch(o: { molde?: any; bruta?: any; http?: any; pagina?: any } = {}) {
  const gql = {
    op: vi.fn(async (nome: string) => {
      if (nome === 'GetIDFromLogin') return { data: { user: { id: '777' } } }
      if (nome === 'ChannelPointsContext') return { data: { community: { channel: { self: { communityPoints: { balance: 5000 } }, communityPointsSettings: { customRewards: [] } } } } }
      return { data: {} }
    }),
    bruta: vi.fn(o.bruta ?? (async () => ({ status: 200, text: '{"data":{"redeemCommunityPointsCustomReward":{"error":null}}}' })))
  }
  const ps = { inscrever() {}, iniciar() {}, parar() {} }
  const c = new ContaTwitch({ conta: { ...contaT, molde: o.molde }, http: o.http ?? ({} as any), relogio: new RelogioFalso(), emitir: () => {}, gql: gql as any, pubsub: ps as any, pausa: async () => {}, pagina: o.pagina })
  await c.iniciar()
  return { c, gql }
}

describe('ContaTwitch.trocar', () => {
  beforeEach(() => { vi.spyOn(TwitchWatcher.prototype, 'iniciar').mockImplementation(() => {}); vi.spyOn(TwitchWatcher.prototype, 'atualizarStream').mockResolvedValue() })
  afterEach(() => { vi.restoreAllMocks() })
  it('sem molde: RedeemCustomReward com as variáveis do §6.3', async () => {
    const { c, gql } = await contaTwitch()
    expect(await c.trocar('PokeIdle', rec)).toMatchObject({ ok: true })
    const [nome, v] = gql.bruta.mock.calls[0] as any
    expect(nome).toBe('RedeemCustomReward')
    expect(v.input).toMatchObject({ channelID: '777', cost: 1000, prompt: null, rewardID: 'R1', title: 'Poké "bola"' })
    expect(v.input.transactionID).toMatch(/^[0-9a-f]{32}$/)
    c.parar()
  })
  it('manda a descrição (prompt) da recompensa: sem ela a Twitch responde PROPERTIES_MISMATCH', async () => {
    const { c, gql } = await contaTwitch()
    await c.trocar('pokeidle', { ...rec, prompt: 'Ganhe +15% de XP no PokeIdle' })
    expect((gql.bruta.mock.calls[0] as any)[1].input.prompt).toBe('Ganhe +15% de XP no PokeIdle')
    c.parar()
  })
  it('canal fora da lista é resolvido ao listar recompensas', async () => {
    const { c } = await contaTwitch()
    await c.listarRecompensas('outro')
    expect(c.channelId('outro')).toBe('777')
    expect(c.saldo('outro')).toBe(5000)
    c.parar()
  })
  it('com molde: manda pelo Http com os headers do molde e o token da TV se faltar Authorization', async () => {
    const http = { request: vi.fn(async () => ({ status: 200, text: '{"data":{"redeemCommunityPointsCustomReward":{"error":null}}}', headers: {} })) }
    const molde = { plataforma: 'twitch', method: 'POST', url: 'https://gql.twitch.tv/gql', headers: { 'Client-Id': 'web' }, body: '{"variables":{"input":{"rewardID":"{{rewardId}}","cost":"{{cost}}"}}}' }
    const { c, gql } = await contaTwitch({ molde, http })
    expect(await c.trocar('pokeidle', rec)).toMatchObject({ ok: true })
    expect(gql.bruta).not.toHaveBeenCalled()
    const req = (http.request.mock.calls[0] as any)[0]
    expect(req.headers).toEqual({ 'Client-Id': 'web', Authorization: 'OAuth TV' })
    expect(JSON.parse(req.body).variables.input).toEqual({ rewardID: 'R1', cost: 1000 })
    c.parar()
  })
  it('molde com Client-Integrity vai para a página oculta (sem o token de integridade capturado)', async () => {
    const pagina = vi.fn(async () => ({ ok: true, status: 200, corpo: '{"data":{"redeemCommunityPointsCustomReward":{"error":null}}}' }))
    const molde = { plataforma: 'twitch', method: 'POST', url: 'https://gql.twitch.tv/gql', headers: { 'Client-Id': 'web', 'Client-Integrity': 'VELHO', Authorization: 'OAuth WEB' }, body: '{}' }
    const { c } = await contaTwitch({ molde, pagina })
    expect(await c.trocar('pokeidle', rec)).toMatchObject({ ok: true })
    expect((pagina.mock.calls[0] as any)[0]).toMatchObject({ canal: 'pokeidle', url: 'https://gql.twitch.tv/gql', headers: { 'Client-Id': 'web', Authorization: 'OAuth WEB' } })
    expect((pagina.mock.calls[0] as any)[0].headers['Client-Integrity']).toBeUndefined()
    c.parar()
  })
  it('molde com URL fora da Twitch é recusado', async () => {
    const http = { request: vi.fn() }
    const { c } = await contaTwitch({ http, molde: { plataforma: 'twitch', method: 'POST', url: 'https://evil.example/gql', headers: {}, body: '{}' } })
    expect(await c.trocar('pokeidle', rec)).toMatchObject({ ok: false, protocolo: true })
    expect(http.request).not.toHaveBeenCalled()
    c.parar()
  })
})

describe('classificarTrocaKick', () => {
  it.each([400, 404, 405])('%i é protocolo', (status) => {
    expect(classificarTrocaKick({ ok: false, status, corpo: '' })).toMatchObject({ ok: false, protocolo: true })
  })
  it('2xx com JSON é ok; HTML é protocolo; erro de status no corpo é comum', () => {
    expect(classificarTrocaKick({ ok: true, status: 200, corpo: '{"data":{}}' })).toMatchObject({ ok: true })
    expect(classificarTrocaKick({ ok: true, status: 204, corpo: '' })).toMatchObject({ ok: true })
    expect(classificarTrocaKick({ ok: true, status: 200, corpo: '<!doctype html>' })).toMatchObject({ ok: false, protocolo: true })
    expect(classificarTrocaKick({ ok: true, status: 200, corpo: '{"status":{"error":true,"message":"Not enough points"}}' })).toMatchObject({ ok: false, protocolo: false, erro: 'Not enough points' })
    expect(classificarTrocaKick({ ok: false, status: 422, corpo: '{"message":"Not enough points"}' })).toMatchObject({ ok: false, protocolo: false })
    expect(classificarTrocaKick({ ok: false, status: 0, corpo: '', erro: 'timeout' })).toMatchObject({ ok: false, protocolo: false, erro: 'timeout' })
  })
  it('422 de validação (Laravel) é formato do pedido: protocolo, com os campos recusados no erro', () => {
    const corpo = '{"message":"The given data was invalid.","errors":{"transaction_id":["The transaction id field is required."]}}'
    const r = classificarTrocaKick({ ok: false, status: 422, corpo })
    expect(r).toMatchObject({ ok: false, protocolo: true })
    expect(!r.ok && r.erro).toBe('HTTP 422: The given data was invalid. (transaction_id: The transaction id field is required.)')
    expect(classificarTrocaKick({ ok: false, status: 422, corpo: '{"message":"The given data was invalid."}' })).toMatchObject({ ok: false, protocolo: true })
  })
})

describe('ContaKick.trocar', () => {
  const contaK = { id: 'k1', plataforma: 'kick' as const, usuario: 'eu', canais: [], regras: [], podeTrocar: true }
  const apiBase = (enviar: any) => ({ livestreamId: async () => null, canal: async () => null, wsToken: async () => null, saldo: async () => 700, recompensas: async () => [rec], enviar })
  it('sem molde: POST /api/v2/channels/<slug>/rewards/<id>/redeem com transaction_id (ULID novo a cada troca)', async () => {
    const enviar = vi.fn(async () => ({ ok: true, status: 200, corpo: '{}' }))
    const k = new ContaKick({ conta: contaK, api: apiBase(enviar) as any, relogio: new RelogioFalso(), emitir: () => {} })
    expect(await k.trocar('Canal', rec)).toMatchObject({ ok: true })
    await k.trocar('Canal', rec)
    const [p1, p2] = enviar.mock.calls.map((c: any) => c[0])
    expect(p1).toMatchObject({ method: 'POST', url: 'https://kick.com/api/v2/channels/canal/rewards/R1/redeem' })
    expect(JSON.parse(p1.body).transaction_id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
    expect(JSON.parse(p1.body).transaction_id).not.toBe(JSON.parse(p2.body).transaction_id)
  })
  it('com molde: transaction_id novo em formato ULID', async () => {
    const enviar = vi.fn(async () => ({ ok: true, status: 200, corpo: '{}' }))
    const molde = { plataforma: 'kick' as const, method: 'POST', url: 'https://kick.com/api/v2/channels/c/rewards/{{rewardId}}/redeem', headers: {}, body: '{"transaction_id":"{{transactionId}}"}' }
    const k = new ContaKick({ conta: { ...contaK, molde }, api: apiBase(enviar) as any, relogio: new RelogioFalso(), emitir: () => {} })
    await k.trocar('c', rec)
    expect(JSON.parse((enviar.mock.calls[0] as any)[0].body).transaction_id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
  })
  it('com molde: usa o molde pela ponte', async () => {
    const enviar = vi.fn(async () => ({ ok: true, status: 200, corpo: '{}' }))
    const molde = { plataforma: 'kick' as const, method: 'POST', url: 'https://kick.com/api/v2/x/rewards/{{rewardId}}/claim', headers: { 'X-A': '1' }, body: '{"reward_id":"{{rewardId}}"}' }
    const k = new ContaKick({ conta: { ...contaK, molde }, api: apiBase(enviar) as any, relogio: new RelogioFalso(), emitir: () => {} })
    await k.trocar('canal', rec)
    expect((enviar.mock.calls[0] as any)[0]).toEqual({ method: 'POST', url: 'https://kick.com/api/v2/x/rewards/R1/claim', headers: { 'X-A': '1' }, body: '{"reward_id":"R1"}' })
  })
  it('prepararTroca lê recompensas e saldo do canal', async () => {
    const k = new ContaKick({ conta: contaK, api: apiBase(vi.fn()) as any, relogio: new RelogioFalso(), emitir: () => {} })
    k.iniciar()
    await k.prepararTroca('canal')
    expect(k.saldo('canal')).toBe(700)
    expect(k.recompensas('canal')).toEqual([rec])
    k.parar()
  })
})
