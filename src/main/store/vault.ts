import { createRequire } from 'node:module'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'

export interface Cifra {
  cifrar(t: string): Buffer
  decifrar(b: Buffer): string
}

/** Cifra baseada no safeStorage do Electron (DPAPI no Windows).
 *  O 'electron' é carregado só aqui (não no topo) para os testes rodarem em Node puro. */
export function cifraSafeStorage(): Cifra {
  const { safeStorage } = createRequire(import.meta.url)('electron') as typeof import('electron')
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Cifragem do sistema indisponível: não é possível usar o cofre.')
  }
  return {
    cifrar: (t) => safeStorage.encryptString(t),
    decifrar: (b) => safeStorage.decryptString(b)
  }
}

export class Vault {
  private dados: Record<string, unknown> = {}

  constructor(private readonly arquivo: string, private readonly cifra: Cifra) {}

  /** Se o arquivo existe mas não decifra/parseia (corrompido ou DPAPI de outro perfil do Windows),
   *  move para `<arquivo>.corrompido` (sobrescrevendo um anterior) e começa com cofre vazio. Nunca lança. */
  carregar(): void {
    if (!existsSync(this.arquivo)) { this.dados = {}; return }
    try {
      this.dados = JSON.parse(this.cifra.decifrar(readFileSync(this.arquivo))) as Record<string, unknown>
    } catch {
      const backup = this.arquivo + '.corrompido'
      renameSync(this.arquivo, backup)
      console.warn(`Cofre ilegível (corrompido ou de outro usuário do Windows). Movido para ${backup}; começando vazio.`)
      this.dados = {}
    }
  }

  get<T>(chave: string): T | undefined {
    return this.dados[chave] as T | undefined
  }

  set(chave: string, valor: unknown): void {
    this.dados[chave] = valor
    this.gravar()
  }

  apagar(chave: string): void {
    delete this.dados[chave]
    this.gravar()
  }

  chaves(prefixo = ''): string[] {
    return Object.keys(this.dados).filter((k) => k.startsWith(prefixo))
  }

  private gravar(): void {
    const tmp = this.arquivo + '.tmp'
    writeFileSync(tmp, this.cifra.cifrar(JSON.stringify(this.dados)))
    renameSync(tmp, this.arquivo)
  }
}
