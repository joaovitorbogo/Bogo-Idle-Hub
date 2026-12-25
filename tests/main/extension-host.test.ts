import { describe, it, expect, vi } from 'vitest'
vi.mock('electron', () => ({}))
vi.mock('electron-chrome-extensions', () => ({}))
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { ExtensionHost, exigeEnergia, janelaDaAba, lerManifesto } from '../../src/main/extensions/extension-host'
import { ProfileStore } from '../../src/main/store/profile-store'

const POKEIDLE = resolve('../pokeidle-hub')

describe('lerManifesto', () => {
  it.skipIf(!existsSync(POKEIDLE))('lê a pokeidle-hub', () => {
    // A pasta vizinha é a extensão de verdade, que muda de versão.
    const { version } = JSON.parse(readFileSync(join(POKEIDLE, 'manifest.json'), 'utf8')) as { version: string }
    const m = lerManifesto(POKEIDLE)
    expect(m).toMatchObject({ nome: 'PokeIdle Hub', versao: version, mv: 3 })
    expect(m.id).toMatch(/^pokeidle-hub-[0-9a-f]{8}$/)
  })
  it('recusa MV2', () => {
    const d = mkdtempSync(join(tmpdir(), 'ext-')); writeFileSync(join(d, 'manifest.json'), '{"manifest_version":2,"name":"x","version":"1"}')
    expect(() => lerManifesto(d)).toThrow(/MV3/)
  })
  it('recusa pasta sem manifest.json', () => {
    const d = mkdtempSync(join(tmpdir(), 'ext-'))
    expect(() => lerManifesto(d)).toThrow(/manifest\.json/)
  })
  it('o id depende da pasta (mesma pasta, mesmo id)', () => {
    const a = criarExt({ name: 'Minha Ext' }); const b = criarExt({ name: 'Minha Ext' })
    expect(lerManifesto(a).id).toBe(lerManifesto(a).id)
    expect(lerManifesto(a).id).not.toBe(lerManifesto(b).id)
    expect(lerManifesto(a).id).toMatch(/^minha-ext-[0-9a-f]{8}$/)
  })
})

