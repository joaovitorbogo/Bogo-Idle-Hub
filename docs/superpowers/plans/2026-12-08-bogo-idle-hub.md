# Bogo-Idle-Hub Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** App Electron open source (Windows) que roda várias contas de jogos idle isoladas, farma pontos de canal da Twitch (igual ao TCPMv2) e da Kick (igual ao Kick Channel Points Miner), troca recompensas automaticamente, roda extensões MV3 e mostra tudo num painel leve.

**Architecture:** Main process coordena (perfis, cofre, views dos jogos, watchdog, desempenho, extensões, notificações, ponte da Kick). Um `utilityProcess` (FarmEngine) roda os clientes Twitch/Kick e o Redeemer, falando com o main por mensagens tipadas. O renderer (Svelte) é só a interface e assina eventos via IPC.

**Tech Stack:** Electron 45.6.1, electron-vite 6.0.0, Vite 8.4.2, Svelte 5.60.2, @sveltejs/vite-plugin-svelte 7.3.3, TypeScript 5.9.3, vitest 5.1.2, electron-chrome-extensions 4.10.0, electron-builder 26.18.0, electron-updater 6.8.11.

**Spec:** `docs/superpowers/specs/2026-12-08-idle-hub-design.md` — ler antes de qualquer tarefa.

## Global Constraints

- Nome do produto: **Bogo-Idle-Hub**; `appId`: `io.github.joaovitorbogo.bogoidlehub`; pasta de dados: `%APPDATA%/Bogo-Idle-Hub/`.
- Licença **GPL-3.0-or-later** (port do TCPMv2, que é GPL-3.0).
- Windows 10/11 é a plataforma alvo; o código não pode quebrar em outras plataformas, mas só Windows é testado.
- Toda a UI, logs mostrados ao usuário, comentários e mensagens de commit em **pt-BR**; identificadores em inglês ou português conforme este plano (os nomes de tipo/campo abaixo são **contrato** — não renomear).
- Segredos (tokens, senhas, moldes de troca) **só** no cofre (`vault.bin` via `safeStorage`). `profiles.json` e o export nunca têm segredos.
- `reference/` (TCPMv2 e Kick miner) é só leitura; **nunca** executar nem importar código de lá.
- Sem dependências nativas (nada de `better-sqlite3`, `ws` nativo etc.). Node global `fetch` e `WebSocket` no FarmEngine.
- Todas as views de jogo com `backgroundThrottling: false`, `contextIsolation: true`, `sandbox: true`.
- Twitch: no máximo 2 canais assistidos por conta. Kick: no máximo 2 canais por conta.
- Testes com `vitest`; lógica com tempo usa relógio injetável (`Relogio`) — nada de `Date.now()` direto em lógica testada.
- Comandos rodam a partir da raiz `D:\Pós Formatação + Pessoal\Projetos\idle-hub`.

## Estrutura de arquivos

```
package.json · electron.vite.config.ts · tsconfig.json · tsconfig.node.json · tsconfig.web.json
vitest.config.ts · electron-builder.yml · LICENSE · README.md · README.en.md
games/pokeidle.json · games/oneidlepiece.json
resources/icon.png · resources/tray.png
scripts/bench.mjs
src/shared/
  types.ts            tipos de domínio (contrato)
  farm-protocol.ts    mensagens main ⇄ FarmEngine
  ipc.ts              canais e payloads main ⇄ renderer
  relogio.ts          Relogio injetável + sleep
  backoff.ts          sequências de espera
  selecionar.ts       escolha de até N canais por prioridade
src/main/
  index.ts            bootstrap da app
  paths.ts            caminhos em %APPDATA%
  store/vault.ts      cofre cifrado
  store/profile-store.ts  perfis/contas/config em profiles.json
  store/export.ts     exportar/importar sem segredos
  store/event-log.ts  JSONL por dia + resumo do dia
  games/catalog.ts    carrega games/*.json
  web-request-hub.ts  multiplexa webRequest por sessão
  views/layout.ts     cálculo de retângulos por modo (puro)
  views/game-view-manager.ts  WebContentsView por perfil
  perf/politica.ts    fps/mudo por modo (puro)
  perf/perf-governor.ts  aplica política + mede CPU/RAM
  watchdog/maquina.ts estado do Watchdog (puro)
  watchdog/watchdog.ts liga a máquina aos webContents
  notify/regras.ts    decide o que notificar (puro)
  notify/notifier.ts  envia Windows/Discord/Telegram
  tray.ts             bandeja e autostart
  extensions/extension-host.ts  extensões MV3 + shims
  kick/kick-bridge.ts fetch da Kick dentro da sessão
  farm/farm-host.ts   sobe/reinicia o utilityProcess e roteia mensagens
  redeem/aprender.ts  modo aprender (captura do molde de troca)
  ipc-handlers.ts     handlers ipcMain
src/preload/
  hub.ts              API do painel (window.hub)
  game.ts             window.idleHub + limitador de rAF nas views de jogo
src/farm/
  index.ts            entrada do utilityProcess
  http.ts             interface Http + implementação fetch
  log.ts              emite EventoHub ao main
  twitch/constants.ts · twitch/gql.ts · twitch/auth.ts · twitch/spade.ts
  twitch/watcher.ts · twitch/pubsub.ts · twitch/twitch-account.ts
  kick/kick-api.ts · kick/kick-socket.ts · kick/kick-account.ts
  redeem/elegivel.ts · redeem/redeemer.ts
src/renderer/
  index.html · main.ts · App.svelte · lib/api.ts · lib/stores.ts · lib/i18n.ts
  components/*.svelte
tests/  (espelha src/: tests/shared, tests/main, tests/farm)
```

---

### Task 1: Scaffold do projeto

**Files:**
- Create: `package.json`, `electron.vite.config.ts`, `tsconfig.json`, `tsconfig.node.json`, `tsconfig.web.json`, `vitest.config.ts`, `LICENSE`, `src/main/index.ts`, `src/preload/hub.ts`, `src/renderer/index.html`, `src/renderer/main.ts`, `src/renderer/App.svelte`, `tests/smoke.test.ts`
- Modify: `.gitignore`

**Interfaces:**
- Produces: scripts `npm run dev`, `npm run build`, `npm test`, `npm run typecheck`; entradas `out/main/index.js`, `out/preload/hub.js`, `out/preload/game.js`, `out/farm/index.js`, `out/renderer/index.html`.

- [ ] **Step 1: package.json**

```json
{
  "name": "bogo-idle-hub",
  "productName": "Bogo-Idle-Hub",
  "version": "0.1.0",
  "description": "Várias contas de jogos idle numa janela só, com farm de pontos da Twitch e da Kick e troca automática de recompensas.",
  "license": "GPL-3.0-or-later",
  "author": "joaovitorbogo",
  "main": "./out/main/index.js",
  "type": "module",
  "scripts": {
    "dev": "electron-vite dev",
    "build": "electron-vite build",
    "start": "electron-vite preview",
    "test": "vitest run",
    "typecheck": "tsc --noEmit -p tsconfig.node.json && svelte-check --tsconfig tsconfig.web.json",
    "dist": "electron-vite build && electron-builder --win"
  },
  "dependencies": {
    "electron-chrome-extensions": "4.10.0",
    "electron-updater": "6.8.11"
  },
  "devDependencies": {
    "@sveltejs/vite-plugin-svelte": "7.3.3",
    "@tsconfig/svelte": "5.0.9",
    "@types/node": "22.19.0",
    "electron": "45.6.1",
    "electron-builder": "26.18.0",
    "electron-vite": "6.0.0",
    "svelte": "5.60.2",
    "svelte-check": "4.7.9",
    "typescript": "5.9.3",
    "vite": "8.4.2",
    "vitest": "5.1.2"
  }
}
```

Se `@types/node@22.19.0` não existir, usar a última `22.x` (`npm view @types/node@22 version`).

- [ ] **Step 2: electron.vite.config.ts** — quatro entradas: main, preload (hub + game), renderer e o farm como segunda entrada do main.

```ts
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { resolve } from 'node:path'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/main/index.ts'),
          farm: resolve('src/farm/index.ts')
        }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['electron-chrome-extensions'] })],
    build: {
      rollupOptions: {
        input: {
          hub: resolve('src/preload/hub.ts'),
          game: resolve('src/preload/game.ts')
        },
        output: { format: 'cjs', entryFileNames: '[name].cjs' }
      }
    }
  },
  renderer: {
    root: 'src/renderer',
    plugins: [svelte()],
    build: { rollupOptions: { input: resolve('src/renderer/index.html') } }
  }
})
```

Nota: o farm sai como `out/main/farm.js` (mesmo bundle de main). Preloads saem como `out/preload/hub.cjs` e `out/preload/game.cjs` (sandbox exige CJS).

- [ ] **Step 3: tsconfigs**

`tsconfig.json`:
```json
{ "files": [], "references": [{ "path": "./tsconfig.node.json" }, { "path": "./tsconfig.web.json" }] }
```
`tsconfig.node.json`:
```json
{
  "compilerOptions": {
    "target": "ES2023", "module": "ESNext", "moduleResolution": "Bundler",
    "strict": true, "esModuleInterop": true, "skipLibCheck": true,
    "types": ["node", "electron-vite/node"], "composite": true, "noEmit": true
  },
  "include": ["src/main/**/*", "src/preload/**/*", "src/farm/**/*", "src/shared/**/*", "electron.vite.config.ts", "vitest.config.ts", "tests/**/*"]
}
```
`tsconfig.web.json`:
```json
{
  "extends": "@tsconfig/svelte/tsconfig.json",
  "compilerOptions": { "strict": true, "composite": true, "noEmit": true, "target": "ES2023", "moduleResolution": "Bundler" },
  "include": ["src/renderer/**/*", "src/shared/**/*"]
}
```

- [ ] **Step 4: vitest.config.ts**

```ts
import { defineConfig } from 'vitest/config'
export default defineConfig({ test: { include: ['tests/**/*.test.ts'], environment: 'node' } })
```

- [ ] **Step 5: casca mínima** — `src/main/index.ts` abre um `BrowserWindow` 1280×800, `backgroundColor: '#14161b'`, preload `out/preload/hub.cjs`, carrega o renderer (`process.env.ELECTRON_RENDERER_URL` em dev, `out/renderer/index.html` em produção); `app.setName('Bogo-Idle-Hub')`; `app.requestSingleInstanceLock()` (segunda instância foca a primeira). `src/preload/hub.ts` exporta `contextBridge.exposeInMainWorld('hub', {})` por enquanto. `App.svelte` mostra "Bogo-Idle-Hub". `src/preload/game.ts` vazio (`export {}`). `src/farm/index.ts` vazio (`export {}`).

- [ ] **Step 6: teste de fumaça**

```ts
// tests/smoke.test.ts
import { describe, it, expect } from 'vitest'
describe('scaffold', () => { it('vitest roda', () => { expect(1 + 1).toBe(2) }) })
```

- [ ] **Step 7: LICENSE** — texto completo da GPL-3.0 (baixar de `https://www.gnu.org/licenses/gpl-3.0.txt`). `.gitignore` ganha `out/`, `release/`.

- [ ] **Step 8: instalar e verificar**

Run: `npm install && npm test && npm run build`
Expected: testes `1 passed`; build gera `out/main/index.js`, `out/main/farm.js`, `out/preload/hub.cjs`, `out/preload/game.cjs`, `out/renderer/index.html`.

- [ ] **Step 9: Commit** — `git add -A && git commit -m "chore: scaffold Electron + Svelte + vitest"`

---

### Task 2: Tipos compartilhados, relógio, backoff e seleção de canais

**Files:**
- Create: `src/shared/types.ts`, `src/shared/relogio.ts`, `src/shared/backoff.ts`, `src/shared/selecionar.ts`
- Test: `tests/shared/backoff.test.ts`, `tests/shared/selecionar.test.ts`

**Interfaces:**
- Produces: todos os tipos abaixo (contrato do projeto inteiro); `Relogio`, `relogioReal`, `RelogioFalso`; `backoff(seq, tentativa)`; `selecionarCanais(...)`.

- [ ] **Step 1: `src/shared/types.ts`** (contrato — copiar exatamente)

```ts
export type Plataforma = 'twitch' | 'kick'

export interface Game {
  id: string
  nome: string
  url: string
  icone: string
  heartbeat?: { urlPattern: string; maxSilencioMin: number }
  urlVinculo?: { twitch?: string; kick?: string }
  login?: { email: string; senha: string; botao: string } // seletores CSS
}

export interface AbaExtra { titulo: string; url: string }

export interface Profile {
  id: string
  gameId: string
  apelido: string
  cor: string
  partition: string // "persist:game-<uuid>"
  twitchId?: string
  kickId?: string
  extensoes: string[]
  abasExtras: AbaExtra[]
  vinculoConfirmado: { twitch: boolean; kick: boolean }
  autoRelogin: boolean
  ligado: boolean
}

export interface CanalFarm { slug: string; ativo: boolean }

export interface RegraTroca {
  id: string
  canal: string
  rewardId: string
  rewardTitulo: string
  modo: 'sempre' | 'manter_reserva'
  reserva?: number
  maxPorDia?: number
  ativa: boolean
}

export interface StreamAccount {
  id: string
  plataforma: Plataforma
  usuario: string
  userId?: string
  partition: string // "persist:twitch-<uuid>" | "persist:kick-<uuid>"
  canais: CanalFarm[] // ordem = prioridade
  regras: RegraTroca[]
}

export type EstadoConta = 'desligada' | 'conectada' | 'sem_conexao' | 'recarregando' | 'voltou_sozinha' | 'precisa_atencao'
export type EstadoStream = 'parado' | 'farmando' | 'sem_live' | 'relogar' | 'precisa_atencao'

export type TipoEvento =
  | 'conectada' | 'caiu' | 'recarregou' | 'voltou' | 'precisa_atencao'
  | 'pontos' | 'bonus' | 'raid' | 'troca_ok' | 'troca_falhou' | 'troca_pulada'
  | 'relogar' | 'ext' | 'info' | 'erro'

export interface EventoHub {
  ts: number
  tipo: TipoEvento
  texto: string
  perfilId?: string
  contaId?: string
  canal?: string
  valor?: number
}

export interface Recompensa {
  id: string
  titulo: string
  custo: number
  ativa: boolean
  pausada: boolean
  emEstoque: boolean
  cooldownAte?: number // epoch ms
  maxPorStream?: number
  maxPorUsuarioPorStream?: number
  resgatadasNoStream?: number
  resgatadasPorMimNoStream?: number
  pedeTexto: boolean
}

export interface CanalStatus { slug: string; aoVivo: boolean; assistindo: boolean; saldo?: number }

export type ModoVisual = 'grade' | 'foco' | 'painel'

export interface RegrasNotificacao {
  windows: boolean
  som: boolean
  discordWebhook?: string
  telegram?: { botToken: string; chatId: string }
  tipos: Partial<Record<TipoEvento, boolean>>
  quedasPorHora: number // avisa quando uma conta cai >= N vezes em 1 h
}

export interface Configuracoes {
  modo: ModoVisual
  focoPerfilId?: string
  iniciarComWindows: boolean
  fecharParaBandeja: boolean
  idioma: 'pt-BR' | 'en'
  notificacoes: RegrasNotificacao
}

export interface ExtensaoInfo { id: string; nome: string; versao: string; pasta: string }

export interface HubData {
  versao: 1
  perfis: Profile[]
  contas: StreamAccount[]
  extensoes: ExtensaoInfo[]
  config: Configuracoes
}

export interface MoldeTroca {
  plataforma: Plataforma
  method: string
  url: string
  headers: Record<string, string>
  body: string // com marcadores {{rewardId}} {{cost}} {{transactionId}} {{channelId}} {{title}}
}

export const CONFIG_PADRAO: Configuracoes = {
  modo: 'painel',
  iniciarComWindows: false,
  fecharParaBandeja: true,
  idioma: 'pt-BR',
  notificacoes: {
    windows: true,
    som: false,
    tipos: { precisa_atencao: true, relogar: true, troca_falhou: true },
    quedasPorHora: 3
  }
}
```

- [ ] **Step 2: `src/shared/relogio.ts`**

```ts
export interface Relogio {
  agora(): number
  esperar(ms: number, sinal?: AbortSignal): Promise<void>
}

export const relogioReal: Relogio = {
  agora: () => Date.now(),
  esperar: (ms, sinal) =>
    new Promise((ok, falha) => {
      if (sinal?.aborted) return falha(new Error('abortado'))
      const t = setTimeout(ok, ms)
      sinal?.addEventListener('abort', () => { clearTimeout(t); falha(new Error('abortado')) }, { once: true })
    })
}

/** Relógio para testes: o tempo só anda com avancar(). */
export class RelogioFalso implements Relogio {
  private t: number
  private fila: { quando: number; ok: () => void }[] = []
  constructor(inicio = 1_700_000_000_000) { this.t = inicio }
  agora() { return this.t }
  esperar(ms: number) {
    return new Promise<void>((ok) => { this.fila.push({ quando: this.t + ms, ok }) })
  }
  async avancar(ms: number) {
    const fim = this.t + ms
    for (;;) {
      this.fila.sort((a, b) => a.quando - b.quando)
      const prox = this.fila[0]
      if (!prox || prox.quando > fim) break
      this.fila.shift()
      this.t = prox.quando
      prox.ok()
      await new Promise((r) => setImmediate(r))
    }
    this.t = fim
    await new Promise((r) => setImmediate(r))
  }
}

export function aleatorio(min: number, max: number, rnd: () => number = Math.random) {
  return min + (max - min) * rnd()
}
```

- [ ] **Step 3: teste do backoff (falha primeiro)**

```ts
// tests/shared/backoff.test.ts
import { describe, it, expect } from 'vitest'
import { backoff, SEQ_WATCHDOG, SEQ_FARM, exponencial } from '../../src/shared/backoff'

describe('backoff', () => {
  it('segue a sequência e repete o último', () => {
    expect([0, 1, 2, 3, 4, 9].map((n) => backoff(SEQ_WATCHDOG, n))).toEqual([5000, 15000, 60000, 300000, 300000, 300000])
    expect([0, 1, 2, 3].map((n) => backoff(SEQ_FARM, n))).toEqual([1000, 5000, 30000, 300000])
  })
  it('exponencial com teto', () => {
    expect([1, 2, 3, 5, 6, 10].map((n) => exponencial(5000, n, 120000))).toEqual([5000, 10000, 20000, 80000, 120000, 120000])
  })
})
```

Run: `npx vitest run tests/shared/backoff.test.ts` — Expected: FAIL (módulo não existe).

- [ ] **Step 4: `src/shared/backoff.ts`**

```ts
export const SEQ_WATCHDOG = [5_000, 15_000, 60_000, 300_000]
export const SEQ_FARM = [1_000, 5_000, 30_000, 300_000]
/** Rate limit: 30 s dobrando até 30 min. */
export const SEQ_RATE_LIMIT = [30_000, 60_000, 120_000, 240_000, 480_000, 960_000, 1_800_000]

export function backoff(seq: number[], tentativa: number): number {
  return seq[Math.min(tentativa, seq.length - 1)]
}

/** min(base * 2^(n-1), teto), n começa em 1 — igual ao reconnect do Kick miner. */
export function exponencial(base: number, n: number, teto: number): number {
  return Math.min(base * 2 ** (n - 1), teto)
}
```

Run: `npx vitest run tests/shared/backoff.test.ts` — Expected: PASS.

- [ ] **Step 5: teste de seleção (falha primeiro)** — regra do TCPMv2 (`Priority.STREAK` depois `Priority.ORDER`): primeiro os canais com watch streak pendente, depois a ordem da lista; no máximo `max`.

