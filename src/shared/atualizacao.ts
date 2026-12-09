// Estado da atualização automática (electron-updater), como o painel mostra.
export type FaseAtualizacao =
  | 'desligada'     // fora do app instalado (dev, smoke): não checa
  | 'parada'        // instalado, ainda não checou
  | 'verificando'
  | 'sem_novidade'
  | 'baixando'
  | 'pronta'        // baixada: instala ao reiniciar (ou ao fechar o app)
  | 'erro'

export interface EstadoAtualizacao {
  fase: FaseAtualizacao
  versaoAtual: string
  /** Versão nova (baixando ou pronta). */
  nova?: string
  /** 0–100 enquanto baixa. */
  progresso?: number
  erro?: string
  /** Última checagem sem novidade. */
  verificadoEm?: number
}

export type AcaoAtualizacao = 'estado' | 'verificar' | 'instalar'
