import { app } from 'electron'
import { join } from 'node:path'

export const dirDados = (): string => app.getPath('userData')
export const arqPerfis = (): string => join(dirDados(), 'profiles.json')
export const arqVault = (): string => join(dirDados(), 'vault.bin')
export const dirEventos = (): string => join(dirDados(), 'eventos')
export const dirExtensoes = (): string => join(dirDados(), 'extensoes')
