# Treinador de XP do PokeIdle — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Um módulo novo do Hub que usa os postos das casas e o item Exp. Share do PokeIdle para subir os pokémons da
conta até um nível alvo, na ordem escolhida no editor da conta.

**Architecture:** Um script do Hub (`modulos/pokeidle-hub/treinador/treinador.js`) roda no mundo da página, lê o estado
da conta pelo `__pokeidleHunt` (hook.js) e manda os mesmos comandos que os botões do jogo. A lógica (fila, passos,
freios) fica em funções do script expostas em `__pokeidleHunt.treinador._interno` e testadas num `vm` do Node. O Hub
liga o script por uma flag de módulo nova (`treinador`) e guarda a config por conta no storage dos módulos
(`hub_treinador`), editada num componente Svelte.

**Tech Stack:** JavaScript de página (sem build, IIFE), TypeScript, Svelte 5 (runes), vitest com `node:vm`, Electron
(smoke `--smoke-modulos`).

Spec: `docs/superpowers/specs/2026-12-09-treinador-xp-design.md`.

## Global Constraints

- Responder, comentar e escrever textos da interface em **pt-BR** com acentuação correta; textos da interface por
  `$t('chave')` com as **duas** línguas em `src/renderer/lib/i18n.ts` (`ptBR` e `en`).
- Svelte 5 com runes; `npm run typecheck` precisa sair com **0 erros e 0 avisos**.
- Lógica nova com teste vitest **antes** da implementação (TDD).
- O script é **código do Hub**, não vem da PokeIdle Hub v1.0.4: entra em "Arquivos do Hub" no `PATCHES.md`; nenhum
  arquivo copiado da extensão muda; `ORIGEM.md` não muda.
- Conta oculta não tem quadros: usar `setTimeout`, nunca `requestAnimationFrame`.
- Comandos do jogo (cliente 1.537.4): `{ t: 'xpshare.escolher', casaId, slot, pokemonId }` (`null` esvazia),
  `{ t: 'xpshareheld.equipar', pokemonId }`, `{ t: 'xpshareheld.remover', pokemonId }`. Exp. Share = item 70050.
- Freios: 3 s entre comandos, no máximo 60 por hora, 61 s entre mexidas no Exp. Share, confirmação em até 15 s,
  repetição com espera de 5 s dobrando até 5 min.
- Nada visível na tela em testes/smokes; nada de segredo no storage dos módulos.
- Commits pequenos, em pt-BR (`feat:`, `test:`, `docs:`), terminando com
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. **Sem push** (só quando o João pedir).
- Os arquivos usam LF.
- Comandos: `npx vitest run <arquivo>`, `npm test`, `npm run typecheck`, `npm run build`,
  `npx electron . --smoke-modulos` (depois do build).

## Arquivos

| Arquivo | O quê |
|---|---|
| `src/shared/treinador.ts` (novo) | Tipos, chaves, `normalizarTreinador`, `estadoTreinadorDe` |
| `tests/shared/treinador.test.ts` (novo) | Testes do acima |
| `src/shared/modulos.ts` | Flag `treinador` em `ModuloPokeIdle` e `MODULOS_POKEIDLE` |
| `tests/shared/modulos.test.ts` | `flagsEfetivas(undefined)` com `treinador: false` |
| `src/main/modulos/manifesto.ts` | Injeta `treinador/treinador.js`; `nucleo` inclui `treinador` |
| `tests/main/manifesto-modulos.test.ts` | Teste do script com a flag |
| `modulos/pokeidle-hub/treinador/treinador.js` (novo) | O script |
| `tests/main/treinador-script.test.ts` (novo) | Testes do script num `vm` |
| `src/renderer/components/TreinadorXp.svelte` (novo) | Editor da config e o estado publicado |
| `src/renderer/components/EditorPerfil.svelte` | Mostra o `TreinadorXp` com o módulo ligado |
| `src/renderer/lib/i18n.ts` | Chaves `treinador.*` (pt e en) |
| `src/main/smoke-modulos.ts` | O smoke liga o módulo e confere a injeção |
| `modulos/pokeidle-hub/PATCHES.md`, `docs/teste-manual.md` | Documentação |

## Decisão de implementação sobre o preenchimento (complementa a spec, seção "A fila")

A spec define **quem** fica com as vagas (passos a–d). O plano define **onde** cada um fica, com pouca troca:

1. Os escolhidos (a–d, até lotar as vagas) são postos numa ordem de prioridade: primeiro os abaixo de X na ordem da
   fila, depois os em X ou acima na ordem da fila.
2. Postos: quem já está num posto e foi escolhido fica nele; os postos livres recebem, na prioridade, os escolhidos
   ainda sem lugar — **inclusive quem hoje segura Exp. Share** (sobe para o posto, que dá mais XP).
3. Exp. Share: quem já segura e foi escolhido (e não subiu para um posto) continua; os itens livres vão para os
   escolhidos restantes, na prioridade.

Assim ninguém troca de vaga a cada nível (nem com a ordem "nível crescente"); a promoção do Exp. Share para um posto só
acontece quando um posto fica livre. O laço do `setTimeout` é de 10 s (a spec diz 30 s; 10 s faz o Exp. Share seguir
logo depois da espera de 61 s mesmo sem `estado` novo). A Task 7 atualiza a spec com esses dois pontos.

---

### Task 1: Config e estado compartilhados (`src/shared/treinador.ts`)

**Files:**
- Create: `src/shared/treinador.ts`
- Test: `tests/shared/treinador.test.ts`

**Interfaces:**
- Consumes: nada.
- Produces:
  - `CHAVE_TREINADOR = 'hub_treinador'`, `CHAVE_TREINADOR_ESTADO = 'hub_treinador_estado'`
  - `ORDENS_TREINADOR: readonly OrdemTreinador[]`, `type OrdemTreinador = 'nivel' | 'nota' | 'qualidade' | 'potencia' | 'iv' | 'recentes'`
  - `interface TreinadorCfg { nivelAlvo: number; ordem: OrdemTreinador; direcao: 'asc' | 'desc'; notaMin: number; shiny: 'todos' | 'so' | 'sem'; local: 'ambos' | 'equipe' | 'colecao' }`
  - `TREINADOR_PADRAO: TreinadorCfg`
  - `normalizarTreinador(v: unknown): TreinadorCfg`
  - `interface EstadoTreinador { em: number; postos: number; postosTotal: number; xpShare: number; xpShareTotal: number; fila: number; msg: string; proximo: string; proximoEm: number }`
  - `estadoTreinadorDe(v: unknown): EstadoTreinador | null`

- [ ] **Step 1: Escrever o teste que falha**

`tests/shared/treinador.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { TREINADOR_PADRAO, estadoTreinadorDe, normalizarTreinador } from '../../src/shared/treinador'

describe('normalizarTreinador', () => {
  it('sem nada = o padrão', () => {
    expect(normalizarTreinador(undefined)).toEqual(TREINADOR_PADRAO)
    expect(TREINADOR_PADRAO).toEqual({ nivelAlvo: 100, ordem: 'nivel', direcao: 'asc', notaMin: 0, shiny: 'todos', local: 'ambos' })
  })

  it('nível alvo: inteiro de 1 a 200; inválido volta a 100', () => {
    expect(normalizarTreinador({ nivelAlvo: 57.6 }).nivelAlvo).toBe(58)
    expect(normalizarTreinador({ nivelAlvo: 999 }).nivelAlvo).toBe(200)
    expect(normalizarTreinador({ nivelAlvo: 0 }).nivelAlvo).toBe(100)
    expect(normalizarTreinador({ nivelAlvo: 'abc' }).nivelAlvo).toBe(100)
    expect(normalizarTreinador({ nivelAlvo: '80' }).nivelAlvo).toBe(80)
  })

  it('ordem, direção, shiny e local só aceitam os valores da lista', () => {
    const c = normalizarTreinador({ ordem: 'nota', direcao: 'desc', shiny: 'so', local: 'colecao' })
    expect(c).toMatchObject({ ordem: 'nota', direcao: 'desc', shiny: 'so', local: 'colecao' })
    const d = normalizarTreinador({ ordem: 'x', direcao: 'y', shiny: 'z', local: 'depot' })
    expect(d).toMatchObject({ ordem: 'nivel', direcao: 'asc', shiny: 'todos', local: 'ambos' })
    for (const o of ['nivel', 'nota', 'qualidade', 'potencia', 'iv', 'recentes']) expect(normalizarTreinador({ ordem: o }).ordem).toBe(o)
  })

  it('nota mínima: 0 a 10 com uma casa; negativa ou inválida = 0', () => {
    expect(normalizarTreinador({ notaMin: 7.25 }).notaMin).toBe(7.3)
    expect(normalizarTreinador({ notaMin: 15 }).notaMin).toBe(10)
    expect(normalizarTreinador({ notaMin: -2 }).notaMin).toBe(0)
    expect(normalizarTreinador({ notaMin: 'x' }).notaMin).toBe(0)
  })
})

describe('estadoTreinadorDe', () => {
  it('lê o estado publicado pela página', () => {
    const e = { em: 1000, postos: 3, postosTotal: 4, xpShare: 1, xpShareTotal: 2, fila: 12, msg: 'Pikachu entrou', proximo: 'Exp. Share em Eevee', proximoEm: 5000 }
    expect(estadoTreinadorDe(e)).toEqual(e)
  })

  it('sem objeto ou sem `em` = null', () => {
    expect(estadoTreinadorDe(null)).toBeNull()
    expect(estadoTreinadorDe('x')).toBeNull()
    expect(estadoTreinadorDe({ postos: 1 })).toBeNull()
  })

  it('números inválidos viram 0 e textos são cortados em 200 caracteres', () => {
    const e = estadoTreinadorDe({ em: 1, postos: -3, fila: 'x', msg: 'a'.repeat(300), proximo: 42 })!
    expect(e.postos).toBe(0)
    expect(e.fila).toBe(0)
    expect(e.msg).toHaveLength(200)
    expect(e.proximo).toBe('')
    expect(e.proximoEm).toBe(0)
  })
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/shared/treinador.test.ts`
Expected: FAIL (`Failed to resolve import "../../src/shared/treinador"`).

- [ ] **Step 3: Implementar**

`src/shared/treinador.ts`:

```ts
// Treinador de XP do PokeIdle (modulos/pokeidle-hub/treinador/treinador.js): config por conta no storage dos módulos e
// o estado que a página publica para o editor. O script repete a validação de normalizarTreinador (não importa TS).

export const CHAVE_TREINADOR = 'hub_treinador'
/** `EstadoTreinador` publicado pela página, com freio de 5 s. */
export const CHAVE_TREINADOR_ESTADO = 'hub_treinador_estado'

export type OrdemTreinador = 'nivel' | 'nota' | 'qualidade' | 'potencia' | 'iv' | 'recentes'
export const ORDENS_TREINADOR: readonly OrdemTreinador[] = ['nivel', 'nota', 'qualidade', 'potencia', 'iv', 'recentes']

export interface TreinadorCfg {
  /** Nível até onde cada pokémon da fila sobe (1..200; o teto real do jogo vale). */
  nivelAlvo: number
  /** Critério da fila; empate pelo id do pokémon. `recentes` = id (ordem de captura). */
  ordem: OrdemTreinador
  direcao: 'asc' | 'desc'
  /** 0 = sem filtro; com filtro, nota desconhecida não passa. */
  notaMin: number
  shiny: 'todos' | 'so' | 'sem'
  /** Nunca o Depot: o jogo só aceita Equipe ou Coleção ★ nos postos. */
  local: 'ambos' | 'equipe' | 'colecao'
}

export const TREINADOR_PADRAO: TreinadorCfg = { nivelAlvo: 100, ordem: 'nivel', direcao: 'asc', notaMin: 0, shiny: 'todos', local: 'ambos' }

export function normalizarTreinador(v: unknown): TreinadorCfg {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const n = Math.round(Number(o.nivelAlvo))
  const nota = Number(o.notaMin)
  return {
    nivelAlvo: Number.isFinite(n) && n >= 1 ? Math.min(200, n) : TREINADOR_PADRAO.nivelAlvo,
    ordem: ORDENS_TREINADOR.includes(o.ordem as OrdemTreinador) ? (o.ordem as OrdemTreinador) : 'nivel',
    direcao: o.direcao === 'desc' ? 'desc' : 'asc',
    notaMin: Number.isFinite(nota) && nota > 0 ? Math.min(10, Math.round(nota * 10) / 10) : 0,
    shiny: o.shiny === 'so' || o.shiny === 'sem' ? o.shiny : 'todos',
    local: o.local === 'equipe' || o.local === 'colecao' ? o.local : 'ambos'
  }
}

export interface EstadoTreinador {
  /** Quando a página publicou. */
  em: number
  /** Postos das casas em uso ocupados / total. */
  postos: number
  postosTotal: number
  /** Exp. Share equipados / total (equipados + mochila). */
  xpShare: number
  xpShareTotal: number
  /** Quantos da fila ainda estão abaixo do nível alvo. */
  fila: number
  /** A última ação ou aviso. */
  msg: string
  /** O próximo passo ('' = nada a fazer) e quando ele pode sair (0 = já). */
  proximo: string
  proximoEm: number
}

const contagem = (v: unknown) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0 }
const texto = (v: unknown) => (typeof v === 'string' ? v.slice(0, 200) : '')

export function estadoTreinadorDe(v: unknown): EstadoTreinador | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (typeof o.em !== 'number' || !Number.isFinite(o.em)) return null
  return {
    em: o.em,
    postos: contagem(o.postos), postosTotal: contagem(o.postosTotal),
    xpShare: contagem(o.xpShare), xpShareTotal: contagem(o.xpShareTotal),
    fila: contagem(o.fila),
    msg: texto(o.msg), proximo: texto(o.proximo),
    proximoEm: contagem(o.proximoEm)
  }
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/shared/treinador.test.ts`
Expected: PASS (7 testes).

- [ ] **Step 5: Commit**

```bash
git add src/shared/treinador.ts tests/shared/treinador.test.ts
git commit -m "feat: config e estado do Treinador de XP do PokeIdle

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Flag do módulo, injeção e esqueleto do script

**Files:**
- Modify: `src/shared/modulos.ts` (tipo `ModuloPokeIdle` e `MODULOS_POKEIDLE`)
- Modify: `src/main/modulos/manifesto.ts` (`SCRIPTS` e `nucleo`)
- Create: `modulos/pokeidle-hub/treinador/treinador.js`
- Modify: `tests/shared/modulos.test.ts:8-11`
- Modify: `tests/main/manifesto-modulos.test.ts` (teste novo)
- Create: `tests/main/treinador-script.test.ts`

**Interfaces:**
- Consumes: nada das tasks anteriores (o script repete a validação da Task 1).
- Produces:
  - flag `treinador` (`ModuloPokeIdle`), `chaveAoVivo: 'hub_treinador_ativo'`, padrão `false`;
  - `globalThis.__pokeidleHunt.treinador = { ciclo(): void, _interno: { normalizar, cfg(), ativo(), pronto() } }`
    (as Tasks 3–5 acrescentam funções ao `_interno`);
  - no script, os marcadores de seção `// ---------- fila ----------`, `// ---------- passos ----------`,
    `// ---------- ciclo ----------` e `// ---------- exportação ----------`, onde as próximas tasks inserem código;
  - no teste, o helper `carregar(opts)` e `tick()`.

- [ ] **Step 1: Escrever os testes que falham**

Em `tests/shared/modulos.test.ts`, trocar o objeto esperado de `flagsEfetivas(undefined)` por:

```ts
    expect(flagsEfetivas(undefined)).toEqual({
      autoCaptura: false, ondeCacar: true, comparador: true, rotomSniper: false, potencial: true,
      rate: true, passe: false, voto: false, antiThrottle: true, treinador: false
    })
```

Em `tests/main/manifesto-modulos.test.ts`, logo depois do teste `'comparador com o Onde caçar: ...'`, acrescentar:

```ts
  it('treinador sozinho = hook e game.js (estado e catálogo) e o treinador.js, sem CSS', () => {
    expect(lista({ treinador: true })).toEqual([
      'auto-capture/src/hook.js@start', 'auto-capture/src/game.js@start', 'treinador/treinador.js@start'
    ])
    expect(cssDoPerfil(RAIZ, { treinador: true })).toEqual([])
  })

  it('treinador com o Onde caçar e o Comparador: por último entre os start, sem repetir a base', () => {
    expect(lista({ treinador: true, ondeCacar: true, comparador: true })).toEqual([
      ...BASE, 'auto-capture/src/ui.js@start', 'auto-capture/src/auto.js@start',
      'comparador/motor.js@start', 'comparador/comparador.js@start', 'treinador/treinador.js@start'
    ])
  })
```

Criar `tests/main/treinador-script.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

const CODIGO = readFileSync(join(__dirname, '../../modulos/pokeidle-hub/treinador/treinador.js'), 'utf8')

type Ouvinte = (c: Record<string, { newValue?: unknown }>) => void
interface Opcoes {
  storage?: Record<string, unknown>
  /** Relógio controlado pelo teste (Date.now do script). */
  relogio?: { t: number }
  /** O que PIH.enviar devolve (false = socket fechado). */
  enviarOk?: boolean
  jogo?: unknown
  semPih?: boolean
}

/** Carrega o treinador.js num contexto isolado com __pokeidleHunt, chrome.storage e idleHub falsos. */
function carregar(opts: Opcoes = {}) {
  const storage: Record<string, unknown> = { ...(opts.storage ?? {}) }
  const ouvintes: Ouvinte[] = []
  const sets: Record<string, unknown>[] = []
  const enviados: Record<string, unknown>[] = []
  const relatos: { tipo: string; texto: string }[] = []
  const timeouts: { fn: () => void; ms: number }[] = []
  const handlers: Record<string, (m: unknown) => void> = {}
  const relogio = opts.relogio ?? { t: 1_000_000 }
  const chrome = {
    storage: {
      local: {
        get: (k: string | string[]) => {
          const chaves = Array.isArray(k) ? k : [k]
          return Promise.resolve(Object.fromEntries(chaves.filter((c) => c in storage).map((c) => [c, structuredClone(storage[c])])))
        },
        set: (o: Record<string, unknown>) => { sets.push(structuredClone(o)); Object.assign(storage, o); return Promise.resolve() }
      },
      onChanged: { addListener: (cb: Ouvinte) => { ouvintes.push(cb) } }
    }
  }
  const ctx: Record<string, unknown> = {
    chrome, console,
    setTimeout: (fn: () => void, ms: number) => { timeouts.push({ fn, ms }); return timeouts.length },
    clearTimeout: () => {},
    Date: { now: () => relogio.t },
    idleHub: { report: (r: { tipo: string; texto: string }) => { relatos.push(r) } },
    JSON, Math, Number, String, Object, Array, Map, Set, Promise
  }
  ctx.globalThis = ctx
  if (!opts.semPih) {
    ctx.__pokeidleHunt = {
      on: (ev: string, cb: (m: unknown) => void) => { handlers[ev] = cb },
      enviar: (m: Record<string, unknown>) => { enviados.push(m); return opts.enviarOk ?? true },
      carregarJogo: () => Promise.resolve(opts.jogo ?? null)
    }
  }
  vm.createContext(ctx)
  vm.runInContext(CODIGO, ctx)
  const tr = (ctx.__pokeidleHunt as any)?.treinador
  /** Muda o storage como o Hub faria (dispara o onChanged). */
  const mudar = (o: Record<string, unknown>) => {
    Object.assign(storage, o)
    const ch = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { newValue: v }]))
    for (const cb of ouvintes) cb(ch)
  }
  return { tr, interno: tr?._interno, storage, sets, enviados, relatos, timeouts, handlers, relogio, mudar }
}
const tick = () => new Promise((r) => setImmediate(r))

describe('treinador.js: carga', () => {
  it('sem o __pokeidleHunt não faz nada (e não quebra)', () => {
    expect(() => carregar({ semPih: true })).not.toThrow()
  })

  it('normaliza a config como o src/shared/treinador.ts', () => {
    const { interno } = carregar()
    expect(interno.normalizar(undefined)).toEqual({ nivelAlvo: 100, ordem: 'nivel', direcao: 'asc', notaMin: 0, shiny: 'todos', local: 'ambos' })
    expect(interno.normalizar({ nivelAlvo: 999, ordem: 'nota', direcao: 'desc', notaMin: 7.25, shiny: 'sem', local: 'equipe' }))
      .toEqual({ nivelAlvo: 200, ordem: 'nota', direcao: 'desc', notaMin: 7.3, shiny: 'sem', local: 'equipe' })
    expect(interno.normalizar({ nivelAlvo: 0, ordem: 'x', notaMin: -1, shiny: 'x', local: 'depot' }))
      .toEqual({ nivelAlvo: 100, ordem: 'nivel', direcao: 'asc', notaMin: 0, shiny: 'todos', local: 'ambos' })
  })

  it('lê a config e o liga/desliga do storage e acompanha ao vivo', async () => {
    const { interno, mudar } = carregar({ storage: { hub_treinador: { nivelAlvo: 50 }, hub_treinador_ativo: true } })
    expect(interno.pronto()).toBe(false)
    await tick()
    expect(interno.pronto()).toBe(true)
    expect(interno.cfg().nivelAlvo).toBe(50)
    expect(interno.ativo()).toBe(true)
    mudar({ hub_treinador: { nivelAlvo: 70, ordem: 'iv' }, hub_treinador_ativo: false })
    expect(interno.cfg()).toMatchObject({ nivelAlvo: 70, ordem: 'iv' })
    expect(interno.ativo()).toBe(false)
  })
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/shared/modulos.test.ts tests/main/manifesto-modulos.test.ts tests/main/treinador-script.test.ts`
Expected: FAIL — `flagsEfetivas` sem `treinador`; manifesto sem `treinador/treinador.js`; `ENOENT` no
`treinador.js`.

- [ ] **Step 3: Implementar a flag e a injeção**

Em `src/shared/modulos.ts`, o tipo passa a ser:

```ts
export type ModuloPokeIdle = 'autoCaptura' | 'ondeCacar' | 'comparador' | 'treinador' | 'rotomSniper' | 'potencial' | 'rate' | 'passe' | 'voto' | 'antiThrottle'
```

e, em `MODULOS_POKEIDLE`, logo depois da linha do `comparador`:

```ts
  { id: 'treinador', titulo: 'Treinador de XP', descricao: 'Põe os pokémons nos postos das casas e no Exp. Share até o nível alvo, na ordem que você escolher; sem ninguém abaixo do alvo, as vagas ficam com o topo da ordem.', padrao: false, chaveAoVivo: 'hub_treinador_ativo' },
```

Em `src/main/modulos/manifesto.ts`, em `SCRIPTS`, logo depois das duas linhas do comparador:

```ts
  // Treinador de XP (do Hub): só precisa do hook (estado) e do game.js (espécies para a nota e os nomes).
  { rel: 'treinador/treinador.js', quando: 'start', se: (f) => !!f.treinador },
```

e o `nucleo`:

```ts
/** Hook do WebSocket (o estado do jogador) e catálogo do jogo: a base, o Comparador PvE e o Treinador de XP. */
function nucleo(f: Flags): boolean { return base(f) || !!f.comparador || !!f.treinador }
```

- [ ] **Step 4: Criar o esqueleto do script**

`modulos/pokeidle-hub/treinador/treinador.js`:

```js
// Treinador de XP do PokeIdle — código do Hub (não vem da PokeIdle Hub v1.0.4; ver PATCHES.md, "Arquivos do Hub").
// Usa os postos das casas e o item Exp. Share para subir os pokémons da conta até o nível alvo, na ordem escolhida no
// Hub (`hub_treinador`, src/shared/treinador.ts). Sem ninguém dos filtrados abaixo do alvo, as vagas ficam com o topo
// da ordem. Liga e desliga ao vivo por `hub_treinador_ativo`. Publica `hub_treinador_estado` para o editor.
// Roda no mundo da página no document_start, depois do hook.js (estado da conta) e do game.js (catálogo de espécies).
// Conta oculta não tem quadros: tudo por setTimeout e pelo `estado` do WebSocket.
(function () {
  const G = globalThis
  const PIH = G.__pokeidleHunt
  if (!PIH || typeof PIH.on !== 'function' || typeof PIH.enviar !== 'function' || PIH.treinador) return

  const CHAVE_CFG = 'hub_treinador'
  const CHAVE_ATIVO = 'hub_treinador_ativo'
  const CHAVE_ESTADO = 'hub_treinador_estado'
  /** Item Exp. Share (shared/xp-share-held.mjs do jogo). */
  const XP_SHARE_ID = 70050
  /** shared/casas.mjs do jogo: % do XP da hunt que cada posto recebe e quantos postos a casa tem. */
  const CASAS = {
    comum: { pct: 25, postos: 1, nome: 'Comum' },
    incomum: { pct: 40, postos: 1, nome: 'Incomum' },
    rara: { pct: 75, postos: 1, nome: 'Rara' },
    mitica: { pct: 100, postos: 1, nome: 'Mítica' },
    lendaria: { pct: 100, postos: 2, nome: 'Lendária' }
  }
  const ORDENS = ['nivel', 'nota', 'qualidade', 'potencia', 'iv', 'recentes']
  /** Freios (como o Auto Hunt): 3 s entre comandos e 60 por hora; o jogo pede 1 min entre mexidas no Exp. Share. */
  const INTERVALO_MS = 3000
  const MAX_POR_HORA = 60
  const ESPERA_XP_SHARE_MS = 61000
  /** Depois de enviar: espera o estado refletir; senão o passo espera 5 s, 10 s, 20 s… até 5 min. */
  const PRAZO_CONFIRMA_MS = 15000
  const ESPERA_MIN_MS = 5000
  const ESPERA_MAX_MS = 300000
  /** Ciclo a cada `estado` (no máximo 1×/s) e num laço de setTimeout. */
  const CICLO_MIN_MS = 1000
  const LACO_MS = 10000
  /** O estado para o editor vai para o disco: no máximo a cada 5 s. */
  const FREIO_ESTADO_MS = 5000
  const agora = () => Date.now()

  // ---------- config ----------

  /** O mesmo que normalizarTreinador (src/shared/treinador.ts). */
  function normalizar(v) {
    const o = v && typeof v === 'object' ? v : {}
    const n = Math.round(Number(o.nivelAlvo))
    const nota = Number(o.notaMin)
    return {
      nivelAlvo: Number.isFinite(n) && n >= 1 ? Math.min(200, n) : 100,
      ordem: ORDENS.includes(o.ordem) ? o.ordem : 'nivel',
      direcao: o.direcao === 'desc' ? 'desc' : 'asc',
      notaMin: Number.isFinite(nota) && nota > 0 ? Math.min(10, Math.round(nota * 10) / 10) : 0,
      shiny: o.shiny === 'so' || o.shiny === 'sem' ? o.shiny : 'todos',
      local: o.local === 'equipe' || o.local === 'colecao' ? o.local : 'ambos'
    }
  }

  let cfg = normalizar({})
  let ativo = false
  /** Config e liga/desliga lidos do storage: antes disso nada é enviado. */
  let pronto = false

  // ---------- fila ----------

  // ---------- passos ----------

  // ---------- ciclo ----------

  function ciclo() {}

  // ---------- storage ----------

  try {
    chrome.storage.local.get([CHAVE_CFG, CHAVE_ATIVO]).then((r) => {
      cfg = normalizar(r && r[CHAVE_CFG])
      ativo = !!(r && r[CHAVE_ATIVO])
      pronto = true
      ciclo()
    }).catch(() => { /* storage indisponível */ })
    chrome.storage.onChanged.addListener((ch) => {
      if (!ch[CHAVE_CFG] && !ch[CHAVE_ATIVO]) return
      if (ch[CHAVE_CFG]) cfg = normalizar(ch[CHAVE_CFG].newValue)
      if (ch[CHAVE_ATIVO]) ativo = !!ch[CHAVE_ATIVO].newValue
      ciclo()
    })
  } catch { /* sem chrome.storage */ }

  // ---------- exportação ----------

  PIH.treinador = {
    ciclo,
    _interno: {
      normalizar,
      cfg: () => cfg,
      ativo: () => ativo,
      pronto: () => pronto
    }
  }
})()
```

- [ ] **Step 5: Rodar e ver passar**

Run: `npx vitest run tests/shared/modulos.test.ts tests/main/manifesto-modulos.test.ts tests/main/treinador-script.test.ts tests/shared/treinador.test.ts`
Expected: PASS (inclusive `'todos os arquivos existem na cópia'`, que agora inclui o `treinador.js`).

Run: `npm run typecheck`
Expected: 0 erros e 0 avisos (o `EditorPerfil` percorre `MODULOS_POKEIDLE`, então o switch novo aparece sozinho).

- [ ] **Step 6: Commit**

```bash
git add src/shared/modulos.ts src/main/modulos/manifesto.ts modulos/pokeidle-hub/treinador/treinador.js tests/shared/modulos.test.ts tests/main/manifesto-modulos.test.ts tests/main/treinador-script.test.ts
git commit -m "feat: módulo Treinador de XP do PokeIdle (flag, injeção e esqueleto do script)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: A fila (`candidatos`, `postosDe`, `planejar`)

**Files:**
- Modify: `modulos/pokeidle-hub/treinador/treinador.js` (seção `// ---------- fila ----------` e `_interno`)
- Test: `tests/main/treinador-script.test.ts`

**Interfaces:**
- Consumes: `normalizar` e os marcadores da Task 2; o helper `carregar()` do teste.
- Produces (no script e em `_interno`):
  - `idDe(v): number | string | null` — id numérico quando é número (ou texto só de dígitos), senão texto; `null`/`''` → `null`;
  - `candidatos(eu, cfg, nota): pk[]` — filtrados e ordenados; `nota(pk) => number | null`;
  - `postosDe(eu): { casaId, raridade, nome, slot, pct, atual }[]` — postos das casas em uso, do maior % para o menor;
  - `planejar(eu, cfg, nota): Plano` com
    `Plano = { postos: (posto & { desejado })[], xpShare: { atuais: id[], desejados: id[], total: number, naBolsa: number }, abaixo: number, candidatos: number }`.

- [ ] **Step 1: Escrever os testes que falham**

Acrescentar ao fim de `tests/main/treinador-script.test.ts`:

```ts
// ---------- conta de mentira ----------
type Pk = Record<string, unknown>
const pk = (id: number, level: number, extra: Pk = {}): Pk => ({ id, level, slot: null, speciesId: 25, quality: 0, potencia: 1, ivs: {}, ...extra })
/** Conta com as casas dadas ([raridade, postos]), os pokémons e `xp` Exp. Share na mochila. Coleção ★ = `travados`. */
function conta(o: { casas?: [string, (number | null)[]][]; pokemons: Pk[]; travados?: number[]; xp?: number; activeId?: number }) {
  return {
    activeId: o.activeId ?? 999,
    pokemons: o.pokemons,
    items: { 70050: o.xp ?? 0 },
    automation: { pokemonTravado: o.travados ?? o.pokemons.map((p) => p.id) },
    casa: { lista: (o.casas ?? []).map(([raridade, postos], i) => ({ id: 100 + i, raridade, postos, emUso: true, anunciada: false })) }
  }
}
const CFG = (c: Pk = {}) => ({ nivelAlvo: 100, ordem: 'nivel', direcao: 'asc', notaMin: 0, shiny: 'todos', local: 'ambos', ...c })
const semNota = () => null

describe('treinador.js: candidatos', () => {
  const { interno } = carregar()
  const ids = (l: Pk[]) => l.map((p) => p.id)

  it('ordem por nível crescente e decrescente; empate pelo id', () => {
    const eu = conta({ pokemons: [pk(3, 20), pk(1, 50), pk(2, 20)] })
    expect(ids(interno.candidatos(eu, CFG(), semNota))).toEqual([2, 3, 1])
    expect(ids(interno.candidatos(eu, CFG({ direcao: 'desc' }), semNota))).toEqual([1, 2, 3])
  })

  it('ordem por qualidade, potência, IV total, recentes e nota', () => {
    const eu = conta({ pokemons: [
      pk(1, 5, { quality: 0.9, potencia: 1, ivs: { hp: 1, atk: 1 } }),
      pk(2, 5, { quality: 0.2, potencia: 3, ivs: { hp: 30, atk: 30 } }),
      pk(3, 5, { quality: 0.5, potencia: 2, ivs: { hp: 10, atk: 0 } })
    ] })
    expect(ids(interno.candidatos(eu, CFG({ ordem: 'qualidade', direcao: 'desc' }), semNota))).toEqual([1, 3, 2])
    expect(ids(interno.candidatos(eu, CFG({ ordem: 'potencia', direcao: 'desc' }), semNota))).toEqual([2, 3, 1])
    expect(ids(interno.candidatos(eu, CFG({ ordem: 'iv', direcao: 'desc' }), semNota))).toEqual([2, 3, 1])
    expect(ids(interno.candidatos(eu, CFG({ ordem: 'recentes', direcao: 'desc' }), semNota))).toEqual([3, 2, 1])
    const nota = (p: Pk) => ({ 1: 5, 2: 9, 3: 7 } as Record<number, number>)[p.id as number]
    expect(ids(interno.candidatos(eu, CFG({ ordem: 'nota', direcao: 'desc' }), nota))).toEqual([2, 3, 1])
  })

  it('filtros: nunca o Depot nem o pokémon de batalha; local, shiny e nota mínima', () => {
    const eu = conta({
      activeId: 5,
      travados: [2, 3, 4, 5],
      pokemons: [pk(1, 5), pk(2, 5, { slot: 0 }), pk(3, 5, { shiny: true }), pk(4, 5), pk(5, 5)]
    })
    expect(ids(interno.candidatos(eu, CFG(), semNota))).toEqual([2, 3, 4]) // 1 = Depot, 5 = em batalha
    expect(ids(interno.candidatos(eu, CFG({ local: 'equipe' }), semNota))).toEqual([2])
    expect(ids(interno.candidatos(eu, CFG({ local: 'colecao' }), semNota))).toEqual([3, 4])
    expect(ids(interno.candidatos(eu, CFG({ shiny: 'so' }), semNota))).toEqual([3])
    expect(ids(interno.candidatos(eu, CFG({ shiny: 'sem' }), semNota))).toEqual([2, 4])
    const nota = (p: Pk) => (p.id === 4 ? 8 : p.id === 2 ? 6 : null)
    expect(ids(interno.candidatos(eu, CFG({ notaMin: 7 }), nota))).toEqual([4]) // nota desconhecida não passa
  })

  it('Coleção ★ também como objeto { id: true }', () => {
    const eu = { ...conta({ pokemons: [pk(1, 5), pk(2, 5)] }), automation: { pokemonTravado: { 2: true } } }
    expect(ids(interno.candidatos(eu, CFG(), semNota))).toEqual([2])
  })
})

describe('treinador.js: postosDe', () => {
  const { interno } = carregar()

  it('só casas em uso, do maior % para o menor; a Lendária tem 2 postos', () => {
    const eu = conta({ pokemons: [], casas: [['comum', [null]], ['lendaria', [7, null]], ['rara', [8]]] })
    eu.casa.lista.push({ id: 200, raridade: 'mitica', postos: [null], emUso: true, anunciada: true }) // anunciada: fora
    eu.casa.lista.push({ id: 201, raridade: 'incomum', postos: [null], emUso: false, anunciada: false }) // guardada: fora
    const p = interno.postosDe(eu)
    expect(p.map((x: Pk) => [x.casaId, x.slot, x.pct, x.atual])).toEqual([[101, 0, 100, 7], [101, 1, 100, null], [102, 0, 75, 8], [100, 0, 25, null]])
    expect(p[0].nome).toBe('Lendária')
  })
})

describe('treinador.js: planejar', () => {
  const { interno } = carregar()
  const plano = (eu: unknown, c: Pk = {}) => interno.planejar(eu, CFG(c), semNota)
  const desejados = (pl: any) => pl.postos.map((p: Pk) => p.desejado)

  it('postos antes do Exp. Share, na ordem da fila; vagas de Exp. Share = mochila + equipados', () => {
    const eu = conta({ casas: [['rara', [null]], ['comum', [null]]], xp: 1,
      pokemons: [pk(1, 10), pk(2, 20), pk(3, 30), pk(4, 40, { heldItemId: 70050 })] })
    const pl = plano(eu)
    expect(desejados(pl)).toEqual([1, 2])
    expect(pl.xpShare).toEqual({ atuais: [4], desejados: [4, 3], total: 2, naBolsa: 1 })
    expect(pl.abaixo).toBe(4)
    expect(pl.candidatos).toBe(4)
  })

  it('não troca a cada nível: quem está abaixo de X fica na vaga', () => {
    // 1 posto ocupado pelo 2 (nível 15); o 1 (nível 10) vem antes na fila, mas o 2 ainda não chegou em X.
    const eu = conta({ casas: [['rara', [2]]], pokemons: [pk(1, 10), pk(2, 15)] })
    expect(desejados(plano(eu))).toEqual([2])
  })

  it('captura nova abaixo de X toma a vaga de quem já passou de X', () => {
    const eu = conta({ casas: [['rara', [2]]], pokemons: [pk(2, 100), pk(9, 5)] })
    expect(desejados(plano(eu))).toEqual([9])
  })

  it('sem ninguém abaixo de X: fica quem já ocupa; as vagas livres vão para o topo da ordem', () => {
    const eu = conta({ casas: [['rara', [2]], ['comum', [null]]], pokemons: [pk(1, 120), pk(2, 100), pk(3, 150)] })
    const pl = plano(eu, { direcao: 'desc' })
    expect(desejados(pl)).toEqual([2, 3])
    expect(pl.abaixo).toBe(0)
  })

  it('quem saiu dos filtros perde a vaga', () => {
    const eu = conta({ casas: [['rara', [2]]], pokemons: [pk(1, 10), pk(2, 15, { shiny: true })] })
    expect(desejados(plano(eu, { shiny: 'sem' }))).toEqual([1])
  })

  it('menos candidatos que vagas: o resto fica vazio', () => {
    const eu = conta({ casas: [['rara', [5]], ['comum', [null]]], pokemons: [pk(1, 10)] })
    expect(desejados(plano(eu))).toEqual([1, null])
  })

  it('posto livre: sobe quem está no Exp. Share se vier antes na fila', () => {
    const eu = conta({ casas: [['rara', [null]]], pokemons: [pk(1, 10, { heldItemId: 70050 }), pk(2, 20)] })
    const pl = plano(eu)
    expect(desejados(pl)).toEqual([1])
    expect(pl.xpShare.desejados).toEqual([2])
  })

  it('Exp. Share de quem não passa nos filtros (ex.: o de batalha) vai para outro', () => {
    const eu = conta({ activeId: 1, pokemons: [pk(1, 10, { heldItemId: 70050 }), pk(2, 20)] })
    expect(plano(eu).xpShare).toEqual({ atuais: [1], desejados: [2], total: 1, naBolsa: 0 })
  })
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/main/treinador-script.test.ts`
Expected: FAIL (`interno.candidatos is not a function`).