```ts
// tests/shared/selecionar.test.ts
import { describe, it, expect } from 'vitest'
import { selecionarCanais } from '../../src/shared/selecionar'

const c = (slug: string, o: Partial<{ aoVivo: boolean; streakPendente: boolean; ativo: boolean }> = {}) =>
  ({ slug, aoVivo: true, streakPendente: false, ativo: true, ...o })

describe('selecionarCanais', () => {
  it('pega os 2 primeiros ao vivo na ordem', () => {
    expect(selecionarCanais([c('a'), c('b', { aoVivo: false }), c('c'), c('d')], 2)).toEqual(['a', 'c'])
  })
  it('streak pendente passa na frente', () => {
    expect(selecionarCanais([c('a'), c('b'), c('c', { streakPendente: true })], 2)).toEqual(['c', 'a'])
  })
  it('ignora inativos e respeita max', () => {
    expect(selecionarCanais([c('a', { ativo: false }), c('b'), c('c')], 1)).toEqual(['b'])
  })
  it('vazio quando ninguém ao vivo', () => {
    expect(selecionarCanais([c('a', { aoVivo: false })], 2)).toEqual([])
  })
})
```

- [ ] **Step 6: `src/shared/selecionar.ts`**

```ts
export interface CandidatoCanal { slug: string; aoVivo: boolean; ativo: boolean; streakPendente: boolean }

export function selecionarCanais(canais: CandidatoCanal[], max: number): string[] {
  const vivos = canais.filter((c) => c.ativo && c.aoVivo)
  const escolhidos: string[] = []
  for (const c of vivos) if (c.streakPendente && escolhidos.length < max) escolhidos.push(c.slug)
  for (const c of vivos) if (!escolhidos.includes(c.slug) && escolhidos.length < max) escolhidos.push(c.slug)
  return escolhidos
}
```

Run: `npx vitest run tests/shared` — Expected: PASS.

- [ ] **Step 7: Commit** — `git commit -am "feat: tipos de domínio, relógio, backoff e seleção de canais"` (com `git add` dos novos arquivos).

---

### Task 3: Cofre, ProfileStore e exportar/importar

**Files:**
- Create: `src/main/paths.ts`, `src/main/store/vault.ts`, `src/main/store/profile-store.ts`, `src/main/store/export.ts`
- Test: `tests/main/vault.test.ts`, `tests/main/profile-store.test.ts`, `tests/main/export.test.ts`

**Interfaces:**
- Consumes: `HubData`, `Profile`, `StreamAccount`, `CONFIG_PADRAO` (Task 2).
- Produces:
  - `interface Cifra { cifrar(t: string): Buffer; decifrar(b: Buffer): string }` e `cifraSafeStorage(): Cifra`
  - `class Vault { constructor(arquivo: string, cifra: Cifra); carregar(): void; get<T>(chave: string): T | undefined; set(chave: string, valor: unknown): void; apagar(chave: string): void; chaves(prefixo?: string): string[] }` — persiste a cada `set`/`apagar` (escrita atômica: `arquivo.tmp` + `rename`).
  - Chaves do cofre: `twitch:<contaId>` → `{ token: string; deviceId: string; userId: string }`; `game:<perfilId>` → `{ email: string; senha: string }`; `molde:<contaId>` → `MoldeTroca`.
  - `class ProfileStore extends EventEmitter { constructor(arquivo: string); carregar(): HubData; get dados(): HubData; salvarPerfil(p: Profile): void; removerPerfil(id: string): void; salvarConta(c: StreamAccount): void; removerConta(id: string): void; salvarConfig(c: Configuracoes): void; salvarExtensoes(e: ExtensaoInfo[]): void; novoPerfil(gameId: string, apelido: string): Profile; novaConta(plataforma: Plataforma, usuario: string): StreamAccount }` — emite `'mudou'` com `HubData` depois de cada gravação. `removerConta` também limpa `twitchId`/`kickId` dos perfis que apontavam para ela.
  - `exportar(d: HubData): string` (JSON) e `importar(json: string, atual: HubData): HubData` — o export tem `{ formato: 'bogo-idle-hub', versao: 1, perfis, contas, config }`; o import gera **novos ids e novas partitions** para tudo, remapeia `twitchId`/`kickId`, zera `vinculoConfirmado`, e não toca no cofre.
  - `paths.ts`: `dirDados()` = `app.getPath('userData')`; `arqPerfis()`, `arqVault()`, `dirEventos()`, `dirExtensoes()`.

- [ ] **Step 1: testes (falham primeiro)**

```ts
// tests/main/vault.test.ts
import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Vault, type Cifra } from '../../src/main/store/vault'

const cifraFalsa: Cifra = {
  cifrar: (t) => Buffer.from([...Buffer.from(t)].map((b) => b ^ 0x5a)),
  decifrar: (b) => Buffer.from([...b].map((x) => x ^ 0x5a)).toString()
}

describe('Vault', () => {
  let arq: string
  beforeEach(() => { arq = join(mkdtempSync(join(tmpdir(), 'vault-')), 'vault.bin') })

  it('persiste e relê', () => {
    const v = new Vault(arq, cifraFalsa); v.carregar()
    v.set('twitch:1', { token: 'abc', deviceId: 'd', userId: 'u' })
    const v2 = new Vault(arq, cifraFalsa); v2.carregar()
    expect(v2.get('twitch:1')).toEqual({ token: 'abc', deviceId: 'd', userId: 'u' })
  })
  it('não grava texto puro', () => {
    const v = new Vault(arq, cifraFalsa); v.carregar(); v.set('k', { segredo: 'senha123' })
    expect(readFileSync(arq).toString()).not.toContain('senha123')
  })
  it('apagar e listar por prefixo', () => {
    const v = new Vault(arq, cifraFalsa); v.carregar()
    v.set('twitch:1', 1); v.set('twitch:2', 2); v.set('game:1', 3); v.apagar('twitch:1')
    expect(v.chaves('twitch:')).toEqual(['twitch:2'])
  })
  it('arquivo inexistente = cofre vazio', () => {
    const v = new Vault(arq, cifraFalsa); v.carregar(); expect(v.chaves()).toEqual([])
  })
})
```

```ts
// tests/main/profile-store.test.ts
import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ProfileStore } from '../../src/main/store/profile-store'

describe('ProfileStore', () => {
  let arq: string
  beforeEach(() => { arq = join(mkdtempSync(join(tmpdir(), 'ps-')), 'profiles.json') })

  it('começa vazio com config padrão', () => {
    const s = new ProfileStore(arq); const d = s.carregar()
    expect(d.perfis).toEqual([]); expect(d.config.modo).toBe('painel')
  })
  it('novoPerfil gera partition persist:game-<uuid> e persiste', () => {
    const s = new ProfileStore(arq); s.carregar()
    const p = s.novoPerfil('pokeidle', 'Principal'); s.salvarPerfil(p)
    expect(p.partition).toMatch(/^persist:game-[0-9a-f-]{36}$/)
    expect(new ProfileStore(arq).carregar().perfis[0].apelido).toBe('Principal')
  })
  it('removerConta desvincula dos perfis', () => {
    const s = new ProfileStore(arq); s.carregar()
    const c = s.novaConta('twitch', 'fulano'); s.salvarConta(c)
    const p = { ...s.novoPerfil('pokeidle', 'A'), twitchId: c.id }; s.salvarPerfil(p)
    s.removerConta(c.id)
    expect(s.dados.perfis[0].twitchId).toBeUndefined()
  })
  it('emite mudou', () => {
    const s = new ProfileStore(arq); s.carregar(); let n = 0; s.on('mudou', () => n++)
    s.salvarPerfil(s.novoPerfil('pokeidle', 'A')); expect(n).toBe(1)
  })
  it('profiles.json corrompido vira backup e recomeça', () => {
    require('node:fs').writeFileSync(arq, '{quebrado')
    const s = new ProfileStore(arq); expect(s.carregar().perfis).toEqual([])
    expect(require('node:fs').existsSync(arq + '.corrompido')).toBe(true)
  })
})
```

(Trocar os `require` por `import { writeFileSync, existsSync } from 'node:fs'` no topo — o arquivo é ESM.)

```ts
// tests/main/export.test.ts
import { describe, it, expect } from 'vitest'
import { exportar, importar } from '../../src/main/store/export'
import { CONFIG_PADRAO, type HubData } from '../../src/shared/types'

const base: HubData = {
  versao: 1, extensoes: [], config: CONFIG_PADRAO,
  contas: [{ id: 'c1', plataforma: 'twitch', usuario: 'fulano', partition: 'persist:twitch-x', canais: [{ slug: 'pokeidle', ativo: true }], regras: [] }],
  perfis: [{ id: 'p1', gameId: 'pokeidle', apelido: 'A', cor: '#f00', partition: 'persist:game-x', twitchId: 'c1', extensoes: [], abasExtras: [], vinculoConfirmado: { twitch: true, kick: false }, autoRelogin: false, ligado: true }]
}

describe('exportar/importar', () => {
  it('export não tem partitions nem segredos e tem formato', () => {
    const j = JSON.parse(exportar(base))
    expect(j.formato).toBe('bogo-idle-hub')
    expect(JSON.stringify(j)).not.toContain('persist:')
  })
  it('import gera ids novos, remapeia vínculos e zera vinculoConfirmado', () => {
    const vazio: HubData = { ...base, perfis: [], contas: [] }
    const r = importar(exportar(base), vazio)
    expect(r.perfis).toHaveLength(1); expect(r.contas).toHaveLength(1)
    expect(r.perfis[0].id).not.toBe('p1')
    expect(r.perfis[0].twitchId).toBe(r.contas[0].id)
    expect(r.perfis[0].partition).toMatch(/^persist:game-/)
    expect(r.perfis[0].vinculoConfirmado).toEqual({ twitch: false, kick: false })
  })
  it('rejeita arquivo de outro formato', () => {
    expect(() => importar('{"formato":"outro"}', base)).toThrow(/formato/i)
  })
})
```

Run: `npx vitest run tests/main` — Expected: FAIL (módulos não existem).

- [ ] **Step 2: implementar `vault.ts`** — formato em disco: `cifra.cifrar(JSON.stringify(objeto))`. `cifraSafeStorage()` usa `safeStorage.encryptString`/`decryptString` e lança erro se `safeStorage.isEncryptionAvailable()` for falso. `vault.ts` não importa `electron` no topo (import dinâmico dentro de `cifraSafeStorage`) para os testes rodarem em Node puro.

- [ ] **Step 3: implementar `profile-store.ts`** — `crypto.randomUUID()` para ids; `novoPerfil` devolve `{ cor: '#7c5cff', extensoes: [], abasExtras: [], vinculoConfirmado: {twitch:false,kick:false}, autoRelogin: false, ligado: true }`; `novaConta` gera `partition` `persist:<plataforma>-<uuid>`, `canais: []`, `regras: []`. JSON corrompido → renomeia para `.corrompido` e começa com `{versao:1, perfis:[], contas:[], extensoes:[], config: CONFIG_PADRAO}`. Config carregada é mesclada com `CONFIG_PADRAO` (campos novos ganham padrão). Escrita atômica `.tmp` + `rename`.

- [ ] **Step 4: implementar `export.ts`** conforme a interface.

- [ ] **Step 5: `paths.ts`** (sem teste; só `app.getPath`).

Run: `npx vitest run tests/main` — Expected: PASS.

- [ ] **Step 6: Commit** — `feat: cofre cifrado, ProfileStore e exportar/importar`

---

### Task 4: EventLog (JSONL por dia) e resumo do dia

**Files:**
- Create: `src/main/store/event-log.ts`
- Test: `tests/main/event-log.test.ts`

**Interfaces:**
- Consumes: `EventoHub`, `Relogio`.
- Produces:
  - `class EventLog extends EventEmitter { constructor(dir: string, relogio?: Relogio); registrar(e: Omit<EventoHub,'ts'> & { ts?: number }): EventoHub; recentes(filtro?: { perfilId?: string; contaId?: string; tipos?: TipoEvento[]; limite?: number }): EventoHub[]; resumoDoDia(): ResumoDia; limparAntigos(dias: number): void }` — emite `'evento'`.
  - `interface ResumoDia { data: string; quedas: number; recargas: number; pontos: number; bonus: number; trocasOk: number; trocasFalhas: number; porPerfil: Record<string, { quedas: number }>; porConta: Record<string, { pontos: number; trocasOk: number }> }`
  - Arquivo: `<dir>/AAAA-MM-DD.jsonl` (data local), uma linha JSON por evento. Mantém em memória os eventos do dia atual (máx. 5000) para `recentes`; ao trocar de dia, começa arquivo novo. `limparAntigos(30)` apaga arquivos com mais de 30 dias (chamado no boot).

- [ ] **Step 1: teste (falha primeiro)**

```ts
// tests/main/event-log.test.ts
import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventLog } from '../../src/main/store/event-log'
import { RelogioFalso } from '../../src/shared/relogio'

describe('EventLog', () => {
  let dir: string; let r: RelogioFalso
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ev-')); r = new RelogioFalso(new Date(2026, 11, 8, 10, 0).getTime()) })

  it('grava JSONL do dia', () => {
    const log = new EventLog(dir, r)
    log.registrar({ tipo: 'caiu', texto: 'sem conexão', perfilId: 'p1' })
    expect(readdirSync(dir)).toEqual(['2026-12-08.jsonl'])
    expect(JSON.parse(readFileSync(join(dir, '2026-12-08.jsonl'), 'utf8').trim()).tipo).toBe('caiu')
  })
  it('resumo soma pontos, quedas e trocas', () => {
    const log = new EventLog(dir, r)
    log.registrar({ tipo: 'pontos', texto: '+10', contaId: 'c1', valor: 10 })
    log.registrar({ tipo: 'bonus', texto: '+50', contaId: 'c1', valor: 50 })
    log.registrar({ tipo: 'caiu', texto: 'x', perfilId: 'p1' })
    log.registrar({ tipo: 'troca_ok', texto: 'Pokébola', contaId: 'c1' })
    const s = log.resumoDoDia()
    expect(s).toMatchObject({ data: '2026-12-08', pontos: 60, bonus: 1, quedas: 1, trocasOk: 1 })
    expect(s.porPerfil.p1.quedas).toBe(1); expect(s.porConta.c1.pontos).toBe(60)
  })
  it('recentes filtra e vem do mais novo para o mais velho', () => {
    const log = new EventLog(dir, r)
    log.registrar({ tipo: 'info', texto: '1', perfilId: 'p1' })
    log.registrar({ tipo: 'info', texto: '2', perfilId: 'p2' })
    log.registrar({ tipo: 'info', texto: '3', perfilId: 'p1' })
    expect(log.recentes({ perfilId: 'p1' }).map((e) => e.texto)).toEqual(['3', '1'])
  })
  it('relê o dia atual ao reiniciar', () => {
    new EventLog(dir, r).registrar({ tipo: 'info', texto: 'a' })
    expect(new EventLog(dir, r).recentes()).toHaveLength(1)
  })
})
```

Nota: `pontos` soma `valor` dos tipos `pontos` e `bonus`; `bonus` conta eventos `bonus`.

- [ ] **Step 2: implementar** — `appendFileSync` por evento (volume baixo; simples e à prova de queda).

Run: `npx vitest run tests/main/event-log.test.ts` — Expected: PASS.

- [ ] **Step 3: Commit** — `feat: EventLog em JSONL com resumo do dia`

---

### Task 5: Máquina de estados do Watchdog

**Files:**
- Create: `src/main/watchdog/maquina.ts`
- Test: `tests/main/watchdog-maquina.test.ts`

**Interfaces:**
- Consumes: `EstadoConta`, `SEQ_WATCHDOG`, `backoff`.
- Produces:
  ```ts
  type SinalWatchdog =
    | { tipo: 'carregou' }            // did-finish-load
    | { tipo: 'falhou_carga'; erro: string } // did-fail-load (mainFrame) ou offline
    | { tipo: 'processo_morreu'; motivo: string } // render-process-gone
    | { tipo: 'heartbeat' }           // requisição batendo no urlPattern
    | { tipo: 'tick' }                // a cada 30 s
    | { tipo: 'login_expirado' }      // detectado pelo preload/URL de login
  type AcaoWatchdog = { tipo: 'recarregar'; emMs: number } | { tipo: 'notificar'; texto: string } | { tipo: 'nada' }
  class MaquinaWatchdog {
    constructor(opts: { maxSilencioMin?: number; agora: () => number })
    get estado(): EstadoConta
    get tentativas(): number
    receber(s: SinalWatchdog): { estado: EstadoConta; acoes: AcaoWatchdog[]; evento?: { tipo: TipoEvento; texto: string } }
  }
  ```
- Regras:
  - inicial `recarregando`. `carregou` → `conectada` (se veio de falha: `voltou_sozinha`, evento `voltou` com "Voltou em N s"; zera tentativas; registra `ultimoHeartbeat = agora`).
  - `falhou_carga` → `sem_conexao`, evento `caiu`, ação `recarregar` em `backoff(SEQ_WATCHDOG, tentativas)`, `tentativas++`.
  - `processo_morreu` → `recarregando`, evento `caiu` (texto com motivo), ação `recarregar` em 0 ms.
  - `heartbeat` → atualiza `ultimoHeartbeat`; se estava `voltou_sozinha`, vira `conectada`.
  - `tick`: se `maxSilencioMin` definido, estado `conectada`/`voltou_sozinha` e `agora - ultimoHeartbeat > maxSilencioMin*60000` → `recarregando`, evento `caiu` ("travada: sem atividade há N min"), ação `recarregar` 0 ms. `voltou_sozinha` vira `conectada` depois de 5 min.
  - `login_expirado` → `precisa_atencao`, evento `precisa_atencao`, ação `notificar`.
  - Após 6 tentativas seguidas sem `carregou` → `precisa_atencao` (continua recarregando a cada 5 min).

- [ ] **Step 1: testes (falham primeiro)**

```ts
// tests/main/watchdog-maquina.test.ts
import { describe, it, expect } from 'vitest'
import { MaquinaWatchdog } from '../../src/main/watchdog/maquina'

function nova(maxSilencioMin?: number) {
  let t = 0
  const m = new MaquinaWatchdog({ maxSilencioMin, agora: () => t })
  return { m, andar: (ms: number) => { t += ms } }
}

describe('MaquinaWatchdog', () => {
  it('carregou → conectada', () => {
    const { m } = nova(); expect(m.receber({ tipo: 'carregou' }).estado).toBe('conectada')
  })
  it('falha → sem_conexao com backoff crescente', () => {
    const { m } = nova(); m.receber({ tipo: 'carregou' })
    const a = m.receber({ tipo: 'falhou_carga', erro: 'ERR_INTERNET_DISCONNECTED' })
    expect(a.estado).toBe('sem_conexao'); expect(a.acoes).toContainEqual({ tipo: 'recarregar', emMs: 5000 })
    expect(m.receber({ tipo: 'falhou_carga', erro: 'x' }).acoes).toContainEqual({ tipo: 'recarregar', emMs: 15000 })
    expect(a.evento?.tipo).toBe('caiu')
  })
  it('volta sozinha e informa o tempo', () => {
    const { m, andar } = nova(); m.receber({ tipo: 'carregou' })
    m.receber({ tipo: 'falhou_carga', erro: 'x' }); andar(4000)
    const r = m.receber({ tipo: 'carregou' })
    expect(r.estado).toBe('voltou_sozinha'); expect(r.evento).toEqual({ tipo: 'voltou', texto: 'Voltou em 4 s' })
    expect(m.tentativas).toBe(0)
  })
  it('processo morto recarrega na hora', () => {
    const { m } = nova(); m.receber({ tipo: 'carregou' })
    expect(m.receber({ tipo: 'processo_morreu', motivo: 'crashed' }).acoes).toContainEqual({ tipo: 'recarregar', emMs: 0 })
  })
  it('silêncio além do limite = travada', () => {
    const { m, andar } = nova(10); m.receber({ tipo: 'carregou' })
    andar(9 * 60000); expect(m.receber({ tipo: 'tick' }).acoes).toEqual([])
    m.receber({ tipo: 'heartbeat' }); andar(10 * 60000 + 1)
    const r = m.receber({ tipo: 'tick' })
    expect(r.estado).toBe('recarregando'); expect(r.acoes).toContainEqual({ tipo: 'recarregar', emMs: 0 })
  })
  it('sem heartbeat configurado nunca trava por silêncio', () => {
    const { m, andar } = nova(); m.receber({ tipo: 'carregou' }); andar(10 ** 9)
    expect(m.receber({ tipo: 'tick' }).estado).toBe('conectada')
  })
  it('6 falhas seguidas → precisa_atencao', () => {
    const { m } = nova(); let r
    for (let i = 0; i < 6; i++) r = m.receber({ tipo: 'falhou_carga', erro: 'x' })
    expect(r!.estado).toBe('precisa_atencao')
  })
  it('login expirado notifica', () => {
    const { m } = nova(); m.receber({ tipo: 'carregou' })
    const r = m.receber({ tipo: 'login_expirado' })
    expect(r.estado).toBe('precisa_atencao'); expect(r.acoes[0].tipo).toBe('notificar')
  })
})
```

