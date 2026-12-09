// "Aceleração de GPU" (Configurações). Desligada por padrão: medido com 2 contas PokeIdle a 5 fps, o processo
// de GPU do Chromium sozinho ocupava ~230 MB privados (tela inteira composta em textura por view), e sem ele
// a memória privada do Hub caiu de 606 para 377 MB; a CPU também caiu (36,6% → 15% de um núcleo), porque o
// jogo é DOM/CSS, não WebGL. Quem roda a 30/60 fps pode preferir ligá-la.
// app.disableHardwareAcceleration() só vale antes do app ficar pronto, antes da store existir: por isso o
// arquivo é lido aqui, direto, uma vez. Mudar a opção vale a partir do próximo início do Hub.
import { readFileSync } from 'node:fs'

export function gpuLigadaNoArquivo(arquivo: string): boolean {
  try {
    const d = JSON.parse(readFileSync(arquivo, 'utf8')) as { config?: { aceleracaoGpu?: unknown } }
    return d?.config?.aceleracaoGpu === true
  } catch {
    return false
  }
}