- [ ] **Step 3: Implementar**

Em `treinador.js`, substituir a linha `  // ---------- fila ----------` por:

```js
  // ---------- fila ----------

  /** Id do jogo: número quando é número (ou texto só de dígitos), senão texto. Comparações e Sets usam esta forma. */
  function idDe(v) {
    if (v == null || v === '') return null
    if (typeof v === 'number') return v
    return /^\d+$/.test(String(v)) ? Number(v) : String(v)
  }
  const cmpId = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b)))
  const nivelDe = (pk) => Number(pk && pk.level) || 0
  const seguraXp = (pk) => !!pk && Number(pk.heldItemId) === XP_SHARE_ID

  /** Coleção ★ = os pokémons travados (lista de ids ou objeto { id: true }). */
  function travadosDe(eu) {
    const l = eu && eu.automation && eu.automation.pokemonTravado
    const ids = Array.isArray(l) ? l : l && typeof l === 'object' ? Object.keys(l).filter((k) => l[k]) : []
    return new Set(ids.map(idDe))
  }
  function localDe(pk, travados) {
    if (pk.slot != null) return 'equipe'
    return travados.has(idDe(pk.id)) ? 'colecao' : 'depot'
  }
  function ivTotal(pk) {
    const v = pk.ivs != null ? pk.ivs : pk.iv
    if (v && typeof v === 'object') return Object.values(v).reduce((s, x) => s + (Number(x) || 0), 0)
    return Number(v) || 0
  }
  function valorOrdem(pk, ordem, nota) {
    switch (ordem) {
      case 'nota': { const n = nota(pk); return n == null ? -1 : n }
      case 'qualidade': return Number(pk.quality ?? pk.qualidade) || 0
      case 'potencia': return Number(pk.potencia) || 0
      case 'iv': return ivTotal(pk)
      case 'recentes': { const id = idDe(pk.id); return typeof id === 'number' ? id : 0 }
      default: return nivelDe(pk)
    }
  }

  /** Os pokémons que podem receber vaga (Equipe/Coleção ★ conforme o local, menos o de batalha), na ordem da fila. */
  function candidatos(eu, c, nota) {
    const travados = travadosDe(eu)
    const ativoId = idDe(eu.activeId)
    const out = []
    for (const pk of eu.pokemons || []) {
      if (!pk || idDe(pk.id) == null || idDe(pk.id) === ativoId) continue
      const l = localDe(pk, travados)
      if (l === 'depot' || (c.local !== 'ambos' && l !== c.local)) continue
      if (c.shiny === 'so' && !pk.shiny) continue
      if (c.shiny === 'sem' && pk.shiny) continue
      if (c.notaMin > 0) { const n = nota(pk); if (n == null || n < c.notaMin) continue }
      out.push(pk)
    }
    const sinal = c.direcao === 'desc' ? -1 : 1
    const valor = new Map(out.map((pk) => [pk, valorOrdem(pk, c.ordem, nota)]))
    return out.sort((a, b) => (valor.get(a) - valor.get(b)) * sinal || cmpId(idDe(a.id), idDe(b.id)))
  }

  /** Postos das casas em uso (não anunciadas nem guardadas), da casa de maior % para a menor; empate pelo id e slot. */
  function postosDe(eu) {
    const lista = eu && eu.casa && Array.isArray(eu.casa.lista) ? eu.casa.lista : []
    const out = []
    for (const c of lista) {
      if (!c || c.anunciada || c.emUso === false) continue
      const info = CASAS[c.raridade]
      if (!info) continue
      const ocupantes = Array.isArray(c.postos) ? c.postos : []
      for (let slot = 0; slot < info.postos; slot++) {
        out.push({ casaId: c.id, raridade: c.raridade, nome: info.nome, slot, pct: info.pct, atual: idDe(ocupantes[slot]) })
      }
    }
    return out.sort((a, b) => b.pct - a.pct || cmpId(idDe(a.casaId), idDe(b.casaId)) || a.slot - b.slot)
  }

  /**
   * A atribuição desejada. Quem fica com vaga (spec, "A fila", a–d): (a) quem ocupa e está abaixo de X; (b) os abaixo de X
   * na ordem; (c) quem ocupa e está em X ou acima; (d) o topo da ordem. Onde: quem já está num posto fica nele; os postos
   * livres recebem os escolhidos na prioridade (abaixo de X primeiro), inclusive quem hoje segura Exp. Share; o resto
   * segura Exp. Share (quem já segura continua).
   */
  function planejar(eu, c, nota) {
    const cand = candidatos(eu, c, nota)
    const ids = cand.map((pk) => idDe(pk.id))
    const porId = new Map(cand.map((pk) => [idDe(pk.id), pk]))
    const abaixo = (id) => porId.has(id) && nivelDe(porId.get(id)) < c.nivelAlvo
    const postos = postosDe(eu)
    const atuaisXp = (eu.pokemons || []).filter(seguraXp).map((pk) => idDe(pk.id))
    const naBolsa = Math.max(0, Math.floor(Number(eu.items && eu.items[XP_SHARE_ID]) || 0))
    const totalXp = naBolsa + atuaisXp.length
    const vagasPosto = postos.map((p) => ({ atual: p.atual, desejado: null }))
    const vagasXp = Array.from({ length: totalXp }, (_, i) => ({ atual: atuaisXp[i] ?? null, desejado: null }))
    const vagas = [...vagasPosto, ...vagasXp]

    const escolhidos = new Set()
    const usar = (id) => { if (id != null && escolhidos.size < vagas.length) escolhidos.add(id) }
    for (const v of vagas) if (abaixo(v.atual)) usar(v.atual) // a
    for (const id of ids) if (abaixo(id)) usar(id) // b
    for (const v of vagas) if (porId.has(v.atual)) usar(v.atual) // c
    for (const id of ids) usar(id) // d

    const prioridade = [...ids.filter((id) => escolhidos.has(id) && abaixo(id)), ...ids.filter((id) => escolhidos.has(id) && !abaixo(id))]
    const semLugar = new Set(escolhidos)
    const preencher = (lista) => {
      for (const v of lista) if (semLugar.has(v.atual)) { v.desejado = v.atual; semLugar.delete(v.atual) }
      for (const v of lista) {
        if (v.desejado != null) continue
        const id = prioridade.find((x) => semLugar.has(x))
        if (id == null) break
        v.desejado = id
        semLugar.delete(id)
      }
    }
    // Postos primeiro: quem segura Exp. Share ainda está em `semLugar` e disputa um posto livre (dá mais XP).
    preencher(vagasPosto)
    preencher(vagasXp)

    return {
      postos: postos.map((p, i) => ({ ...p, desejado: vagasPosto[i].desejado })),
      xpShare: { atuais: atuaisXp, desejados: vagasXp.map((v) => v.desejado).filter((id) => id != null), total: totalXp, naBolsa },
      abaixo: ids.filter(abaixo).length,
      candidatos: cand.length
    }
  }
```

E, no `_interno` da exportação, acrescentar: `idDe, candidatos, postosDe, planejar,`.

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/main/treinador-script.test.ts`
Expected: PASS (todos os testes da carga, `candidatos`, `postosDe` e `planejar`).

- [ ] **Step 5: Commit**

```bash
git add modulos/pokeidle-hub/treinador/treinador.js tests/main/treinador-script.test.ts
git commit -m "feat: fila do Treinador de XP (filtros, ordem e vagas com pouca troca)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Os passos (`passos`, `proximoPasso`)

**Files:**
- Modify: `modulos/pokeidle-hub/treinador/treinador.js` (seção `// ---------- passos ----------` e `_interno`)
- Test: `tests/main/treinador-script.test.ts`