- [ ] **Step 2: implementar** — Run: `npx vitest run tests/main/watchdog-maquina.test.ts` — Expected: PASS.
- [ ] **Step 3: Commit** — `feat: máquina de estados do Watchdog`

---

### Task 6: Política de desempenho e layout dos modos

**Files:**
- Create: `src/main/perf/politica.ts`, `src/main/views/layout.ts`
- Test: `tests/main/politica.test.ts`, `tests/main/layout.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // politica.ts
  interface AlvoView { perfilId: string; visivel: boolean; fps: number; mudo: boolean }
  function politica(modo: ModoVisual, perfis: string[], opts: { focoId?: string; hoverId?: string }): AlvoView[]
  // layout.ts
  interface Ret { x: number; y: number; width: number; height: number }
  function layoutGrade(area: Ret, n: number, gap?: number): Ret[] // colunas = ceil(sqrt(n)), linhas = ceil(n/colunas)
  ```
- Regras (spec §7): Grade → todas visíveis; a do mouse (`hoverId`, ou a primeira se nenhuma) 30 fps, demais 5 fps. Foco → `focoId` visível 60 fps, demais invisíveis 1 fps. Painel → todas invisíveis 1 fps. `mudo` = true para todas exceto a de foco (no Foco) e a do mouse (na Grade).

- [ ] **Step 1: testes (falham primeiro)**

```ts
// tests/main/politica.test.ts
import { describe, it, expect } from 'vitest'
import { politica } from '../../src/main/perf/politica'

describe('politica', () => {
  it('painel: todas escondidas a 1 fps e mudas', () => {
    expect(politica('painel', ['a', 'b'], {})).toEqual([
      { perfilId: 'a', visivel: false, fps: 1, mudo: true },
      { perfilId: 'b', visivel: false, fps: 1, mudo: true }
    ])
  })
  it('foco: só a escolhida a 60 fps com som', () => {
    const r = politica('foco', ['a', 'b'], { focoId: 'b' })
    expect(r.find((v) => v.perfilId === 'b')).toEqual({ perfilId: 'b', visivel: true, fps: 60, mudo: false })
    expect(r.find((v) => v.perfilId === 'a')).toEqual({ perfilId: 'a', visivel: false, fps: 1, mudo: true })
  })
  it('foco sem focoId usa a primeira', () => {
    expect(politica('foco', ['a', 'b'], {})[0].visivel).toBe(true)
  })
  it('grade: hover 30 fps, demais 5 fps, todas visíveis', () => {
    const r = politica('grade', ['a', 'b', 'c'], { hoverId: 'c' })
    expect(r.map((v) => [v.perfilId, v.visivel, v.fps, v.mudo])).toEqual([['a', true, 5, true], ['b', true, 5, true], ['c', true, 30, false]])
  })
})
```

```ts
// tests/main/layout.test.ts
import { describe, it, expect } from 'vitest'
import { layoutGrade } from '../../src/main/views/layout'

describe('layoutGrade', () => {
  const area = { x: 0, y: 0, width: 1000, height: 600 }
  it('1 conta ocupa tudo', () => { expect(layoutGrade(area, 1, 0)).toEqual([area]) })
  it('5 contas = 3 colunas x 2 linhas', () => {
    const r = layoutGrade(area, 5, 0)
    expect(r).toHaveLength(5)
    expect(r[0]).toEqual({ x: 0, y: 0, width: 333, height: 300 })
    expect(r[3]).toEqual({ x: 0, y: 300, width: 333, height: 300 })
  })
  it('gap entre células', () => {
    const r = layoutGrade(area, 2, 10)
    expect(r[1].x).toBe(r[0].width + 10)
  })
})
```

(`width`/`height` com `Math.floor`.)

- [ ] **Step 2: implementar** — Run: `npx vitest run tests/main/politica.test.ts tests/main/layout.test.ts` — Expected: PASS.
- [ ] **Step 3: Commit** — `feat: política de fps por modo e layout da grade`

---

### Task 7: Regras de notificação e Notifier

**Files:**
- Create: `src/main/notify/regras.ts`, `src/main/notify/notifier.ts`
- Test: `tests/main/notify.test.ts`

**Interfaces:**
- Consumes: `EventoHub`, `RegrasNotificacao`.
- Produces:
  ```ts
  // regras.ts
  class FiltroNotificacao {
    constructor(regras: RegrasNotificacao, agora: () => number)
    atualizar(regras: RegrasNotificacao): void
    deveNotificar(e: EventoHub): string | null // texto da notificação ou null
  }
  // notifier.ts
  interface Canal { enviar(titulo: string, texto: string): Promise<void> }
  function canalDiscord(webhook: string, fetchFn?: typeof fetch): Canal   // POST {content: `**titulo**\ntexto`}
  function canalTelegram(botToken: string, chatId: string, fetchFn?: typeof fetch): Canal // POST /bot<token>/sendMessage {chat_id, text}
  class Notifier { constructor(filtro: FiltroNotificacao, canais: () => Canal[]); aoEvento(e: EventoHub, nomePerfil?: string): Promise<void> }
  ```
  `canalWindows(som: boolean)` usa `new Notification({ title, body, silent: !som })` do Electron (import dinâmico, sem teste).
- Regras: notifica se `regras.tipos[e.tipo]` for true. Para `caiu`: conta quedas do mesmo `perfilId` na última hora; notifica uma vez quando chegar a `quedasPorHora` ("Caiu N vezes na última hora"), e não repete na mesma hora. Mesmo evento (tipo+perfil+conta+texto) não repete em 10 min. Falha de envio num canal não impede os outros (erros vão para `console.warn`).

- [ ] **Step 1: testes (falham primeiro)**

```ts
// tests/main/notify.test.ts
import { describe, it, expect, vi } from 'vitest'
import { FiltroNotificacao } from '../../src/main/notify/regras'
import { canalDiscord, canalTelegram, Notifier } from '../../src/main/notify/notifier'
import { CONFIG_PADRAO } from '../../src/shared/types'

const regras = { ...CONFIG_PADRAO.notificacoes, tipos: { troca_falhou: true, caiu: false }, quedasPorHora: 3 }

describe('FiltroNotificacao', () => {
  it('respeita tipos ligados', () => {
    const f = new FiltroNotificacao(regras, () => 0)
    expect(f.deveNotificar({ ts: 0, tipo: 'troca_falhou', texto: 'x' })).toBe('x')
    expect(f.deveNotificar({ ts: 0, tipo: 'pontos', texto: 'y' })).toBeNull()
  })
  it('quedas: avisa ao atingir N na hora, uma vez só', () => {
    let t = 0; const f = new FiltroNotificacao(regras, () => t)
    const caiu = () => f.deveNotificar({ ts: t, tipo: 'caiu', texto: 'sem conexão', perfilId: 'p1' })
    expect(caiu()).toBeNull(); t += 1000; expect(caiu()).toBeNull(); t += 1000
    expect(caiu()).toBe('Caiu 3 vezes na última hora'); t += 1000; expect(caiu()).toBeNull()
  })
  it('não repete o mesmo evento em 10 min', () => {
    let t = 0; const f = new FiltroNotificacao(regras, () => t)
    const e = { ts: 0, tipo: 'troca_falhou' as const, texto: 'x', contaId: 'c' }
    expect(f.deveNotificar(e)).toBe('x'); t += 5 * 60000; expect(f.deveNotificar(e)).toBeNull()
    t += 6 * 60000; expect(f.deveNotificar(e)).toBe('x')
  })
})

describe('canais', () => {
  it('discord manda content', async () => {
    const f = vi.fn(async () => new Response(null, { status: 204 }))
    await canalDiscord('https://discord.com/api/webhooks/1/a', f as any).enviar('T', 'texto')
    expect(JSON.parse((f.mock.calls[0] as any)[1].body)).toEqual({ content: '**T**\ntexto' })
  })
  it('telegram manda chat_id e text', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 200 }))
    await canalTelegram('TOK', '42', f as any).enviar('T', 'texto')
    expect((f.mock.calls[0] as any)[0]).toBe('https://api.telegram.org/botTOK/sendMessage')
    expect(JSON.parse((f.mock.calls[0] as any)[1].body)).toEqual({ chat_id: '42', text: 'T\ntexto' })
  })
  it('um canal falhando não derruba os outros', async () => {
    const ok = { enviar: vi.fn(async () => {}) }
    const ruim = { enviar: vi.fn(async () => { throw new Error('x') }) }
    const n = new Notifier(new FiltroNotificacao(regras, () => 0), () => [ruim, ok])
    await n.aoEvento({ ts: 0, tipo: 'troca_falhou', texto: 'x' }, 'Principal')
    expect(ok.enviar).toHaveBeenCalledWith('Bogo-Idle-Hub · Principal', 'x')
  })
})
```

- [ ] **Step 2: implementar** — Run: `npx vitest run tests/main/notify.test.ts` — Expected: PASS.
- [ ] **Step 3: Commit** — `feat: regras de notificação e canais Windows/Discord/Telegram`

---

### Task 8: Views dos jogos, WebRequestHub, Watchdog e PerfGovernor no main

**Files:**
- Create: `games/pokeidle.json`, `games/oneidlepiece.json`, `src/main/games/catalog.ts`, `src/main/web-request-hub.ts`, `src/main/views/game-view-manager.ts`, `src/main/watchdog/watchdog.ts`, `src/main/perf/perf-governor.ts`, `src/preload/game.ts`, `src/shared/ipc.ts`
- Modify: `src/main/index.ts`
- Test: `tests/main/web-request-hub.test.ts`, `tests/main/catalog.test.ts`

**Interfaces:**
- Consumes: `ProfileStore`, `EventLog`, `MaquinaWatchdog`, `politica`, `layoutGrade` (Tasks 3–6).
- Produces:
  - `games/*.json`:
    ```json
    { "id": "pokeidle", "nome": "PokeIdle", "url": "https://pokeidle.io/app", "icone": "https://pokeidle.io/favicon.ico",
      "heartbeat": { "urlPattern": "*://pokeidle.io/*", "maxSilencioMin": 10 } }
    ```
    ```json
    { "id": "oneidlepiece", "nome": "One Piece Idle", "url": "https://oneidlepiece.com/", "icone": "https://oneidlepiece.com/favicon.ico",
      "heartbeat": { "urlPattern": "*://oneidlepiece.com/*", "maxSilencioMin": 10 } }
    ```
  - `catalog.ts`: `carregarCatalogo(dir: string): Game[]` (ignora JSON inválido com `console.warn`; valida `id`, `nome`, `url` https).
  - `web-request-hub.ts`: `class WebRequestHub { static de(sessao: Session): WebRequestHub; aoCompletar(filtro: string[], cb: (d: OnCompletedListenerDetails) => void): () => void; antesDeEnviar(filtro: string[], cb: (d: OnBeforeRequestListenerDetails) => void): () => void }` — um listener real por evento por sessão; casa URL com os padrões (`*://host/*`, curinga `*`) e chama todos os assinantes; o `onBeforeRequest` sempre responde `callback({})`. A função de casamento `casaPadrao(url: string, padrao: string): boolean` é exportada e testada.
  - `src/shared/ipc.ts` — canais (constantes string) e tipos:
    ```ts
    export const IPC = {
      dados: 'hub:dados',              // invoke → HubData
      jogos: 'hub:jogos',              // invoke → Game[]
      salvarPerfil: 'hub:salvarPerfil', removerPerfil: 'hub:removerPerfil',
      salvarConta: 'hub:salvarConta', removerConta: 'hub:removerConta',
      salvarConfig: 'hub:salvarConfig',
      areaViews: 'hub:areaViews',      // send {modo, area: Ret, hoverId?, focoId?, celulas?: Record<perfilId, Ret>}
      acaoPerfil: 'hub:acaoPerfil',    // invoke {perfilId, acao: 'recarregar'|'ligar'|'desligar'|'devtools'|'abrirVinculo'|'abrirAba', arg?}
      estados: 'hub:estados',          // evento → Record<perfilId, EstadoConta>
      estadosStream: 'hub:estadosStream', // evento → Record<contaId, {estado: EstadoStream; canais: CanalStatus[]}>
      evento: 'hub:evento',            // evento → EventoHub
      recentes: 'hub:recentes', resumo: 'hub:resumo',
      perf: 'hub:perf',                // evento → { total: {ramMB, cpu}, porPerfil: Record<perfilId,{ramMB,cpu}> }
      // Tasks seguintes acrescentam: twitchLogin, kickLogin, recompensas, diagnostico, extensoes, exportar, importar, cofreLogin
    } as const
    export interface Ret { x: number; y: number; width: number; height: number }
    ```
  - `GameViewManager`: `constructor(janela: BaseWindow, store: ProfileStore, catalogo: Game[], log: EventLog)`; `sincronizar()` (cria/destroi views conforme perfis ligados); `aplicar(alvos: AlvoView[], rets: Record<string, Ret>)`; `view(perfilId): WebContentsView | undefined`; `recarregar(perfilId)`. Cada view: `new WebContentsView({ webPreferences: { partition, preload: out/preload/game.cjs, backgroundThrottling: false, contextIsolation: true, sandbox: true, spellcheck: false } })`, `loadURL(game.url)`. Views invisíveis são removidas de `janela.contentView` (não destruídas). `setWindowOpenHandler`: abre links externos com `shell.openExternal` e popups do próprio domínio do jogo numa `BrowserWindow` filha com a mesma partition.
  - `Watchdog`: liga eventos do `webContents` (`did-finish-load`, `did-fail-load` com `isMainFrame`, `render-process-gone`) e o heartbeat (`WebRequestHub.aoCompletar([game.heartbeat.urlPattern])`) a uma `MaquinaWatchdog` por perfil; `tick` a cada 30 s; executa ações (`recarregar` com `setTimeout`, `notificar` → `EventLog.registrar` com tipo `precisa_atencao`); registra eventos com `perfilId`; emite `IPC.estados` para o renderer a cada mudança. Login expirado: se a URL navegada casar `/login|signin|entrar/i` depois de o perfil já ter carregado o jogo, envia `login_expirado`; se `perfil.autoRelogin` e `game.login` existir, antes tenta preencher via `executeJavaScript` com e-mail/senha do cofre (`game:<perfilId>`) e clicar no botão — se depois de 30 s ainda estiver na URL de login, aí sim `login_expirado`.
  - `PerfGovernor`: `constructor(gvm: GameViewManager)`; `aplicar(modo, area, opts)` → calcula `politica` + `layoutGrade` (Grade) ou `area` inteira (Foco) e chama `gvm.aplicar`; manda o fps para cada view com `wc.send('perf:fps', fps)` e `wc.setAudioMuted(mudo)`; a cada 10 s lê `app.getAppMetrics()`, soma `memory.workingSetSize` (KB→MB) e `cpu.percentCPUUsage` por `pid` de cada view (`wc.getOSProcessId()`) e total, e emite `IPC.perf`.
  - `src/preload/game.ts`:
    ```ts
    import { contextBridge, ipcRenderer } from 'electron'
    // Limitador de rAF no mundo da página: fps controlado pelo main.
    contextBridge.executeInMainWorld({
      func: () => {
        const original = window.requestAnimationFrame.bind(window)
        const cancelOriginal = window.cancelAnimationFrame.bind(window)
        let fps = 60, ultimo = 0, seq = 0
        const pendentes = new Map<number, number>()
        ;(window as any).__bogoSetFps = (n: number) => { fps = n }
        window.requestAnimationFrame = (cb: FrameRequestCallback) => {
          const id = ++seq
          const tick = (t: number) => {
            if (fps >= 60 || t - ultimo >= 1000 / fps) { ultimo = t; pendentes.delete(id); cb(t) }
            else pendentes.set(id, original(tick))
          }
          pendentes.set(id, original(tick))
          return id
        }
        window.cancelAnimationFrame = (id: number) => { const r = pendentes.get(id); if (r) cancelOriginal(r); pendentes.delete(id) }
      }
    })
    ipcRenderer.on('perf:fps', (_e, fps: number) => {
      contextBridge.executeInMainWorld({ func: (n: number) => (window as any).__bogoSetFps?.(n), args: [fps] })
    })
    // window.idleHub para extensões (Task 17 completa o report)
    contextBridge.exposeInMainWorld('idleHub', {
      versao: 1,
      report: (r: { tipo: 'info' | 'conquista' | 'alerta'; texto: string; valor?: number }) => ipcRenderer.send('idleHub:report', r)
    })
    ```
    Nota: o limitador sempre agenda via rAF original, então com fps baixo o custo é um callback vazio por frame **quando a view está visível**; views fora da janela não recebem frames do compositor e o rAF fica parado — o limitador importa para o modo Grade.

- [ ] **Step 1: testes de `casaPadrao` e catálogo (falham primeiro)**

```ts
// tests/main/web-request-hub.test.ts
import { describe, it, expect, vi } from 'vitest'
vi.mock('electron', () => ({}))
import { casaPadrao } from '../../src/main/web-request-hub'

describe('casaPadrao', () => {
  it.each([
    ['https://pokeidle.io/api/x', '*://pokeidle.io/*', true],
    ['http://pokeidle.io/', '*://pokeidle.io/*', true],
    ['https://evil.com/pokeidle.io/', '*://pokeidle.io/*', false],
    ['https://gql.twitch.tv/gql', 'https://gql.twitch.tv/*', true],
    ['https://kick.com/api/v2/channels/x/rewards/1/redeem', '*://kick.com/api/*/rewards/*', true]
  ])('%s vs %s = %s', (url, p, esperado) => { expect(casaPadrao(url, p)).toBe(esperado) })
})
```

```ts
// tests/main/catalog.test.ts
import { describe, it, expect } from 'vitest'
import { carregarCatalogo } from '../../src/main/games/catalog'
import { resolve } from 'node:path'

describe('catálogo', () => {
  it('carrega os jogos do repositório', () => {
    const jogos = carregarCatalogo(resolve('games'))
    expect(jogos.map((j) => j.id).sort()).toEqual(['oneidlepiece', 'pokeidle'])
    expect(jogos.every((j) => j.url.startsWith('https://'))).toBe(true)
  })
})
```

Run: `npx vitest run tests/main/web-request-hub.test.ts tests/main/catalog.test.ts` — Expected: FAIL.

- [ ] **Step 2: implementar `catalog.ts`, `web-request-hub.ts`** — `casaPadrao`: converte o padrão em regex (`*` → `.*`, escapa o resto, ancorado `^…$`; `*://` aceita `http`/`https`). Run os testes — Expected: PASS.

- [ ] **Step 3: implementar `ipc.ts`, `game-view-manager.ts`, `watchdog.ts`, `perf-governor.ts`, `preload/game.ts`** conforme as interfaces.

- [ ] **Step 4: ligar no `index.ts`** — boot: `ProfileStore.carregar()`, `Vault.carregar()`, `EventLog` (+ `limparAntigos(30)`), catálogo (em dev `resolve('games')`, empacotado `process.resourcesPath/games`), janela principal (`BaseWindow` + `WebContentsView` do painel ocupando a janela inteira; o painel fica **por baixo**, as views de jogo por cima nos retângulos que o painel informa), `GameViewManager`, `Watchdog`, `PerfGovernor`, handlers de `IPC.dados/jogos/salvar*/remover*/areaViews/acaoPerfil/recentes/resumo` em `src/main/ipc-handlers.ts`; repassa `EventLog 'evento'` e `ProfileStore 'mudou'` ao painel. Flag `--smoke`: cria um perfil temporário com `about:blank`, espera `did-finish-load`, imprime `SMOKE OK` e sai com código 0 (timeout 20 s → código 1).

- [ ] **Step 5: verificar**

Run: `npm test && npm run build && npx electron . --smoke`
Expected: testes PASS; build ok; saída contém `SMOKE OK`.

