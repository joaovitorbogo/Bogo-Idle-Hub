# Zerar sessão, regra para todos os canais e Auto Hunt inteligente — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** zerar a sessão de hunt do PokeIdle pelo Hub (por conta e todas), regras de troca que valem para todos os
canais da conta e o Auto Hunt inteligente com AutoBoost XP durante eventos de XP.

**Architecture:** lógica nova em funções puras (`src/shared/evento-xp.ts`, `src/shared/zerar-sessao.ts`,
`src/shared/recompensas.ts`, `src/farm/redeem/elegivel.ts`) com testes vitest antes; o `auto.js` (vendorizado, com
`PATCH Hub`) decide a hunt no evento; o main liga as peças (buffs → farm, reset por `executeJavaScript`); o painel
só mostra e chama IPC.

**Tech Stack:** Electron 45, Svelte 5 (runes), TypeScript, vitest, electron-vite.

**Spec:** `docs/superpowers/specs/2026-12-09-sessao-regra-todos-autohunt-inteligente-design.md`

## Global Constraints

- Textos da interface sempre por `$t('chave')`, com as **duas** línguas (`pt` e `en`) em `src/renderer/lib/i18n.ts`.
- Comentários e textos em pt-BR com acentuação correta. Arquivos com LF.
- Svelte 5 com runes; `npm run typecheck` com 0 erros e 0 avisos.
- Toda mudança em `modulos/pokeidle-hub/` documentada em `modulos/pokeidle-hub/PATCHES.md`, com `PATCH Hub` no código.
- Gravações de conta/perfil sobre o dado mais recente da store (`get(dados)`).
- Página `data:` não tem `localStorage`: acesso sempre em try/catch.
- Commits pequenos, em pt-BR, estilo `feat:`/`fix:`/`docs:`/`test:`, terminando com
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Sem push.
- Comandos: `npx vitest run <arquivo>` para um teste; `npm test`, `npm run typecheck`, `npm run build`.

---

## Mapa de arquivos

| Arquivo | Papel |
|---|---|
| `src/shared/evento-xp.ts` (novo) | `pctEventoXp`, `EventoXp`, `xpAtePorConta` |
| `src/shared/auto-hunt.ts` | campos `inteligente`, `eventoMinPct`, `autoBoostXp` |
| `modulos/pokeidle-hub/auto-capture/src/auto.js` | modo evento na escolha da hunt (PATCH Hub) |
| `src/renderer/components/AutoHunt.svelte` | editor das opções novas |
| `src/shared/observador-plataformas.ts`, `src/shared/buffs.ts` | evento lido do jogo; `BuffsConta.xpAte` |
| `src/main/index.ts` | `enviarBuffs` com `xpAte`; serviço de zerar sessão |
| `src/shared/types.ts` | `RegraTroca.soEvento`; `Game.sessao.reset` |
| `src/farm/redeem/elegivel.ts`, `redeemer.ts`, `src/farm/index.ts` | alvo do evento; regra `'*'` |
| `src/shared/recompensas.ts` | `casarRecompensa`, `CANAL_TODOS` |
| `src/renderer/components/RegrasTroca.svelte` | "Todos os canais" e "Só durante evento de XP" |
| `src/shared/zerar-sessao.ts` (novo) | `scriptZerarSessao`, `ResultadoZerar` |
| `src/main/estatisticas.ts` | `zerar(perfilId)` |
| `src/main/zerar-sessao.ts` (novo) | `zerarSessoes(deps, perfilIds?)` |
| `src/shared/ipc.ts`, `src/main/ipc-handlers.ts`, `src/renderer/lib/api.ts` | canal `hub:zerarSessao` |
| `src/renderer/components/Relatorio.svelte`, `Inicio.svelte`, `ZerarSessao.svelte` (novo) | botões |

---

### Task 1: Evento de XP e config do Auto Hunt inteligente (funções puras)

**Files:**
- Create: `src/shared/evento-xp.ts`
- Modify: `src/shared/auto-hunt.ts`
- Test: `tests/shared/evento-xp.test.ts` (novo), `tests/shared/auto-hunt.test.ts`

**Interfaces:**
- Produces:
  - `interface EventoXp { pct: number; terminaEm: number }`
  - `pctEventoXp(ev: unknown, agora: number): number` — % do evento ativo (0 se não houver)
  - `eventoXpDoJogo(ev: unknown, agora: number): EventoXp | undefined`
  - `AutoHuntCfg.inteligente: boolean`, `AutoHuntCfg.eventoMinPct: number` (padrão 50, 1–1000),
    `AutoHuntCfg.autoBoostXp: boolean`
  - `EVENTO_MIN_PADRAO = 50`

- [ ] **Step 1: Write the failing tests**

`tests/shared/evento-xp.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { eventoXpDoJogo, pctEventoXp } from '../../src/shared/evento-xp'

const AGORA = 1_000_000

describe('pctEventoXp', () => {
  it('treinador = pokémon: o número único da faixa do evento', () => {
    expect(pctEventoXp({ xpTreinadorPct: 100, xpPokemonPct: 100, terminaEm: AGORA + 1 }, AGORA)).toBe(100)
  })
  it('diferentes: o maior dos dois', () => {
    expect(pctEventoXp({ xpTreinadorPct: 20, xpPokemonPct: 75, terminaEm: AGORA + 1 }, AGORA)).toBe(75)
    expect(pctEventoXp({ xpTreinadorPct: 50, terminaEm: AGORA + 1 }, AGORA)).toBe(50)
  })
  it('evento vencido, sem prazo, só de farm ou lixo: 0', () => {
    expect(pctEventoXp({ xpTreinadorPct: 100, xpPokemonPct: 100, terminaEm: AGORA }, AGORA)).toBe(0)
    expect(pctEventoXp({ xpTreinadorPct: 100 }, AGORA)).toBe(0)
    expect(pctEventoXp({ farmPct: 50, terminaEm: AGORA + 1 }, AGORA)).toBe(0)
    expect(pctEventoXp(null, AGORA)).toBe(0)
    expect(pctEventoXp({ xpTreinadorPct: 'x', terminaEm: AGORA + 1 }, AGORA)).toBe(0)
  })
})

describe('eventoXpDoJogo', () => {
  it('ativo com XP: pct e fim', () => {
    expect(eventoXpDoJogo({ xpTreinadorPct: 50, xpPokemonPct: 50, terminaEm: AGORA + 60_000 }, AGORA)).toEqual({ pct: 50, terminaEm: AGORA + 60_000 })
  })
  it('sem XP ou vencido: undefined', () => {
    expect(eventoXpDoJogo({ farmPct: 50, terminaEm: AGORA + 1 }, AGORA)).toBeUndefined()
    expect(eventoXpDoJogo({ xpPokemonPct: 50, terminaEm: AGORA - 1 }, AGORA)).toBeUndefined()
  })
})
```

Acrescentar em `tests/shared/auto-hunt.test.ts` (dentro do arquivo, novo `describe`):

```ts
describe('Auto Hunt inteligente (config)', () => {
  it('padrões: desligado, 50%, sem AutoBoost', () => {
    const c = normalizarAutoHunt({})
    expect(c.inteligente).toBe(false)
    expect(c.eventoMinPct).toBe(50)
    expect(c.autoBoostXp).toBe(false)
  })
  it('valida a %: inteiro entre 1 e 1000', () => {
    expect(normalizarAutoHunt({ eventoMinPct: 0 }).eventoMinPct).toBe(1)
    expect(normalizarAutoHunt({ eventoMinPct: 74.6 }).eventoMinPct).toBe(75)
    expect(normalizarAutoHunt({ eventoMinPct: 5000 }).eventoMinPct).toBe(1000)
    expect(normalizarAutoHunt({ eventoMinPct: 'x' }).eventoMinPct).toBe(50)
  })
  it('parcial e mescla levam os campos novos', () => {
    expect(sanitizarParcial({ inteligente: 1, autoBoostXp: 0, eventoMinPct: 30 })).toEqual({ inteligente: true, autoBoostXp: false, eventoMinPct: 30 })
    expect(mesclarAutoHunt({ inteligente: true }, { eventoMinPct: 80 })).toEqual({ inteligente: true, eventoMinPct: 80 })
  })
})
```

(Conferir no topo do arquivo de teste que `normalizarAutoHunt`, `sanitizarParcial` e `mesclarAutoHunt` estão importados
de `../../src/shared/auto-hunt`; acrescentar o que faltar.)

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/shared/evento-xp.test.ts tests/shared/auto-hunt.test.ts`
Expected: FAIL (`Cannot find module '../../src/shared/evento-xp'` e `inteligente` undefined).

- [ ] **Step 3: Implement**

`src/shared/evento-xp.ts`:

```ts
// Evento de XP do PokeIdle (`eu.evento` no estado do jogador): { xpTreinadorPct, xpPokemonPct, farmPct, minutos,
// terminaEm }, um por vez, ativo enquanto terminaEm > agora. A % é a que o jogo mostra na faixa do evento
// (`textoCurtoDoEvento` no app.js): o número único quando treinador = pokémon; quando diferem, vale o maior.
// O `auto.js` tem uma cópia de `pctEventoXp` (o script do jogo não importa TS): mudou aqui, muda lá.

export interface EventoXp { pct: number; terminaEm: number }

const obj = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
const pct = (v: unknown): number => { const n = Number(v); return typeof v === 'number' && Number.isFinite(n) && n > 0 ? n : 0 }

/** A % de XP do evento ativo agora; 0 sem evento, vencido ou sem bônus de XP. */
export function pctEventoXp(ev: unknown, agora: number): number {
  const o = obj(ev)
  if (!o) return 0
  const fim = Number(o.terminaEm)
  if (!Number.isFinite(fim) || fim <= agora) return 0
  return Math.max(pct(o.xpTreinadorPct), pct(o.xpPokemonPct))
}

/** O evento de XP ativo (saneado) ou undefined. */
export function eventoXpDoJogo(ev: unknown, agora: number): EventoXp | undefined {
  const p = pctEventoXp(ev, agora)
  return p > 0 ? { pct: p, terminaEm: Number(obj(ev)!.terminaEm) } : undefined
}
```

Em `src/shared/auto-hunt.ts`:

1. Logo após `export const CHAVE_AUTO_ESTOQUE = ...`:

```ts
/** % mínima do evento de XP para o Auto Hunt inteligente agir (padrão). */
export const EVENTO_MIN_PADRAO = 50
```

2. Na interface `AutoHuntCfg`, depois de `soOutland: boolean`:

```ts
  /** Auto Hunt inteligente: com evento de XP >= eventoMinPct, vai para a melhor hunt de XP. */
  inteligente: boolean
  eventoMinPct: number
  /** Subopção do inteligente: resgata o XP da Twitch/Kick até o fim do evento. */
  autoBoostXp: boolean
