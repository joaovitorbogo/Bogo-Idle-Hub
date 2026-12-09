import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import {
  CONFIG_PADRAO, type Configuracoes, type ExtensaoInfo, type HubData,
  type Game, type Plataforma, type Profile, type StreamAccount
} from '../../shared/types'
import { jogoExtraValido } from '../../shared/jogo-link'

function dadosVazios(): HubData {
  return { versao: 1, perfis: [], contas: [], extensoes: [], config: structuredClone(CONFIG_PADRAO), jogosExtras: [] }
}

export class ProfileStore extends EventEmitter {
  private d: HubData = dadosVazios()

  constructor(private readonly arquivo: string) { super() }

  get dados(): HubData { return this.d }

  carregar(): HubData {
    if (!existsSync(this.arquivo)) { this.d = dadosVazios(); return this.d }
    try {
      const bruto = JSON.parse(readFileSync(this.arquivo, 'utf8')) as Partial<HubData>
      this.d = {
        versao: 1,
        perfis: bruto.perfis ?? [],
        contas: bruto.contas ?? [],
        extensoes: bruto.extensoes ?? [],
        jogosExtras: Array.isArray(bruto.jogosExtras) ? bruto.jogosExtras.filter(jogoExtraValido) : [],
        config: {
          ...CONFIG_PADRAO, ...bruto.config,
          notificacoes: { ...CONFIG_PADRAO.notificacoes, ...bruto.config?.notificacoes }
        }
      }
    } catch {
      try { renameSync(this.arquivo, this.arquivo + '.corrompido') } catch { /* ignora */ }
      this.d = dadosVazios()
    }
    return this.d
  }

  salvarPerfil(p: Profile): void {
    this.upsert(this.d.perfis, p); this.gravar()
  }

  removerPerfil(id: string): void {
    this.d.perfis = this.d.perfis.filter((p) => p.id !== id); this.gravar()
  }

  salvarConta(c: StreamAccount): void {
    this.upsert(this.d.contas, c); this.gravar()
  }

  removerConta(id: string): void {
    this.d.contas = this.d.contas.filter((c) => c.id !== id)
    for (const p of this.d.perfis) {
      if (p.twitchId === id) delete p.twitchId
      if (p.kickId === id) delete p.kickId
    }
    this.gravar()
  }

  /** Importação: troca perfis e contas de uma vez (uma gravação, um 'mudou'). */
  substituirPerfisEContas(perfis: Profile[], contas: StreamAccount[]): void {
    this.d.perfis = perfis; this.d.contas = contas; this.gravar()
  }

  /** "Outros": guarda o jogo do link colado (o mesmo id de novo não duplica). */
  adicionarJogo(g: Game): void {
    if (this.d.jogosExtras.some((x) => x.id === g.id)) return
    this.d.jogosExtras = [...this.d.jogosExtras, g]; this.gravar()
  }

  salvarConfig(c: Configuracoes): void { this.d.config = c; this.gravar() }

  salvarExtensoes(e: ExtensaoInfo[]): void { this.d.extensoes = e; this.gravar() }

  /** Tira a extensão da lista e desliga dos perfis que a usavam (uma gravação só). */
  removerExtensao(id: string): void {
    this.d.extensoes = this.d.extensoes.filter((e) => e.id !== id)
    this.d.perfis = this.d.perfis.map((p) => (p.extensoes.includes(id) ? { ...p, extensoes: p.extensoes.filter((x) => x !== id) } : p))
    this.gravar()
  }

  novoPerfil(gameId: string, apelido: string): Profile {
    return {
      id: randomUUID(), gameId, apelido, cor: '#7c5cff',
      partition: `persist:game-${randomUUID()}`,
      extensoes: [], abasExtras: [],
      vinculoConfirmado: { twitch: false, kick: false },
      autoRelogin: false, ligado: true
    }
  }

  novaConta(plataforma: Plataforma, usuario: string): StreamAccount {
    return {
      id: randomUUID(), plataforma, usuario,
      partition: `persist:${plataforma}-${randomUUID()}`,
      canais: [], regras: []
    }
  }

  private upsert<T extends { id: string }>(lista: T[], item: T): void {
    const i = lista.findIndex((x) => x.id === item.id)
    if (i >= 0) lista[i] = item; else lista.push(item)
  }

  private gravar(): void {
    const tmp = this.arquivo + '.tmp'
    writeFileSync(tmp, JSON.stringify(this.d, null, 2))
    renameSync(tmp, this.arquivo)
    this.emit('mudou', this.d)
  }
}