- [ ] **Step 6: Commit** — `feat: views dos jogos com watchdog, limitador de fps e métricas`

---

### Task 9: Painel (renderer) — barra lateral, modos, editor de perfis, histórico

**Files:**
- Create: `src/renderer/lib/api.ts`, `src/renderer/lib/stores.ts`, `src/renderer/lib/i18n.ts`, `src/renderer/components/Sidebar.svelte`, `ModoPainel.svelte`, `ModoGrade.svelte`, `ModoFoco.svelte`, `CartaoPerfil.svelte`, `ResumoDia.svelte`, `EditorPerfil.svelte`, `Historico.svelte`, `Configuracoes.svelte`, `BarraConta.svelte`
- Modify: `src/renderer/App.svelte`, `src/preload/hub.ts`, `src/renderer/index.html`
- Test: `tests/renderer/i18n.test.ts`

**Interfaces:**
- Consumes: `IPC` (Task 8), tipos (Task 2).
- Produces:
  - `window.hub` (preload `hub.ts`): `{ invoke(canal: string, arg?: unknown): Promise<any>; send(canal: string, arg?: unknown): void; on(canal: string, cb: (v: any) => void): () => void }` — só aceita canais que começam com `hub:` (lista branca por prefixo).
  - `lib/api.ts`: funções tipadas finas sobre `window.hub` (`dados()`, `jogos()`, `salvarPerfil(p)`, …).
  - `lib/stores.ts`: stores Svelte `dados`, `jogos`, `estados`, `estadosStream`, `eventos` (últimos 200), `resumo`, `perf`, `modo`.
  - `lib/i18n.ts`: `t(chave: string, vars?: Record<string, string|number>): string` com dicionários `pt-BR` e `en`; chave ausente no `en` cai para `pt-BR`; chave ausente nos dois devolve a própria chave.
- Comportamento:
  - Layout: barra lateral 240 px (perfis agrupados por jogo: bolinha do `EstadoConta`, apelido, ícones Twitch/Kick coloridos pelo `EstadoStream`, botão "Nova conta"), barra superior (botões Grade/Painel/Foco, resumo compacto RAM/CPU total, botão Configurações) e a área central.
  - A área central, nos modos Grade/Foco, é um `div` vazio medido com `ResizeObserver`; cada mudança de tamanho/modo/hover envia `IPC.areaViews` com o retângulo em **pixels da janela** (`getBoundingClientRect()` × 1, já que as views usam DIP). No Foco, `BarraConta` (40 px no topo da área) tem: recarregar, extensões (Task 17), abas extras, abrir vínculo, DevTools.
  - Modo Painel: `ResumoDia` no topo (contas ligadas, horas ligadas, quedas, memória total, pontos, trocas) + grade de `CartaoPerfil` (estado, tempo ligado, quedas hoje, RAM, saldo Twitch/Kick por canal, próxima troca, últimos 5 eventos). Clique no cartão → Foco naquele perfil.
  - `EditorPerfil` (modal): jogo, apelido, cor, ligar/desligar, Twitch e Kick (seleciona conta existente ou "+ nova" — Tasks 11/15 ligam o login), checkboxes "já vinculei no jogo" com botão "Abrir página de vínculo", extensões ligadas (Task 17), abas extras, auto-relogin (e-mail/senha → cofre via `IPC.cofreLogin` da Task 18).
  - `Historico`: lista filtrável por perfil e tipo, com hora local.
  - Tema escuro fixo (tokens CSS em `:root`), fonte do sistema, sem bibliotecas de UI.

- [ ] **Step 1: teste do i18n (falha primeiro)**

```ts
// tests/renderer/i18n.test.ts
import { describe, it, expect } from 'vitest'
import { criarT } from '../../src/renderer/lib/i18n'

describe('i18n', () => {
  it('troca variáveis', () => {
    const t = criarT('pt-BR'); expect(t('perfil.quedas', { n: 3 })).toBe('3 quedas hoje')
  })
  it('en cai para pt-BR quando falta chave', () => {
    const t = criarT('en'); expect(t('so.pt')).toBe('Só em português')
  })
  it('chave desconhecida volta a chave', () => { expect(criarT('en')('nao.existe')).toBe('nao.existe') })
})
```

(`criarT(idioma)` devolve a função `t`; o dicionário `pt-BR` precisa ter `'perfil.quedas': '{n} quedas hoje'` e `'so.pt': 'Só em português'` — esta última só para o teste.)

- [ ] **Step 2: implementar `i18n.ts`** — Run: `npx vitest run tests/renderer` — Expected: PASS.
- [ ] **Step 3: implementar preload `hub.ts`, `api.ts`, `stores.ts` e os componentes.**
- [ ] **Step 4: verificar** — Run: `npm run typecheck && npm run build && npx electron . --smoke` — Expected: sem erros; `SMOKE OK`.
- [ ] **Step 5: verificação visual** — `npm run dev`, criar 2 perfis PokeIdle, alternar Grade/Painel/Foco, capturar tela (`screenshot` via `webContents.capturePage` com flag `--screenshot=<arquivo>` que salva PNG da janela após 5 s) e inspecionar a imagem.
- [ ] **Step 6: Commit** — `feat: painel com barra lateral, modos Grade/Painel/Foco e editor de perfis`

---

### Task 10: FarmHost (utilityProcess) e protocolo do FarmEngine

**Files:**
- Create: `src/shared/farm-protocol.ts`, `src/main/farm/farm-host.ts`, `src/farm/index.ts`, `src/farm/http.ts`, `src/farm/log.ts`
- Test: `tests/main/farm-host.test.ts`

**Interfaces:**
- Produces (`farm-protocol.ts`, contrato):
  ```ts
  import type { CanalFarm, RegraTroca, EventoHub, EstadoStream, CanalStatus, Recompensa, MoldeTroca, Plataforma } from './types'

  export interface ContaFarm {
    id: string
    plataforma: Plataforma
    usuario: string
    canais: CanalFarm[]
    regras: RegraTroca[]
    podeTrocar: boolean // vinculoConfirmado da plataforma em algum perfil que usa a conta
    twitch?: { token: string; deviceId: string; userId: string }
    molde?: MoldeTroca
  }

  export type MainParaFarm =
    | { t: 'config'; contas: ContaFarm[] }
    | { t: 'twitch:login'; contaId: string }
    | { t: 'twitch:login:cancelar'; contaId: string }
    | { t: 'kick:resposta'; reqId: number; ok: boolean; status: number; corpo: string; erro?: string }
    | { t: 'recompensas:listar'; contaId: string; canal: string }
    | { t: 'diagnostico:trocar'; contaId: string; canal: string; rewardId: string }
    | { t: 'pausar'; pausado: boolean }

  export type FarmParaMain =
    | { t: 'pronto' }
    | { t: 'evento'; evento: EventoHub }
    | { t: 'estado'; contaId: string; estado: EstadoStream; canais: CanalStatus[] }
    | { t: 'twitch:codigo'; contaId: string; userCode: string; verificationUri: string; expiraEm: number }
    | { t: 'twitch:ok'; contaId: string; token: string; deviceId: string; userId: string; usuario: string }
    | { t: 'twitch:falhou'; contaId: string; erro: string }
    | { t: 'kick:requisicao'; reqId: number; contaId: string; method: string; url: string; headers: Record<string, string>; body?: string }
    | { t: 'recompensas'; contaId: string; canal: string; recompensas: Recompensa[] }
    | { t: 'precisa_molde'; contaId: string; motivo: string }
    | { t: 'diagnostico:resultado'; contaId: string; ok: boolean; detalhe: string }
  ```
  - `src/farm/http.ts`: `interface Http { request(r: { method: string; url: string; headers?: Record<string,string>; body?: string; timeoutMs?: number }): Promise<{ status: number; text: string; headers: Record<string,string> }> }`; `httpFetch: Http` (global `fetch` + `AbortSignal.timeout`, padrão 20 s).
  - `src/farm/log.ts`: `type Emitir = (m: FarmParaMain) => void`; `evento(emitir, e: Omit<EventoHub,'ts'>)`.
  - `FarmHost` (main): `constructor(caminhoFarm: string, opts: { fork?: (caminho: string) => ProcessoFilho; relogio?: Relogio })` onde `ProcessoFilho = { postMessage(m: MainParaFarm): void; on(ev: 'message', cb: (m: FarmParaMain) => void): void; on(ev: 'exit', cb: (code: number) => void): void; kill(): void }`; padrão usa `utilityProcess.fork(caminho, [], { serviceName: 'Bogo-Idle-Hub Farm' })`. Métodos: `iniciar()`, `enviar(m)`, `on('mensagem', cb)`, `parar()`. Se o processo sair sem `parar()`, reinicia com `backoff(SEQ_FARM, n)` e reenvia a última `config` assim que receber `pronto`. Mensagens enviadas enquanto o processo reinicia ficam numa fila (só a última `config` é mantida).
  - `src/farm/index.ts`: `process.parentPort.on('message', (e) => rotear(e.data))`; posta `{t:'pronto'}` ao subir. Nesta task, `rotear` só guarda a config e responde `estado` `parado` para cada conta (os clientes reais entram nas Tasks 11–16).

- [ ] **Step 1: teste do FarmHost com processo falso (falha primeiro)**

```ts
// tests/main/farm-host.test.ts
import { describe, it, expect, vi } from 'vitest'
vi.mock('electron', () => ({ utilityProcess: {} }))
import { EventEmitter } from 'node:events'
import { FarmHost } from '../../src/main/farm/farm-host'
import { RelogioFalso } from '../../src/shared/relogio'

class Falso extends EventEmitter { enviados: any[] = []; postMessage(m: any) { this.enviados.push(m) } kill() { this.emit('exit', 0) } }

describe('FarmHost', () => {
  it('reinicia após queda e reenvia a última config', async () => {
    const r = new RelogioFalso(); const procs: Falso[] = []
    const host = new FarmHost('x', { fork: () => { const p = new Falso(); procs.push(p); return p as any }, relogio: r })
    host.iniciar(); procs[0].emit('message', { t: 'pronto' })
    host.enviar({ t: 'config', contas: [] })
    procs[0].emit('exit', 1)
    await r.avancar(1000)
    expect(procs).toHaveLength(2)
    procs[1].emit('message', { t: 'pronto' })
    expect(procs[1].enviados).toContainEqual({ t: 'config', contas: [] })
  })
  it('parar() não reinicia', async () => {
    const r = new RelogioFalso(); const procs: Falso[] = []
    const host = new FarmHost('x', { fork: () => { const p = new Falso(); procs.push(p); return p as any }, relogio: r })
    host.iniciar(); host.parar(); await r.avancar(600000)
    expect(procs).toHaveLength(1)
  })
  it('repassa mensagens do farm', () => {
    const p = new Falso(); const host = new FarmHost('x', { fork: () => p as any })
    const cb = vi.fn(); host.on('mensagem', cb); host.iniciar()
    p.emit('message', { t: 'evento', evento: { ts: 1, tipo: 'info', texto: 'oi' } })
    expect(cb).toHaveBeenCalledWith({ t: 'evento', evento: { ts: 1, tipo: 'info', texto: 'oi' } })
  })
})
```

- [ ] **Step 2: implementar** — Run: `npx vitest run tests/main/farm-host.test.ts` — Expected: PASS.
- [ ] **Step 3: ligar no `index.ts`** — sobe o FarmHost (`out/main/farm.js`), monta `ContaFarm[]` a partir do `ProfileStore` + cofre (`twitch:<id>`, `molde:<id>`) e envia `config` no boot e a cada `'mudou'`; `podeTrocar` = existe perfil ligado com `twitchId/kickId` = conta e `vinculoConfirmado[plataforma]`. Eventos do farm → `EventLog.registrar`; `estado` → `IPC.estadosStream`.
- [ ] **Step 4: verificar** — `npm run build && npx electron . --smoke` — Expected: `SMOKE OK` e, no log do main, `farm pronto`.
- [ ] **Step 5: Commit** — `feat: FarmEngine em utilityProcess com reinício automático`

---

### Task 11: Twitch — constantes, GQL e login por device code

**Files:**
- Create: `src/farm/twitch/constants.ts`, `src/farm/twitch/gql.ts`, `src/farm/twitch/auth.ts`
- Test: `tests/farm/twitch-gql.test.ts`, `tests/farm/twitch-auth.test.ts`

**Referência:** `reference/tcpmv2/TwitchChannelPointsMiner/constants.py` (copiar `CLIENT_ID` TV, `USER_AGENTS`, `CLIENT_VERSION`, `GQLOperations` e hashes que usamos), `classes/TwitchLogin.py` (device flow e headers), `classes/Twitch.py:276-299` (`post_gql_request`) e `:357-374` (`update_client_version`).

**Interfaces:**
- Produces:
  - `constants.ts`: `CLIENT_ID_TV = 'ue6666qo983tsx6so1t0vnawi233wa'`, `UA_TV`, `UA_CHROME_WIN`, `UA_FIREFOX_LINUX`, `CLIENT_VERSION_PADRAO = 'ef928475-9403-42f2-8a34-55784bd08e16'`, `GQL_URL`, `PUBSUB_URL = 'wss://pubsub-edge.twitch.tv/v1'`, `OPS` com `{ operationName, sha256Hash }` para `WithIsStreamLiveQuery`, `PlaybackAccessToken`, `VideoPlayerStreamInfoOverlayChannel`, `ClaimCommunityPoints`, `ChannelPointsContext`, `JoinRaid`, `GetIDFromLogin` (hashes exatamente como em `constants.py`) e `RedeemCustomReward` com hash `d56249a7adb4978898ea3412e196688d4ac3cea1c0c2dfd65561d229ea5dcc42` (não vem do TCPMv2 — é validado pelo diagnóstico da Task 16).
  - `gql.ts`: `class TwitchGql { constructor(http: Http, sessao: { token: string; deviceId: string }, opts?: { clientSessionId?: string }); versaoCliente(): Promise<string>; op<T = any>(nome: keyof typeof OPS, variables?: object): Promise<T>; lote(ops: {nome, variables}[]): Promise<any[]> }`. Headers: `Authorization: OAuth <token>`, `Client-Id`, `Client-Session-Id` (16 bytes hex), `Client-Version` (cache de 1 h; lê `https://www.twitch.tv` e extrai `window.__twilightBuildID = "<uuid>"`; falha → `CLIENT_VERSION_PADRAO`), `User-Agent: UA_CHROME_WIN`, `X-Device-Id`. Status 401 ou erro GQL `"unauthorized"` → lança `ErroAuth`. 429 → lança `ErroRateLimit`. Corpo `{ operationName, variables, extensions: { persistedQuery: { version: 1, sha256Hash } } }`.
  - `auth.ts`: `novoDeviceId(): string` (32 de `[A-Za-z0-9]`); `async function loginDeviceCode(http: Http, deviceId: string, cb: { codigo(userCode: string, verificationUri: string, expiraEm: number): void }, relogio: Relogio, sinal?: AbortSignal): Promise<string>` → token. `POST https://id.twitch.tv/oauth2/device` com form `client_id`, `scopes="channel_read chat:read user_blocks_edit user_blocks_read user_follows_edit user_read"` e headers do `send_oauth_request`; depois polling `POST /oauth2/token` (form `client_id`, `device_code`, `grant_type=urn:ietf:params:oauth:grant-type:device_code`) a cada `interval` s: 200 com `access_token` → retorna; 400 → continua; passou `expires_in` → lança `Error('Código expirou')`. `async function usuarioDoToken(gql: TwitchGql, http: Http, token: string): Promise<{ userId: string; login: string }>` via `GET https://id.twitch.tv/oauth2/validate` (`Authorization: OAuth <token>`) → `{ login, user_id }`.

- [ ] **Step 1: testes com Http falso (falham primeiro)**

```ts
// tests/farm/twitch-gql.test.ts
import { describe, it, expect } from 'vitest'
import { TwitchGql, ErroAuth } from '../../src/farm/twitch/gql'
import { OPS, CLIENT_ID_TV } from '../../src/farm/twitch/constants'

function httpFalso(respostas: Record<string, (r: any) => { status: number; text: string }>) {
  const chamadas: any[] = []
  return { chamadas, request: async (r: any) => { chamadas.push(r); const k = Object.keys(respostas).find((u) => r.url.startsWith(u))!; return { headers: {}, ...respostas[k](r) } } }
}

describe('TwitchGql', () => {
  it('monta headers e corpo do persisted query', async () => {
    const http = httpFalso({
      'https://www.twitch.tv': () => ({ status: 200, text: 'window.__twilightBuildID="11111111-2222-3333-4444-555555555555";' }),
      'https://gql.twitch.tv/gql': () => ({ status: 200, text: '{"data":{"user":{"id":"42"}}}' })
    })
    const g = new TwitchGql(http as any, { token: 'TOK', deviceId: 'DEV' }, { clientSessionId: 'SESS' })
    const r = await g.op('GetIDFromLogin', { login: 'fulano' })
    expect(r).toEqual({ data: { user: { id: '42' } } })
    const c = http.chamadas.find((x) => x.url.includes('gql'))
    expect(c.headers).toMatchObject({ Authorization: 'OAuth TOK', 'Client-Id': CLIENT_ID_TV, 'Client-Session-Id': 'SESS', 'Client-Version': '11111111-2222-3333-4444-555555555555', 'X-Device-Id': 'DEV' })
    expect(JSON.parse(c.body)).toEqual({ operationName: 'GetIDFromLogin', variables: { login: 'fulano' }, extensions: { persistedQuery: { version: 1, sha256Hash: OPS.GetIDFromLogin.sha256Hash } } })
  })
  it('401 vira ErroAuth', async () => {
    const http = httpFalso({ 'https://www.twitch.tv': () => ({ status: 500, text: '' }), 'https://gql.twitch.tv/gql': () => ({ status: 401, text: '{}' }) })
    await expect(new TwitchGql(http as any, { token: 'x', deviceId: 'y' }).op('GetIDFromLogin', { login: 'a' })).rejects.toBeInstanceOf(ErroAuth)
  })
  it('hashes iguais ao TCPMv2', () => {
    expect(OPS.ClaimCommunityPoints.sha256Hash).toBe('46aaeebe02c99afdf4fc97c7c0cba964124bf6b0af229395f1f6d1feed05b3d0')
    expect(OPS.ChannelPointsContext.sha256Hash).toBe('7fe050e3761eb2cf258d70ee1a21cbd76fa8cf3d7e7b12fc437e7029d446b5e3')
    expect(OPS.PlaybackAccessToken.sha256Hash).toBe('ed230aa1e33e07eebb8928504583da78a5173989fadfb1ac94be06a04f3cdbe9')
  })
})
```

```ts
// tests/farm/twitch-auth.test.ts
import { describe, it, expect } from 'vitest'
import { loginDeviceCode, novoDeviceId } from '../../src/farm/twitch/auth'
import { RelogioFalso } from '../../src/shared/relogio'

describe('loginDeviceCode', () => {
  it('mostra o código e devolve o token depois que o usuário ativa', async () => {
    let polls = 0; const r = new RelogioFalso(); const codigos: string[] = []
    const http = { request: async (req: any) => {
      if (req.url.endsWith('/oauth2/device')) {
        expect(req.body).toContain('client_id=ue6666qo983tsx6so1t0vnawi233wa')
        expect(req.headers.Origin).toBe('https://android.tv.twitch.tv')
        return { status: 200, headers: {}, text: JSON.stringify({ device_code: 'DC', user_code: 'ABCD1234', interval: 5, expires_in: 1800, verification_uri: 'https://www.twitch.tv/activate' }) }
      }
      polls++
      expect(req.body).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code')
      return polls < 3 ? { status: 400, headers: {}, text: '{"message":"authorization_pending"}' } : { status: 200, headers: {}, text: '{"access_token":"TOKEN"}' }
    } }
    const p = loginDeviceCode(http as any, 'DEV', { codigo: (c) => codigos.push(c) }, r)
    await r.avancar(15000)
    expect(await p).toBe('TOKEN'); expect(codigos).toEqual(['ABCD1234']); expect(polls).toBe(3)
  })
  it('expira', async () => {
    const r = new RelogioFalso()
    const http = { request: async (req: any) => req.url.endsWith('/device')
      ? { status: 200, headers: {}, text: JSON.stringify({ device_code: 'DC', user_code: 'X', interval: 5, expires_in: 10, verification_uri: 'u' }) }
      : { status: 400, headers: {}, text: '{}' } }
    const p = loginDeviceCode(http as any, 'DEV', { codigo: () => {} }, r)
    const verif = expect(p).rejects.toThrow(/expirou/)
    await r.avancar(20000); await verif
  })
  it('deviceId tem 32 caracteres alfanuméricos', () => { expect(novoDeviceId()).toMatch(/^[A-Za-z0-9]{32}$/) })
})
```