**Interfaces:**
- Consumes: `idDe`, `seguraXp`, `planejar` e `Plano` da Task 3.
- Produces:
  - `passos(eu, plano): Passo[]`, `Passo = { chave: string, xp: boolean, msg: object, confere(eu): boolean, texto: string }`,
    sem chaves repetidas, na ordem: postos (do maior % para o menor), Exp. Share a remover, Exp. Share a equipar;
  - `proximoPasso(lista, rel): Passo | null`, `rel = { agora: number, ultimoXp: number, bloqueado(chave): boolean }`;
  - `atualDoPosto(eu, casaId, slot): id | null`;
  - `nomeDe(eu, id): string` (apelido, nome, nome da espécie do catálogo ou `#id`);
  - variável `especies` (Map do catálogo; `null` até a Task 5 carregar).

- [ ] **Step 1: Escrever os testes que falham**

Acrescentar ao fim de `tests/main/treinador-script.test.ts`:

```ts
describe('treinador.js: passos', () => {
  const { interno } = carregar()
  const lista = (eu: any, c: Pk = {}) => interno.passos(eu, interno.planejar(eu, CFG(c), semNota))
  const msgs = (l: any[]) => l.map((p) => p.msg)

  it('põe o desejado no posto e depois equipa o Exp. Share', () => {
    const eu = conta({ casas: [['rara', [null]]], xp: 1, pokemons: [pk(1, 10, { apelido: 'Pika' }), pk(2, 20)] })
    const l = lista(eu)
    expect(msgs(l)).toEqual([
      { t: 'xpshare.escolher', casaId: 100, slot: 0, pokemonId: 1 },
      { t: 'xpshareheld.equipar', pokemonId: 2 }
    ])
    expect(l[0].xp).toBe(false)
    expect(l[1].xp).toBe(true)
    expect(l[0].texto).toBe('Pika entrou no posto da Casa #100 (Rara, 75%)')
    // confere: o estado mostra o posto com o desejado
    expect(l[0].confere(eu)).toBe(false)
    eu.casa.lista[0].postos = [1]
    expect(l[0].confere(eu)).toBe(true)
  })

  it('menos candidatos que vagas: esvazia o posto', () => {
    const eu = conta({ casas: [['rara', [7]]], pokemons: [pk(7, 10)], activeId: 7 })
    expect(msgs(lista(eu))).toEqual([{ t: 'xpshare.escolher', casaId: 100, slot: 0, pokemonId: null }])
  })

  it('quem sobe do Exp. Share para o posto: remove o item antes', () => {
    const eu = conta({ casas: [['rara', [null]]], pokemons: [pk(1, 10, { heldItemId: 70050 }), pk(2, 20)] })
    const l = lista(eu)
    // remover do 1 (para o posto); equipar no 2 só depois que o item voltar para a mochila (próximo estado)
    expect(msgs(l)).toEqual([{ t: 'xpshareheld.remover', pokemonId: 1 }])
    expect(l[0].xp).toBe(true)
  })

  it('remove o Exp. Share de quem não deve segurar e equipa só com item na mochila', () => {
    const eu = conta({ activeId: 1, xp: 0, pokemons: [pk(1, 10, { heldItemId: 70050 }), pk(2, 20)] })
    expect(msgs(lista(eu))).toEqual([{ t: 'xpshareheld.remover', pokemonId: 1 }])
  })

  it('tudo no lugar = nenhum passo', () => {
    const eu = conta({ casas: [['rara', [1]]], pokemons: [pk(1, 10), pk(2, 20, { heldItemId: 70050 })] })
    expect(lista(eu)).toEqual([])
  })

  it('nomeDe: apelido, nome, espécie do catálogo ou #id', () => {
    const eu = conta({ pokemons: [pk(1, 1, { apelido: 'Zé' }), pk(2, 1, { nome: 'Eevee' }), pk(3, 1)] })
    expect(interno.nomeDe(eu, 1)).toBe('Zé')
    expect(interno.nomeDe(eu, 2)).toBe('Eevee')
    expect(interno.nomeDe(eu, 3)).toBe('#3')
    expect(interno.nomeDe(eu, 4)).toBe('#4')
  })
})

describe('treinador.js: proximoPasso', () => {
  const { interno } = carregar()
  const P = (chave: string, xp: boolean) => ({ chave, xp, msg: {}, confere: () => false, texto: chave })
  const rel = (o: Pk = {}) => ({ agora: 100_000, ultimoXp: 0, bloqueado: () => false, ...o })

  it('o primeiro da lista', () => {
    expect(interno.proximoPasso([P('a', false), P('b', true)], rel()).chave).toBe('a')
  })

  it('Exp. Share espera 61 s do último envio; enquanto isso os postos seguem', () => {
    const l = [P('xp', true), P('posto', false)]
    expect(interno.proximoPasso(l, rel({ ultimoXp: 100_000 - 60_000 })).chave).toBe('posto')
    expect(interno.proximoPasso(l, rel({ ultimoXp: 100_000 - 61_000 })).chave).toBe('xp')
    expect(interno.proximoPasso([P('xp', true)], rel({ ultimoXp: 100_000 - 1000 }))).toBeNull()
  })

  it('pula os passos bloqueados (espera depois de falhar)', () => {
    expect(interno.proximoPasso([P('a', false), P('b', false)], rel({ bloqueado: (c: string) => c === 'a' })).chave).toBe('b')
  })
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/main/treinador-script.test.ts`
Expected: FAIL (`interno.passos is not a function`).

- [ ] **Step 3: Implementar**

Em `treinador.js`, substituir a linha `  // ---------- passos ----------` por:

```js
  // ---------- passos ----------

  /** Catálogo de espécies do game.js (nome e bases para a nota); carregado no ciclo. */
  let especies = null

  function nomeDe(eu, id) {
    const pk = (eu.pokemons || []).find((p) => p && idDe(p.id) === id)
    if (!pk) return '#' + id
    const esp = especies && typeof especies.get === 'function' ? especies.get(pk.speciesId) : null
    return pk.apelido || pk.nome || (esp && esp.name) || '#' + id
  }
  const nomePosto = (p) => 'Casa #' + p.casaId + ' (' + p.nome + ', ' + p.pct + '%)'

  function atualDoPosto(eu, casaId, slot) {
    const lista = eu && eu.casa && Array.isArray(eu.casa.lista) ? eu.casa.lista : []
    const c = lista.find((x) => x && idDe(x.id) === idDe(casaId))
    return c && Array.isArray(c.postos) ? idDe(c.postos[slot]) : null
  }
  const segura = (eu, id) => (eu.pokemons || []).some((pk) => pk && idDe(pk.id) === id && seguraXp(pk))

  /**
   * Os comandos para chegar no plano, na ordem: postos (do maior % para o menor), Exp. Share a remover, a equipar.
   * Postos: desejado vazio → esvazia; desejado noutro posto → esvazia aquele antes; desejado segura Exp. Share → remove
   * o item antes; senão põe o desejado (o ocupante anterior sai junto).
   */
  function passos(eu, plano) {
    const out = []
    const seguram = new Set(plano.xpShare.atuais)
    const devem = new Set(plano.xpShare.desejados)
    const esvaziar = (p) => ({
      chave: 'esvaziar:' + p.casaId + ':' + p.slot, xp: false,
      msg: { t: 'xpshare.escolher', casaId: p.casaId, slot: p.slot, pokemonId: null },
      confere: (e) => atualDoPosto(e, p.casaId, p.slot) == null,
      texto: nomeDe(eu, p.atual) + ' saiu do posto da ' + nomePosto(p)
    })
    const remover = (id) => ({
      chave: 'xp-remover:' + id, xp: true,
      msg: { t: 'xpshareheld.remover', pokemonId: id },
      confere: (e) => !segura(e, id),
      texto: 'Exp. Share tirado de ' + nomeDe(eu, id)
    })
    for (const p of plano.postos) {
      if (p.atual === p.desejado) continue
      if (p.desejado == null) { out.push(esvaziar(p)); continue }
      const outro = plano.postos.find((o) => o !== p && o.atual === p.desejado)
      if (outro) { out.push(esvaziar(outro)); continue }
      if (seguram.has(p.desejado)) { out.push(remover(p.desejado)); continue }
      const id = p.desejado
      out.push({
        chave: 'posto:' + p.casaId + ':' + p.slot + ':' + id, xp: false,
        msg: { t: 'xpshare.escolher', casaId: p.casaId, slot: p.slot, pokemonId: id },
        confere: (e) => atualDoPosto(e, p.casaId, p.slot) === id,
        texto: nomeDe(eu, id) + ' entrou no posto da ' + nomePosto(p)
      })
    }
    for (const id of plano.xpShare.atuais) if (!devem.has(id)) out.push(remover(id))
    // Quem vai para um posto e ainda segura o item só recebe o Exp. Share de volta depois; equipar exige item na mochila.
    let livres = plano.xpShare.naBolsa
    for (const id of plano.xpShare.desejados) {
      if (seguram.has(id) || livres <= 0) continue
      livres--
      out.push({
        chave: 'xp-equipar:' + id, xp: true,
        msg: { t: 'xpshareheld.equipar', pokemonId: id },
        confere: (e) => segura(e, id),
        texto: 'Exp. Share em ' + nomeDe(eu, id)
      })
    }
    const vistos = new Set()
    return out.filter((p) => !vistos.has(p.chave) && vistos.add(p.chave))
  }

  /** O primeiro passo que pode sair agora: fora da espera de falha e, no Exp. Share, 61 s depois do último. */
  function proximoPasso(lista, rel) {
    const xpLivre = rel.agora - rel.ultimoXp >= ESPERA_XP_SHARE_MS
    for (const p of lista) {
      if (rel.bloqueado(p.chave)) continue
      if (p.xp && !xpLivre) continue
      return p
    }
    return null
  }
```

No `_interno`, acrescentar: `passos, proximoPasso, atualDoPosto, nomeDe,`.

> Por que o teste "quem sobe do Exp. Share para o posto" espera só o `remover`: no plano, o 2 deve segurar Exp. Share,
> mas a mochila está vazia (o item ainda está no 1); o `equipar` aparece no ciclo seguinte, quando o `estado` mostrar o
> item de volta na mochila.

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/main/treinador-script.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add modulos/pokeidle-hub/treinador/treinador.js tests/main/treinador-script.test.ts
git commit -m "feat: passos do Treinador de XP (postos, Exp. Share e espera de 61 s)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: O ciclo (envio, confirmação, freios, estado, Histórico e alerta)

**Files:**
- Modify: `modulos/pokeidle-hub/treinador/treinador.js` (seção `// ---------- ciclo ----------`, substitui o
  `function ciclo() {}` vazio; ouvintes do `PIH`; laço; `_interno`)
- Test: `tests/main/treinador-script.test.ts`

**Interfaces:**
- Consumes: `planejar`, `passos`, `proximoPasso`, `nomeDe`, `especies` (Tasks 3–4); `PIH.on('estado')` entrega o `eu`
  inteiro (o hook.js já remonta o delta); `PIH.carregarJogo()` → `{ especies: Map(speciesId → espécie) }`;
  `import(location.origin + '/shared/nota-pokemon.mjs')` → `{ notaDePokemon(pk, esp) }` (número de 0 a 10, ou objeto
  com `nota`).
- Produces:
  - `PIH.treinador.ciclo()` funcionando;
  - `_interno.usarNota(fn, especiesMap)` (o teste injeta a nota sem `import()`), `_interno.pendente()`;
  - storage: `hub_treinador_estado` (`EstadoTreinador` da Task 1), com freio de 5 s;
  - `idleHub.report({ tipo: 'info' | 'alerta', texto: 'Treinador: …' })`.

- [ ] **Step 1: Escrever os testes que falham**

Acrescentar ao fim de `tests/main/treinador-script.test.ts`:

