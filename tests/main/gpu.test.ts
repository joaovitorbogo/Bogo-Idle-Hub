import { describe, it, expect } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gpuLigadaNoArquivo } from '../../src/main/gpu'

const arquivo = (conteudo: string | null): string => {
  const p = join(mkdtempSync(join(tmpdir(), 'gpu-')), 'profiles.json')
  if (conteudo !== null) writeFileSync(p, conteudo)
  return p
}

describe('gpuLigadaNoArquivo (aceleração de GPU, lida antes do app ficar pronto)', () => {
  it('só liga com aceleracaoGpu === true na config salva', () => {
    expect(gpuLigadaNoArquivo(arquivo(JSON.stringify({ config: { aceleracaoGpu: true } })))).toBe(true)
    expect(gpuLigadaNoArquivo(arquivo(JSON.stringify({ config: { aceleracaoGpu: false } })))).toBe(false)
  })
  it('sem arquivo, sem a opção, valor estranho ou JSON quebrado → desligada (o padrão econômico)', () => {
    expect(gpuLigadaNoArquivo(arquivo(null))).toBe(false)
    expect(gpuLigadaNoArquivo(arquivo(JSON.stringify({ config: {} })))).toBe(false)
    expect(gpuLigadaNoArquivo(arquivo(JSON.stringify({ config: { aceleracaoGpu: 'sim' } })))).toBe(false)
    expect(gpuLigadaNoArquivo(arquivo('{quebrado'))).toBe(false)
  })
})
