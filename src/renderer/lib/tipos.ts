// Espelho de ResumoDia (src/main/store/event-log.ts): o renderer não importa código do main.
export interface ResumoDia {
  data: string
  quedas: number
  recargas: number
  pontos: number
  bonus: number
  trocasOk: number
  trocasFalhas: number
  porPerfil: Record<string, { quedas: number }>
  porConta: Record<string, { pontos: number; trocasOk: number }>
}