```ts
describe('treinador.js: ciclo', () => {
  /** Pronto e ligado, com a conta dada já recebida pelo `estado`. */
  async function ligado(eu: any, o: Opcoes & { cfg?: Pk } = {}) {
    const r = carregar({ ...o, storage: { hub_treinador: CFG(o.cfg), hub_treinador_ativo: true, ...(o.storage ?? {}) } })
    await tick()
    r.enviados.length = 0
    r.handlers.estado(eu)
    return r
  }
  const contaBase = () => conta({ casas: [['rara', [null]]], xp: 1, pokemons: [pk(1, 10, { apelido: 'Pika' }), pk(2, 20)] })
  /** Sem Exp. Share: o único passo é o posto (para ver a espera crescente sem outro passo no meio). */
  const contaSoPosto = () => conta({ casas: [['rara', [null]]], pokemons: [pk(1, 10, { apelido: 'Pika' }), pk(2, 20)] })

  it('desligado ou antes de ler o storage: nada é enviado', async () => {
    const r = carregar({ storage: { hub_treinador_ativo: false } })
    r.handlers.estado(contaBase())
    await tick()
    r.tr.ciclo()
    expect(r.enviados).toEqual([])
  })

  it('sem casa ou sem pokemons no estado: nada é enviado', async () => {
    const r = await ligado({ pokemons: [] })
    r.tr.ciclo()
    expect(r.enviados).toEqual([])
  })

  it('envia um comando por vez e espera a confirmação', async () => {
    const r = await ligado(contaBase())
    expect(r.enviados).toEqual([{ t: 'xpshare.escolher', casaId: 100, slot: 0, pokemonId: 1 }])
    r.relogio.t += 5000
    r.tr.ciclo() // ainda sem confirmação, dentro dos 15 s: nada novo
    expect(r.enviados).toHaveLength(1)
  })

  it('confirmado pelo estado: registra no Histórico e segue para o próximo, 3 s depois', async () => {
    const eu = contaBase()
    const r = await ligado(eu)
    eu.casa.lista[0].postos = [1]
    r.relogio.t += 1000
    r.handlers.estado(eu)
    expect(r.relatos).toContainEqual({ tipo: 'info', texto: 'Treinador: Pika entrou no posto da Casa #100 (Rara, 75%)' })
    expect(r.enviados).toHaveLength(1) // freio de 3 s
    r.relogio.t += 2000
    r.tr.ciclo()
    expect(r.enviados[1]).toEqual({ t: 'xpshareheld.equipar', pokemonId: 2 })
  })

  it('sem confirmação em 15 s: o passo espera 5 s, depois 10 s…', async () => {
    const r = await ligado(contaSoPosto())
    r.relogio.t += 15_001
    r.tr.ciclo() // venceu: marca a falha; o mesmo passo fica 5 s parado
    expect(r.enviados).toHaveLength(1)
    r.relogio.t += 5000
    r.tr.ciclo()
    expect(r.enviados).toHaveLength(2)
    r.relogio.t += 15_001
    r.tr.ciclo() // segunda falha: 10 s
    r.relogio.t += 5000
    r.tr.ciclo()
    expect(r.enviados).toHaveLength(2)
    r.relogio.t += 5000
    r.tr.ciclo()
    expect(r.enviados).toHaveLength(3)
  })

  it('socket fechado (enviar = false): não conta como enviado nem marca falha', async () => {
    const r = await ligado(contaBase(), { enviarOk: false })
    expect(r.interno.pendente()).toBeNull()
    r.relogio.t += 1000
    r.tr.ciclo()
    expect(r.enviados).toHaveLength(2)
  })

  it('no máximo 60 comandos por hora', async () => {
    // 100 casas Comuns vazias e 100 pokémons: sem o freio sairiam 1 comando a cada 4 s.
    const casas = Array.from({ length: 100 }, () => ['comum', [null]] as [string, (number | null)[]])
    const eu = conta({ casas, pokemons: Array.from({ length: 100 }, (_, i) => pk(i + 1, 10)) })
    const r = await ligado(eu)
    const inicio = r.relogio.t
    while (r.relogio.t - inicio < 3_500_000) {
      const m = r.enviados[r.enviados.length - 1] as any
      eu.casa.lista.find((c) => c.id === m.casaId)!.postos[m.slot] = m.pokemonId // o jogo aplica o comando
      r.relogio.t += 4000
      r.tr.ciclo()
    }
    expect(r.enviados).toHaveLength(60)
  })

  it('nota necessária (ordem por nota) e ainda não carregada: espera, sem enviar', async () => {
    const r = await ligado(contaBase(), { cfg: { ordem: 'nota' } })
    expect(r.enviados).toEqual([])
    r.interno.usarNota((p: Pk) => (p.id === 2 ? 9 : 3), new Map())
    r.relogio.t += 1000
    r.tr.ciclo()
    expect(r.enviados).toEqual([{ t: 'xpshare.escolher', casaId: 100, slot: 0, pokemonId: 1 }]) // asc: nota 3 primeiro
  })

  it('avisa quando um pokémon numa vaga chega ao nível alvo', async () => {
    const eu = conta({ casas: [['rara', [1]]], pokemons: [pk(1, 99, { apelido: 'Pika' }), pk(2, 20)] })
    const r = await ligado(eu)
    ;(eu.pokemons[0] as Pk).level = 100
    r.relogio.t += 1000
    r.handlers.estado(eu)
    expect(r.relatos).toContainEqual({ tipo: 'info', texto: 'Treinador: Pika chegou ao nível 100' })
  })

  it('fila vazia: um alerta só, até a fila voltar a ter alguém', async () => {
    const eu = conta({ casas: [['rara', [1]]], pokemons: [pk(1, 99)] })
    const r = await ligado(eu)
    ;(eu.pokemons[0] as Pk).level = 100
    r.relogio.t += 1000
    r.handlers.estado(eu)
    r.relogio.t += 1000
    r.handlers.estado(eu)
    const alertas = r.relatos.filter((x) => x.tipo === 'alerta')
    expect(alertas).toEqual([{ tipo: 'alerta', texto: 'Treinador: todos os filtrados chegaram ao nível 100; as vagas ficam com o topo da ordem' }])
  })

  it('publica o estado para o editor com freio de 5 s', async () => {
    const r = await ligado(contaBase())
    const est = r.storage.hub_treinador_estado as any
    expect(est).toMatchObject({ postos: 0, postosTotal: 1, xpShare: 0, xpShareTotal: 1, fila: 2 })
    expect(est.proximo).toBe('esperando o jogo confirmar')
    const n = r.sets.filter((s) => 'hub_treinador_estado' in s).length
    r.relogio.t += 1000
    r.tr.ciclo()
    expect(r.sets.filter((s) => 'hub_treinador_estado' in s).length).toBe(n) // mesmo estado: não regrava
  })

  it('laço por setTimeout (conta oculta não tem quadros)', () => {
    const r = carregar()
    expect(r.timeouts.some((x) => x.ms === 10_000)).toBe(true)
  })
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/main/treinador-script.test.ts`
Expected: FAIL (nada é enviado; `interno.usarNota is not a function`).

- [ ] **Step 3: Implementar**

Em `treinador.js`, substituir o bloco

```js
  // ---------- ciclo ----------

  function ciclo() {}
```

por:

```js
  // ---------- ciclo ----------

  /** Última conta recebida pelo `estado` (o hook.js já remonta o delta). */
  let eu = null
  let ultimaMsg = ''
  let ultimoCiclo = 0
  let ultimoEnvio = 0
  let ultimoXp = 0
  /** Envios da última hora (freio de 60 por hora). */
  let envios = []
  /** O passo enviado esperando o estado refletir: { passo, ate }. */
  let pendente = null
  /** chave do passo → { n, ate }: espera crescente depois de cada falha. */
  const falhas = new Map()

  function relatar(tipo, texto) {
    ultimaMsg = texto
    console.info('[Bogo-Idle-Hub] Treinador:', texto)
    try { if (G.idleHub) G.idleHub.report({ tipo, texto: 'Treinador: ' + texto }) } catch { /* sem Hub */ }
  }

  // Nota (shared/nota-pokemon.mjs do jogo) e espécies (game.js): só carregadas quando a config precisa da nota.
  let notaFn = null
  let carregandoNota = false
  function usarNota(fn, mapa) { notaFn = typeof fn === 'function' ? fn : null; if (mapa) especies = mapa }
  async function carregarNota() {
    if (carregandoNota || notaFn) return
    carregandoNota = true
    try {
      const jogo = typeof PIH.carregarJogo === 'function' ? await PIH.carregarJogo() : null
      if (jogo && jogo.especies) especies = jogo.especies
      const mod = await import(location.origin + '/shared/nota-pokemon.mjs')
      if (mod && typeof mod.notaDePokemon === 'function') notaFn = mod.notaDePokemon
    } catch (e) {
      console.warn('[Bogo-Idle-Hub] Treinador: nota do jogo indisponível', e)
    } finally {
      // Falhou: tenta de novo em 1 min (o próximo ciclo depois disso chama de novo).
      setTimeout(() => { carregandoNota = false }, notaFn ? 0 : 60000)
    }
  }
  let especiesPedidas = false
  async function carregarEspecies() {
    if (especiesPedidas || typeof PIH.carregarJogo !== 'function') return
    especiesPedidas = true
    try { const jogo = await PIH.carregarJogo(); if (jogo && jogo.especies) especies = jogo.especies } catch { /* sem catálogo: nomes pelo #id */ }
  }
  /** Nota de cada pokémon, uma vez por ciclo; null = desconhecida. */
  function criarNota() {
    const cache = new Map()
    return (pk) => {
      const id = idDe(pk.id)
      if (cache.has(id)) return cache.get(id)
      let n = null
      try {
        const esp = especies && typeof especies.get === 'function' ? especies.get(pk.speciesId) : null
        const r = notaFn ? notaFn(pk, esp) : null
        const v = typeof r === 'number' ? r : Number(r && r.nota)
        n = Number.isFinite(v) ? v : null
      } catch { n = null }
      cache.set(id, n)
      return n
    }
  }

  const bloqueado = (chave, t) => { const f = falhas.get(chave); return !!f && t < f.ate }
  function falhar(chave, t) {
    const f = falhas.get(chave) || { n: 0, ate: 0 }
    f.n++
    f.ate = t + Math.min(ESPERA_MAX_MS, ESPERA_MIN_MS * 2 ** (f.n - 1))
    falhas.set(chave, f)
  }

  /** Avisa no Histórico quem estava numa vaga e cruzou o nível alvo. */
  const niveis = new Map()
  function avisarNiveis(conta, plano) {
    const naVaga = new Set([...plano.postos.map((p) => p.atual), ...plano.xpShare.atuais].filter((id) => id != null))
    for (const pk of conta.pokemons) {
      if (!pk) continue
      const id = idDe(pk.id)
      const n = nivelDe(pk)
      const antes = niveis.get(id)
      niveis.set(id, n)
      if (antes != null && antes < cfg.nivelAlvo && n >= cfg.nivelAlvo && naVaga.has(id)) relatar('info', nomeDe(conta, id) + ' chegou ao nível ' + n)
    }
  }
  /** Alerta uma vez quando a fila esvazia (de alguém abaixo do alvo para ninguém). */
  let abaixoAntes = null
  function avisarFila(plano) {
    const vagas = plano.postos.length + plano.xpShare.total
    if (abaixoAntes > 0 && plano.abaixo === 0 && plano.candidatos > 0 && vagas > 0) {
      relatar('alerta', 'todos os filtrados chegaram ao nível ' + cfg.nivelAlvo + '; as vagas ficam com o topo da ordem')
    }
    abaixoAntes = plano.abaixo
  }

  // Estado para o editor: só quando muda, no máximo a cada 5 s (a última mudança sai no fim da espera).
  let pubJson = ''
  let pubUltimo = 0
  let pubPendente = null
  let pubTimer = 0
  function publicar(plano, proximo, proximoEm) {
    const est = {
      postos: plano ? plano.postos.filter((p) => p.atual != null).length : 0,
      postosTotal: plano ? plano.postos.length : 0,
      xpShare: plano ? plano.xpShare.atuais.length : 0,
      xpShareTotal: plano ? plano.xpShare.total : 0,
      fila: plano ? plano.abaixo : 0,
      msg: ultimaMsg,
      proximo,
      proximoEm: proximoEm || 0
    }
    const j = JSON.stringify(est)
    if (j === pubJson) return
    pubPendente = est
    const t = agora()
    if (t - pubUltimo >= FREIO_ESTADO_MS) gravarEstado()
    else if (!pubTimer) pubTimer = setTimeout(() => { pubTimer = 0; gravarEstado() }, FREIO_ESTADO_MS - (t - pubUltimo))
  }
  function gravarEstado() {
    if (!pubPendente) return
    pubJson = JSON.stringify(pubPendente)
    pubUltimo = agora()
    const est = { em: pubUltimo, ...pubPendente }
    pubPendente = null
    try { chrome.storage.local.set({ [CHAVE_ESTADO]: est }) } catch { /* storage indisponível */ }
  }

  function ciclo() {
    const t = agora()
    if (!pronto || !ativo || !eu || !Array.isArray(eu.pokemons) || !eu.casa) return
    ultimoCiclo = t
    if (!especies) void carregarEspecies()
    if ((cfg.notaMin > 0 || cfg.ordem === 'nota') && !notaFn) {
      void carregarNota()
      publicar(null, 'carregando a nota do jogo', 0)
      return
    }
    const plano = planejar(eu, cfg, criarNota())
    avisarNiveis(eu, plano)
    avisarFila(plano)

    if (pendente) {
      if (pendente.passo.confere(eu)) {
        falhas.delete(pendente.passo.chave)
        relatar('info', pendente.passo.texto)
        pendente = null
      } else if (t < pendente.ate) {
        publicar(plano, 'esperando o jogo confirmar', 0)
        return
      } else {
        falhar(pendente.passo.chave, t)
        pendente = null
      }
    }

    const lista = passos(eu, plano)
    if (!lista.length) { publicar(plano, '', 0); return }
    if (t - ultimoEnvio < INTERVALO_MS) { publicar(plano, lista[0].texto, ultimoEnvio + INTERVALO_MS); return }
    envios = envios.filter((e) => t - e < 3600000)
    if (envios.length >= MAX_POR_HORA) { publicar(plano, 'limite de 60 comandos por hora', envios[0] + 3600000); return }
    const p = proximoPasso(lista, { agora: t, ultimoXp, bloqueado: (c) => bloqueado(c, t) })
    if (!p) {
      const xp = lista.find((x) => x.xp && !bloqueado(x.chave, t))
      publicar(plano, xp ? xp.texto : 'esperando para tentar de novo', xp ? ultimoXp + ESPERA_XP_SHARE_MS : 0)
      return
    }
    if (!PIH.enviar(p.msg)) { publicar(plano, 'sem conexão com o jogo', 0); return }
    ultimoEnvio = t
    envios.push(t)
    if (p.xp) ultimoXp = t
    pendente = { passo: p, ate: t + PRAZO_CONFIRMA_MS }
    publicar(plano, 'esperando o jogo confirmar', 0)
  }

  PIH.on('estado', (e) => {
    eu = e
    if (agora() - ultimoCiclo >= CICLO_MIN_MS) ciclo()
  })
  function laco() {
    try { ciclo() } catch (e) { console.warn('[Bogo-Idle-Hub] Treinador:', e) }
    setTimeout(laco, LACO_MS)
  }
  setTimeout(laco, LACO_MS)
```

