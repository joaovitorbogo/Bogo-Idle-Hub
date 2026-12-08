import { app } from 'electron'
import { join } from 'node:path'

export const dirDados = (): string => app.getPath('userData')
export const arqPerfis = (): string => join(dirDados(), 'profiles.json')
export const arqVault = (): string => join(dirDados(), 'vault.bin')
export const dirEventos = (): string => join(dirDados(), 'eventos')
export const dirExtensoes = (): string => join(dirDados(), 'extensoes')
/** Storage dos módulos PokeIdle, um arquivo por perfil. */
export const dirModulos = (): string => join(dirDados(), 'modulos')
/** Cópia da extensão PokeIdle Hub: na raiz do projeto em dev; em resources/ instalado (como games/). */
export const raizModulosPokeIdle = (): string =>
  join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'modulos', 'pokeidle-hub')