```

3. Depois da função `inteiro`:

```ts
/** % do evento: inteiro de 1 a 1000; inválido = padrão. */
const pctMin = (v: unknown): number => {
  const n = Math.round(Number(v))
  return v === undefined || v === null || v === '' || !Number.isFinite(n) ? EVENTO_MIN_PADRAO : Math.min(1000, Math.max(1, n))
}
```

4. Em `normalizarAutoHunt`, no objeto devolvido, depois de `soOutland: !!o.soOutland,`:

```ts
    inteligente: !!o.inteligente,
    eventoMinPct: pctMin(o.eventoMinPct),
    autoBoostXp: !!o.autoBoostXp,
```

5. Em `sanitizarParcial`, trocar a linha dos booleanos e acrescentar a %:

```ts
  for (const k of ['trocarHunt', 'soOutland', 'reporEstoque', 'inteligente', 'autoBoostXp'] as const) if (k in o) out[k] = !!o[k]
  if ('eventoMinPct' in o) out.eventoMinPct = pctMin(o.eventoMinPct)
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run tests/shared/evento-xp.test.ts tests/shared/auto-hunt.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/evento-xp.ts src/shared/auto-hunt.ts tests/shared/evento-xp.test.ts tests/shared/auto-hunt.test.ts
git commit -m "feat: evento de XP do PokeIdle e config do Auto Hunt inteligente"
```

---

### Task 2: `auto.js` vai para a melhor hunt de XP durante o evento

**Files:**
- Modify: `modulos/pokeidle-hub/auto-capture/src/auto.js`
- Modify: `modulos/pokeidle-hub/PATCHES.md`
- Test: `tests/main/auto-hunt-script.test.ts`

**Interfaces:**
- Consumes: semântica de `pctEventoXp` (Task 1), copiada no script.
- Produces (em `PIH.auto._interno`): `pctEventoXp(ev, agora)`, `escolherTopoComEvento(linhas, cfg, pct)`,
  `modoEvento()` → `number` (% em vigor ou 0), `decidirHunt()`.

- [ ] **Step 1: Write the failing tests**

Acrescentar em `tests/main/auto-hunt-script.test.ts`:

```ts
describe('auto.js: Auto Hunt inteligente (evento de XP)', () => {
  const linhas = [
    { slug: 'kanto-a', regiao: 'kanto' },
    { slug: 'outland-b', regiao: 'outland' }
  ]
  const base = { soOutland: true, inteligente: true, eventoMinPct: 50 }

  it('pctEventoXp: a mesma regra do Hub (maior das duas, só ativo)', () => {
    const { interno } = carregar()
    expect(interno.pctEventoXp({ xpTreinadorPct: 20, xpPokemonPct: 75, terminaEm: 2000 }, 1000)).toBe(75)
    expect(interno.pctEventoXp({ xpTreinadorPct: 100, xpPokemonPct: 100, terminaEm: 1000 }, 1000)).toBe(0)
    expect(interno.pctEventoXp(null, 1000)).toBe(0)
  })
  it('evento >= X%: o topo geral, ignorando Só Outland', () => {
    expect(carregar().interno.escolherTopoComEvento(linhas, base, 50).slug).toBe('kanto-a')
  })
  it('evento abaixo de X% ou inteligente desligado: o caminho normal (Só Outland)', () => {
    const { interno } = carregar()
    expect(interno.escolherTopoComEvento(linhas, base, 49).slug).toBe('outland-b')
    expect(interno.escolherTopoComEvento(linhas, { ...base, inteligente: false }, 100).slug).toBe('outland-b')
  })
  it('evento: pula a hunt inviável do topo', () => {
    const l = [{ slug: 'x', regiao: 'kanto', inviavel: true }, ...linhas]
    expect(carregar().interno.escolherTopoComEvento(l, base, 80).slug).toBe('kanto-a')
  })

  it('decidirHunt no evento pede o ranking por XP e avisa o Hub só na virada', async () => {
    const pedidos: unknown[] = []
    const t = carregar({ storage: { hub_auto_hunt: { trocarHunt: true, soOutland: true, inteligente: true, eventoMinPct: 50 } } })
    await tick(); await tick()
    ;(t.pih as any).analisarAtivo = async (extra: unknown) => { pedidos.push(extra); return { linhas } }
    t.handlers.estado({ huntSlug: 'outland-b', evento: { xpTreinadorPct: 100, xpPokemonPct: 100, terminaEm: Date.now() + 3_600_000 } })
    await t.interno.decidirHunt()
    expect(pedidos.at(-1)).toEqual({ soLiberadas: true, ordem: 'xp' })
    expect(t.interno.modoEvento()).toBe(100)
    await t.interno.decidirHunt()
    t.handlers.estado({ huntSlug: 'kanto-a', evento: null })
    await t.interno.decidirHunt()
    expect(pedidos.at(-1)).toEqual({ soLiberadas: true })
    expect(t.interno.modoEvento()).toBe(0)
    expect(t.reports.map((r: any) => r.texto)).toEqual([
      'Auto Hunt: evento de +100% XP, indo para a melhor hunt de XP',
      'Auto Hunt: evento de XP acabou, voltando para a hunt normal'
    ])
  })
})
```

E ajustar o `carregar` do topo do arquivo para expor um `idleHub` falso e devolver os reports. Dentro de `carregar`,
depois de `ctx.globalThis = ctx`:

```ts
  const reports: unknown[] = []
  ctx.idleHub = { report: (r: unknown) => { reports.push(r) } }
```

e no `return` acrescentar `reports`.

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/main/auto-hunt-script.test.ts`
Expected: FAIL (`interno.pctEventoXp is not a function`).

- [ ] **Step 3: Implement in `auto.js`**

1. `PADRAO` ganha os campos novos:

```js
  const PADRAO = { trocarHunt: false, reporEstoque: false, soOutland: false, inteligente: false, eventoMinPct: 50, autoBoostXp: false, modo: 'melhor', reservaOuro: 5000, regras: {}, pokedexAntes: null };
```

2. Em `sanitizar`, trocar a linha dos booleanos e acrescentar a % (PATCH Hub):

```js
    for (const k of ['trocarHunt', 'soOutland', 'reporEstoque', 'inteligente', 'autoBoostXp']) if (k in o) out[k] = !!o[k];
    // PATCH Hub: % mínima do evento de XP do Auto Hunt inteligente (a mesma validação de src/shared/auto-hunt.ts).
    if ('eventoMinPct' in o) {
      const n = Math.round(Number(o.eventoMinPct));
      out.eventoMinPct = o.eventoMinPct === null || o.eventoMinPct === '' || !Number.isFinite(n) ? 50 : Math.min(1000, Math.max(1, n));
    }
```

3. Antes de `async function decidirHunt()`, acrescentar:

```js
  // PATCH Hub: Auto Hunt inteligente. Com evento de XP (`eu.evento`) >= eventoMinPct, a melhor hunt de XP em todas
  // as regiões, sem o Modo Pokédex; fora dele, o caminho de sempre. `pctEventoXp` é a cópia da de
  // src/shared/evento-xp.ts (a % da faixa do evento do jogo: a maior entre treinador e pokémon).
  function pctEventoXp(ev, agora) {
    if (!ev || typeof ev !== 'object') return 0;
    const fim = Number(ev.terminaEm);
    if (!Number.isFinite(fim) || fim <= agora) return 0;
    const p = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
    return Math.max(p(ev.xpTreinadorPct), p(ev.xpPokemonPct));
  }
  /** A % do evento que vale para o Auto Hunt agora (0 = fora do modo evento). */
  function modoEvento() {
    if (!cfg.trocarHunt || !cfg.inteligente) return 0;
    const p = pctEventoXp(eu?.evento, agoraServidor());
    return p >= cfg.eventoMinPct ? p : 0;
  }
  /** O topo: no evento, o primeiro viável do ranking por XP; senão, `escolherTopo` com o Só Outland. */
  function escolherTopoComEvento(linhas, c, pct) {
    if (c.inteligente && pct >= c.eventoMinPct) return linhas?.find((l) => !l.inviavel);
    return escolherTopo(linhas, c.soOutland);
  }
  let eventoAvisado = 0; // a % do último aviso "entrou no evento" (0 = fora)
  function avisarHub(texto) {
    try { root.idleHub?.report({ tipo: 'info', texto: 'Auto Hunt: ' + texto }); } catch { /* sem Hub */ }
  }
```

4. `modoPokedex` passa a respeitar o evento:

```js
  const modoPokedex = () => cfg.modo === 'pokedex' && ehVip() && !modoEvento(); // PATCH Hub: o evento pausa o Pokédex
```

(`modoEvento` é uma `function` declarada: o hoisting deixa usar antes da linha dela.)

5. Substituir `decidirHunt` inteira por:

```js
  async function decidirHunt() {
    const pct = modoEvento();
    if (pct && !eventoAvisado) avisarHub(`evento de +${pct}% XP, indo para a melhor hunt de XP`);
    if (!pct && eventoAvisado) avisarHub('evento de XP acabou, voltando para a hunt normal');
    eventoAvisado = pct;
    if (modoPokedex()) {
      plano = await planejarPokedex();
      atualizarProgresso();
      if (plano.atual) {
        huntDesejada = plano.atual.slug !== huntAtual ? plano.atual.slug : null;
        return;
      }
      // Nada a capturar nas hunts que a equipe mata: segue na melhor hunt e retoma sozinho
      // quando aparecer espécie nova (D-07).
      restaurarAntes();
    } else {
      plano = null;
      if (pct) restaurarAntes(); // PATCH Hub: o evento devolve o arremesso e o pokémon de antes do Pokédex
    }
    // `soLiberadas`: o servidor recusa hunt acima do nível do treinador.
    const r = await PIH.analisarAtivo?.(pct ? { soLiberadas: true, ordem: 'xp' } : { soLiberadas: true });
    const topo = escolherTopoComEvento(r?.linhas, cfg, pct);
    huntDesejada = topo && !topo.inviavel && topo.slug !== huntAtual ? topo.slug : null;
  }
```

6. `rotuloEstado` mostra o modo evento:

```js
  const rotuloEstado = () => {
    const pct = modoEvento();
    if (pct) return `evento +${pct}% XP`; // PATCH Hub
    return cfg.trocarHunt && cfg.reporEstoque ? 'ligada' : cfg.trocarHunt || cfg.reporEstoque ? 'parcial' : 'desligada';
  };
```

7. Em `PIH.auto._interno`, acrescentar `pctEventoXp, escolherTopoComEvento, modoEvento, decidirHunt`.

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run tests/main/auto-hunt-script.test.ts`
Expected: PASS (todos, inclusive os antigos de `escolherTopo`).

- [ ] **Step 5: Document in `PATCHES.md`**

Acrescentar uma seção no fim de `modulos/pokeidle-hub/PATCHES.md`, no estilo das anteriores:

```md
## Patch: Auto Hunt inteligente (eventos de XP) — `auto-capture/src/auto.js`

- Config nova em `hub_auto_hunt`: `inteligente`, `eventoMinPct` (1–1000, padrão 50) e `autoBoostXp` (este só é lido
  pelo Hub, para os resgates da Twitch/Kick). `sanitizar` aceita os três.
- `pctEventoXp`/`modoEvento`: com `trocarHunt` + `inteligente` e `eu.evento` ativo com XP >= `eventoMinPct` (a maior
  % entre treinador e pokémon, como a faixa do evento do jogo), `decidirHunt` pede o ranking por XP
  (`ordem: 'xp'`) e vai ao primeiro viável de qualquer região; o Modo Pokédex fica pausado (`modoPokedex` falso e
  `restaurarAntes`). Sem evento, o caminho de sempre.
- Avisa o Hub (`idleHub.report` tipo `info`) só na virada: "evento de +N% XP, indo para a melhor hunt de XP" e
  "evento de XP acabou, voltando para a hunt normal". O rótulo do bloco mostra "evento +N% XP".
```

- [ ] **Step 6: Commit**

```bash
git add modulos/pokeidle-hub/auto-capture/src/auto.js modulos/pokeidle-hub/PATCHES.md tests/main/auto-hunt-script.test.ts
git commit -m "feat: Auto Hunt inteligente vai para a melhor hunt de XP no evento"
```

---

### Task 3: Editor do Auto Hunt inteligente no Hub

**Files:**
- Modify: `src/renderer/components/AutoHunt.svelte`
- Modify: `src/renderer/lib/i18n.ts`

**Interfaces:**
- Consumes: `AutoHuntCfg.inteligente/eventoMinPct/autoBoostXp` (Task 1); `RegraTroca.buff`.

- [ ] **Step 1: Add i18n keys**

Em `src/renderer/lib/i18n.ts`, perto de `'auto.outland'` no dicionário `pt`:

```ts
  'auto.inteligente': 'Auto Hunt inteligente (eventos de XP)',
  'auto.inteligente_dica': 'Com evento de XP a partir da % abaixo, vai para a melhor hunt de XP (em qualquer região, pausando o Pokédex); quando o evento acaba, volta para a hunt normal.',
  'auto.evento_a': 'A partir de', 'auto.evento_b': '% de XP do evento',
  'auto.boost': 'AutoBoost XP (Twitch/Kick)',
  'auto.boost_dica': 'Durante o evento, resgata o XP da Twitch/Kick até o fim dele, pelas regras de troca com buff XP.',
  'auto.boost_sem_regra': 'Nenhuma conta Twitch/Kick desta conta tem regra de troca ativa com buff XP: o AutoBoost não terá o que resgatar.',
```

No dicionário `en`, perto de `'auto.outland'`:

```ts
  'auto.inteligente': 'Smart Auto Hunt (XP events)',
  'auto.inteligente_dica': 'With an XP event at or above the % below, goes to the best XP hunt (any region, pausing Pokédex); when the event ends, goes back to the normal hunt.',
  'auto.evento_a': 'From', 'auto.evento_b': '% event XP',
  'auto.boost': 'XP AutoBoost (Twitch/Kick)',
  'auto.boost_dica': 'During the event, redeems Twitch/Kick XP until it ends, using the redeem rules with the XP buff.',
  'auto.boost_sem_regra': 'No Twitch/Kick account of this profile has an active redeem rule with the XP buff: AutoBoost will have nothing to redeem.',
```

- [ ] **Step 2: Implement the editor**

Em `AutoHunt.svelte`, no `<script>`:

```ts
  import { dados } from '../lib/stores'
```

e, depois de `const grupos = ...`:

```ts
  // AutoBoost: alguma conta de stream vinculada a este perfil tem regra ativa com buff XP?
  const temRegraXp = $derived.by(() => {
    const p = $dados?.perfis.find((x) => x.id === perfilId)
    const ids = [p?.twitchId, p?.kickId].filter((x): x is string => !!x)
    return ($dados?.contas ?? []).some((c) => ids.includes(c.id) && c.regras.some((r) => r.ativa && r.buff === 'xp'))
  })