No `onChanged` do storage (seção `// ---------- storage ----------`), zerar o aviso da fila quando a config muda,
trocando a linha `      if (ch[CHAVE_CFG]) cfg = normalizar(ch[CHAVE_CFG].newValue)` por:

```js
      if (ch[CHAVE_CFG]) { cfg = normalizar(ch[CHAVE_CFG].newValue); abaixoAntes = null }
```

No `_interno`, acrescentar: `usarNota, pendente: () => pendente,`.

> Notas para quem implementa:
> - O teste `'sem confirmação em 15 s…'` conta com a ordem do `ciclo`: a falha é marcada **antes** de escolher o
>   próximo passo, e o mesmo passo fica bloqueado (5 s, depois 10 s).
> - O `estado` chega ao `ciclo` no máximo 1×/s; nos testes o relógio avança 1000 ms antes de cada `handlers.estado`.
> - O `import()` dinâmico não roda no `vm` do teste (rejeita e cai no `catch`); por isso o teste injeta a nota com
>   `usarNota`. No jogo, `location.origin` é o `https://pokeidle.io`, como no `comparador.js`.

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/main/treinador-script.test.ts`
Expected: PASS. (O teste da nota escreve um aviso "nota do jogo indisponível" no console: é o `import()` recusado no
`vm`, esperado.)

- [ ] **Step 5: Commit**

```bash
git add modulos/pokeidle-hub/treinador/treinador.js tests/main/treinador-script.test.ts
git commit -m "feat: ciclo do Treinador de XP (confirmação, freios, estado, Histórico e alerta de fila vazia)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Editor no Hub (`TreinadorXp.svelte`) e textos

**Files:**
- Create: `src/renderer/components/TreinadorXp.svelte`
- Modify: `src/renderer/components/EditorPerfil.svelte` (imports, laço dos módulos)
- Modify: `src/renderer/lib/i18n.ts` (dicionários `ptBR` e `en`)

**Interfaces:**
- Consumes: `CHAVE_TREINADOR`, `CHAVE_TREINADOR_ESTADO`, `ORDENS_TREINADOR`, `normalizarTreinador`,
  `estadoTreinadorDe`, `TreinadorCfg`, `EstadoTreinador` (Task 1); `lerModulos`, `gravarModulos`, `ouvir` de
  `../lib/api`; `IPC.modulosMudou`; `t` de `../lib/i18n`.
- Produces: `<TreinadorXp perfilId={string} />`.

- [ ] **Step 1: Textos (pt e en)**

Em `src/renderer/lib/i18n.ts`, no dicionário `ptBR`, logo depois das chaves `auto.*`:

```ts
  'treinador.dica': 'Põe os pokémons nos postos das casas e no Exp. Share até o nível alvo, na ordem abaixo. Com o módulo ligado, todos os postos e todos os Exp. Share da conta seguem esta fila.',
  'treinador.nivel': 'Nível alvo',
  'treinador.ordem': 'Ordenar por',
  'treinador.ordem_nivel': 'Nível',
  'treinador.ordem_nota': 'Nota',
  'treinador.ordem_qualidade': 'Qualidade',
  'treinador.ordem_potencia': 'Potência',
  'treinador.ordem_iv': 'IV total',
  'treinador.ordem_recentes': 'Ordem de captura',
  'treinador.asc': 'Crescente',
  'treinador.desc': 'Decrescente',
  'treinador.nota_min': 'Nota mínima (0 = sem filtro)',
  'treinador.shiny': 'Shiny',
  'treinador.shiny_todos': 'Todos',
  'treinador.shiny_so': 'Só shiny',
  'treinador.shiny_sem': 'Sem shiny',
  'treinador.local': 'Local',
  'treinador.local_ambos': 'Equipe e Coleção ★',
  'treinador.local_equipe': 'Só Equipe',
  'treinador.local_colecao': 'Só Coleção ★',
  'treinador.estado': 'Postos {postos}/{postosTotal} · Exp. Share {xp}/{xpTotal} · {fila} abaixo do nível alvo',
  'treinador.proximo': 'Próximo: {texto}',
  'treinador.proximo_em': 'Próximo: {texto} (às {hora})',
  'treinador.tudo_certo': 'Tudo no lugar.',
  'treinador.sem_vagas': 'Sem casas em uso nem Exp. Share nesta conta: o Treinador não tem o que fazer.',
  'treinador.ultimo': 'Última ação: {texto}',
  'treinador.sem_estado': 'Abra o jogo nesta conta para ver o andamento.',
  'treinador.novo': 'Salve o perfil para configurar o Treinador de XP.',
```

e no dicionário `en`, no mesmo lugar:

```ts
  'treinador.dica': 'Puts your pokémon in the house posts and on Exp. Share until the target level, in the order below. With the module on, every post and every Exp. Share of the account follows this queue.',
  'treinador.nivel': 'Target level',
  'treinador.ordem': 'Sort by',
  'treinador.ordem_nivel': 'Level',
  'treinador.ordem_nota': 'Rating',
  'treinador.ordem_qualidade': 'Quality',
  'treinador.ordem_potencia': 'Potency',
  'treinador.ordem_iv': 'Total IV',
  'treinador.ordem_recentes': 'Capture order',
  'treinador.asc': 'Ascending',
  'treinador.desc': 'Descending',
  'treinador.nota_min': 'Minimum rating (0 = no filter)',
  'treinador.shiny': 'Shiny',
  'treinador.shiny_todos': 'All',
  'treinador.shiny_so': 'Shiny only',
  'treinador.shiny_sem': 'No shiny',
  'treinador.local': 'Location',
  'treinador.local_ambos': 'Team and Collection ★',
  'treinador.local_equipe': 'Team only',
  'treinador.local_colecao': 'Collection ★ only',
  'treinador.estado': 'Posts {postos}/{postosTotal} · Exp. Share {xp}/{xpTotal} · {fila} below the target level',
  'treinador.proximo': 'Next: {texto}',
  'treinador.proximo_em': 'Next: {texto} (at {hora})',
  'treinador.tudo_certo': 'Everything in place.',
  'treinador.sem_vagas': 'No houses in use and no Exp. Share on this account: the Trainer has nothing to do.',
  'treinador.ultimo': 'Last action: {texto}',
  'treinador.sem_estado': 'Open the game on this account to see the progress.',
  'treinador.novo': 'Save the profile to set up the XP Trainer.',
```

(As mensagens que vêm da página — "esperando o jogo confirmar", "Pika entrou no posto…" — ficam em pt-BR, como as do
Auto Hunt e do One Piece.)

- [ ] **Step 2: Criar o componente**

`src/renderer/components/TreinadorXp.svelte`:

```svelte
<script lang="ts">
  import { onDestroy } from 'svelte'
  import { gravarModulos, lerModulos, ouvir } from '../lib/api'
  import { CHAVE_TREINADOR, CHAVE_TREINADOR_ESTADO, ORDENS_TREINADOR, estadoTreinadorDe, normalizarTreinador, type EstadoTreinador, type TreinadorCfg } from '../../shared/treinador'
  import { IPC } from '../../shared/ipc'
  import { t } from '../lib/i18n'

  let { perfilId }: { perfilId: string } = $props()

  let cfg = $state<TreinadorCfg>(normalizarTreinador({}))
  let estado = $state<EstadoTreinador | null>(null)
  let pronto = $state(false)

  void lerModulos(perfilId, { [CHAVE_TREINADOR]: null, [CHAVE_TREINADOR_ESTADO]: null }).then((r) => {
    cfg = normalizarTreinador(r[CHAVE_TREINADOR])
    estado = estadoTreinadorDe(r[CHAVE_TREINADOR_ESTADO])
    pronto = true
  }).catch(() => { pronto = true })

  // A página publica o estado; outra janela do editor pode mudar a config: acompanha sem polling.
  const parar = ouvir(IPC.modulosMudou, (v: { perfilId: string; changes: Record<string, { newValue?: unknown }> }) => {
    if (v?.perfilId !== perfilId) return
    const c = v.changes ?? {}
    if (c[CHAVE_TREINADOR]) cfg = normalizarTreinador(c[CHAVE_TREINADOR].newValue)
    if (c[CHAVE_TREINADOR_ESTADO]) estado = estadoTreinadorDe(c[CHAVE_TREINADOR_ESTADO].newValue)
  })
  onDestroy(parar)

  /** Só o editor grava `hub_treinador` (a página só lê): grava a config inteira, normalizada. */
  function salvar(campos: Partial<TreinadorCfg>) {
    cfg = normalizarTreinador({ ...cfg, ...campos })
    void gravarModulos(perfilId, { [CHAVE_TREINADOR]: cfg })
  }

  const hora = (ms: number) => new Date(ms).toLocaleTimeString('pt-BR')
</script>

{#if pronto}
  <div class="treinador">
    <span class="mudo">{$t('treinador.dica')}</span>
    <div class="linha">
      <label>{$t('treinador.nivel')}
        <input type="number" min="1" max="200" step="1" value={cfg.nivelAlvo} onchange={(e) => salvar({ nivelAlvo: Number(e.currentTarget.value) })} /></label>
      <label>{$t('treinador.nota_min')}
        <input type="number" min="0" max="10" step="0.1" value={cfg.notaMin} onchange={(e) => salvar({ notaMin: Number(e.currentTarget.value) })} /></label>
    </div>
    <div class="linha">
      <label>{$t('treinador.ordem')}
        <select value={cfg.ordem} onchange={(e) => salvar({ ordem: e.currentTarget.value as TreinadorCfg['ordem'] })}>
          {#each ORDENS_TREINADOR as o (o)}<option value={o}>{$t(`treinador.ordem_${o}`)}</option>{/each}
        </select></label>
      <label>&nbsp;
        <select value={cfg.direcao} onchange={(e) => salvar({ direcao: e.currentTarget.value as TreinadorCfg['direcao'] })}>
          <option value="asc">{$t('treinador.asc')}</option>
          <option value="desc">{$t('treinador.desc')}</option>
        </select></label>
    </div>
    <div class="linha">
      <label>{$t('treinador.shiny')}
        <select value={cfg.shiny} onchange={(e) => salvar({ shiny: e.currentTarget.value as TreinadorCfg['shiny'] })}>
          <option value="todos">{$t('treinador.shiny_todos')}</option>
          <option value="so">{$t('treinador.shiny_so')}</option>
          <option value="sem">{$t('treinador.shiny_sem')}</option>
        </select></label>
      <label>{$t('treinador.local')}
        <select value={cfg.local} onchange={(e) => salvar({ local: e.currentTarget.value as TreinadorCfg['local'] })}>
          <option value="ambos">{$t('treinador.local_ambos')}</option>
          <option value="equipe">{$t('treinador.local_equipe')}</option>
          <option value="colecao">{$t('treinador.local_colecao')}</option>
        </select></label>
    </div>
    {#if estado && estado.postosTotal + estado.xpShareTotal === 0}
      <span class="mudo">{$t('treinador.sem_vagas')}</span>
    {:else if estado}
      <span class="sub">{$t('treinador.estado', { postos: estado.postos, postosTotal: estado.postosTotal, xp: estado.xpShare, xpTotal: estado.xpShareTotal, fila: estado.fila })}</span>
      {#if estado.proximo}
        <span class="mudo">{estado.proximoEm > estado.em
          ? $t('treinador.proximo_em', { texto: estado.proximo, hora: hora(estado.proximoEm) })
          : $t('treinador.proximo', { texto: estado.proximo })}</span>
      {:else}
        <span class="mudo">{$t('treinador.tudo_certo')}</span>
      {/if}
      {#if estado.msg}<span class="mudo">{$t('treinador.ultimo', { texto: estado.msg })}</span>{/if}
    {:else}
      <span class="mudo">{$t('treinador.sem_estado')}</span>
    {/if}
  </div>
{/if}

<style>
  .treinador { display: flex; flex-direction: column; gap: 6px; margin: 4px 0 10px 28px; }
  .linha { display: flex; flex-wrap: wrap; gap: 12px; }
  .linha label { display: flex; flex-direction: column; gap: 2px; }
  .linha input[type='number'] { width: 90px; }
  .sub { font-weight: 600; }
  .mudo { opacity: 0.7; font-size: 0.9em; }
</style>
```

> O `$t(\`treinador.ordem_${o}\`)` monta a chave a partir de `ORDENS_TREINADOR`: as seis chaves `treinador.ordem_*`
> existem nos dois dicionários. Antes de escrever o `<style>`, confira como o `AutoHunt.svelte` estiliza o bloco
> dele (`.autohunt`) e use o mesmo recuo/tamanhos se forem diferentes dos acima.

- [ ] **Step 3: Ligar no `EditorPerfil.svelte`**

Nos imports, depois de `import AutoHunt from './AutoHunt.svelte'`:

```ts
  import TreinadorXp from './TreinadorXp.svelte'
```

No laço dos módulos, logo depois do bloco `{#if m.id === 'ondeCacar' && flags.ondeCacar && !extPokeIdle} … {/if}`:

```svelte
          {#if m.id === 'treinador' && flags.treinador && !extPokeIdle}
            {#if existente}<TreinadorXp perfilId={existente.id} />{:else}<span class="mudo">{$t('treinador.novo')}</span>{/if}
          {/if}
```

- [ ] **Step 4: Conferir tipos e testes**

Run: `npm run typecheck`
Expected: 0 erros e 0 avisos.

Run: `npm test`
Expected: PASS (todos).

- [ ] **Step 5: Commit**

```bash
git add src/renderer/components/TreinadorXp.svelte src/renderer/components/EditorPerfil.svelte src/renderer/lib/i18n.ts
git commit -m "feat: editor do Treinador de XP na conta PokeIdle

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Smoke, documentação e verificação completa

**Files:**
- Modify: `src/main/smoke-modulos.ts` (perfil do smoke, passo 1 e resumo)
- Modify: `modulos/pokeidle-hub/PATCHES.md` (seção "Arquivos do Hub")
- Modify: `docs/teste-manual.md` (seção "Módulos do PokeIdle (nativos)")
- Modify: `docs/superpowers/specs/2026-12-09-treinador-xp-design.md` (os dois pontos da "Decisão de implementação")

**Interfaces:**
- Consumes: flag `treinador` e `PIH.treinador.ciclo` (Tasks 2 e 5).
- Produces: `--smoke-modulos` confere a injeção do Treinador.

- [ ] **Step 1: Smoke**

Em `src/main/smoke-modulos.ts`, no `modulos` do perfil do smoke, acrescentar `treinador: true`:

```ts
  const perfil: Profile = { ...base, modulos: {
    autoCaptura: true, ondeCacar: true, comparador: true, treinador: true, rotomSniper: false, potencial: true, rate: true, passe: false, voto: false, antiThrottle: true
  } }
```

Logo depois da linha `if (a.storeModulos.get(perfil.id, 'enabled').enabled !== true) throw new Error('ligar o Auto capturar não gravou enabled=true')`:

```ts
  // 1b. Treinador de XP: injetado no start (depois do hook e do game.js) e ligado ao vivo pela chave do módulo.
  if (!(await js<boolean>(wc, `typeof window.__pokeidleHunt?.treinador?.ciclo === 'function'`))) throw new Error('o treinador.js não foi injetado')
  if (a.storeModulos.get(perfil.id, 'hub_treinador_ativo').hub_treinador_ativo !== true) throw new Error('ligar o Treinador de XP não gravou hub_treinador_ativo=true')
```

E, no texto do `return` final, trocar `'start antes da página (hook ${String(s1.ws)}, Rotom ${String(s2.rotom)}), idle sob CSP, '`
por `'start antes da página (hook ${String(s1.ws)}, Rotom ${String(s2.rotom)}, Treinador de XP), idle sob CSP, '`
(o template literal continua o mesmo, só com `, Treinador de XP` dentro dos parênteses).

- [ ] **Step 2: Rodar o smoke**

Run: `npm run build`
Expected: build sem erros.

Run: `npx electron . --smoke-modulos`
Expected: sai 0 com `... OK` e o resumo com "Treinador de XP". Se falhar em "o treinador.js não foi injetado", conferir
o `nucleo` e a linha do `SCRIPTS` da Task 2. Se falhar em `hub_treinador_ativo`, conferir a `chaveAoVivo` da flag.

- [ ] **Step 3: Documentação**

Em `modulos/pokeidle-hub/PATCHES.md`, trocar o título `## Arquivos do Hub (não vêm da extensão): \`comparador/\``
por `## Arquivos do Hub (não vêm da extensão): \`comparador/\` e \`treinador/\`` e acrescentar no fim do arquivo:

```markdown
- `treinador/treinador.js` — o **Treinador de XP** (spec `docs/superpowers/specs/2026-12-09-treinador-xp-design.md`):
  com o módulo `treinador` ligado (`hub_treinador_ativo`), põe os pokémons nos postos das casas em uso
  (`xpshare.escolher`) e no Exp. Share (`xpshareheld.equipar`/`remover`) até o nível alvo, na ordem da config
  `hub_treinador`; publica `hub_treinador_estado` para o editor do Hub. Lê a conta pelo `PIH.on('estado')` do hook.js,
  as espécies pelo `PIH.carregarJogo()` do game.js e a nota pelo `shared/nota-pokemon.mjs` do jogo (só quando a config
  usa a nota). Freios: 3 s entre comandos, 60 por hora, 61 s entre mexidas no Exp. Share. Ao trazer uma versão nova da
  extensão, mantenha a pasta `treinador/` como está.
```

Em `docs/teste-manual.md`, no fim da seção "## Módulos do PokeIdle (nativos)" (depois do item do Passe de Batalha):

```markdown
- [ ] Treinador de XP: numa conta com casas em uso e Exp. Share, ligar o módulo, escolher nível alvo e ordem; os postos
  e o Exp. Share vão para os primeiros da fila (um comando a cada poucos segundos; o Exp. Share de 1 em 1 min) e o
  editor mostra "Postos x/y · Exp. Share x/y · N abaixo do nível alvo". Quem chega no nível alvo sai e o próximo entra;
  o Histórico mostra "Treinador: … entrou no posto da Casa #…" e "… chegou ao nível …".
- [ ] Treinador de XP com todos os filtrados no nível alvo: um alerta "todos os filtrados chegaram ao nível …" e as vagas
  ficam com o topo da ordem. Desligar o módulo: nada mais é trocado (sem recarregar a conta).
```

Em `docs/superpowers/specs/2026-12-09-treinador-xp-design.md`:
- no item 4 de "A fila", acrescentar no fim: "Onde cada um fica: quem já está num posto fica nele; os postos livres
  recebem os escolhidos na prioridade (abaixo de X primeiro), inclusive quem segura Exp. Share; o resto segura Exp.
  Share (quem já segura continua)."
- trocar "e a cada 30 s com `setTimeout`" por "e a cada 10 s com `setTimeout`".

- [ ] **Step 4: Verificação completa**

Run: `npm test`
Expected: PASS (todos os testes).

Run: `npm run typecheck`
Expected: 0 erros e 0 avisos.

Run: `npm run build` e depois `npx electron . --smoke-modulos` e `npx electron . --smoke`
Expected: os dois saem 0 com `... OK`.

- [ ] **Step 5: Commit**

```bash
git add src/main/smoke-modulos.ts modulos/pokeidle-hub/PATCHES.md docs/teste-manual.md docs/superpowers/specs/2026-12-09-treinador-xp-design.md
git commit -m "test: smoke e documentação do Treinador de XP

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 6: Reiniciar o app (só depois de tudo)**

Fechar **só** o processo principal do Hub (o `electron.exe` com `idle-hub` na linha de comando e sem `--type=`) e
reabrir em segundo plano com `npx electron .` (build novo de `out/`). Não abrir a porta de depuração.
