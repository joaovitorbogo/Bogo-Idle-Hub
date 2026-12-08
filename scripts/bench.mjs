// Roda `electron . --bench=<segundos>` (padrão 1800) e imprime a tabela markdown do resultado.
// Uso: node scripts/bench.mjs [segundos] [--dados=<pasta userData>] [--help]
// Sem --dados usa um userData temporário com 2 perfis de teste (não toca nos seus dados).
// Para medir com as contas reais: --dados="%APPDATA%/Bogo-Idle-Hub" (feche o app antes). O 'ligado' dos perfis não é gravado.
// O bench-<data>.json é gravado na raiz do projeto (ou na pasta de --dados, se o Electron for chamado direto).
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'

const segundos = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? 1800)
const dados = process.argv.find((a) => a.startsWith('--dados='))?.slice('--dados='.length)
if (process.argv.includes('--help')) {
  console.log('Uso: node scripts/bench.mjs [segundos=1800] [--dados=<pasta userData>]')
  process.exit(0)
}
const require = createRequire(import.meta.url)
const electron = require('electron')
const args = ['.', `--bench=${segundos}`, ...(dados ? [`--bench-dados=${dados}`] : []), `--bench-saida=${process.cwd()}`]
const r = spawnSync(electron, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
const linhas = (r.stdout ?? '').split('\n')
process.stdout.write(linhas.filter((l) => !l.startsWith('BENCH_JSON ')).join('\n'))
const linha = linhas.find((l) => l.startsWith('BENCH_JSON '))
if (r.status !== 0 || !linha) {
  console.error('O benchmark falhou.')
  process.exit(r.status || 1)
}
const res = JSON.parse(linha.slice('BENCH_JSON '.length))
const nomes = { painel: 'Painel', foco: 'Foco', grade: 'Grade' }
console.log(`\n${res.perfis} perfil(is), ${res.segundos} s\n`)
console.log('| Modo | RAM média (MB) | RAM pico (MB) | CPU média (%) | CPU pico (%) |')
console.log('|---|---|---|---|---|')
for (const [m, v] of Object.entries(res.modos)) {
  console.log(`| ${nomes[m]} | ${v.ramMediaMB} | ${v.ramPicoMB} | ${v.cpuMediaPct} | ${v.cpuPicoPct} |`)
}