```

No template, logo depois da linha do checkbox `soOutland`:

```svelte
    {#if cfg.trocarHunt}
      <label class="check" title={$t('auto.inteligente_dica')}><input type="checkbox" checked={cfg.inteligente} onchange={(e) => salvar({ inteligente: e.currentTarget.checked })} /> {$t('auto.inteligente')}</label>
      {#if cfg.inteligente}
        <div class="compras">
          <label class="reserva">{$t('auto.evento_a')}
            <input type="number" min="1" max="1000" step="5" value={cfg.eventoMinPct} onchange={(e) => salvar({ eventoMinPct: Number(e.currentTarget.value) })} />
            {$t('auto.evento_b')}</label>
          <label class="check" title={$t('auto.boost_dica')}><input type="checkbox" checked={cfg.autoBoostXp} onchange={(e) => salvar({ autoBoostXp: e.currentTarget.checked })} /> {$t('auto.boost')}</label>
          {#if cfg.autoBoostXp && !temRegraXp}<span class="mudo aviso">{$t('auto.boost_sem_regra')}</span>{/if}
        </div>
      {/if}
    {/if}
```

No `<style>`: `.aviso { color: var(--aviso, #ffb02e); }`

`salvar({ eventoMinPct })` passa por `normalizarAutoHunt` (corrige a %) e grava o parcial; o main funde por campo
(`mesclarAutoHunt` já trata os campos novos via `sanitizarParcial`).

- [ ] **Step 3: Verify**

Run: `npm run typecheck` → 0 erros e 0 avisos. Run: `npx vitest run tests/renderer` → PASS (o teste de i18n confere
as duas línguas).

- [ ] **Step 4: Commit**

```bash
git add src/renderer/components/AutoHunt.svelte src/renderer/lib/i18n.ts
git commit -m "feat: editor do Auto Hunt inteligente e do AutoBoost XP"
```

---

### Task 4: O evento chega ao farm (`BuffsConta.xpAte`)

**Files:**
- Modify: `src/shared/observador-plataformas.ts`, `src/shared/buffs.ts`, `src/shared/evento-xp.ts`, `src/main/index.ts`
- Test: `tests/shared/buffs.test.ts`, `tests/shared/evento-xp.test.ts`

**Interfaces:**
- Consumes: `eventoXpDoJogo`, `EventoXp`, `normalizarAutoHunt`, `CHAVE_AUTO_HUNT` (Task 1).
- Produces:
  - `DadosPlataformas.evento?: EventoXp`
  - `BuffsConta.xpAte?: number` (epoch ms: até quando o buff de XP deve durar por causa do evento)
  - `xpAtePorConta(d: { contaId: string; plataforma: Plataforma; perfis: Profile[]; leituras: Record<string, DadosPlataformas>; cfgs: Record<string, unknown>; agora: number }): number | undefined`

- [ ] **Step 1: Write the failing tests**

Em `tests/shared/buffs.test.ts`, dentro do `describe('sanearPlataformas')`:

```ts
  it('lê o evento de XP ativo (pct e fim) junto das plataformas', () => {
    const r = sanearPlataformas({ twitch: { bonus: {} }, evento: { xpTreinadorPct: 100, xpPokemonPct: 100, terminaEm: AGORA + H } }, AGORA)!
    expect(r.evento).toEqual({ pct: 100, terminaEm: AGORA + H })
    expect(sanearPlataformas({ twitch: { bonus: {} }, evento: { xpPokemonPct: 50, terminaEm: AGORA - 1 } }, AGORA)!.evento).toBeUndefined()
  })
```

Em `tests/shared/evento-xp.test.ts`:

```ts
import { xpAtePorConta } from '../../src/shared/evento-xp'
import type { Profile } from '../../src/shared/types'

describe('xpAtePorConta', () => {
  const H = 3_600_000
  const perfil = (id: string, extra: Partial<Profile> = {}) => ({ id, ligado: true, twitchId: 'tw1', ...extra }) as Profile
  const leitura = (pct: number, fim: number) => ({ lidoEm: AGORA, twitch: { fim: {}, minutos: 60, parceiros: [] }, evento: { pct, terminaEm: fim } })
  const cfg = { trocarHunt: true, inteligente: true, autoBoostXp: true, eventoMinPct: 50 }
  const base = { contaId: 'tw1', plataforma: 'twitch' as const, agora: AGORA }

  it('evento >= X% numa conta com AutoBoost: o fim do evento', () => {
    expect(xpAtePorConta({ ...base, perfis: [perfil('p1')], leituras: { p1: leitura(100, AGORA + 2 * H) }, cfgs: { p1: cfg } })).toBe(AGORA + 2 * H)
  })
  it('abaixo de X%, sem AutoBoost, sem inteligente, sem trocar hunt, desligada ou de outra conta: nada', () => {
    const l = { p1: leitura(40, AGORA + H) }
    expect(xpAtePorConta({ ...base, perfis: [perfil('p1')], leituras: l, cfgs: { p1: cfg } })).toBeUndefined()
    const l2 = { p1: leitura(100, AGORA + H) }
    for (const c of [{ ...cfg, autoBoostXp: false }, { ...cfg, inteligente: false }, { ...cfg, trocarHunt: false }]) {
      expect(xpAtePorConta({ ...base, perfis: [perfil('p1')], leituras: l2, cfgs: { p1: c } })).toBeUndefined()
    }
    expect(xpAtePorConta({ ...base, perfis: [perfil('p1', { ligado: false })], leituras: l2, cfgs: { p1: cfg } })).toBeUndefined()
    expect(xpAtePorConta({ ...base, perfis: [perfil('p1', { twitchId: 'outra' })], leituras: l2, cfgs: { p1: cfg } })).toBeUndefined()
  })
  it('evento vencido desde a leitura: nada; várias contas: o maior fim', () => {
    expect(xpAtePorConta({ ...base, perfis: [perfil('p1')], leituras: { p1: leitura(100, AGORA - 1) }, cfgs: { p1: cfg } })).toBeUndefined()
    expect(xpAtePorConta({ ...base, perfis: [perfil('p1'), perfil('p2')], leituras: { p1: leitura(100, AGORA + H), p2: leitura(100, AGORA + 3 * H) }, cfgs: { p1: cfg, p2: cfg } })).toBe(AGORA + 3 * H)
  })
  it('kick usa o kickId do perfil', () => {
    expect(xpAtePorConta({ ...base, contaId: 'k1', plataforma: 'kick', perfis: [perfil('p1', { twitchId: undefined, kickId: 'k1' })], leituras: { p1: leitura(100, AGORA + H) }, cfgs: { p1: cfg } })).toBe(AGORA + H)
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/shared/buffs.test.ts tests/shared/evento-xp.test.ts`
Expected: FAIL (`r.evento` undefined; `xpAtePorConta` não existe).

- [ ] **Step 3: Implement**

`src/shared/buffs.ts`:
- `import { eventoXpDoJogo, type EventoXp } from './evento-xp'`
- `export interface DadosPlataformas { lidoEm: number; twitch?: PlataformaJogo; kick?: PlataformaJogo; evento?: EventoXp }`
- `export interface BuffsConta { fim: Partial<Record<TipoBuff, number>>; minutos: number; lidoEm: number; xpAte?: number }`
  com o comentário: `/** xpAte: o evento de XP pede o buff de XP até esta hora (AutoBoost; ver evento-xp.ts). */`
- em `sanearPlataformas`, antes do `return r`:

```ts
  const evento = eventoXpDoJogo(o.evento, agora)
  if (evento) r.evento = evento
```

(`evento-xp.ts` não importa `buffs.ts`, então não há ciclo.)

`src/shared/evento-xp.ts`, no fim:

```ts
import type { DadosPlataformas } from './buffs'
import type { Plataforma, Profile } from './types'
import { normalizarAutoHunt } from './auto-hunt'

/**
 * AutoBoost: até quando o buff de XP desta conta de stream deve durar. Entre as contas de jogo ligadas que a usam
 * com Trocar de hunt + Auto Hunt inteligente + AutoBoost e evento lido >= eventoMinPct, o maior fim. `cfgs`:
 * `hub_auto_hunt` cru de cada perfil.
 */
export function xpAtePorConta(d: { contaId: string; plataforma: Plataforma; perfis: Profile[]; leituras: Record<string, DadosPlataformas>; cfgs: Record<string, unknown>; agora: number }): number | undefined {
  let ate: number | undefined
  for (const p of d.perfis) {
    if (!p.ligado || (d.plataforma === 'twitch' ? p.twitchId : p.kickId) !== d.contaId) continue
    const c = normalizarAutoHunt(d.cfgs[p.id])
    const ev = d.leituras[p.id]?.evento
    if (!c.trocarHunt || !c.inteligente || !c.autoBoostXp || !ev || ev.terminaEm <= d.agora || ev.pct < c.eventoMinPct) continue
    if (ate === undefined || ev.terminaEm > ate) ate = ev.terminaEm
  }
  return ate
}
```

(Os `import` ficam no topo do arquivo, junto dos outros; mover para lá ao colar.)

`src/shared/observador-plataformas.ts`:
- no `entregar`, trocar a montagem do recorte:

```ts
    const ev = eu.evento && typeof eu.evento === 'object'
      ? { xpTreinadorPct: eu.evento.xpTreinadorPct, xpPokemonPct: eu.evento.xpPokemonPct, terminaEm: eu.evento.terminaEm }
      : undefined
    const s = JSON.stringify({ twitch: recorte(eu.twitch, 'login'), kick: recorte(eu.kick, 'slug'), evento: ev })
```

- atualizar o comentário do topo: "De `eu` só sai o recorte de `twitch`, `kick` e do evento de XP (`evento`)".

`src/main/index.ts`, em `enviarBuffs` (o `storeModulos` já existe acima):
- `import { xpAtePorConta } from '../shared/evento-xp'` e `import { CHAVE_AUTO_HUNT } from '../shared/auto-hunt'`
  (conferir se já não estão importados).
- trocar o corpo do `for`:

```ts
    for (const c of store.dados.contas) {
      const perfis = store.dados.perfis.filter((p) => p.ligado && (c.plataforma === 'twitch' ? p.twitchId : p.kickId) === c.id)
      const lidas = perfis.map((p) => leituras[p.id]).filter((x) => x !== undefined)
      const lidos = buffsDaConta(lidas, c.plataforma)
      const cfgs = Object.fromEntries(perfis.map((p) => [p.id, storeModulos.get(p.id, CHAVE_AUTO_HUNT)[CHAVE_AUTO_HUNT]]))
      const xpAte = xpAtePorConta({ contaId: c.id, plataforma: c.plataforma, perfis, leituras, cfgs, agora: Date.now() })
      const buffs = lidos && xpAte !== undefined ? { ...lidos, xpAte } : lidos
      const s = JSON.stringify(buffs ?? null)
      if (!forcar && (ultimosBuffs.get(c.id) ?? 'null') === s) continue
      ultimosBuffs.set(c.id, s)
      farm.enviar({ t: 'buffs', contaId: c.id, buffs })
    }
```

- logo depois do `estatisticas.on('plataformas', ...)`, reenviar quando a config do Auto Hunt mudar:

```ts
  // AutoBoost ligado/desligado ou % mudada no editor: o alvo do buff de XP muda junto.
  storeModulos.on('mudou', (_perfilId: string, changes: Record<string, unknown>) => { if (CHAVE_AUTO_HUNT in (changes ?? {})) enviarBuffs() })
```

(Conferir a assinatura do evento `mudou` na linha ~233 de `index.ts`: `(perfilId, changes)`.)

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run tests/shared/buffs.test.ts tests/shared/evento-xp.test.ts` → PASS. Run: `npm run typecheck` → 0/0.

- [ ] **Step 5: Commit**

```bash
git add src/shared/observador-plataformas.ts src/shared/buffs.ts src/shared/evento-xp.ts src/main/index.ts tests/shared/buffs.test.ts tests/shared/evento-xp.test.ts
git commit -m "feat: evento de XP do jogo chega ao farm como prazo do buff de XP"
```

---

### Task 5: Farm troca até o fim do evento; regra "Só durante evento de XP"

**Files:**
- Modify: `src/shared/types.ts`, `src/farm/redeem/elegivel.ts`, `src/farm/redeem/redeemer.ts`,
  `src/renderer/components/RegrasTroca.svelte`, `src/renderer/lib/i18n.ts`
- Test: `tests/farm/elegivel.test.ts`, `tests/farm/redeemer.test.ts`

**Interfaces:**
- Consumes: `BuffsConta.xpAte` (Task 4).
- Produces: `RegraTroca.soEvento?: boolean`; `avaliar({ ..., eventoXpAte?: number })`; `Motivo` ganha `'fora_evento'`;
  `regraDeBuff(r)` = `!!r.buff && ((r.manterHoras ?? 0) > 0 || (r.buff === 'xp' && !!r.soEvento))`.

- [ ] **Step 1: Write the failing tests**

Em `tests/farm/elegivel.test.ts`:

```ts
describe('avaliar — evento de XP (AutoBoost)', () => {
  const H = 3_600_000
  const xp = { ...regra, buff: 'xp' as const }
  it('com evento, o alvo é o maior entre manter X h e o que falta do evento', () => {
    const r = { ...xp, manterHoras: 1 }
    expect(avaliar({ ...base, regra: r, buffRestanteMs: 2 * H, eventoXpAte: base.agora + 3 * H })).toEqual({ ok: true })
    expect(avaliar({ ...base, regra: r, buffRestanteMs: 3 * H, eventoXpAte: base.agora + 3 * H })).toEqual({ ok: false, motivo: 'buff_cheio' })
    expect(avaliar({ ...base, regra: { ...xp, manterHoras: 5 }, buffRestanteMs: 4 * H, eventoXpAte: base.agora + 3 * H })).toEqual({ ok: true })
  })
  it('só durante evento: fora dele não troca; no evento troca até cobrir o fim', () => {
    const r = { ...xp, soEvento: true }
    expect(avaliar({ ...base, regra: r, buffRestanteMs: 0 })).toEqual({ ok: false, motivo: 'fora_evento' })
    expect(avaliar({ ...base, regra: r, buffRestanteMs: 0, eventoXpAte: base.agora - 1 })).toEqual({ ok: false, motivo: 'fora_evento' })
    expect(avaliar({ ...base, regra: r, buffRestanteMs: 0.5 * H, eventoXpAte: base.agora + H })).toEqual({ ok: true })
    expect(avaliar({ ...base, regra: r, buffRestanteMs: H, eventoXpAte: base.agora + H })).toEqual({ ok: false, motivo: 'buff_cheio' })
    expect(avaliar({ ...base, regra: r, buffRestanteMs: undefined, eventoXpAte: base.agora + H })).toEqual({ ok: false, motivo: 'buff_desconhecido' })
  })
  it('regra XP sem mínimo nem só-evento continua "sempre"; buff de outro tipo ignora o evento', () => {
    expect(avaliar({ ...base, regra: xp, buffRestanteMs: undefined, eventoXpAte: base.agora + H })).toEqual({ ok: true })
    const shiny = { ...regra, buff: 'shiny' as const, manterHoras: 1 }
    expect(avaliar({ ...base, regra: shiny, buffRestanteMs: H, eventoXpAte: base.agora + 5 * H })).toEqual({ ok: false, motivo: 'buff_cheio' })
  })
})
```

Em `tests/farm/redeemer.test.ts`, no `describe('Redeemer — extras')`, um teste que passe `buffs` com `xpAte`. Usar
`montar2` acrescentando a opção `buffs` ao objeto do construtor (editar `montar2`: novo campo `o.buffs?: () => any` e
`buffs: o.buffs` no `new Redeemer`):

```ts
  it('AutoBoost: regra só-evento troca até o buff cobrir o fim do evento (60 min por troca)', async () => {
    const H = 3_600_000
    const T0 = 1_700_000_000_000 // o início do RelogioFalso: a leitura precisa ser "fresca" (< 15 min)
    const t = montar2({ saldo: 10_000, regras: [{ ...regra, buff: 'xp', soEvento: true }],
      buffs: () => ({ fim: {}, minutos: 60, lidoEm: T0, xpAte: T0 + 2.5 * H }) })
    t.red.gatilho(); await t.r.avancar(60_000)
    expect(t.trocador.trocar).toHaveBeenCalledTimes(3) // 0 → 1 h → 2 h → 3 h ≥ 2,5 h
  })
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/farm/elegivel.test.ts tests/farm/redeemer.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

`src/shared/types.ts`, em `RegraTroca`, depois de `manterHoras?: number`:

```ts
  /** Buff XP: só troca durante um evento de XP com AutoBoost (até cobrir o fim do evento). */
  soEvento?: boolean
```

`src/farm/redeem/elegivel.ts`:
- `Motivo` ganha `| 'fora_evento'` (depois de `'limite_dia'`); `TEXTO_MOTIVO.fora_evento = 'só durante evento de XP'`.
- `regraDeBuff`:

```ts
/** Regra que só troca enquanto o buff do jogo estiver abaixo de um alvo (X horas e/ou o fim do evento de XP). */
export const regraDeBuff = (r: RegraTroca): boolean => !!r.buff && ((r.manterHoras ?? 0) > 0 || (r.buff === 'xp' && !!r.soEvento))
```

- `avaliar` ganha `eventoXpAte?: number` no parâmetro (comentário: "fim do evento de XP com AutoBoost, se houver")
  e o bloco do buff vira:

```ts
  const eventoMs = regra.buff === 'xp' && d.eventoXpAte !== undefined && d.eventoXpAte > d.agora ? d.eventoXpAte - d.agora : 0
  if (regra.buff === 'xp' && regra.soEvento && !eventoMs) return nao('fora_evento')
  if (regraDeBuff(regra)) {
    if (d.buffRestanteMs === undefined) return nao('buff_desconhecido')
    const alvo = Math.max((regra.manterHoras ?? 0) * 3_600_000, eventoMs)
    if (d.buffRestanteMs >= alvo) return nao('buff_cheio')
  }
```

(o `fora_evento` fica depois do `limite_dia` e antes do bloco do buff.)

`src/farm/redeem/redeemer.ts`, em `trocarEnquantoElegivel`, no `avaliar(...)` acrescentar
`eventoXpAte: this.d.buffs?.()?.xpAte`.

`RegrasTroca.svelte`, no bloco `{#if r.buff}`, depois do `<label>` de `manter_horas`:

```svelte
          {#if r.buff === 'xp'}
            <label class="check" title={$t('regras.so_evento_dica')}><input type="checkbox" checked={!!r.soEvento} onchange={(e) => alterar(r.id, { soEvento: e.currentTarget.checked || undefined })} /> {$t('regras.so_evento')}</label>
          {/if}
```

i18n `pt`: `'regras.so_evento': 'Só durante evento de XP'`, `'regras.so_evento_dica': 'Fora de um evento de XP não gasta pontos. Com o AutoBoost XP ligado na conta do jogo, troca até o buff cobrir o fim do evento.'`
i18n `en`: `'regras.so_evento': 'Only during XP events'`, `'regras.so_evento_dica': 'Outside an XP event it spends no points. With XP AutoBoost on in the game account, redeems until the buff covers the end of the event.'`

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run tests/farm` → PASS. Run: `npm run typecheck` → 0/0.

- [ ] **Step 5: Commit**

```bash
git add src/shared/types.ts src/farm/redeem/elegivel.ts src/farm/redeem/redeemer.ts src/renderer/components/RegrasTroca.svelte src/renderer/lib/i18n.ts tests/farm/elegivel.test.ts tests/farm/redeemer.test.ts
git commit -m "feat: AutoBoost XP resgata até o fim do evento e regra só durante evento"
```

---

### Task 6: Regra de troca para todos os canais da conta

**Files:**
- Modify: `src/shared/recompensas.ts`, `src/farm/redeem/redeemer.ts`, `src/farm/index.ts`,
  `src/renderer/components/RegrasTroca.svelte`, `src/renderer/lib/i18n.ts`
- Test: `tests/shared/recompensas.test.ts`, `tests/farm/redeemer.test.ts`

**Interfaces:**
- Produces: `CANAL_TODOS = '*'`; `casarRecompensa(lista: Recompensa[], regra: Pick<RegraTroca, 'canal' | 'rewardId' | 'rewardTitulo'>): Recompensa | undefined`;
  `Redeemer` dep nova opcional `canais?: () => string[]`.

- [ ] **Step 1: Write the failing tests**

Em `tests/shared/recompensas.test.ts`:

```ts
import { CANAL_TODOS, casarRecompensa } from '../../src/shared/recompensas'

describe('casarRecompensa', () => {
  const lista = [
    { id: 'a1', titulo: 'PokeIdle  +50% XP (1 h)', custo: 1000, ativa: true, pausada: false, emEstoque: true, pedeTexto: false },
    { id: 'a2', titulo: 'Shiny', custo: 500, ativa: true, pausada: false, emEstoque: true, pedeTexto: false }
  ]
  it('canal fixo: pelo id', () => {
    expect(casarRecompensa(lista, { canal: 'c', rewardId: 'a2', rewardTitulo: 'outro nome' })?.id).toBe('a2')
  })
  it('todos os canais: pelo título, sem diferenciar maiúsculas nem espaços', () => {
    expect(casarRecompensa(lista, { canal: CANAL_TODOS, rewardId: 'zz', rewardTitulo: ' pokeidle +50% xp (1 H) ' })?.id).toBe('a1')
    expect(casarRecompensa(lista, { canal: CANAL_TODOS, rewardId: 'a2', rewardTitulo: 'Nada' })).toBeUndefined()
  })
})
```

Em `tests/farm/redeemer.test.ts` (novo `describe`):

```ts
describe('Redeemer — regra para todos os canais', () => {
  it('percorre os canais da conta, acha a recompensa pelo nome e usa o saldo de cada um', async () => {
    const r = new RelogioFalso(); const msgs: any[] = []
    const saldos: Record<string, number> = { a: 1000, b: 0, c: 2000 }
    const recs: Record<string, any[]> = {
      a: [{ ...rec, id: 'RA' }], b: [{ ...rec, id: 'RB' }], c: [{ ...rec, id: 'RC', titulo: 'POKÉBOLA' }]
    }
    const trocador = { trocar: vi.fn(async (canal: string) => { saldos[canal] -= 1000; return { ok: true } }) }
    const atualizar = vi.fn(async () => {})
    const red = new Redeemer({ contaId: 'c1', relogio: r, emitir: (m) => msgs.push(m), trocador, saldo: (c) => saldos[c],
      recompensas: (c) => recs[c] ?? [], atualizarRecompensas: atualizar, regras: () => [{ ...regra, canal: '*', rewardId: 'RA' }],
      podeTrocar: () => true, rnd: () => 0, canais: () => ['a', 'b', 'c'] })
    red.gatilho(); await r.avancar(60_000)
    expect(trocador.trocar.mock.calls.map((c) => c[0])).toEqual(['a', 'c', 'c'])
    expect(atualizar.mock.calls.map((c) => c[0])).toEqual(['a', 'c']) // b sem saldo para o custo conhecido: nem atualiza
    expect(msgs.filter((m) => m.evento?.tipo === 'troca_ok').map((m) => m.evento.canal)).toEqual(['a', 'c', 'c'])
  })
  it('para nos outros canais quando o motivo é da regra (buff cheio)', async () => {
    const r = new RelogioFalso()
    const trocador = { trocar: vi.fn(async () => ({ ok: true })) }
    const red = new Redeemer({ contaId: 'c1', relogio: r, emitir: () => {}, trocador, saldo: () => 9999,
      recompensas: () => [rec], atualizarRecompensas: async () => {}, podeTrocar: () => true, rnd: () => 0,
      regras: () => [{ ...regra, canal: '*', buff: 'xp', manterHoras: 1 }], canais: () => ['a', 'b'],
      buffs: () => ({ fim: {}, minutos: 60, lidoEm: 1_700_000_000_000 }) }) // início do RelogioFalso
    red.gatilho(); await r.avancar(60_000)
    expect(trocador.trocar).toHaveBeenCalledTimes(1) // a troca em "a" encheu o buff: "b" não troca
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/shared/recompensas.test.ts tests/farm/redeemer.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

`src/shared/recompensas.ts` (acrescentar; importar `RegraTroca` de `./types` se ainda não estiver):

```ts
/** Canal de regra que vale para todos os canais da conta de stream. */
export const CANAL_TODOS = '*'

const tituloNorm = (s: string) => s.toLowerCase().trim().replace(/\s+/g, ' ')

/** A recompensa da regra na lista do canal: pelo id (canal fixo) ou pelo título (todos os canais). */
export function casarRecompensa(lista: Recompensa[], regra: Pick<RegraTroca, 'canal' | 'rewardId' | 'rewardTitulo'>): Recompensa | undefined {
  if (regra.canal !== CANAL_TODOS) return lista.find((x) => x.id === regra.rewardId)
  const alvo = tituloNorm(regra.rewardTitulo)
  return lista.find((x) => tituloNorm(x.titulo) === alvo)
}
```

`src/farm/redeem/redeemer.ts`:
- import: `import { CANAL_TODOS, casarRecompensa } from '../../shared/recompensas'`
- dep nova no construtor: `/** Canais da conta, na ordem de prioridade (regra para todos os canais). */ canais?: () => string[]`
- constante no topo do arquivo: 

```ts
/** Motivos que valem para a regra toda: numa regra de todos os canais, não adianta tentar o próximo canal. */
const MOTIVOS_DA_REGRA = new Set<Motivo>(['regra_inativa', 'sem_vinculo', 'limite_dia', 'buff_desconhecido', 'buff_cheio', 'fora_evento'])
```

- `passada()` troca o corpo do `for (const regra of regras)` por:

```ts
    for (const regra of regras) {
      if (this.parado || this.bloqueado) return
      if (!regra.ativa || this.desativadas.has(regra.id)) continue
      const todos = regra.canal === CANAL_TODOS
      const canais = todos ? (this.d.canais?.() ?? []).map(norm) : [norm(regra.canal)]
      for (const canal of canais) {
        if (todos) {
          // Canal sem saldo para o custo já conhecido da recompensa: nem busca a lista (10 canais = 10 buscas).
          const conhecida = casarRecompensa(this.d.recompensas(canal), regra)
          const s = this.d.saldo(canal)
          if (conhecida && s !== undefined && s < conhecida.custo) continue
        }
        if (!atualizados.has(canal)) {
          atualizados.add(canal)
          try {
            await this.d.atualizarRecompensas(canal)
            this.pendente.delete(canal) // saldo fresco da plataforma: a estimativa não vale mais
          } catch { /* usa o que já tem */ }
          if (this.parado) return
        }
        const motivo = await this.trocarEnquantoElegivel(regra, canal)
        if (todos && motivo && MOTIVOS_DA_REGRA.has(motivo)) break
      }
    }
```

- `trocarEnquantoElegivel` passa a devolver `Promise<Motivo | undefined>`: trocar `const rec = this.d.recompensas(canal).find((x) => x.id === regra.rewardId)`
  por `const rec = casarRecompensa(this.d.recompensas(canal), regra)`; trocar
  `if (!av.ok) { this.pulo(regra, canal, av.motivo); return }` por `if (!av.ok) { this.pulo(regra, canal, av.motivo); return av.motivo }`;
  os outros `return` seguem sem valor (`undefined`).
- `pulo` deduplica por regra **e canal** (numa regra `'*'` cada canal tem o seu motivo):

```ts
  private pulo(regra: RegraTroca, canal: string, motivo: Motivo): void {
    const chave = regra.canal === CANAL_TODOS ? `${regra.id}|${canal}` : regra.id
    if (this.ultimoMotivo.get(chave) === motivo) return
    this.ultimoMotivo.set(chave, motivo)
    evento(this.d.emitir, { tipo: 'troca_pulada', texto: `${regra.rewardTitulo}: ${TEXTO_MOTIVO[motivo]}`, contaId: this.d.contaId, canal })
  }
```

`src/farm/index.ts`, no `new Redeemer({...})`, acrescentar:

```ts
    canais: () => (cfg(id)?.canais ?? []).filter((c) => c.ativo).map((c) => c.slug),
```

`RegrasTroca.svelte`:
- `import { CANAL_TODOS, porCustoCrescente } from '../../shared/recompensas'` (trocar o import atual).
- estado novo: `let todos = $state(false)`
- em `escolher`: `const c = todos ? CANAL_TODOS : canal.trim().toLowerCase()`
- na linha de cada regra, trocar `<span class="mudo">{r.canal}</span>` por:

```svelte
        <span class="mudo">{r.canal === CANAL_TODOS ? $t('regras.todos_canais') : r.canal}</span>
```

  e, na segunda `.linha` da regra (a do modo), acrescentar:

```svelte
        <label class="check" title={$t('regras.todos_dica')}><input type="checkbox" checked={r.canal === CANAL_TODOS}
          onchange={(e) => alterar(r.id, { canal: e.currentTarget.checked ? CANAL_TODOS : (conta?.canais[0]?.slug ?? r.canal) })} /> {$t('regras.todos_canais')}</label>
```

- no bloco `adicionando`, depois do `<datalist>`:

```svelte
        <label class="check" title={$t('regras.todos_dica')}><input type="checkbox" bind:checked={todos} /> {$t('regras.todos_canais')}</label>
```

i18n `pt`: `'regras.todos_canais': 'Todos os canais'`, `'regras.todos_dica': 'Vale para todos os canais desta conta: a recompensa é achada pelo nome em cada um (busque a lista em qualquer canal). O máx. por dia conta o total.'`
i18n `en`: `'regras.todos_canais': 'All channels'`, `'regras.todos_dica': 'Applies to every channel of this account: the reward is matched by name in each one (fetch the list on any channel). The daily max counts the total.'`

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run tests/shared/recompensas.test.ts tests/farm` → PASS. Run: `npm run typecheck` → 0/0.

- [ ] **Step 5: Commit**

```bash
git add src/shared/recompensas.ts src/farm/redeem/redeemer.ts src/farm/index.ts src/renderer/components/RegrasTroca.svelte src/renderer/lib/i18n.ts tests/shared/recompensas.test.ts tests/farm/redeemer.test.ts
git commit -m "feat: regra de troca para todos os canais da conta"
```

---

### Task 7: Zerar sessão no main (script, estatísticas, serviço e IPC)

**Files:**
- Create: `src/shared/zerar-sessao.ts`, `src/main/zerar-sessao.ts`
- Modify: `src/shared/types.ts`, `games/pokeidle.json`, `src/main/estatisticas.ts`, `src/shared/ipc.ts`,
  `src/main/ipc-handlers.ts`, `src/main/index.ts`, `src/renderer/lib/api.ts`
- Test: `tests/shared/zerar-sessao.test.ts`, `tests/main/zerar-sessao.test.ts`, `tests/main/estatisticas.test.ts`

**Interfaces:**
- Produces:
  - `interface SeletoresReset { abrir: string; painel: string; botao: string; eco?: string }`
  - `Game.sessao.reset?: SeletoresReset`
  - `type ResultadoZerar = 'ok' | 'espera' | 'sem_botao' | 'pulada'`
  - `scriptZerarSessao(s: SeletoresReset): string` (expressão JS que devolve `Promise<ResultadoZerar>`)
  - `EstatisticasJogo.zerar(perfilId: string): void`
  - `zerarSessoes(d: DepsZerar, perfilIds?: string[]): Promise<Record<string, ResultadoZerar>>`
  - `IPC.zerarSessao = 'hub:zerarSessao'`; `api.zerarSessao(perfilIds?: string[]): Promise<Record<string, ResultadoZerar>>`

- [ ] **Step 1: Write the failing tests**

`tests/shared/zerar-sessao.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { scriptZerarSessao, type ResultadoZerar } from '../../src/shared/zerar-sessao'

const SEL = { abrir: '#cena-sessao', painel: '#sessao-painel', botao: '#sessao-reset', eco: '.eco-reset' }

/** Imita o painel de sessão do PokeIdle: o botão de reset só existe com o painel montado (pintarSessao). */
function jogoFalso(o: { aberto?: boolean; bloqueado?: boolean; semCena?: boolean; eco?: boolean } = {}) {
  const cliques: string[] = []
  let aberto = !!o.aberto
  let montado = aberto
  const painel = { classList: { contains: (c: string) => c === 'hidden' && !aberto } }
  const botao = { get disabled() { return !!o.bloqueado }, click: () => { cliques.push('reset') } }
  const cena = { click: () => { cliques.push('cena'); aberto = !aberto; if (aberto) montado = true } }
  const eco = { click: () => { cliques.push('eco') } }
  const document = {
    querySelector: (s: string) =>
      s === SEL.abrir ? (o.semCena ? null : cena)
      : s === SEL.painel ? (o.semCena ? null : painel)
      : s === SEL.botao ? (montado ? botao : null)
      : s === SEL.eco ? (o.eco ? eco : null) : null
  }
  const rodar = () => new Function('document', `return ${scriptZerarSessao(SEL)}`)(document) as Promise<ResultadoZerar>
  return { rodar, cliques, aberto: () => aberto }
}

describe('scriptZerarSessao', () => {
  it('painel fechado: abre, zera e fecha de novo', async () => {
    const j = jogoFalso()
    expect(await j.rodar()).toBe('ok')
    expect(j.cliques).toEqual(['cena', 'reset', 'cena'])
    expect(j.aberto()).toBe(false)
  })
  it('painel aberto: só zera e deixa aberto', async () => {
    const j = jogoFalso({ aberto: true })
    expect(await j.rodar()).toBe('ok')
    expect(j.cliques).toEqual(['reset'])
  })
  it('reset bloqueado (5 s do jogo): espera, sem clicar, e fecha o que abriu', async () => {
    const j = jogoFalso({ bloqueado: true })
    expect(await j.rodar()).toBe('espera')
    expect(j.cliques).toEqual(['cena', 'cena'])
  })
  it('Modo Economia (sem a cena): usa o reset do placar', async () => {
    const j = jogoFalso({ semCena: true, eco: true })
    expect(await j.rodar()).toBe('ok')
    expect(j.cliques).toEqual(['eco'])
  })
  it('jogo sem nada disso: sem_botao', async () => {
    expect(await jogoFalso({ semCena: true }).rodar()).toBe('sem_botao')
  })
})
```

Em `tests/main/estatisticas.test.ts`:

```ts
  it('zerar limpa as amostras e a base de níveis da conta', () => {
    let agora = 0
    const e = new EstatisticasJogo(() => agora)
    e.registrar('p1', 'sessao-hunt:', [entrada('bogo', 60 * M, 1000)], 'Bogo', '10')
    agora = M
    e.registrar('p1', 'sessao-hunt:', [entrada('bogo', 61 * M, 1100)], 'Bogo', '12')
    expect(e.resumo().p1.niveisSessao).toBe(2)
    const mudou = vi.fn(); e.on('mudou', mudou)
    e.zerar('p1')
    expect(e.resumo().p1).toBeUndefined()
    expect(mudou).toHaveBeenCalledTimes(1)
    agora = 2 * M
    e.registrar('p1', 'sessao-hunt:', [entrada('bogo', 0.5 * M, 0)], 'Bogo', '12')
    expect(e.resumo().p1.niveisSessao).toBe(0)
    e.zerar('nenhum') // conta desconhecida: nada
  })
```

`tests/main/zerar-sessao.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest'
import { zerarSessoes } from '../../src/main/zerar-sessao'

const reset = { abrir: '#a', painel: '#p', botao: '#b' }
function deps(o: { estados?: Record<string, string>; resultado?: string; semView?: string[] } = {}) {
  const perfis = [
    { id: 'p1', gameId: 'pokeidle', ligado: true }, { id: 'p2', gameId: 'pokeidle', ligado: true },
    { id: 'p3', gameId: 'onepiece', ligado: true }, { id: 'p4', gameId: 'pokeidle', ligado: false }
  ]
  const executar = vi.fn(async () => o.resultado ?? 'ok')
  const zerar = vi.fn()
  const registrar = vi.fn()
  const d = {
    perfis: () => perfis as any[],
    catalogo: [{ id: 'pokeidle', sessao: { prefixo: 'x', reset } }, { id: 'onepiece', sessao: { prefixo: 'y' } }] as any[],
    estados: () => o.estados ?? { p1: 'conectada', p2: 'voltou_sozinha', p3: 'conectada' },
    executar: (perfilId: string) => (o.semView?.includes(perfilId) ? undefined : executar),
    zerarEstatisticas: zerar, registrar
  }
  return { d, executar, zerar, registrar }
}

describe('zerarSessoes', () => {
  it('sem lista: todas as contas ligadas de jogo com reset; só zera as estatísticas das que deram ok', async () => {
    const t = deps()
    expect(await zerarSessoes(t.d)).toEqual({ p1: 'ok', p2: 'ok' })
    expect(t.zerar.mock.calls.map((c) => c[0])).toEqual(['p1', 'p2'])
    expect(t.registrar).toHaveBeenCalledWith(expect.objectContaining({ tipo: 'info', texto: 'Sessão de hunt zerada (2 contas)' }))
  })
  it('conta desconectada ou sem página: pulada; resultado do jogo repassado', async () => {
    const t = deps({ estados: { p1: 'sem_conexao', p2: 'conectada' }, resultado: 'espera' })
    expect(await zerarSessoes(t.d, ['p1', 'p2'])).toEqual({ p1: 'pulada', p2: 'espera' })
    expect(t.zerar).not.toHaveBeenCalled()
    expect(t.registrar).not.toHaveBeenCalled()
    const t2 = deps({ semView: ['p1'] })
    expect(await zerarSessoes(t2.d, ['p1'])).toEqual({ p1: 'pulada' })
  })
  it('ignora id desconhecido, de jogo sem reset ou desligado; erro do script = pulada', async () => {
    const t = deps()
    expect(await zerarSessoes(t.d, ['p3', 'p4', 'xx'])).toEqual({})
    t.executar.mockRejectedValueOnce(new Error('página recarregando'))
    expect(await zerarSessoes(t.d, ['p1'])).toEqual({ p1: 'pulada' })
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/shared/zerar-sessao.test.ts tests/main/zerar-sessao.test.ts tests/main/estatisticas.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

`src/shared/zerar-sessao.ts`:

```ts
// Zerar a sessão de hunt pelos botões do próprio jogo (PokeIdle 1.537: `#cena-sessao` abre o painel, que só é
// montado aberto; nele, `#sessao-reset` → resetarSessao(), bloqueado por 5 s depois de cada uso). No Modo Economia o
// placar tem o próprio `.eco-reset`. Gravar o localStorage direto não serve: o jogo regrava a sessão da memória.
// Clique de DOM não depende de quadros: funciona com a conta oculta.

export interface SeletoresReset { abrir: string; painel: string; botao: string; eco?: string }
export type ResultadoZerar = 'ok' | 'espera' | 'sem_botao' | 'pulada'

/** Expressão JS (para executeJavaScript na página da conta) que devolve Promise<ResultadoZerar>. */
export function scriptZerarSessao(s: SeletoresReset): string {
  return `(async () => {
  const S = ${JSON.stringify(s)};
  const q = (sel) => (sel ? document.querySelector(sel) : null);
  const cena = q(S.abrir);
  const painel = q(S.painel);
  if (!cena || !painel) {
    const eco = q(S.eco);
    if (!eco) return 'sem_botao';
    eco.click();
    return 'ok';
  }
  const estavaAberto = !painel.classList.contains('hidden');
  if (!estavaAberto) cena.click();
  let r = 'sem_botao';
  const botao = q(S.botao);
  if (botao) {
    if (botao.disabled) r = 'espera';
    else { botao.click(); r = 'ok'; }
  }
  if (!estavaAberto) cena.click();
  return r;
})()`
}
```

`src/shared/types.ts`, no `Game.sessao` (linha ~19), acrescentar o campo e o import:

```ts
import type { SeletoresReset } from './zerar-sessao'
...
  sessao?: { prefixo: string; seletorNick?: string; seletorNivel?: string; plataformas?: boolean; reset?: SeletoresReset }
```

`games/pokeidle.json`, no objeto `sessao`, acrescentar:

```json
"reset": { "abrir": "#cena-sessao", "painel": "#sessao-painel", "botao": "#sessao-reset", "eco": ".eco-reset" }
```

`src/main/games/catalog.ts`, na validação do `sessao` (linha ~30), acrescentar à condição do `if` que recusa:

```ts
        (o.reset !== undefined && !resetValido(o.reset)) ||
```

com, acima da função de validação:

```ts
/** `sessao.reset`: abrir, painel e botao (texto), eco opcional (texto). */
const resetValido = (v: unknown): boolean => {
  const r = v as Record<string, unknown>
  return !!v && typeof v === 'object' && ['abrir', 'painel', 'botao'].every((k) => textoNaoVazio(r[k])) && (r.eco === undefined || textoNaoVazio(r.eco))
}
```

e completar a mensagem de erro: `..., plataformas (true/false) e reset ({abrir, painel, botao, eco?})`.

Teste em `tests/main/catalog.test.ts`, no mesmo estilo dos arquivos `a.json`…`e.json` do teste de `sessao` (ler o teste
existente na linha ~40 e acrescentar dois arquivos):

```ts
    writeFileSync(join(dir, 'f.json'), JSON.stringify({ ...b, id: 'f', sessao: { prefixo: 'x:', reset: { abrir: '#a', painel: '#p' } } }))
    writeFileSync(join(dir, 'g.json'), JSON.stringify({ ...b, id: 'g', sessao: { prefixo: 'x:', reset: { abrir: '#a', painel: '#p', botao: '#b', eco: '.e' } } }))
```

esperando `f` recusado e `g` aceito com `sessao.reset.botao === '#b'` (seguir as asserções que o teste já faz para
`c`/`e`). E um teste que o `games/pokeidle.json` real carrega com `sessao.reset.botao === '#sessao-reset'`.

`src/main/estatisticas.ts`, depois de `amostras(...)`:

```ts
  /** A sessão foi zerada pelo Hub: some do resumo até a próxima leitura, e os níveis contam de novo a partir dela. */
  zerar(perfilId: string): void {
    const c = this.contas.get(perfilId)
    if (!c) return
    c.amostras = []
    c.nivelBase = c.nivel
    this.emit('mudou')
  }
```

`src/main/zerar-sessao.ts`:

```ts
// Zera a sessão de hunt das contas pelos botões do jogo (ver shared/zerar-sessao.ts) e limpa o que o Hub guarda.
import type { EventoHub, Game, Profile } from '../shared/types'
import { scriptZerarSessao, type ResultadoZerar } from '../shared/zerar-sessao'

export interface DepsZerar {
  perfis: () => Pick<Profile, 'id' | 'gameId' | 'ligado'>[]
  catalogo: Pick<Game, 'id' | 'sessao'>[]
  estados: () => Record<string, string>
  /** Roda o script na página da conta; undefined = sem página aberta. */
  executar: (perfilId: string) => ((script: string) => Promise<unknown>) | undefined
  zerarEstatisticas: (perfilId: string) => void
  registrar: (e: Omit<EventoHub, 'ts'>) => void
}

const ONLINE = new Set(['conectada', 'voltou_sozinha'])
const RESULTADOS = new Set<ResultadoZerar>(['ok', 'espera', 'sem_botao', 'pulada'])

/** `perfilIds` ausente = todas as contas ligadas de jogo com reset. Ids inválidos são ignorados. */
export async function zerarSessoes(d: DepsZerar, perfilIds?: string[]): Promise<Record<string, ResultadoZerar>> {
  const estados = d.estados()
  const alvos = d.perfis().filter((p) => p.ligado && (!perfilIds || perfilIds.includes(p.id)))
  const out: Record<string, ResultadoZerar> = {}
  await Promise.all(alvos.map(async (p) => {
    const reset = d.catalogo.find((g) => g.id === p.gameId)?.sessao?.reset
    if (!reset) return
    const executar = d.executar(p.id)
    if (!ONLINE.has(estados[p.id] ?? '') || !executar) { out[p.id] = 'pulada'; return }
    let r: ResultadoZerar = 'pulada'
    try {
      const v = await executar(scriptZerarSessao(reset))
      if (RESULTADOS.has(v as ResultadoZerar)) r = v as ResultadoZerar
    } catch { /* página recarregando ou fechada */ }
    out[p.id] = r
    if (r === 'ok') d.zerarEstatisticas(p.id)
  }))
  const ok = Object.values(out).filter((r) => r === 'ok').length
  if (ok) d.registrar({ tipo: 'info', texto: `Sessão de hunt zerada (${ok} ${ok === 1 ? 'conta' : 'contas'})` })
  return out
}
```

(`log.registrar` aceita `Omit<EventoHub, 'ts'> & { ts?: number }`: o tipo da dep é compatível.)

`src/shared/ipc.ts`, em `IPC`, depois de `estatisticas`:

```ts
  zerarSessao: 'hub:zerarSessao',  // invoke { perfilIds?: string[] } → Record<perfilId, ResultadoZerar> (painel e relatório)
```

`src/main/ipc-handlers.ts`:
- `DepsHandlers` ganha `zerarSessao?: (perfilIds?: string[]) => Promise<Record<string, ResultadoZerar>>`
  (`import type { ResultadoZerar } from '../shared/zerar-sessao'`).
- `CANAIS_RELATORIO` ganha `IPC.zerarSessao`.
- handler, junto de `handle(IPC.estatisticas, ...)`:

```ts
  handle(IPC.zerarSessao, (p: { perfilIds?: unknown } | undefined) => {
    const ids = p?.perfilIds
    if (ids !== undefined && (!Array.isArray(ids) || ids.length > 200 || !ids.every((x) => typeof x === 'string'))) throw new Error('Pedido inválido')
    if (!d.zerarSessao) throw new Error('Zerar sessão indisponível')
    return d.zerarSessao(ids as string[] | undefined)
  })
```

`src/main/index.ts`, nas deps de `registrarHandlers` (junto de `estatisticas,`):

```ts
    zerarSessao: (perfilIds) => zerarSessoes({
      perfis: () => store.dados.perfis, catalogo, estados: () => watchdog.estados(),
      executar: (id) => { const wc = gvm.view(id)?.webContents; return wc && !wc.isDestroyed() ? (s) => wc.executeJavaScript(s) : undefined },
      zerarEstatisticas: (id) => estatisticas.zerar(id), registrar: (e) => log.registrar(e)
    }, perfilIds),
```

com `import { zerarSessoes } from './zerar-sessao'`. (Conferir os nomes locais `watchdog`, `gvm`, `catalogo`, `log`
no escopo onde `registrarHandlers` é chamado, ~linha 477.)

`src/renderer/lib/api.ts`:

```ts
export const zerarSessao = (perfilIds?: string[]): Promise<Record<string, ResultadoZerar>> => hub().invoke(IPC.zerarSessao, { perfilIds })
```

com `import type { ResultadoZerar } from '../../shared/zerar-sessao'`.

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run tests/shared/zerar-sessao.test.ts tests/main/zerar-sessao.test.ts tests/main/estatisticas.test.ts tests/main/catalog.test.ts`
Expected: PASS. Run: `npm run typecheck` → 0/0.

- [ ] **Step 5: Commit**

```bash
git add src/shared/zerar-sessao.ts src/main/zerar-sessao.ts src/shared/types.ts games/pokeidle.json src/main/games/catalog.ts src/main/estatisticas.ts src/shared/ipc.ts src/main/ipc-handlers.ts src/main/index.ts src/renderer/lib/api.ts tests/shared/zerar-sessao.test.ts tests/main/zerar-sessao.test.ts tests/main/estatisticas.test.ts tests/main/catalog.test.ts
git commit -m "feat: zerar a sessão de hunt pelos botões do jogo"
```

---

### Task 8: Botões de zerar sessão no Relatório e no Início

**Files:**
- Create: `src/renderer/components/ZerarSessao.svelte`
- Modify: `src/renderer/components/Relatorio.svelte`, `src/renderer/components/Inicio.svelte`, `src/renderer/lib/i18n.ts`

**Interfaces:**
- Consumes: `api.zerarSessao` e `ResultadoZerar` (Task 7); `$jogos` (o `Game.sessao.reset`).
- Produces: `<ZerarSessao perfilIds?: string[] />` — sem `perfilIds` é o "Zerar todas" (com confirmação); com um id
  é o ↺ da conta.

- [ ] **Step 1: i18n**

`pt`:

```ts
  'zerar.uma': 'Zerar a sessão desta conta', 'zerar.todas': 'Zerar todas',
  'zerar.confirmar': 'Zerar a sessão de {n} conta(s)?', 'zerar.sim': 'Sim', 'zerar.nao': 'Não',
  'zerar.ok': 'Sessão zerada', 'zerar.ok_n': 'Sessão zerada em {n} conta(s)', 'zerar.espera': 'Aguarde alguns segundos e tente de novo',
  'zerar.pulada': 'Conta desconectada: não deu para zerar', 'zerar.sem_botao': 'O jogo ainda não carregou nesta conta',
```

`en`:

```ts
  'zerar.uma': 'Reset this account session', 'zerar.todas': 'Reset all',
  'zerar.confirmar': 'Reset the session of {n} account(s)?', 'zerar.sim': 'Yes', 'zerar.nao': 'No',
  'zerar.ok': 'Session reset', 'zerar.ok_n': 'Session reset on {n} account(s)', 'zerar.espera': 'Wait a few seconds and try again',
  'zerar.pulada': 'Account disconnected: could not reset', 'zerar.sem_botao': 'The game has not loaded on this account yet',
```

- [ ] **Step 2: Component `ZerarSessao.svelte`**

```svelte
<script lang="ts">
  // Zerar a sessão de hunt: sem `perfilIds`, o "Zerar todas" (com confirmação na própria tela); com uma conta, o ↺
  // pequeno do cartão. O main clica no reset do próprio jogo (ver shared/zerar-sessao.ts).
  import { dados, jogos } from '../lib/stores'
  import { zerarSessao } from '../lib/api'
  import { t } from '../lib/i18n'
  import type { ResultadoZerar } from '../../shared/zerar-sessao'

  let { perfilIds }: { perfilIds?: string[] } = $props()

  const umaConta = $derived(perfilIds?.length === 1)
  // Contas que o "Zerar todas" alcança: ligadas e de jogo com reset no catálogo.
  const alvos = $derived(($dados?.perfis ?? []).filter((p) => p.ligado && $jogos.find((j) => j.id === p.gameId)?.sessao?.reset && (!perfilIds || perfilIds.includes(p.id))))
  let confirmando = $state(false)
  let ocupado = $state(false)
  let aviso = $state('')
  let limpar: ReturnType<typeof setTimeout> | undefined

  function mostrar(r: Record<string, ResultadoZerar>) {
    const v = Object.values(r)
    const ok = v.filter((x) => x === 'ok').length
    aviso = ok ? (umaConta ? $t('zerar.ok') : $t('zerar.ok_n', { n: ok }))
      : v.includes('espera') ? $t('zerar.espera') : v.includes('sem_botao') ? $t('zerar.sem_botao') : $t('zerar.pulada')
    clearTimeout(limpar)
    limpar = setTimeout(() => { aviso = '' }, 4000)
  }
  async function zerar() {
    confirmando = false
    ocupado = true
    try { mostrar(await zerarSessao(perfilIds)) } catch (e) { aviso = (e as Error).message } finally { ocupado = false }
  }
</script>

{#if alvos.length}
  <span class="zerar" class:uma={umaConta}>
    {#if umaConta}
      <button type="button" class="ic" disabled={ocupado} onclick={(e) => { e.stopPropagation(); void zerar() }} title={$t('zerar.uma')} aria-label={$t('zerar.uma')}>↺</button>
    {:else if confirmando}
      <span class="pergunta">{$t('zerar.confirmar', { n: alvos.length })}</span>
      <button type="button" class="acao" onclick={zerar}>{$t('zerar.sim')}</button>
      <button type="button" class="acao" onclick={() => { confirmando = false }}>{$t('zerar.nao')}</button>
    {:else}
      <button type="button" class="acao" disabled={ocupado} onclick={() => { confirmando = true }}>↺ {$t('zerar.todas')}</button>
    {/if}
    {#if aviso}<span class="aviso" role="status">{aviso}</span>{/if}
  </span>
{/if}

<style>
  .zerar { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--texto2); -webkit-app-region: no-drag; }
  .pergunta { white-space: nowrap; }
  .aviso { white-space: nowrap; color: var(--texto); }
  .ic { background: none !important; border: none !important; color: var(--texto2) !important; padding: 2px 6px !important; font-size: 14px; line-height: 1; border-radius: 6px !important; }
  .ic:hover { color: var(--texto) !important; background: var(--hover) !important; }
  .uma .aviso { position: absolute; right: 8px; top: 30px; background: var(--cartao); border: 1px solid var(--borda); border-radius: 6px; padding: 2px 6px; z-index: 1; }
</style>
```

- [ ] **Step 3: Wire into `Relatorio.svelte`**

- `import ZerarSessao from './ZerarSessao.svelte'`
- No `<section class="resumo">`, na primeira `<div>` (a das contas abertas), acrescentar no fim, antes do `</div>`:
  `<ZerarSessao />` e trocar essa `<div>` por `<div class="linha-topo">` com estilo
  `.linha-topo { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }`.
- O cartão da conta é um `<button>`: envolver cada cartão num `<div class="cartao-conta">` (`position: relative`)
  e colocar o ↺ como irmão, por cima, no canto:

```svelte
          {#each g.lista as p (p.id)}
            {@const est = $estados[p.id] ?? 'desligada'}
            {@const s = $estatisticas[p.id]}
            <div class="cartao-conta">
              <button class="conta" onclick={() => focar(p.id)} title={$t('rel.abrir')}>
                ... (conteúdo atual do cartão, sem mudanças) ...
              </button>
              <span class="zerar-uma"><ZerarSessao perfilIds={[p.id]} /></span>
            </div>
          {/each}
```

  estilo: `.cartao-conta { position: relative; } .zerar-uma { position: absolute; top: 6px; right: 6px; }` e, para o
  ↺ não cobrir o texto do topo, `.conta .topo { padding-right: 22px; }`.

- [ ] **Step 4: Wire into `Inicio.svelte`**

- `import ZerarSessao from './ZerarSessao.svelte'`
- No `.cab` do bloco "Resumo das contas", antes do botão do Relatório: `<ZerarSessao />`.
- Mesmo envoltório dos cartões (`<div class="cartao-conta">` + `<span class="zerar-uma"><ZerarSessao perfilIds={[p.id]} /></span>`),
  com os mesmos três estilos acima no `<style>` do `Inicio.svelte`.

- [ ] **Step 5: Verify**

Run: `npm run typecheck` → 0 erros e 0 avisos. Run: `npx vitest run tests/renderer` → PASS.

- [ ] **Step 6: Commit**

```bash
git add src/renderer/components/ZerarSessao.svelte src/renderer/components/Relatorio.svelte src/renderer/components/Inicio.svelte src/renderer/lib/i18n.ts
git commit -m "feat: botões de zerar sessão no Relatório e no Início"
```

---

### Task 9: Documentação, verificação completa e reinício do app

**Files:**
- Modify: `docs/teste-manual.md`

- [ ] **Step 1: Roteiro manual**

Acrescentar em `docs/teste-manual.md`, na parte do PokeIdle:

```md
### Zerar sessão
- Relatório e Início: ↺ no canto de um cartão PokeIdle zera só aquela conta (o painel de sessão do jogo não fica
  aberto se estava fechado); "Zerar todas" pede confirmação e zera todas as contas PokeIdle ligadas. Repetir em
  menos de 5 s mostra "Aguarde alguns segundos". One Piece não mostra os botões.

### Regra de troca para todos os canais
- Editor da conta Twitch/Kick → Adicionar regra → marcar "Todos os canais" → escolher a recompensa. A linha mostra
  "Todos os canais"; o Histórico mostra as trocas com o canal real de cada uma.

### Auto Hunt inteligente / AutoBoost XP (só dá para ver com evento de XP real)
- Editor da conta PokeIdle → Auto Hunt → Trocar de hunt sozinho → Auto Hunt inteligente, % e AutoBoost.
- Com evento >= X%: o Histórico mostra "Auto Hunt: evento de +N% XP, indo para a melhor hunt de XP" e a conta vai
  ao topo do ranking por XP em qualquer região; no fim, "evento de XP acabou" e volta à Outland/Pokédex/ordem do painel.
- AutoBoost: com regra de buff XP (de preferência "Só durante evento de XP"), o farm resgata até o buff cobrir o
  fim do evento (pode passar em até um resgate).
```

- [ ] **Step 2: Full verification**

Run, nesta ordem, conferindo a saída de cada um:

```powershell
npm test
npm run typecheck
npm run build
npx electron . --smoke
npx electron . --smoke-modulos
```

Expected: vitest todo verde; typecheck 0/0; build ok; os dois smokes terminam com `... OK`.

- [ ] **Step 3: Commit da documentação**

```bash
git add docs/teste-manual.md
git commit -m "docs: roteiro manual do zerar sessão, regra para todos os canais e Auto Hunt inteligente"
```

- [ ] **Step 4: Reiniciar o app do João**

Fechar só o processo principal do Hub (o `electron.exe` com `idle-hub` na linha de comando e sem `--type=`) e
reabrir com `npx electron .` em segundo plano (sem porta de depuração).