- [ ] **Step 2: implementar** — Run: `npx vitest run tests/farm/twitch-gql.test.ts tests/farm/twitch-auth.test.ts` — Expected: PASS.
- [ ] **Step 3: ligar login na UI** — farm: `twitch:login` → `loginDeviceCode` (emite `twitch:codigo`; ao terminar, `usuarioDoToken` e `twitch:ok`). Main: `twitch:ok` → salva `twitch:<contaId>` no cofre e `usuario`/`userId` na conta; abre uma `BrowserWindow` 500×700 com partition da conta em `https://www.twitch.tv/activate` quando chegar `twitch:codigo`. Renderer: no `EditorPerfil`, "Conectar Twitch" mostra o código grande com botão copiar e o tempo restante; acrescentar `IPC.twitchLogin` (`invoke {contaId}`) e o evento `hub:twitchCodigo`.
- [ ] **Step 4: Commit** — `feat: Twitch GQL e login por device code igual ao TCPMv2`

---

### Task 12: Twitch — minute-watched (spade + HLS) e seleção de canais

**Files:**
- Create: `src/farm/twitch/spade.ts`, `src/farm/twitch/watcher.ts`
- Test: `tests/farm/twitch-spade.test.ts`, `tests/farm/twitch-watcher.test.ts`

**Referência:** `reference/tcpmv2/TwitchChannelPointsMiner/classes/Twitch.py:98-197` (stream, spade), `:376-667` (`send_minute_watched_events`), `classes/entities/Stream.py` (`encode_payload`, `update_required` 120 s).

**Interfaces:**
- Consumes: `TwitchGql`, `Http`, `Relogio`, `selecionarCanais`.
- Produces:
  - `spade.ts`: `extrairSettingsUrl(html: string): string | null` (regex `(https://static.twitchcdn.net/config/settings.*?js|https://assets.twitch.tv/config/settings.*?.js)`); `extrairSpadeUrl(js: string): string | null` (regex `"spade_url":"(.*?)"`); `async obterSpadeUrl(http, login): Promise<string>` (GET `https://www.twitch.tv/<login>` com `UA_FIREFOX_LINUX`, depois GET do settings); `payloadMinuteWatched(p: { channelId: string; broadcastId: string; userId: string; login: string }): string` → corpo form `data=<base64(JSON compacto)>` onde o JSON é `[{"event":"minute-watched","properties":{"channel_id":…,"broadcast_id":…,"player":"site","user_id":…,"live":true,"channel":…}}]` (mesma ordem de chaves do TCPMv2).
  - `watcher.ts`:
    ```ts
    interface CanalTwitch {
      login: string; channelId: string; ativo: boolean
      aoVivo: boolean; onlineDesde: number; broadcastId?: string; spadeUrl?: string
      ultimaAtualizacao: number; streakPendente: boolean; minutosAssistidos: number; offlineDesde: number
    }
    class TwitchWatcher {
      constructor(d: { gql: TwitchGql; http: Http; relogio: Relogio; userId: string; canais: () => CanalTwitch[]; aoMinuto?: (login: string) => void; aoErro?: (e: unknown) => void })
      async atualizarStream(c: CanalTwitch): Promise<void> // VideoPlayerStreamInfoOverlayChannel; offline → aoVivo=false, offlineDesde=agora; online novo → onlineDesde=agora, streakPendente=true, minutosAssistidos=0, busca spadeUrl
      async enviarMinuto(c: CanalTwitch): Promise<boolean> // PlaybackAccessToken → usher m3u8 → última linha → penúltima linha → HEAD → POST spade; true se 204
      async ciclo(): Promise<string[]> // escolhe até 2 (streakPendente só conta se offlineDesde==0 ou >30 min e minutosAssistidos < 7), envia um por vez com espera 20000/n ms; sem canais espera 20 s; devolve os assistidos
      iniciar(): void; parar(): void
    }
    ```
    Detalhes iguais ao TCPMv2: só conta canal ao vivo há > 30 s (`onlineDesde`); se `ultimaAtualizacao` > 10 min, chama `atualizarStream` antes; `update_required` = sem atualização ou ≥ 120 s; ao enviar com 204, `minutosAssistidos += 1` (incremento por envio, como `update_minute_watched`) e, quando passar de 7, `streakPendente=false`. URL do usher: `https://usher.ttvnw.net/api/channel/hls/<login>.m3u8?sig=<signature>&token=<encodeURIComponent(value)>`. Variáveis do `PlaybackAccessToken`: `{ login, isLive: true, isVod: false, vodID: '', playerType: 'site', platform: 'web' }`.

- [ ] **Step 1: testes (falham primeiro)**

```ts
// tests/farm/twitch-spade.test.ts
import { describe, it, expect } from 'vitest'
import { extrairSettingsUrl, extrairSpadeUrl, payloadMinuteWatched } from '../../src/farm/twitch/spade'

describe('spade', () => {
  it('acha settings e spade_url', () => {
    expect(extrairSettingsUrl('<script src="https://assets.twitch.tv/config/settings.abc123.js"></script>')).toBe('https://assets.twitch.tv/config/settings.abc123.js')
    expect(extrairSpadeUrl('{"x":1,"spade_url":"https://video-edge-1.abc.ttvnw.net/v1/segment/X"}')).toBe('https://video-edge-1.abc.ttvnw.net/v1/segment/X')
  })
  it('payload igual ao encode_payload do TCPMv2', () => {
    const corpo = payloadMinuteWatched({ channelId: '1', broadcastId: '2', userId: '3', login: 'canal' })
    const json = Buffer.from(decodeURIComponent(corpo.replace(/^data=/, '')), 'base64').toString()
    expect(json).toBe('[{"event":"minute-watched","properties":{"channel_id":"1","broadcast_id":"2","player":"site","user_id":"3","live":true,"channel":"canal"}}]')
  })
})
```

```ts
// tests/farm/twitch-watcher.test.ts
import { describe, it, expect } from 'vitest'
import { TwitchWatcher, type CanalTwitch } from '../../src/farm/twitch/watcher'
import { RelogioFalso } from '../../src/shared/relogio'

function canal(login: string, o: Partial<CanalTwitch> = {}): CanalTwitch {
  return { login, channelId: login + '-id', ativo: true, aoVivo: true, onlineDesde: 0, broadcastId: 'b', spadeUrl: 'https://spade/' + login, ultimaAtualizacao: Date.now() + 1e12, streakPendente: false, minutosAssistidos: 0, offlineDesde: 0, ...o }
}

function montar(canais: CanalTwitch[], r: RelogioFalso) {
  const posts: string[] = []
  const http = { request: async (q: any) => {
    if (q.url.startsWith('https://usher')) return { status: 200, headers: {}, text: '#EXTM3U\n#x\nhttps://lista/baixa.m3u8' }
    if (q.url === 'https://lista/baixa.m3u8') return { status: 200, headers: {}, text: '#EXTM3U\nhttps://seg/1.ts\n#fim' }
    if (q.method === 'HEAD') return { status: 200, headers: {}, text: '' }
    if (q.url.startsWith('https://spade/')) { posts.push(q.url.slice(14)); return { status: 204, headers: {}, text: '' } }
    throw new Error('inesperado ' + q.url)
  } }
  const gql = { op: async () => ({ data: { streamPlaybackAccessToken: { signature: 'S', value: '{"a":1}' } } }) }
  return { w: new TwitchWatcher({ gql: gql as any, http: http as any, relogio: r, userId: 'u', canais: () => canais }), posts }
}

describe('TwitchWatcher', () => {
  it('assiste no máximo 2 e manda o minute-watched com 204', async () => {
    const r = new RelogioFalso(); const cs = [canal('a'), canal('b'), canal('c')]
    const { w, posts } = montar(cs, r)
    const p = w.ciclo(); await r.avancar(20000)
    expect(await p).toEqual(['a', 'b']); expect(posts).toEqual(['a', 'b'])
    expect(cs[0].minutosAssistidos).toBe(1)
  })
  it('ignora quem entrou ao vivo há menos de 30 s', async () => {
    const r = new RelogioFalso(); const cs = [canal('a', { onlineDesde: r.agora() - 10000 }), canal('b')]
    const { w } = montar(cs, r); const p = w.ciclo(); await r.avancar(20000)
    expect(await p).toEqual(['b'])
  })
  it('streak pendente passa na frente', async () => {
    const r = new RelogioFalso(); const cs = [canal('a'), canal('b'), canal('c', { streakPendente: true })]
    const { w } = montar(cs, r); const p = w.ciclo(); await r.avancar(20000)
    expect(await p).toEqual(['c', 'a'])
  })
})
```

- [ ] **Step 2: implementar** — Run: `npx vitest run tests/farm/twitch-spade.test.ts tests/farm/twitch-watcher.test.ts` — Expected: PASS.
- [ ] **Step 3: Commit** — `feat: minute-watched da Twitch via HLS + spade igual ao TCPMv2`

---

### Task 13: Twitch — PubSub

**Files:**
- Create: `src/farm/twitch/pubsub.ts`
- Test: `tests/farm/twitch-pubsub.test.ts`

**Referência:** `reference/tcpmv2/.../classes/WebSocketsPool.py`, `TwitchWebSocket.py`, `entities/Message.py`, `entities/PubsubTopic.py`, `utils.py:create_nonce`.

**Interfaces:**
- Produces:
  ```ts
  interface SocketLike { send(s: string): void; close(): void; onopen: (() => void) | null; onmessage: ((e: { data: string }) => void) | null; onclose: (() => void) | null; onerror: ((e: unknown) => void) | null }
  type MensagemPubSub = { topico: string; alvo: string; tipo: string; dados: any; canalId: string; timestamp: string }
  class TwitchPubSub {
    constructor(d: { token: () => string; relogio: Relogio; abrir?: (url: string) => SocketLike; aoMensagem: (m: MensagemPubSub) => void; aoEstado?: (s: 'aberto' | 'reconectando') => void })
    inscrever(topico: string): void // "community-points-user-v1.<userId>" etc; até 50 por conexão, abre outra conexão acima disso
    iniciar(): void; parar(): void
  }
  function criarNonce(n?: number): string // 30 chars [0-9a-zA-Z]
  ```
- Regras: ao abrir, `PING` imediato + `LISTEN` de cada tópico (`{type:'LISTEN', nonce, data:{topics:[t], auth_token?}}`; `auth_token` só em tópicos de usuário — `community-points-user-v1` e `predictions-user-v1`); `PING` a cada 25–30 s; se o último `PONG` tiver mais de 5 min, reconecta; `RECONNECT` do servidor ou `onclose` não pedido → espera 30 s e reconecta, reinscrevendo todos os tópicos. `MESSAGE` → parse de `data.message` (string JSON), `canalId` igual ao `Message.__get_channel_id` (prediction.channel_id → claim.channel_id → channel_id → balance.channel_id → alvo do tópico), descarta duplicata consecutiva com mesmo `tipo.topico.canalId` e timestamp.

- [ ] **Step 1: testes com socket falso (falham primeiro)**

```ts
// tests/farm/twitch-pubsub.test.ts
import { describe, it, expect } from 'vitest'
import { TwitchPubSub, criarNonce } from '../../src/farm/twitch/pubsub'
import { RelogioFalso } from '../../src/shared/relogio'

class SockFalso { enviados: any[] = []; onopen: any = null; onmessage: any = null; onclose: any = null; onerror: any = null; fechado = false
  send(s: string) { this.enviados.push(JSON.parse(s)) } close() { this.fechado = true } }

function montar() {
  const r = new RelogioFalso(); const socks: SockFalso[] = []; const msgs: any[] = []
  const ps = new TwitchPubSub({ token: () => 'TOK', relogio: r, abrir: () => { const s = new SockFalso(); socks.push(s); return s as any }, aoMensagem: (m) => msgs.push(m) })
  return { r, socks, msgs, ps }
}

describe('TwitchPubSub', () => {
  it('PING + LISTEN com auth só em tópico de usuário', () => {
    const { socks, ps } = montar()
    ps.inscrever('community-points-user-v1.42'); ps.inscrever('video-playback-by-id.7'); ps.iniciar(); socks[0].onopen()
    const [ping, l1, l2] = socks[0].enviados
    expect(ping).toEqual({ type: 'PING' })
    expect(l1).toMatchObject({ type: 'LISTEN', data: { topics: ['community-points-user-v1.42'], auth_token: 'TOK' } })
    expect(l2.data).toEqual({ topics: ['video-playback-by-id.7'] })
  })
  it('entrega MESSAGE com canalId do claim e descarta duplicada', () => {
    const { socks, ps, msgs } = montar(); ps.iniciar(); socks[0].onopen()
    const m = { type: 'MESSAGE', data: { topic: 'community-points-user-v1.42', message: JSON.stringify({ type: 'claim-available', data: { timestamp: 'T1', claim: { id: 'C', channel_id: '7' } } }) } }
    socks[0].onmessage({ data: JSON.stringify(m) }); socks[0].onmessage({ data: JSON.stringify(m) })
    expect(msgs).toHaveLength(1); expect(msgs[0]).toMatchObject({ topico: 'community-points-user-v1', tipo: 'claim-available', canalId: '7' })
  })
  it('reconecta 30 s depois de cair e reinscreve', async () => {
    const { r, socks, ps } = montar(); ps.inscrever('raid.7'); ps.iniciar(); socks[0].onopen(); socks[0].onclose()
    await r.avancar(30000); expect(socks).toHaveLength(2); socks[1].onopen()
    expect(socks[1].enviados.some((e) => e.type === 'LISTEN' && e.data.topics[0] === 'raid.7')).toBe(true)
  })
  it('51 tópicos abrem 2 conexões', () => {
    const { socks, ps } = montar(); for (let i = 0; i < 51; i++) ps.inscrever('raid.' + i); ps.iniciar()
    expect(socks).toHaveLength(2)
  })
  it('nonce', () => { expect(criarNonce()).toMatch(/^[0-9a-zA-Z]{30}$/) })
})
```

- [ ] **Step 2: implementar** (padrão de `abrir` = `new WebSocket(url)` global do Node) — Run: `npx vitest run tests/farm/twitch-pubsub.test.ts` — Expected: PASS.
- [ ] **Step 3: Commit** — `feat: PubSub da Twitch com reconexão igual ao TCPMv2`

---

### Task 14: Twitch — conta completa (pontos, bônus, raids, recompensas)

**Files:**
- Create: `src/farm/twitch/twitch-account.ts`
- Modify: `src/farm/index.ts`
- Test: `tests/farm/twitch-account.test.ts`

**Referência:** `Twitch.py:671-701` (`load_channel_points_context`), `:783-794` (`claim_bonus`), `:235-246` (`update_raid`), `WebSocketsPool.py:on_message`, `TwitchChannelPointsMiner.py:343-414` (tópicos e refresh de 30 min).

**Interfaces:**
- Consumes: `TwitchGql`, `TwitchWatcher`, `TwitchPubSub`, `ContaFarm`, `Emitir`.
- Produces:
  ```ts
  class ContaTwitch {
    constructor(d: { conta: ContaFarm; http: Http; relogio: Relogio; emitir: Emitir; gql?: TwitchGql; pubsub?: TwitchPubSub; aoSaldo?: (canal: string, saldo: number) => void })
    async iniciar(): Promise<void> // resolve channelIds (GetIDFromLogin), carrega ChannelPointsContext de cada canal, inscreve tópicos, inicia watcher
    parar(): void
    atualizarCanais(canais: CanalFarm[]): void
    saldo(login: string): number | undefined
    recompensas(login: string): Recompensa[]
    channelId(login: string): string | undefined
    get gql(): TwitchGql
  }
  function mapearRecompensa(r: any, agora: number): Recompensa // de customRewards do ChannelPointsContext
  ```
- Comportamento:
  - `ChannelPointsContext {channelLogin}` → `data.community.channel.self.communityPoints.balance` (saldo), `.availableClaim.id` (→ `ClaimCommunityPoints {input:{channelID, claimID}}`, evento `bonus` com valor 50 quando o `points-earned` com `reason_code: 'CLAIM'` chegar), `data.community.channel.communityPointsSettings.customRewards` (→ `mapearRecompensa`).
  - Tópicos: `community-points-user-v1.<userId>` + por canal `video-playback-by-id.<channelId>` e `raid.<channelId>`.
  - Mensagens: `points-earned` → atualiza saldo (`balance.balance`), evento `pontos` (`+N · motivo`, valor N, canal); `points-spent` → atualiza saldo; `claim-available` → claim; `stream-up` → marca `streamUp`; `stream-down` → offline; `viewcount` → se `streamUp` há > 120 s ou nunca, `watcher.atualizarStream`; `raid_update_v2` → `JoinRaid {input:{raidID}}` uma vez por raid id, evento `raid`.
  - A cada 30 min, `ChannelPointsContext` dos canais ao vivo.
  - `ErroAuth` em qualquer chamada → `estado` `relogar`, evento `relogar`, para tudo.
  - Emite `estado` (`farmando` se algum canal assistido, `sem_live` se nenhum ao vivo) a cada ciclo do watcher, com `CanalStatus[]`.
  - `mapearRecompensa`: `{ id, titulo: title, custo: cost, ativa: isEnabled, pausada: isPaused, emEstoque: isInStock, cooldownAte: cooldownExpiresAt ? Date.parse(cooldownExpiresAt) : undefined, maxPorStream: maxPerStreamSetting?.isEnabled ? maxPerStreamSetting.maxPerStream : undefined, maxPorUsuarioPorStream: maxPerUserPerStreamSetting?.isEnabled ? maxPerUserPerStreamSetting.maxPerUserPerStream : undefined, resgatadasNoStream: redemptionsRedeemedCurrentStream ?? undefined, pedeTexto: !!isUserInputRequired }`.
  - `src/farm/index.ts`: mantém `Map<contaId, ContaTwitch>`; na `config`, cria/para/atualiza contas Twitch com `twitch` presente; `recompensas:listar` responde `recompensas`.

- [ ] **Step 1: testes com GQL/PubSub falsos (falham primeiro)**

