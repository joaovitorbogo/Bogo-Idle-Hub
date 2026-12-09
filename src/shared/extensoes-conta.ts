// Página Extensões: liga/desliga extensões e módulos do PokeIdle conta por conta (ou em todas de uma vez).
import type { Profile } from './types'
import type { ModuloPokeIdle } from './modulos'

export function comExtensao<T extends Pick<Profile, 'extensoes'>>(perfil: T, extId: string, ligar: boolean): T {
  if (ligar) return perfil.extensoes.includes(extId) ? perfil : { ...perfil, extensoes: [...perfil.extensoes, extId] }
  return { ...perfil, extensoes: perfil.extensoes.filter((x) => x !== extId) }
}

export function comModulo<T extends Pick<Profile, 'modulos'>>(perfil: T, modulo: ModuloPokeIdle, ligar: boolean): T {
  return { ...perfil, modulos: { ...perfil.modulos, [modulo]: ligar } }
}

export type EstadoTodas = 'todas' | 'nenhuma' | 'algumas'
export function estadoTodas<T>(perfis: readonly T[], ligado: (p: T) => boolean): EstadoTodas {
  const n = perfis.filter(ligado).length
  return n === 0 ? 'nenhuma' : n === perfis.length ? 'todas' : 'algumas'
}