function criarExt(extra: Record<string, unknown> = {}, arquivos: Record<string, string> = {}): string {
  const d = mkdtempSync(join(tmpdir(), 'ext-'))
  writeFileSync(join(d, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Teste', version: '2.0', ...extra }))
  for (const [nome, conteudo] of Object.entries(arquivos)) {
    mkdirSync(join(d, nome, '..'), { recursive: true })
    writeFileSync(join(d, nome), conteudo)
  }
  return d
}

function novoHost(): { host: ExtensionHost; store: ProfileStore; dir: string } {
  const base = mkdtempSync(join(tmpdir(), 'hub-'))
  const store = new ProfileStore(join(base, 'profiles.json'))
  store.carregar()
  const dir = join(base, 'extensoes')
  return { host: new ExtensionHost(store, dir), store, dir }
}

describe('ExtensionHost', () => {
  it('instala uma pasta: copia para a pasta de extensões e grava no store', async () => {
    const { host, store, dir } = novoHost()
    const origem = criarExt({ name: 'Teste' }, { 'background.js': '// sw' })
    const info = await host.instalar(origem)
    expect(info).toMatchObject({ id: lerManifesto(origem).id, nome: 'Teste', versao: '2.0', pasta: join(dir, info.id) })
    expect(existsSync(join(info.pasta, 'background.js'))).toBe(true)
    expect(store.dados.extensoes).toEqual([info])
  })

  it('reinstalar da mesma pasta atualiza em vez de duplicar', async () => {
    const { host, store } = novoHost()
    const origem = criarExt({ version: '1.0' })
    await host.instalar(origem)
    writeFileSync(join(origem, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Teste', version: '1.1' }))
    await host.instalar(origem)
    expect(store.dados.extensoes.map((e) => e.versao)).toEqual(['1.1'])
  })

  it.skipIf(process.platform !== 'win32')('instala de .zip com a extensão dentro de uma pasta', async () => {
    const { host, store } = novoHost()
    const origem = criarExt({ name: 'Zipada' }, { 'popup.html': '<p>oi</p>' })
    const zip = join(mkdtempSync(join(tmpdir(), 'zip-')), 'zipada.zip')
    // O zip com a pasta dentro (como o "Enviar para > Pasta compactada" do Explorer), feito pelo tar do Windows.
    execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-cf', zip, '-C', join(origem, '..'), basename(origem)])
    const info = await host.instalar(zip)
    expect(info.id).toMatch(/^zipada-[0-9a-f]{8}$/)
    expect(existsSync(join(info.pasta, 'popup.html'))).toBe(true)
    expect((await host.instalar(zip)).id).toBe(info.id) // reinstalar o mesmo .zip atualiza
    expect(store.dados.extensoes).toHaveLength(1)
  }, 30_000)

  it('recusa instalar MV2 sem mexer no store', async () => {
    const { host, store } = novoHost()
    await expect(host.instalar(criarExt({ manifest_version: 2 }))).rejects.toThrow(/MV3/)
    expect(store.dados.extensoes).toEqual([])
  })

  it('remover apaga a pasta, tira do store e desliga dos perfis', async () => {
    const { host, store } = novoHost()
    const info = await host.instalar(criarExt())
    store.salvarPerfil({ ...store.novoPerfil('pokeidle', 'A'), extensoes: [info.id, 'outra'] })
    host.remover(info.id)
    expect(existsSync(info.pasta)).toBe(false)
    expect(store.dados.extensoes).toEqual([])
    expect(store.dados.perfis[0].extensoes).toEqual(['outra'])
  })

  it('acoes: só extensões ligadas no perfil e com "action", com título e ícone', async () => {
    const { host, store } = novoHost()
    const comAcao = await host.instalar(criarExt(
      { name: 'Com ação', action: { default_title: 'Abrir', default_popup: 'popup.html', default_icon: { 16: 'i16.png', 32: 'i32.png' } } },
      { 'i16.png': 'x', 'i32.png': 'png32' }))
    const semAcao = await host.instalar(criarExt({ name: 'Sem ação' }))
    const desligada = await host.instalar(criarExt({ name: 'Desligada', action: {} }))
    const p = { ...store.novoPerfil('pokeidle', 'A'), extensoes: [comAcao.id, semAcao.id] }
    store.salvarPerfil(p)
    const acoes = host.acoes(p.id)
    expect(acoes).toEqual([{ extId: comAcao.id, titulo: 'Abrir', icone: `data:image/png;base64,${Buffer.from('png32').toString('base64')}` }])
    expect(acoes.some((a) => a.extId === desligada.id)).toBe(false)
    expect(host.acoes('nao-existe')).toEqual([])
  })

  it('acoes: sem default_title usa o nome; sem ícone fica sem ícone', async () => {
    const { host, store } = novoHost()
    const x = await host.instalar(criarExt({ name: 'Nome', action: {} }))
    const p = { ...store.novoPerfil('pokeidle', 'A'), extensoes: [x.id] }
    store.salvarPerfil(p)
    expect(host.acoes(p.id)).toEqual([{ extId: x.id, titulo: 'Nome' }])
  })
})

describe('exigeEnergia', () => {
  it('só quando um perfil LIGADO usa uma extensão com permissão power', async () => {
    const { host, store } = novoHost()
    const comPower = await host.instalar(criarExt({ permissions: ['storage', 'power'] }))
    const semPower = await host.instalar(criarExt({ permissions: ['storage'] }))
    const temPower = (id: string) => id === comPower.id
    const base = store.novoPerfil('pokeidle', 'A')
    expect(exigeEnergia([{ ...base, extensoes: [semPower.id] }], temPower)).toBe(false)
    expect(exigeEnergia([{ ...base, extensoes: [comPower.id], ligado: false }], temPower)).toBe(false)
    expect(exigeEnergia([{ ...base, extensoes: [semPower.id, comPower.id] }], temPower)).toBe(true)
    expect(host.temPermissao(comPower.id, 'power')).toBe(true)
    expect(host.temPermissao(semPower.id, 'power')).toBe(false)
  })
})

describe('janelaDaAba (callbacks removeTab/selectTab da lib)', () => {
  const wc = (destruido = false) => ({ isDestroyed: () => destruido }) as unknown as import('electron').WebContents
  it('acha só a janela aberta por extensão dona da aba', () => {
    const aba = wc(); const outra = wc()
    const w = { isDestroyed: () => false, webContents: aba }
    expect(janelaDaAba(aba, [{ isDestroyed: () => false, webContents: outra }, w])).toBe(w)
    expect(janelaDaAba(wc(), [w])).toBeUndefined() // a view do jogo não está na lista: nada a fechar
  })
  it('aba já destruída (a lib chama no "destroyed", inclusive no app.exit) não lança', () => {
    const janelaQueLanca = { isDestroyed: () => false, get webContents(): never { throw new TypeError('Object has been destroyed') } }
    expect(janelaDaAba(wc(true), [janelaQueLanca])).toBeUndefined()
  })
  it('janela destruída no meio do caminho não lança', () => {
    const janelaQueLanca = { isDestroyed: () => false, get webContents(): never { throw new TypeError('Object has been destroyed') } }
    expect(janelaDaAba(wc(), [janelaQueLanca])).toBeUndefined()
    expect(janelaDaAba(wc(), [{ isDestroyed: () => true, webContents: wc() }])).toBeUndefined()
  })
})