```ts
// tests/farm/twitch-account.test.ts
import { describe, it, expect, vi } from 'vitest'
import { ContaTwitch, mapearRecompensa } from '../../src/farm/twitch/twitch-account'
import { ErroAuth } from '../../src/farm/twitch/gql'
import { RelogioFalso } from '../../src/shared/relogio'

const conta = { id: 'c1', plataforma: 'twitch' as const, usuario: 'eu', canais: [{ slug: 'pokeidle', ativo: true }], regras: [], podeTrocar: true, twitch: { token: 'T', deviceId: 'D', userId: 'U' } }

function gqlFalso(extra: Record<string, any> = {}) {
  const chamadas: any[] = []
  return { chamadas, op: vi.fn(async (nome: string, v: any) => {
    chamadas.push([nome, v])
    if (nome in extra) return typeof extra[nome] === 'function' ? extra[nome](v) : extra[nome]
    if (nome === 'GetIDFromLogin') return { data: { user: { id: '777' } } }
    if (nome === 'ChannelPointsContext') return { data: { community: { channel: { self: { communityPoints: { balance: 1200, availableClaim: { id: 'CL' }, activeMultipliers: [] } }, communityPointsSettings: { customRewards: [{ id: 'R1', title: 'Pokébola', cost: 1000, isEnabled: true, isPaused: false, isInStock: true, isUserInputRequired: false }], goals: [] } } } } }
    return { data: {} }
  }) }
}
function pubsubFalso() { const topicos: string[] = []; let cb: any; return { topicos, inscrever: (t: string) => topicos.push(t), iniciar() {}, parar() {}, set aoMensagem(f: any) { cb = f }, disparar: (m: any) => cb(m) } }

describe('ContaTwitch', () => {
  it('inicia: saldo, claim, recompensas e tópicos', async () => {
    const gql = gqlFalso(); const ps = pubsubFalso(); const msgs: any[] = []
    const c = new ContaTwitch({ conta, http: {} as any, relogio: new RelogioFalso(), emitir: (m) => msgs.push(m), gql: gql as any, pubsub: ps as any })
    await c.iniciar()
    expect(c.saldo('pokeidle')).toBe(1200)
    expect(gql.chamadas).toContainEqual(['ClaimCommunityPoints', { input: { channelID: '777', claimID: 'CL' } }])
    expect(c.recompensas('pokeidle')[0]).toMatchObject({ id: 'R1', custo: 1000, pedeTexto: false })
    expect(ps.topicos).toEqual(expect.arrayContaining(['community-points-user-v1.U', 'video-playback-by-id.777', 'raid.777']))
    c.parar()
  })
  it('ErroAuth vira estado relogar', async () => {
    const gql = gqlFalso({ GetIDFromLogin: () => { throw new ErroAuth() } }); const msgs: any[] = []
    const c = new ContaTwitch({ conta, http: {} as any, relogio: new RelogioFalso(), emitir: (m) => msgs.push(m), gql: gql as any, pubsub: pubsubFalso() as any })
    await c.iniciar()
    expect(msgs).toContainEqual(expect.objectContaining({ t: 'estado', contaId: 'c1', estado: 'relogar' }))
  })
  it('mapearRecompensa com limites e cooldown', () => {
    const r = mapearRecompensa({ id: 'x', title: 't', cost: 5, isEnabled: true, isPaused: false, isInStock: true, cooldownExpiresAt: '2026-12-08T12:00:00Z', maxPerStreamSetting: { isEnabled: true, maxPerStream: 10 }, maxPerUserPerStreamSetting: { isEnabled: false, maxPerUserPerStream: 0 }, isUserInputRequired: true }, 0)
    expect(r).toMatchObject({ cooldownAte: Date.parse('2026-12-08T12:00:00Z'), maxPorStream: 10, maxPorUsuarioPorStream: undefined, pedeTexto: true })
  })
})
```

(O `pubsubFalso` expõe `aoMensagem` como setter: `ContaTwitch` recebe o pubsub injetado e registra o callback via `pubsub.aoMensagem = …` — o `TwitchPubSub` real da Task 13 precisa aceitar trocar `aoMensagem` por propriedade pública; ajustar lá se preciso.)

- [ ] **Step 2: implementar** — Run: `npx vitest run tests/farm` — Expected: PASS.
- [ ] **Step 3: Commit** — `feat: conta Twitch com pontos, bônus, raids e recompensas`

---

### Task 15: Kick — ponte, API, WebSocket e conta

**Files:**
- Create: `src/main/kick/kick-bridge.ts`, `src/farm/kick/kick-api.ts`, `src/farm/kick/kick-socket.ts`, `src/farm/kick/kick-account.ts`
- Modify: `src/farm/index.ts`, `src/main/index.ts`, `src/main/ipc-handlers.ts`, `src/renderer/components/EditorPerfil.svelte`
- Test: `tests/farm/kick-api.test.ts`, `tests/farm/kick-socket.test.ts`, `tests/farm/kick-account.test.ts`

**Referência:** `reference/kick-miner/_websockets/ws_token.py`, `_websockets/ws_connect.py`, `utils/kick_utility.py`, `utils/get_points_amount.py`, `account_manager.py`.

**Interfaces:**
- Produces:
  - `kick-bridge.ts` (main): `class KickBridge { constructor(store: ProfileStore); async executar(contaId: string, r: { method; url; headers; body? }): Promise<{ ok; status; corpo; erro? }>; async token(contaId: string): Promise<string | undefined>; abrirLogin(contaId: string): BrowserWindow }`. `executar` usa `session.fromPartition(conta.partition).fetch(url, { method, headers, body, credentials: 'include' })` e injeta `Authorization: Bearer <token>` (token = `decodeURIComponent` do cookie `session_token` de `https://kick.com` nessa sessão). `abrirLogin` abre `BrowserWindow` 1000×800 com a partition em `https://kick.com/login`; quando aparecer o cookie `session_token`, lê o usuário (`GET https://kick.com/api/v1/user` → `username`), salva em `conta.usuario` e fecha a janela.
  - `kick-api.ts` (farm): `type Ponte = (r: { method: string; url: string; headers: Record<string,string>; body?: string }) => Promise<{ ok: boolean; status: number; corpo: string }>`; `class KickApi { constructor(ponte: Ponte); canal(slug): Promise<{ id: number; userId: number } | null>; livestreamId(slug): Promise<number | null>; wsToken(slug, channelId, userId): Promise<string | null>; saldo(slug): Promise<number | null>; recompensas(slug): Promise<Recompensa[]>; }`. Headers base do miner: `Accept: application/json, text/plain, */*`, `X-Client-Token: e1393935a959b4020a4491574f6490129f678acdaa92760471263db43487f823`, `X-Requested-With: XMLHttpRequest`, `Referer: https://kick.com/<slug>/`. Endpoints: `GET https://kick.com/api/v2/channels/<slug>` (aceita `{data:{…}}` ou objeto direto; `id`, `user_id` ou `user.id`); `GET …/<slug>/livestream` (`data.id` ou `id`; 403/!200 → fallback `livestream.id` do canal); `GET https://websockets.kick.com/viewer/v1/token` com `X-Chatroom`/`X-User-Id` (token em `data.token`, `data.websocket_token`, `token` ou `websocket_token`); `GET …/<slug>/points` (`data.points` ou `points`; senão `data.user.points`/`user.points` do canal); `GET …/<slug>/rewards` → mapeia `{ id, title, cost, is_enabled, is_paused, is_user_input_required }` (campos ausentes = padrão permissivo; formato confirmado no modo aprender). Status 403 → lança `ErroCloudflare`; 401 → `ErroAuth`.
  - `kick-socket.ts` (farm): `class KickSocket { constructor(d: { token: string; channelId: number; livestreamId: number; relogio: Relogio; abrir?: (url) => SocketLike; aoDesistir: () => void }); conectar(): void; parar(): void }` — URL `wss://websockets.kick.com/viewer/v1/connect?token=<token>`; ao abrir envia `{"type":"channel_handshake","data":{"message":{"channelId":<int>}}}` e `{"type":"ping"}`; a cada 25–35 s handshake+ping; a cada 9,5–12,5 s `{"type":"user_event","data":{"message":{"name":"tracking.user.watch.livestream","channel_id":<int>,"livestream_id":<int>}}}`; responde `ping` (texto `ping` ou `{"type":"ping"}`) com `{"type":"pong"}`; ao cair, 5 tentativas com espera `exponencial(5000, n, 120000)`, depois `aoDesistir()`.
  - `kick-account.ts` (farm): `class ContaKick { constructor(d: { conta: ContaFarm; api: KickApi; relogio: Relogio; emitir: Emitir; abrirSocket?: (...) => KickSocket }); iniciar(); parar(); atualizarCanais(c); saldo(slug); recompensas(slug) }` — a cada 120 s ±20 % checa ao vivo de cada canal (1–2,5 s entre canais); rebalanceia para até 2 canais por prioridade (`selecionarCanais` sem streak), parando os que saíram e iniciando os novos com 3–8 s entre inícios (canal → wsToken → socket); saldo a cada 120–180 s por canal assistido (evento `pontos` com a diferença quando o saldo sobe); `ErroCloudflare` duas vezes seguidas → estado `precisa_atencao` + evento; `ErroAuth` → `relogar`.
  - Protocolo: o farm cria `Ponte` que posta `kick:requisicao` com `reqId` incremental e resolve quando chega `kick:resposta` (timeout 30 s → `{ok:false,status:0,corpo:'',erro:'timeout'}`).

- [ ] **Step 1: testes (falham primeiro)**

```ts
// tests/farm/kick-api.test.ts
import { describe, it, expect } from 'vitest'
import { KickApi, ErroCloudflare } from '../../src/farm/kick/kick-api'

const ponte = (rotas: Record<string, { status: number; corpo: any }>) => async (r: any) => {
  const rota = rotas[r.url]; if (!rota) return { ok: false, status: 404, corpo: '' }
  return { ok: rota.status < 400, status: rota.status, corpo: JSON.stringify(rota.corpo) }
}

describe('KickApi', () => {
  it('canal aceita data envolvido ou direto', async () => {
    const a = new KickApi(ponte({ 'https://kick.com/api/v2/channels/x': { status: 200, corpo: { data: { id: 10, user: { id: 20 } } } } }))
    expect(await a.canal('x')).toEqual({ id: 10, userId: 20 })
  })
  it('livestream cai no fallback do canal', async () => {
    const a = new KickApi(ponte({
      'https://kick.com/api/v2/channels/x/livestream': { status: 403, corpo: {} },
      'https://kick.com/api/v2/channels/x': { status: 200, corpo: { id: 10, user_id: 20, livestream: { id: 99 } } }
    }))
    expect(await a.livestreamId('x')).toBe(99)
  })
  it('offline = null', async () => {
    const a = new KickApi(ponte({ 'https://kick.com/api/v2/channels/x/livestream': { status: 200, corpo: { data: null } }, 'https://kick.com/api/v2/channels/x': { status: 200, corpo: { id: 1, livestream: null } } }))
    expect(await a.livestreamId('x')).toBeNull()
  })
  it('wsToken nos 4 formatos', async () => {
    for (const corpo of [{ data: { token: 'A' } }, { data: { websocket_token: 'A' } }, { token: 'A' }, { websocket_token: 'A' }]) {
      const a = new KickApi(ponte({ 'https://websockets.kick.com/viewer/v1/token': { status: 200, corpo } }))
      expect(await a.wsToken('x', 1, 2)).toBe('A')
    }
  })
  it('saldo e 403 = ErroCloudflare', async () => {
    expect(await new KickApi(ponte({ 'https://kick.com/api/v2/channels/x/points': { status: 200, corpo: { data: { points: 321 } } } })).saldo('x')).toBe(321)
    await expect(new KickApi(ponte({ 'https://kick.com/api/v2/channels/x': { status: 403, corpo: {} } })).canal('x')).rejects.toBeInstanceOf(ErroCloudflare)
  })
})
```

```ts
// tests/farm/kick-socket.test.ts
import { describe, it, expect, vi } from 'vitest'
import { KickSocket } from '../../src/farm/kick/kick-socket'
import { RelogioFalso } from '../../src/shared/relogio'

class SockFalso { enviados: any[] = []; onopen: any; onmessage: any; onclose: any; onerror: any; send(s: string) { this.enviados.push(JSON.parse(s)) } close() {} }

describe('KickSocket', () => {
  it('handshake, ping e user_event periódico', async () => {
    const r = new RelogioFalso(); const socks: SockFalso[] = []
    const k = new KickSocket({ token: 'T', channelId: 5, livestreamId: 9, relogio: r, abrir: (u) => { expect(u).toBe('wss://websockets.kick.com/viewer/v1/connect?token=T'); const s = new SockFalso(); socks.push(s); return s as any }, aoDesistir: () => {} })
    k.conectar(); socks[0].onopen()
    expect(socks[0].enviados.slice(0, 2)).toEqual([{ type: 'channel_handshake', data: { message: { channelId: 5 } } }, { type: 'ping' }])
    await r.avancar(13000)
    expect(socks[0].enviados).toContainEqual({ type: 'user_event', data: { message: { name: 'tracking.user.watch.livestream', channel_id: 5, livestream_id: 9 } } })
    socks[0].onmessage({ data: 'ping' }); expect(socks[0].enviados.at(-1)).toEqual({ type: 'pong' })
    k.parar()
  })
  it('desiste depois de 5 reconexões', async () => {
    const r = new RelogioFalso(); const socks: SockFalso[] = []; const desistiu = vi.fn()
    const k = new KickSocket({ token: 'T', channelId: 5, livestreamId: 9, relogio: r, abrir: () => { const s = new SockFalso(); socks.push(s); return s as any }, aoDesistir: desistiu })
    k.conectar()
    for (let i = 0; i < 6; i++) { socks.at(-1)!.onclose(); await r.avancar(120000) }
    expect(desistiu).toHaveBeenCalledOnce()
  })
})
```

```ts
// tests/farm/kick-account.test.ts
import { describe, it, expect } from 'vitest'
import { ContaKick } from '../../src/farm/kick/kick-account'
import { ErroCloudflare } from '../../src/farm/kick/kick-api'
import { RelogioFalso } from '../../src/shared/relogio'

const conta = { id: 'k1', plataforma: 'kick' as const, usuario: 'eu', canais: [{ slug: 'a', ativo: true }, { slug: 'b', ativo: true }, { slug: 'c', ativo: true }], regras: [], podeTrocar: true }

describe('ContaKick', () => {
  it('assiste os 2 primeiros ao vivo', async () => {
    const r = new RelogioFalso(); const abertos: string[] = []
    const api = { livestreamId: async (s: string) => (s === 'a' ? null : 1), canal: async () => ({ id: 1, userId: 2 }), wsToken: async () => 'T', saldo: async () => 100, recompensas: async () => [] }
    const k = new ContaKick({ conta, api: api as any, relogio: r, emitir: () => {}, abrirSocket: (slug: string) => { abertos.push(slug); return { conectar() {}, parar() {} } as any } })
    k.iniciar(); await r.avancar(30000)
    expect(abertos).toEqual(['b', 'c']); k.parar()
  })
  it('Cloudflare 2x → precisa_atencao', async () => {
    const r = new RelogioFalso(); const msgs: any[] = []
    const api = { livestreamId: async () => { throw new ErroCloudflare() }, canal: async () => null, wsToken: async () => null, saldo: async () => null, recompensas: async () => [] }
    const k = new ContaKick({ conta, api: api as any, relogio: r, emitir: (m) => msgs.push(m), abrirSocket: () => ({ conectar() {}, parar() {} }) as any })
    k.iniciar(); await r.avancar(400000)
    expect(msgs).toContainEqual(expect.objectContaining({ t: 'estado', estado: 'precisa_atencao' })); k.parar()
  })
})
```

- [ ] **Step 2: implementar** — Run: `npx vitest run tests/farm` — Expected: PASS.
- [ ] **Step 3: ligar** — main responde `kick:requisicao` com `KickBridge.executar`; `IPC.kickLogin` (`invoke {contaId}` → `abrirLogin`); `EditorPerfil` ganha "Conectar Kick". Se o farm reportar `precisa_atencao` da Kick, o cartão mostra botão "Resolver" que chama `kickLogin` (abre a janela da partition para passar o Cloudflare).
- [ ] **Step 4: Commit** — `feat: farm da Kick igual ao Kick Channel Points Miner, via sessão Chromium`

---

### Task 16: Redeemer, troca na Twitch/Kick, modo aprender e diagnóstico

**Files:**
- Create: `src/farm/redeem/elegivel.ts`, `src/farm/redeem/redeemer.ts`, `src/main/redeem/aprender.ts`
- Modify: `src/farm/index.ts`, `src/farm/twitch/twitch-account.ts`, `src/farm/kick/kick-account.ts`, `src/main/index.ts`, `src/main/ipc-handlers.ts`, `src/renderer/components/EditorPerfil.svelte`, `src/renderer/components/RegrasTroca.svelte` (novo), `src/renderer/components/Diagnostico.svelte` (novo)
- Test: `tests/farm/elegivel.test.ts`, `tests/farm/redeemer.test.ts`, `tests/main/aprender.test.ts`

**Interfaces:**
- Produces:
  - `elegivel.ts`: `type Motivo = 'regra_inativa' | 'sem_vinculo' | 'nao_encontrada' | 'desativada' | 'pausada' | 'sem_estoque' | 'cooldown' | 'limite_stream' | 'limite_usuario' | 'limite_dia' | 'saldo' | 'pede_texto'`; `function avaliar(d: { regra: RegraTroca; recompensa?: Recompensa; saldo: number; trocasHoje: number; podeTrocar: boolean; agora: number }): { ok: true } | { ok: false; motivo: Motivo }` — ordem dos checks exatamente a da lista de `Motivo`; saldo precisa cobrir `custo + (modo === 'manter_reserva' ? reserva ?? 0 : 0)`.
  - `redeemer.ts`:
    ```ts
    interface Trocador { trocar(canal: string, recompensa: Recompensa): Promise<{ ok: true } | { ok: false; erro: string; protocolo: boolean }> }
    class Redeemer {
      constructor(d: { contaId: string; relogio: Relogio; emitir: Emitir; trocador: Trocador; saldo: (canal: string) => number | undefined; recompensas: (canal: string) => Recompensa[]; atualizarRecompensas: (canal: string) => Promise<void>; regras: () => RegraTroca[]; podeTrocar: () => boolean; rnd?: () => number })
      gatilho(): void       // agenda uma passada (debounce 2 s); chamado quando o saldo muda
      iniciar(): void       // + varredura a cada 5 min
      parar(): void
      trocasHoje(regraId: string): number
    }
    ```
    Passada: para cada regra ativa, `atualizarRecompensas(canal)` (1× por passada por canal) → `avaliar` → se ok, troca; fila serial por conta com 3–10 s aleatórios entre trocas; repete a mesma regra enquanto continuar elegível (ex.: saldo para 3 trocas → 3 trocas). Resultado: ok → evento `troca_ok` ("<título> · −<custo>", valor custo) e conta em `trocasHoje` (zera na virada do dia local); motivo de pulo → evento `troca_pulada` só quando o motivo mudar para aquela regra (sem spam); erro → evento `troca_falhou`; erro com `protocolo: true` → emite `precisa_molde` (uma vez) e para de tentar aquela conta até chegar molde; 3 falhas seguidas não-protocolo na mesma regra → desativa a regra (emite evento `troca_falhou` "Regra desativada após 3 falhas" e manda `{t:'evento'}`; o main aplica `ativa=false` na regra ao ver esse texto via mensagem dedicada `regra:desativar` — acrescentar `{ t: 'regra:desativar'; contaId: string; regraId: string }` em `FarmParaMain`).
  - Trocador Twitch (em `twitch-account.ts`): `RedeemCustomReward {input:{channelID, cost, prompt: null, rewardID, title, transactionID: hex(16)}}`; resposta com `data.redeemCommunityPointsCustomReward.error` → `{ok:false, erro: error.code, protocolo:false}`; erro GQL `PersistedQueryNotFound`/`integrity`/`unknown operation`/HTTP 400 → `protocolo:true`. Com `molde` presente, usa o molde: substitui `{{rewardId}}`, `{{cost}}`, `{{transactionId}}`, `{{channelId}}`, `{{title}}` no corpo e manda via `Http` com os headers do molde (+ `Authorization` do token TV se o molde não tiver).
  - Trocador Kick (em `kick-account.ts`): se `molde`, usa o molde pela `Ponte`; senão tenta `POST https://kick.com/api/v2/channels/<slug>/rewards/<id>/redeem` com `{}`; 404/405/400 → `protocolo:true`.
  - `aprender.ts` (main): `function extrairMolde(plataforma: Plataforma, d: { method: string; url: string; headers: Record<string,string>; corpo: string }, alvo: { rewardId: string; cost: number; channelId?: string; title?: string }): MoldeTroca | null` — Twitch: casa `https://gql.twitch.tv/gql` cujo corpo (objeto ou array) tenha `operationName` contendo `Redeem` e `rewardID === alvo.rewardId`; troca valores por marcadores; guarda só headers `Client-Id`, `Client-Integrity`, `Client-Version`, `X-Device-Id`, `Authorization`, `Content-Type`. Kick: casa POST para `kick.com` com URL contendo `alvo.rewardId` e `reward`; troca o id na URL e no corpo por `{{rewardId}}`. `class ModoAprender { iniciar(conta: StreamAccount, alvo, aoMolde: (m: MoldeTroca) => void): () => void }` — usa `WebRequestHub.de(session).antesDeEnviar([...])` lendo `uploadData[0].bytes`; abre a janela da partition (Twitch: `https://www.twitch.tv/<canal>`; Kick: `https://kick.com/<canal>`) e uma faixa no topo explicando "Troque a recompensa '<título>' uma vez nesta janela"; ao capturar, salva `molde:<contaId>` no cofre, fecha a janela e reenvia a `config` ao farm.
  - Diagnóstico (UI + `IPC.diagnostico`): escolhe conta, canal e recompensa → `diagnostico:trocar` → farm faz uma troca real ignorando as regras (mas respeitando `avaliar` exceto `regra_inativa`/`limite_dia`) e devolve `diagnostico:resultado` com o detalhe bruto do erro/sucesso. Botão "Ensinar a troca (modo aprender)" ao lado.
  - `RegrasTroca.svelte`: por conta de streaming, lista regras; "Adicionar" busca `recompensas:listar` do canal e mostra título/custo; campos modo/reserva/máx. por dia/ativa. Recompensas com `pedeTexto` aparecem desabilitadas ("pede texto — não suportado").

