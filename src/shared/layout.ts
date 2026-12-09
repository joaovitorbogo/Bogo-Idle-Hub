// src/shared/layout.ts (o main posiciona as views; o painel desenha os cabeçalhos no mesmo lugar)
// Cálculo puro dos retângulos da grade de contas (spec §7). Sem efeitos colaterais.

export interface Ret {
  x: number
  y: number
  width: number
  height: number
}

// colunas = ceil(sqrt(n)), linhas = ceil(n/colunas); células iguais com gap entre elas.
export function layoutGrade(area: Ret, n: number, gap = 0): Ret[] {
  if (n <= 0) return []
  const colunas = Math.ceil(Math.sqrt(n))
  const linhas = Math.ceil(n / colunas)
  const width = Math.floor((area.width - gap * (colunas - 1)) / colunas)
  const height = Math.floor((area.height - gap * (linhas - 1)) / linhas)
  const out: Ret[] = []
  for (let i = 0; i < n; i++) {
    const col = i % colunas
    const lin = Math.floor(i / colunas)
    out.push({
      x: area.x + col * (width + gap),
      y: area.y + lin * (height + gap),
      width,
      height
    })
  }
  return out
}

/** Modo Colunas: todas as contas lado a lado, uma linha só, colunas iguais com gap entre elas. */
export function layoutColunas(area: Ret, n: number, gap = 0): Ret[] {
  if (n <= 0) return []
  const width = Math.floor((area.width - gap * (n - 1)) / n)
  return Array.from({ length: n }, (_, i) => ({ x: area.x + i * (width + gap), y: area.y, width, height: area.height }))
}

/** Cabeçalho da conta (desenhado pelo painel) em cima; a view do jogo fica com o resto da célula. */
export function separarCabecalho(celula: Ret, altura: number): { cabecalho: Ret; view: Ret } {
  const h = Math.min(altura, celula.height)
  return {
    cabecalho: { x: celula.x, y: celula.y, width: celula.width, height: h },
    view: { x: celula.x, y: celula.y + h, width: celula.width, height: Math.max(0, celula.height - h) }
  }
}
