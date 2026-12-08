// src/main/views/layout.ts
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