- [ ] **Step 1: testes (falham primeiro)**

```ts
// tests/farm/elegivel.test.ts
import { describe, it, expect } from 'vitest'
import { avaliar } from '../../src/farm/redeem/elegivel'

const regra = { id: 'g', canal: 'c', rewardId: 'R', rewardTitulo: 'Pokébola', modo: 'sempre' as const, ativa: true }
const rec = { id: 'R', titulo: 'Pokébola', custo: 1000, ativa: true, pausada: false, emEstoque: true, pedeTexto: false }
const base = { regra, recompensa: rec, saldo: 5000, trocasHoje: 0, podeTrocar: true, agora: 1000 }

describe('avaliar', () => {
  it('ok no caso feliz', () => { expect(avaliar(base)).toEqual({ ok: true }) })
  it.each([
    [{ regra: { ...regra, ativa: false } }, 'regra_inativa'],
    [{ podeTrocar: false }, 'sem_vinculo'],
    [{ recompensa: undefined }, 'nao_encontrada'],
    [{ recompensa: { ...rec, ativa: false } }, 'desativada'],
    [{ recompensa: { ...rec, pausada: true } }, 'pausada'],
    [{ recompensa: { ...rec, emEstoque: false } }, 'sem_estoque'],
    [{ recompensa: { ...rec, cooldownAte: 2000 } }, 'cooldown'],
    [{ recompensa: { ...rec, maxPorStream: 5, resgatadasNoStream: 5 } }, 'limite_stream'],
    [{ recompensa: { ...rec, maxPorUsuarioPorStream: 1, resgatadasPorMimNoStream: 1 } }, 'limite_usuario'],
    [{ regra: { ...regra, maxPorDia: 2 }, trocasHoje: 2 }, 'limite_dia'],
    [{ saldo: 999 }, 'saldo'],
    [{ regra: { ...regra, modo: 'manter_reserva' as const, reserva: 4500 } }, 'saldo'],
    [{ recompensa: { ...rec, pedeTexto: true } }, 'pede_texto']
  ])('%o → %s', (over, motivo) => { expect(avaliar({ ...base, ...over } as any)).toEqual({ ok: false, motivo }) })
  it('cooldown vencido libera', () => { expect(avaliar({ ...base, recompensa: { ...rec, cooldownAte: 500 } })).toEqual({ ok: true }) })
})
```

```ts
// tests/farm/redeemer.test.ts
import { describe, it, expect, vi } from 'vitest'
import { Redeemer } from '../../src/farm/redeem/redeemer'
import { RelogioFalso } from '../../src/shared/relogio'

const regra = { id: 'g', canal: 'c', rewardId: 'R', rewardTitulo: 'Pokébola', modo: 'sempre' as const, ativa: true }
const rec = { id: 'R', titulo: 'Pokébola', custo: 1000, ativa: true, pausada: false, emEstoque: true, pedeTexto: false }

function montar(o: { saldo?: number; trocar?: any } = {}) {
  const r = new RelogioFalso(); const msgs: any[] = []; let saldo = o.saldo ?? 3500
  const trocador = { trocar: vi.fn(o.trocar ?? (async () => { saldo -= 1000; return { ok: true } })) }
  const red = new Redeemer({ contaId: 'c1', relogio: r, emitir: (m) => msgs.push(m), trocador, saldo: () => saldo, recompensas: () => [rec], atualizarRecompensas: async () => {}, regras: () => [regra], podeTrocar: () => true, rnd: () => 0 })
  return { r, msgs, trocador, red }
}

describe('Redeemer', () => {
  it('troca enquanto houver saldo, com intervalo entre trocas', async () => {
    const { r, msgs, trocador, red } = montar()
    red.gatilho(); await r.avancar(2000 + 3000 * 3 + 100)
    expect(trocador.trocar).toHaveBeenCalledTimes(3)
    expect(msgs.filter((m) => m.evento?.tipo === 'troca_ok')).toHaveLength(3)
    expect(red.trocasHoje('g')).toBe(3)
  })
  it('erro de protocolo pede molde uma vez e para', async () => {
    const { r, msgs, trocador, red } = montar({ trocar: async () => ({ ok: false, erro: 'PersistedQueryNotFound', protocolo: true }) })
    red.gatilho(); await r.avancar(20000); red.gatilho(); await r.avancar(20000)
    expect(msgs.filter((m) => m.t === 'precisa_molde')).toHaveLength(1)
    expect(trocador.trocar).toHaveBeenCalledTimes(1)
  })
  it('3 falhas comuns seguidas desativam a regra', async () => {
    const { r, msgs, red } = montar({ trocar: async () => ({ ok: false, erro: 'TRANSACTION_IN_PROGRESS', protocolo: false }) })
    for (let i = 0; i < 3; i++) { red.gatilho(); await r.avancar(20000) }
    expect(msgs).toContainEqual({ t: 'regra:desativar', contaId: 'c1', regraId: 'g' })
  })
  it('pulo só é registrado quando o motivo muda', async () => {
    const { r, msgs, red } = montar({ saldo: 10 })
    red.gatilho(); await r.avancar(3000); red.gatilho(); await r.avancar(3000)
    expect(msgs.filter((m) => m.evento?.tipo === 'troca_pulada')).toHaveLength(1)
  })
})
```

```ts
// tests/main/aprender.test.ts
import { describe, it, expect, vi } from 'vitest'
vi.mock('electron', () => ({}))
import { extrairMolde } from '../../src/main/redeem/aprender'

describe('extrairMolde', () => {
  it('Twitch: troca valores por marcadores e guarda só headers úteis', () => {
    const corpo = JSON.stringify([{ operationName: 'RedeemCustomReward', variables: { input: { channelID: '777', cost: 1000, prompt: null, rewardID: 'R1', title: 'Pokébola', transactionID: 'abc' } }, extensions: { persistedQuery: { version: 1, sha256Hash: 'H' } } }])
    const m = extrairMolde('twitch', { method: 'POST', url: 'https://gql.twitch.tv/gql', headers: { 'Client-Id': 'web', 'Client-Integrity': 'INT', Cookie: 'x', 'User-Agent': 'ua' }, corpo }, { rewardId: 'R1', cost: 1000, channelId: '777', title: 'Pokébola' })!
    expect(m.headers).toEqual({ 'Client-Id': 'web', 'Client-Integrity': 'INT' })
    const v = JSON.parse(m.body)[0].variables.input
    expect(v).toEqual({ channelID: '{{channelId}}', cost: '{{cost}}', prompt: null, rewardID: '{{rewardId}}', title: '{{title}}', transactionID: '{{transactionId}}' })
  })
  it('Kick: id na URL vira marcador', () => {
    const m = extrairMolde('kick', { method: 'POST', url: 'https://kick.com/api/v2/channels/canal/rewards/55/redeem', headers: {}, corpo: '{}' }, { rewardId: '55', cost: 100 })!
    expect(m.url).toBe('https://kick.com/api/v2/channels/canal/rewards/{{rewardId}}/redeem')
  })
  it('ignora requisição que não é troca', () => {
    expect(extrairMolde('twitch', { method: 'POST', url: 'https://gql.twitch.tv/gql', headers: {}, corpo: '{"operationName":"ChannelPointsContext"}' }, { rewardId: 'R1', cost: 1 })).toBeNull()
  })
})
```

Nota: marcador numérico `cost` fica como string `"{{cost}}"` no JSON; ao aplicar o molde, substituir `"{{cost}}"` (com aspas) pelo número.

- [ ] **Step 2: implementar** — Run: `npx vitest run` — Expected: PASS (todos).
- [ ] **Step 3: ligar** — farm cria um `Redeemer` por conta com regras; `ContaTwitch`/`ContaKick` chamam `redeemer.gatilho()` quando o saldo muda; main: `precisa_molde` → evento + notificação "Ensine a troca uma vez"; `regra:desativar` → `ProfileStore.salvarConta`. UI: `RegrasTroca` dentro do `EditorPerfil`, `Diagnostico` em Configurações.
- [ ] **Step 4: Commit** — `feat: troca automática de recompensas com modo aprender e diagnóstico`

---

### Task 17: Extensões MV3

**Files:**
- Create: `src/main/extensions/extension-host.ts`, `src/renderer/components/Extensoes.svelte`
- Modify: `src/main/index.ts`, `src/main/views/game-view-manager.ts`, `src/main/ipc-handlers.ts`, `src/preload/game.ts`, `src/renderer/components/BarraConta.svelte`, `src/renderer/components/EditorPerfil.svelte`, `electron.vite.config.ts`
- Test: `tests/main/extension-host.test.ts`

**Interfaces:**
- Produces:
  - `lerManifesto(pasta: string): { id: string; nome: string; versao: string; mv: number }` — `id` = slug do `name` + 8 hex do hash da pasta; lança erro se faltar `manifest.json` ou `manifest_version !== 3`.
  - `class ExtensionHost { constructor(store: ProfileStore, dirExtensoes: string); async instalar(origem: string): Promise<ExtensaoInfo> /* pasta ou .zip (descompacta com `extract-zip`? NÃO — sem dependência nova: aceitar só pasta na v1 e .zip via PowerShell `Expand-Archive` em Windows) */; remover(id: string): void; async aplicar(perfil: Profile, wc: WebContents, janela: BaseWindow): Promise<void>; acoes(perfilId: string): { extId: string; titulo: string; icone?: string }[]; abrirPopup(perfilId: string, extId: string, ancora: Ret): void }`
  - `aplicar`: para a sessão da partition, cria (uma vez por sessão) `new ElectronChromeExtensions({ license: 'GPL-3.0', session, createTab, selectTab, removeTab, createWindow })` e carrega com `session.extensions.loadExtension(pasta, { allowFileAccess: true })` só as extensões ligadas no perfil (descarrega as desligadas); `extensions.addTab(wc, janela)`; `createTab` abre uma `BrowserWindow` filha com a mesma partition.
  - Shim `chrome.power`: o Electron não tem; injetar no service worker e nas páginas da extensão não é possível pelo preload do jogo. Implementar no main: quando uma extensão com permissão `power` está carregada em algum perfil ligado, chamar `powerSaveBlocker.start('prevent-app-suspension')` (o Hub já precisa ficar acordado para farmar) e registrar `chrome.power` como no-op via `session.registerPreloadScript({ type: 'service-worker', filePath: out/preload/power-shim.cjs })` — arquivo `src/preload/power-shim.ts`: `if (!chrome.power) (chrome as any).power = { requestKeepAwake() {}, releaseKeepAwake() {} }`. Acrescentar a entrada `power-shim` no `electron.vite.config.ts` (preload).
  - `idleHub:report` (ipcMain.on) → `EventLog.registrar({ tipo: 'ext', perfilId, texto, valor })` (perfil descoberto pelo `webContents` remetente; `tipo: 'alerta'` também dispara `precisa_atencao`-like notificação se o tipo `ext` estiver ligado nas notificações).
  - UI: `Extensoes.svelte` em Configurações (instalar de pasta via `dialog.showOpenDialog`, listar, remover); `EditorPerfil` liga/desliga por perfil; `BarraConta` mostra botões das ações (`acoes`) que chamam `abrirPopup`.
- **Critério de aceite** (spec §8): `../pokeidle-hub` 1.0.4 instala e roda sem modificação — content scripts (inclusive `world: "MAIN"` e `run_at: document_start`), service worker, `chrome.storage` e popup.

- [ ] **Step 1: teste do manifesto (falha primeiro)**

```ts
// tests/main/extension-host.test.ts
import { describe, it, expect, vi } from 'vitest'
vi.mock('electron', () => ({}))
vi.mock('electron-chrome-extensions', () => ({}))
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { lerManifesto } from '../../src/main/extensions/extension-host'

describe('lerManifesto', () => {
  it('lê a pokeidle-hub', () => {
    const m = lerManifesto(resolve('../pokeidle-hub'))
    expect(m).toMatchObject({ nome: 'PokeIdle Hub', versao: '1.0.4', mv: 3 })
    expect(m.id).toMatch(/^pokeidle-hub-[0-9a-f]{8}$/)
  })
  it('recusa MV2', () => {
    const d = mkdtempSync(join(tmpdir(), 'ext-')); writeFileSync(join(d, 'manifest.json'), '{"manifest_version":2,"name":"x","version":"1"}')
    expect(() => lerManifesto(d)).toThrow(/MV3/)
  })
})
```

(Se `../pokeidle-hub` não existir na máquina, o primeiro teste usa `it.skipIf(!existsSync(...))`.)

- [ ] **Step 2: implementar** — Run: `npx vitest run tests/main/extension-host.test.ts` — Expected: PASS.
- [ ] **Step 3: aceite manual com a pokeidle-hub** — `npm run dev`, instalar `../pokeidle-hub`, ligar num perfil PokeIdle, abrir no Foco: verificar no DevTools da view que os content scripts rodaram (`document.querySelector` de algum elemento da UI da extensão; ex.: a UI do `auto-capture/src/ui.js`), abrir o popup pela `BarraConta`. Registrar o resultado (passou/falhou + o que faltou) no `README` em "Compatibilidade de extensões".
- [ ] **Step 4: Commit** — `feat: extensões MV3 por perfil com popups e window.idleHub`

---

### Task 18: Bandeja, autostart, notificações ligadas, cofre de login, exportar/importar na UI

**Files:**
- Create: `src/main/tray.ts`, `src/renderer/components/Notificacoes.svelte`, `resources/tray.png`, `resources/icon.png`
- Modify: `src/main/index.ts`, `src/main/ipc-handlers.ts`, `src/shared/ipc.ts`, `src/renderer/components/Configuracoes.svelte`, `src/renderer/components/EditorPerfil.svelte`

**Interfaces:**
- Produces:
  - `tray.ts`: `criarBandeja(d: { janela: BaseWindow; pausarFarm: (p: boolean) => void; sair: () => void }): Tray` — menu: "Mostrar Bogo-Idle-Hub", "Pausar farm"/"Retomar farm" (checkbox), "Sair". Clique simples mostra a janela. Tooltip com contas ligadas e farmando.
  - Fechar a janela com `fecharParaBandeja` → `janela.hide()` (as views continuam vivas); "Sair" de verdade → `app.quit()`.
  - `iniciarComWindows` → `app.setLoginItemSettings({ openAtLogin, args: ['--minimizado'] })`; com `--minimizado` a janela começa escondida.
  - `IPC.cofreLogin` (`invoke {perfilId, email, senha}` → `vault.set('game:<id>', …)`; `{perfilId}` sem senha → apaga), `IPC.exportar` (abre `dialog.showSaveDialog`, grava `exportar(dados)`), `IPC.importar` (`showOpenDialog` → `importar` → salva → recarrega views), `IPC.testarNotificacao`.
  - Notifier ligado ao `EventLog 'evento'` com os canais da config (Windows sempre que `windows`, Discord se webhook, Telegram se token+chat).
  - Ícones: gerar `resources/icon.png` (256×256) e `resources/tray.png` (32×32) com um script Node simples que desenha um "B" sobre fundo roxo `#7c5cff` via `<canvas>` numa janela oculta do Electron (`scripts/icones.mjs`) — ou SVG convertido com `nativeImage.createFromDataURL`; o que for mais simples, desde que o PNG final exista no repositório.
- Teste: sem teste unitário novo (lógica já testada nas Tasks 3 e 7). Verificação: `npm run build && npx electron . --smoke` e verificação manual do menu da bandeja.

- [ ] **Step 1: implementar**
- [ ] **Step 2: verificar** — `npm test && npm run typecheck && npm run build && npx electron . --smoke` — Expected: tudo verde + `SMOKE OK`.
- [ ] **Step 3: Commit** — `feat: bandeja, iniciar com o Windows, notificações e exportar/importar`

---

### Task 19: Empacotamento, benchmark, README e publicação

**Files:**
- Create: `electron-builder.yml`, `scripts/bench.mjs`, `README.md`, `README.en.md`, `docs/teste-manual.md`, `.github/workflows/build.yml`
- Modify: `package.json`, `src/main/index.ts`

**Interfaces:**
- `electron-builder.yml`:
  ```yaml
  appId: io.github.joaovitorbogo.bogoidlehub
  productName: Bogo-Idle-Hub
  directories: { output: release, buildResources: resources }
  files: ["out/**", "package.json"]
  extraResources: [{ from: games, to: games }]
  asarUnpack: ["node_modules/electron-chrome-extensions/**"]
  win:
    target: [{ target: nsis, arch: [x64] }]
    icon: resources/icon.png
  nsis: { oneClick: false, allowToChangeInstallationDirectory: true, artifactName: "Bogo-Idle-Hub-Setup-${version}.exe" }
  publish: { provider: github, owner: joaovitorbogo, repo: Bogo-Idle-Hub }
  ```
- Auto-update: no `index.ts`, em produção, `autoUpdater.checkForUpdatesAndNotify()` 30 s após o boot e a cada 6 h (`electron-updater`).
- `--bench=<segundos>`: liga todos os perfis, coleta `app.getAppMetrics()` a cada 10 s, alterna os modos (1/3 do tempo em cada: painel, foco, grade), grava `bench-<data>.json` com média/pico de RAM (MB) e CPU (%) por modo e sai. `scripts/bench.mjs` roda `electron . --bench=1800` e imprime a tabela markdown.
- `README.md` (pt-BR, é o produto — perfil do Bogo): o que é, prints, recursos, instalação (SmartScreen: "Mais informações → Executar assim mesmo"), primeiros passos (criar perfil, logar no jogo, conectar Twitch pelo código, conectar Kick, marcar vínculo, criar regra de troca), modo aprender, extensões (incluindo resultado da Task 17), desempenho (tabela do bench), privacidade (tudo local; cofre via DPAPI), **aviso de termos de uso** (Twitch, Kick e jogos — uso por conta e risco), créditos (TCPMv2 GPL-3.0, Kick Channel Points Miner, electron-chrome-extensions), licença GPL-3.0. `README.en.md` é a tradução.
- `docs/teste-manual.md`: checklist do spec §10 (login Twitch por código; farm 1 h comparando saldo; troca real numa recompensa barata; diagnóstico; modo aprender; Kick login + farm + Cloudflare; pokeidle-hub; queda de rede simulada desligando o Wi-Fi; bandeja; autostart).
- `.github/workflows/build.yml`: em `push` de tag `v*`, `windows-latest`, `npm ci && npm test && npm run dist -- --publish always` com `GH_TOKEN`.

- [ ] **Step 1: implementar e gerar o instalador** — Run: `npm test && npm run typecheck && npm run dist` — Expected: `release/Bogo-Idle-Hub-Setup-0.1.0.exe` existe.
- [ ] **Step 2: instalar e abrir o app empacotado** em pasta temporária (`--smoke` no executável instalado) — Expected: `SMOKE OK`.
- [ ] **Step 3: bench curto** — `node scripts/bench.mjs 180` com 2 perfis de teste — anotar no README que os números finais vêm do teste com as contas reais.
- [ ] **Step 4: Commit** — `chore: empacotamento, auto-update, benchmark e README`
- [ ] **Step 5: Publicação no GitHub — PEDIR CONFIRMAÇÃO AO USUÁRIO ANTES**: `gh repo create joaovitorbogo/Bogo-Idle-Hub --public --source . --push` e, se confirmado, tag `v0.1.0`.

---

## Self-review (feito)

- **Cobertura do spec:** §1 metas → Tasks 8/19 (bench); §4 arquitetura → 8/10; §5 perfis/login/vínculo/export → 3/9/11/15/18; §6.1 → 11–14; §6.2 → 15; §6.3 + modo aprender → 16; §6.4 erros → 14/15/16; §7 watchdog/perf → 5/6/8; §8 extensões → 17; §9 painel/notificações/idiomas → 7/9/18; §10 testes → todas + 19; §11 open source → 1/19.
- **Tipos consistentes:** `ContaFarm`, `MainParaFarm`, `FarmParaMain` (Task 10) usados em 11–16; `regra:desativar` acrescentado ao `FarmParaMain` na Task 16 (o implementador da Task 16 edita `farm-protocol.ts`). `Recompensa` (Task 2) usada em 14–16. `TwitchPubSub.aoMensagem` precisa ser propriedade pública atribuível (nota na Task 14).
- **Riscos assumidos:** hash do `RedeemCustomReward` e endpoint de troca da Kick não vêm das referências → validados pelo diagnóstico e cobertos pelo modo aprender (Task 16). WebSocket da Kick pelo Node pode ser recusado → spec prevê transporte trocável; se acontecer no teste manual, abrir tarefa extra para o `webContents` oculto.


---

## Adendo (2026-12-08): recursos da `pokeidle-hub` nativos no Hub

Pedido do usuário: tudo o que existe na extensão `../pokeidle-hub` (v1.0.4) passa a ser **nativo** do Bogo-Idle-Hub, com liga/desliga **por conta**, sem instalar a extensão. Ordem de execução: **Tasks 20, 21 e 22 antes da Task 19** (o instalador já sai com os módulos). Inventário completo da extensão (fonte de verdade para detalhes, com arquivo:linha): `.superpowers/sdd/pokeidle-hub-inventario.md` — cada implementador deve lê-lo.

**Decisões de arquitetura (valem para as 3 tasks):**
- O código da extensão é do próprio usuário. Ele é copiado ("vendorizado") para `modulos/pokeidle-hub/` no repositório, **sem reescrever os motores**; só patches mínimos listados em `modulos/pokeidle-hub/PATCHES.md`. Empacotado como `extraResources` (como `games/`).
- Um **shim `chrome`** (subconjunto: `storage.local.get/set/remove` com callback **e** Promise, `storage.onChanged`, `runtime.sendMessage`, `runtime.onMessage`, `runtime.getURL`, `runtime.id`, `runtime.lastError`) é exposto pelo preload do jogo no mundo da página e apoiado por IPC num **store por perfil** no main (`modulos/<perfilId>.json` em `%APPDATA%`, sem segredos). Todos os scripts (inclusive os que eram "isolados") rodam no mundo da página com esse shim — o inventário mostra que só usam DOM, `postMessage` e storage.
- Injeção: no início do preload do jogo, `ipcRenderer.sendSync('modulos:scripts')` devolve a lista ordenada `{ codigo, quando: 'start' | 'idle' }` para o perfil; os `start` são executados com `contextBridge.executeInMainWorld` **antes** de qualquer script do jogo (o hook do WebSocket precisa vir antes do `new WebSocket` do jogo); os `idle` no `DOMContentLoaded`; CSS via `webContents.insertCSS` pelo main no `dom-ready`.
- Só para perfis cujo `gameId === 'pokeidle'`. Se o perfil também tiver a extensão "PokeIdle Hub" ligada (Task 17), os módulos nativos **não** são injetados e o editor avisa (evita duplicar hooks e compras).
- Toggles: campo novo `Profile.modulos?: Partial<Record<ModuloPokeIdle, boolean>>`. Módulos com flag "ao vivo" na própria extensão (`enabled`, `hub_potencial`, `hub_passe_auto`, `hub_voto_auto`, `rotom_sniper_enabled`) têm o toggle do Hub gravando essa chave no store do perfil (efeito imediato via `storage.onChanged`). Módulos sem flag (`ondeCacar`, `rate`, `antiThrottle`) controlam a injeção — mudar o toggle recarrega a view da conta.

---

### Task 20: Módulos PokeIdle — base, shim `chrome`, injeção e módulos de página

**Files:**
- Create: `modulos/pokeidle-hub/**` (cópia de `../pokeidle-hub`: `auto-capture/`, `potencial/`, `rate/`, `voto/`, `content_script.js`, `injected.js`, `items_db.js`, `cockpit.html`, `cockpit.js`, `icons/`, `manifest.json` só como referência; **não** copiar `loja/`), `modulos/pokeidle-hub/PATCHES.md`, `modulos/pokeidle-hub/ORIGEM.md`
- Create: `src/shared/modulos.ts`, `src/main/modulos/store-modulos.ts`, `src/main/modulos/manifesto.ts`, `src/main/modulos/modulos-host.ts`, `src/preload/chrome-shim.ts`
- Modify: `src/shared/types.ts` (campo `modulos` no `Profile`), `src/preload/game.ts`, `src/main/index.ts`, `src/main/ipc-handlers.ts`, `src/shared/ipc.ts`, `src/renderer/components/EditorPerfil.svelte` (seção "Módulos PokeIdle")
- Test: `tests/main/store-modulos.test.ts`, `tests/main/manifesto-modulos.test.ts`, `tests/preload/chrome-shim.test.ts`

**Interfaces:**
- `src/shared/modulos.ts`:
  ```ts
  export type ModuloPokeIdle = 'autoCaptura' | 'ondeCacar' | 'rotomSniper' | 'potencial' | 'rate' | 'passe' | 'voto' | 'antiThrottle'
  export const MODULOS_POKEIDLE: { id: ModuloPokeIdle; titulo: string; descricao: string; padrao: boolean; chaveAoVivo?: string }[] = [
    { id: 'autoCaptura', titulo: 'Auto capturar', descricao: 'Clica nos pokémon da lista "Proximidade para Capturar" (e captura pelo WebSocket com a aba oculta).', padrao: false, chaveAoVivo: 'enabled' },
    { id: 'ondeCacar', titulo: 'Onde caçar? + Auto Hunt', descricao: 'Ranking de hunts por XP/h ou ouro/h, troca automática de hunt, Modo Pokédex e reposição de itens (configuração dentro do jogo).', padrao: true },
    { id: 'rotomSniper', titulo: 'Rotom Sniper', descricao: 'Compra automática no Mercado da Comunidade por regras; Cockpit com regras, radar, mercado e anúncios.', padrao: false, chaveAoVivo: 'rotom_sniper_enabled' },
    { id: 'potencial', titulo: 'Potencial da evolução final', descricao: 'Selo com a nota da evolução final nos cards da coleção/depot e mover em massa.', padrao: true, chaveAoVivo: 'hub_potencial' },
    { id: 'rate', titulo: '/rate e /rate Mercado', descricao: 'Análise de status, golpes e tipos na ficha; comparativo e preço estimado varrendo o mercado.', padrao: true },
    { id: 'passe', titulo: 'Resgate do Passe de Batalha', descricao: 'Resgata o prêmio do passe quando aparece.', padrao: false, chaveAoVivo: 'hub_passe_auto' },
    { id: 'voto', titulo: 'Voto automático no IdleHub', descricao: 'Vota no idlehub.io quando o voto estiver disponível (exige login no idlehub.io nesta conta).', padrao: false, chaveAoVivo: 'hub_voto_auto' },
    { id: 'antiThrottle', titulo: 'Manter ativo em segundo plano', descricao: 'Reforços da extensão (Web Lock, áudio mudo, visibilidade forçada) além do que o Hub já faz.', padrao: true }
  ]
  ```
- `store-modulos.ts`: `class StoreModulos extends EventEmitter { constructor(dir: string); get(perfilId: string, chaves: null | string | string[] | Record<string, unknown>): Record<string, unknown>; set(perfilId: string, itens: Record<string, unknown>): void; remove(perfilId: string, chaves: string | string[]): void; apagarPerfil(perfilId: string): void }` — semântica de `chrome.storage.local.get` (null = tudo; string/array = só essas; objeto = essas com os valores do objeto como padrão); emite `'mudou'` com `(perfilId, changes: Record<string, { oldValue?: unknown; newValue?: unknown }>)` só para chaves cujo valor mudou; grava `dir/<perfilId>.json` com escrita atômica, síncrona (o read-modify-write do content_script não pode perder atualização).
- `manifesto.ts`: `function scriptsDoPerfil(raiz: string, flags: Partial<Record<ModuloPokeIdle, boolean>>): { arquivo: string; quando: 'start' | 'idle' }[]` e `function cssDoPerfil(raiz, flags): string[]` — ordem e momento exatamente como o `manifest.json` da extensão (tabela "Mapa de execução" do inventário), filtrando por módulo:
  - base (`hook.js`, `game.js`, `ritmo.js`, `engine.js`, `geo.js`) entra se `autoCaptura` ou `ondeCacar` estiver ligado; `segundo-plano.js` só com `antiThrottle`; `captura-oculta.js` (start) + `auto-capture/content.js` (idle) só com `autoCaptura`; `ui.js` + `auto.js` (start) + `src/ui.css` só com `ondeCacar`; `content_script.js` + `items_db.js` + `injected.js` (start, nessa ordem: ponte, catálogo, motor) só com `rotomSniper`; `potencial/content.js` + `content.css` (idle) com `potencial`; `rate/rate.js` + `rate/mercado.js` + `rate.css` (idle) com `rate`; `voto/jogo.js` (idle) com `voto`; `voto/passe.js` (idle) com `passe`.
  - Desligar um toggle com `chaveAoVivo` grava a chave como `false` **e** retira a injeção no próximo carregamento.
- `chrome-shim.ts` (preload; função pura que monta o objeto a partir de um transporte injetável, para testar sem Electron): `criarChromeShim(t: { invoke(canal: string, arg: unknown): Promise<any>; on(canal: string, cb: (v: any) => void): void }, opts: { extensaoId: string }): object` com `storage.local.{get,set,remove}` (callback opcional e devolvem Promise), `storage.onChanged.{addListener,removeListener}` (callback `(changes, 'local')`), `runtime.{id, lastError: undefined, getURL(p) => 'bogo-modulos://' + p, sendMessage(msg, cb?), onMessage.{addListener,removeListener}}` (listeners recebem `(msg, sender, sendResponse)`; `sendResponse` assíncrono quando o listener retorna `true`).
- Preload `game.ts`: se o main devolver scripts (`sendSync('modulos:scripts')` → `{ scripts: { codigo: string; quando: 'start' | 'idle' }[] } | null`), expõe o shim no mundo da página como `__bogoChrome` **antes** dos scripts, e executa cada script embrulhado em `(function(chrome){ <codigo> })(window.__bogoChrome)` — os `start` via `contextBridge.executeInMainWorld` imediatamente no preload, os `idle` no `DOMContentLoaded`. (Não sobrescrever o `window.chrome` do Chromium.)
- Patches mínimos (registrar em `PATCHES.md`): `content_script.js` não injeta mais `items_db.js`/`injected.js` por `<script src>` (o Hub injeta); remover o ramo morto `chrome.runtime.getURL('src/rate.js')` de `rate.js`/`mercado.js`. Se algum script usar `chrome` fora do escopo do IIFE (ex.: `window.chrome`), anotar e adaptar.
- Main `modulos-host.ts`: responde `modulos:scripts` (lê os arquivos uma vez e guarda em memória; só para views de perfis `pokeidle` sem a extensão PokeIdle Hub ligada), `modulos:storage:*` (get/set/remove → `StoreModulos`, descobrindo o perfil pelo `webContents` remetente), repassa `StoreModulos 'mudou'` para a view do perfil (`modulos:storage:mudou`), `insertCSS` no `dom-ready`, `powerSaveBlocker.start('prevent-app-suspension')` enquanto houver ≥ 1 view PokeIdle com módulos (para quando não houver), `runtime.sendMessage` da página → handler por `action` (as ações `OPEN_COCKPIT` e `VOTO_*` ficam para as Tasks 21 e 22: por ora respondem `{ ok: false, erro: 'não implementado' }`). API `enviarParaView(perfilId, msg): Promise<unknown>` (entrega no `runtime.onMessage` da view; usada pela Task 21).
- UI: no `EditorPerfil`, para perfis PokeIdle, seção "Módulos PokeIdle" com um switch por item de `MODULOS_POKEIDLE` (título + descrição), campo "Intervalo do auto capturar (ms, mín. 150)" na chave `intervalMs`; aviso se a extensão PokeIdle Hub estiver ligada no perfil. Perfil removido → `apagarPerfil`.

- [ ] **Step 1: copiar a extensão para `modulos/pokeidle-hub/`** (sem `loja/`), escrever `ORIGEM.md` (versão 1.0.4, data, origem) e aplicar os patches com `PATCHES.md`.
- [ ] **Step 2: testes (falham primeiro)** — `tests/main/store-modulos.test.ts` (get com objeto usa padrões; get null/string/array; perfis isolados e persistência; `'mudou'` só com valores diferentes com `oldValue`/`newValue`, inclusive no `remove`; `apagarPerfil`), `tests/main/manifesto-modulos.test.ts` (nada ligado = []; `ondeCacar` = base + ui + auto na ordem do manifest, todos `start`; `autoCaptura` acrescenta `captura-oculta` start e `content.js` idle sem `auto.js`; `rotomSniper` = `content_script.js`, `items_db.js`, `injected.js` em start; `rate`/`potencial`/`passe`/`voto` em idle; todos os arquivos existem), `tests/preload/chrome-shim.test.ts` (get com callback e Promise e padrões; `onChanged` entrega `(changes, 'local')`; `runtime.onMessage` com `sendResponse` assíncrono; `runtime.id` e `getURL`). **A ordem do manifest vence** sobre esta descrição se divergir — anotar no relatório.
- [ ] **Step 3: implementar** `modulos.ts`, `store-modulos.ts`, `manifesto.ts`, `chrome-shim.ts`; testes PASS.
- [ ] **Step 4: implementar** `modulos-host.ts`, preload, IPC e a seção do editor; ligar no `index.ts`.
- [ ] **Step 5: verificar com fumaça** — flag `--smoke-modulos`: perfil `pokeidle` temporário (userData temporário) apontando para uma página `data:` cujo `<script>` inline no `<head>` registra se `globalThis.__pokeidleHunt` já existe e se o `WebSocket` já é o wrapper do hook; o main lê o resultado e imprime `MODULOS OK` ou o que falhou. Run: `npm test && npm run typecheck && npm run build && npx electron . --smoke && npx electron . --smoke-modulos` — Expected: `SMOKE OK` e `MODULOS OK`.
- [ ] **Step 6: Commit** — `feat: módulos da pokeidle-hub nativos no Hub com liga/desliga por conta`

---

### Task 21: Rotom Sniper — Cockpit dentro do Hub, por conta

**Files:**
- Create: `src/main/modulos/cockpit.ts`, `src/preload/cockpit.ts`
- Modify: `src/main/modulos/modulos-host.ts`, `src/main/index.ts`, `electron.vite.config.ts` (preload `cockpit`), `src/renderer/components/CartaoPerfil.svelte` e `BarraConta.svelte` (botão "Cockpit" em perfis com `rotomSniper` ligado)
- Test: `tests/main/cockpit-rota.test.ts`

**Interfaces:**
- `class Cockpit { constructor(host: ModulosHost, ...); abrir(perfilId: string, aba?: 'sniper' | 'market'): BrowserWindow }` — uma janela por perfil (reusa e foca se aberta), 1160×760, título `Cockpit · <apelido>`, carrega `modulos/pokeidle-hub/cockpit.html?tab=<aba>` por `file://`, `sandbox: true`, `contextIsolation: true`, preload `cockpit.cjs` que expõe o shim `chrome` (Task 20) ligado ao perfil da janela, mais `chrome.tabs.query`/`chrome.tabs.sendMessage` e `chrome.windows` mínimos.
- Roteamento (corrige o risco de compra duplicada do inventário): `chrome.tabs.query({})` no cockpit devolve **só** a view da conta do cockpit (`[{ id: <webContentsId>, url: 'https://pokeidle.io/app' }]`); `chrome.tabs.sendMessage(tabId, msg)` vai para o `runtime.onMessage` daquela view apenas. Função pura testável: `rotearComando(perfilDoCockpit: string, tabIdPedido: number, views: { perfilId: string; tabId: number }[]): number | null`.
- `runtime.sendMessage({ action: 'OPEN_COCKPIT' })` vindo da página do jogo abre o cockpit daquele perfil.
- Exportar/importar do cockpit (Blob + `<a download>`): tratar `will-download` na sessão da janela salvando em Downloads.

- [ ] **Step 1: teste `rotearComando` (falha primeiro)**: `rotearComando('a', 10, [{perfilId:'a',tabId:10},{perfilId:'b',tabId:11}])` → 10; `('a', 11, …)` → null; `('c', 10, …)` → null.
- [ ] **Step 2: implementar e verificar** — `npm test && npm run typecheck && npm run build && npx electron . --smoke` e `--smoke-cockpit` (abre o cockpit de um perfil temporário, espera `did-finish-load`, confere um elemento fixo de `cockpit.html` e que `chrome.storage.local.get` respondeu; imprime `COCKPIT OK`).
- [ ] **Step 3: Commit** — `feat: Cockpit do Rotom Sniper por conta dentro do Hub`

---

### Task 22: Voto automático no IdleHub e status dos módulos

**Files:**
- Create: `src/main/modulos/voto.ts`, `src/main/modulos/voto-maquina.ts`, `src/preload/idlehub.ts`
- Modify: `src/main/modulos/modulos-host.ts`, `electron.vite.config.ts` (preload `idlehub`), `src/renderer/components/EditorPerfil.svelte` (status do voto e do passe; botão "Entrar no idlehub.io nesta conta"), `src/shared/ipc.ts`
- Test: `tests/main/voto-maquina.test.ts`

**Interfaces:**
- `voto-maquina.ts` (puro) — reproduz `background.js:68-109`: `class MaquinaVoto { constructor(agora: () => number, inicial?: Record<string, { proxima: number; ultimo?: {...} }>); disponivel(perfilId: string, nick: string, ligado: boolean): { abrir: string } | null; fim(perfilId: string, ok: boolean, texto: string): { fechar: boolean; mostrar: boolean }; estado(perfilId: string): { proxima: number; aberto: boolean; ultimo?: { quando: number; ok: boolean; texto: string } } }` — `abrir` = `https://idlehub.io/jogo/pokeidle-io?votar=1&jogador=<encodeURIComponent(nick)>#votar`; só abre se `ligado`, `agora >= proxima` e sem janela aberta do perfil; ao abrir `proxima = agora + 30 min`; no fim `proxima = agora + (ok ? 60 : 30) min`, `fechar = ok`, `mostrar = !ok`. Persistido no store do perfil em `voto_proxima`, `voto_ultimo` (mesmas chaves da extensão).
- `voto.ts`: `VOTO_DISPONIVEL` (da página do jogo) → máquina; abre `BrowserWindow` **oculta** (`show: false`) com a **partition do perfil** e preload `idlehub.cjs` que expõe o shim `chrome` e roda `modulos/pokeidle-hub/voto/idlehub.js` sem alteração (`VOTO_AUTO_PERGUNTA` → `{ auto: true }`; `VOTO_AUTO_ATENCAO` → `show()`+`focus()` e evento `precisa_atencao`; `VOTO_AUTO_FIM` → `MaquinaVoto.fim`). Sem fim em 3 min → `show()` + evento.
- UI: "Voto: último … / próximo …" e "Passe: último … / próximo …" (de `voto_ultimo`, `voto_proxima`, `passe_ultimo`, `passe_proxima`); botão "Entrar no idlehub.io nesta conta" abre `https://idlehub.io/` numa janela visível na partition do perfil.
- EventLog: `info` "Voto enviado no IdleHub" / `precisa_atencao` "Voto no IdleHub precisa de você".

- [ ] **Step 1: testes da máquina (falham primeiro)**: só abre se ligado, no horário e sem janela aberta (com URL codificada de "Ash Ketchum"); sucesso fecha e espera 1 h (59 min → null, 60 min+1 → abre); falha mostra, espera 30 min e grava `ultimo`; perfis independentes.
- [ ] **Step 2: implementar e verificar** — `npm test && npm run typecheck && npm run build && npx electron . --smoke`.
- [ ] **Step 3: Commit** — `feat: voto automático no IdleHub e status dos módulos por conta`
