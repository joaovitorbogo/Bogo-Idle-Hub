# Treinador de XP — rotação da equipe — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Opção nova "Rotação da equipe" no Treinador de XP do PokeIdle: troca os membros das últimas vagas da equipe que
chegam no nível alvo pelo próximo da fila, indo ao Centro Pokémon e voltando para a mesma hunt, junto com a opção de
hoje (postos das casas e Exp. Share).

**Architecture:** Tudo no mesmo script de página `modulos/pokeidle-hub/treinador/treinador.js` (uma fila, um orçamento
de comandos, um estado publicado). A fila (`planejar`) ganha a parte da equipe; uma função pura `passoEquipe` dá a
próxima troca; uma pequena máquina de estados (`viagem`: `ir` → `trocar` → `voltar`, gravada em `hub_treinador_viagem`)
leva a conta ao Centro e de volta. A config e o estado ganham campos em `src/shared/treinador.ts`; o editor
`TreinadorXp.svelte` ganha as duas caixas de marcar.

**Tech Stack:** JavaScript no mundo da página (IIFE, sem import), TypeScript, Svelte 5 (runes), vitest (`node:vm` para o
script).

**Spec:** `docs/superpowers/specs/2026-12-09-treinador-rotacao-equipe-design.md` (complementa
`docs/superpowers/specs/2026-12-09-treinador-xp-design.md`).

## Global Constraints

- Repositório: `D:\Pós Formatação + Pessoal\Projetos\idle-hub` (Windows, Git Bash). Branch `master`; **sem push**.
- Textos, comentários e commits em **pt-BR com acentuação correta**. Arquivos em LF (o aviso "LF will be replaced by
  CRLF" do git é normal).
- Commits pequenos no estilo do histórico (`feat:`, `fix:`, `test:`, `docs:`), terminando com uma linha em branco e
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Textos da interface só por `$t('chave')`, com a chave nos **dois** dicionários (`pt` e `en`) de
  `src/renderer/lib/i18n.ts`; chave sem uso sai dos dois.
- `npm run typecheck` sai com **0 erros e 0 avisos**.
- Nada visível na tela em testes: smokes usam janelas ocultas e `userData` temporário (já é assim no `--smoke-modulos`).
- O script roda no mundo da página e numa conta que pode estar oculta: nada de `requestAnimationFrame`; só `setTimeout`.
- Comandos do jogo (exatos): `{ t: 'centro.ir' }`, `{ t: 'team.move', pokemonId, slot: null }` (tira da equipe),
  `{ t: 'team.move', pokemonId, slot }` (põe na vaga), `{ t: 'hunt.select', slug }`.
- Valores da config (exatos): `postosXp` padrão `true`; `equipe` padrão `false`; `equipeVagas` 1..4, padrão 2;
  `equipeOrigem` `'ambos' | 'depot' | 'colecao'`, padrão `'ambos'`; `equipeIntervaloMin` 5..240, padrão 15.
- Freios (exatos): 3 s entre comandos, 60 comandos por hora (a volta para a hunt `hunt.select` **não** conta no limite
  por hora, só nos 3 s), confirmação em até 15 s, espera crescente 5 s → 5 min; trocas no Centro por no máximo 2 min
  (`PRAZO_TROCAR_MS = 120000`); a ida desiste se a hunt não liberar a saída em 10 min (`PRAZO_IR_MS = 600000`); um passo
  de troca recusado 3 vezes (`MAX_FALHAS = 3`) encerra as trocas; a ida só começa se couber no limite por hora
  `2 + 2 × trocas` comandos.
- Quem luta (`eu.activeId`) **nunca** sai nem troca. Vagas de treino = as últimas N (`slot` de `5 - N` a 4).
- Com a rotação desligada (`equipe: false`), o resultado da fila dos postos e do Exp. Share é **exatamente o de hoje**:
  os testes atuais de `tests/main/treinador-script.test.ts` continuam passando sem mudar o que verificam.
- `modulos/pokeidle-hub/treinador/` é código do Hub (não vem da extensão): não precisa de marca `PATCH Hub`, mas o
  `PATCHES.md` descreve o que ele faz.

---

### Task 1: Config e estado com os campos da rotação

**Files:**
- Modify: `src/shared/treinador.ts`
- Modify: `modulos/pokeidle-hub/treinador/treinador.js` (função `normalizar`, linhas ~43-56)
- Test: `tests/shared/treinador.test.ts`
- Test: `tests/main/treinador-script.test.ts` (teste "normaliza a config…" e o helper `CFG`)

**Interfaces:**
- Produces: `TreinadorCfg` com `postosXp: boolean`, `equipe: boolean`, `equipeVagas: number`,
  `equipeOrigem: OrigemEquipe`, `equipeIntervaloMin: number`; `type OrigemEquipe = 'ambos' | 'depot' | 'colecao'`;
  `EstadoTreinador` com `equipe: number`, `equipeTotal: number`, `proximaIdaEm: number`. No script, `normalizar(v)`
  devolve os mesmos campos. No teste do script, `CFG(c)` passa a trazer os padrões novos.

- [ ] **Step 1: Escrever os testes que falham (shared)**

Em `tests/shared/treinador.test.ts`, trocar o teste "sem nada = o padrão" e o "lê o estado publicado pela página", e
acrescentar o teste da rotação dentro do `describe('normalizarTreinador')`:

```ts
  it('sem nada = o padrão', () => {
    expect(normalizarTreinador(undefined)).toEqual(TREINADOR_PADRAO)
    expect(TREINADOR_PADRAO).toEqual({
      nivelAlvo: 100, ordem: 'nivel', direcao: 'asc', notaMin: 0, shiny: 'todos', local: 'ambos',
      postosXp: true, equipe: false, equipeVagas: 2, equipeOrigem: 'ambos', equipeIntervaloMin: 15
    })
  })

  it('rotação da equipe: liga só com true; vagas 1..4; origem da lista; intervalo 5..240 min', () => {
    expect(normalizarTreinador({ postosXp: false, equipe: true })).toMatchObject({ postosXp: false, equipe: true })
    expect(normalizarTreinador({ postosXp: 0, equipe: 1 })).toMatchObject({ postosXp: true, equipe: false })
    expect(normalizarTreinador({ equipeVagas: 3.4 }).equipeVagas).toBe(3)
    expect(normalizarTreinador({ equipeVagas: 9 }).equipeVagas).toBe(4)
    expect(normalizarTreinador({ equipeVagas: 0 }).equipeVagas).toBe(2)
    expect(normalizarTreinador({ equipeVagas: 'x' }).equipeVagas).toBe(2)
    expect(normalizarTreinador({ equipeOrigem: 'colecao' }).equipeOrigem).toBe('colecao')
    expect(normalizarTreinador({ equipeOrigem: 'depot' }).equipeOrigem).toBe('depot')
    expect(normalizarTreinador({ equipeOrigem: 'equipe' }).equipeOrigem).toBe('ambos')
    expect(normalizarTreinador({ equipeIntervaloMin: 2 }).equipeIntervaloMin).toBe(5)
    expect(normalizarTreinador({ equipeIntervaloMin: 999 }).equipeIntervaloMin).toBe(240)
    expect(normalizarTreinador({ equipeIntervaloMin: 'x' }).equipeIntervaloMin).toBe(15)
    expect(normalizarTreinador({ equipeIntervaloMin: 30 }).equipeIntervaloMin).toBe(30)
  })
```

```ts
  it('lê o estado publicado pela página', () => {
    const e = {
      em: 1000, postos: 3, postosTotal: 4, xpShare: 1, xpShareTotal: 2, fila: 12, msg: 'Pikachu entrou',
      proximo: 'Exp. Share em Eevee', proximoEm: 5000, equipe: 2, equipeTotal: 2, proximaIdaEm: 9000
    }
    expect(estadoTreinadorDe(e)).toEqual(e)
  })
```

E no teste "números inválidos viram 0…", acrescentar antes do fecha-chaves:

```ts
    expect(e.equipe).toBe(0)
    expect(e.equipeTotal).toBe(0)
    expect(e.proximaIdaEm).toBe(0)
```

- [ ] **Step 2: Escrever o teste que falha (script)**

Em `tests/main/treinador-script.test.ts`, trocar o helper `CFG` (perto da linha 110) por:

```ts
const CFG = (c: Pk = {}) => ({
  nivelAlvo: 100, ordem: 'nivel', direcao: 'asc', notaMin: 0, shiny: 'todos', local: 'ambos',
  postosXp: true, equipe: false, equipeVagas: 2, equipeOrigem: 'ambos', equipeIntervaloMin: 15, ...c
})
```

e trocar o teste "normaliza a config como o src/shared/treinador.ts" por:

```ts
  it('normaliza a config como o src/shared/treinador.ts', () => {
    const { interno } = carregar()
    const PADRAO = {
      nivelAlvo: 100, ordem: 'nivel', direcao: 'asc', notaMin: 0, shiny: 'todos', local: 'ambos',
      postosXp: true, equipe: false, equipeVagas: 2, equipeOrigem: 'ambos', equipeIntervaloMin: 15
    }
    expect(interno.normalizar(undefined)).toEqual(PADRAO)
    expect(interno.normalizar({
      nivelAlvo: 999, ordem: 'nota', direcao: 'desc', notaMin: 7.25, shiny: 'sem', local: 'equipe',
      postosXp: false, equipe: true, equipeVagas: 9, equipeOrigem: 'depot', equipeIntervaloMin: 1
    })).toEqual({
      nivelAlvo: 200, ordem: 'nota', direcao: 'desc', notaMin: 7.3, shiny: 'sem', local: 'equipe',
      postosXp: false, equipe: true, equipeVagas: 4, equipeOrigem: 'depot', equipeIntervaloMin: 5
    })
    expect(interno.normalizar({
      nivelAlvo: 0, ordem: 'x', notaMin: -1, shiny: 'x', local: 'depot',
      postosXp: 'nao', equipe: 'sim', equipeVagas: 0, equipeOrigem: 'equipe', equipeIntervaloMin: 'x'
    })).toEqual(PADRAO)
  })
```

- [ ] **Step 3: Rodar e ver falhar**

Run: `npx vitest run tests/shared/treinador.test.ts tests/main/treinador-script.test.ts`
Expected: FAIL nos testes "sem nada = o padrão", "rotação da equipe…", "lê o estado publicado…", "números inválidos…" e
"normaliza a config…" (campos novos ausentes). Os outros continuam passando.

- [ ] **Step 4: Implementar em `src/shared/treinador.ts`**

Depois de `ORDENS_TREINADOR`, acrescentar:

```ts
/** De onde a rotação da equipe puxa os pokémons (quem sai volta para onde estava: Coleção ★ ou Depot). */
export type OrigemEquipe = 'ambos' | 'depot' | 'colecao'
```

Na interface `TreinadorCfg`, depois de `local`:

```ts
  /** Postos das casas e Exp. Share (a opção original do Treinador). */
  postosXp: boolean
  /** Rotação da equipe: troca as últimas vagas da equipe no Centro Pokémon. */
  equipe: boolean
  /** Quantas vagas de treino (1..4), contadas a partir da última da equipe; quem luta nunca sai. */
  equipeVagas: number
  equipeOrigem: OrigemEquipe
  /** Intervalo mínimo entre idas ao Centro, em minutos (5..240). */
  equipeIntervaloMin: number
```

Trocar `TREINADOR_PADRAO` por:

```ts
export const TREINADOR_PADRAO: TreinadorCfg = {
  nivelAlvo: 100, ordem: 'nivel', direcao: 'asc', notaMin: 0, shiny: 'todos', local: 'ambos',
  postosXp: true, equipe: false, equipeVagas: 2, equipeOrigem: 'ambos', equipeIntervaloMin: 15
}
```

Em `normalizarTreinador`, antes do `return`, acrescentar
`const vagas = Math.round(Number(o.equipeVagas))` e `const intervalo = Math.round(Number(o.equipeIntervaloMin))`, e no
objeto devolvido, depois de `local`:

```ts
    local: o.local === 'equipe' || o.local === 'colecao' ? o.local : 'ambos',
    postosXp: o.postosXp !== false,
    equipe: o.equipe === true,
    equipeVagas: Number.isFinite(vagas) && vagas > 0 ? Math.min(4, vagas) : TREINADOR_PADRAO.equipeVagas,
    equipeOrigem: o.equipeOrigem === 'depot' || o.equipeOrigem === 'colecao' ? o.equipeOrigem : 'ambos',
    equipeIntervaloMin: Number.isFinite(intervalo) && intervalo > 0 ? Math.min(240, Math.max(5, intervalo)) : TREINADOR_PADRAO.equipeIntervaloMin
```

Na interface `EstadoTreinador`, depois de `proximoEm`:

```ts
  /** Rotação da equipe: vagas de treino com alguém abaixo do nível alvo / vagas de treino (0 = rotação desligada). */
  equipe: number
  equipeTotal: number
  /** Quando a próxima ida ao Centro pode sair (0 = nenhuma prevista). */
  proximaIdaEm: number
```

Em `estadoTreinadorDe`, no objeto devolvido, depois de `proximoEm: contagem(o.proximoEm)`:

```ts
    proximoEm: contagem(o.proximoEm),
    equipe: contagem(o.equipe), equipeTotal: contagem(o.equipeTotal),
    proximaIdaEm: contagem(o.proximaIdaEm)
```

- [ ] **Step 5: Implementar o `normalizar` do script**

Em `modulos/pokeidle-hub/treinador/treinador.js`, trocar a função `normalizar` inteira por:

```js
  /** O mesmo que normalizarTreinador (src/shared/treinador.ts). */
  function normalizar(v) {
    const o = v && typeof v === 'object' ? v : {}
    const n = Math.round(Number(o.nivelAlvo))
    const nota = Number(o.notaMin)
    const vagas = Math.round(Number(o.equipeVagas))
    const intervalo = Math.round(Number(o.equipeIntervaloMin))
    return {
      nivelAlvo: Number.isFinite(n) && n >= 1 ? Math.min(200, n) : 100,
      ordem: ORDENS.includes(o.ordem) ? o.ordem : 'nivel',
      direcao: o.direcao === 'desc' ? 'desc' : 'asc',
      notaMin: Number.isFinite(nota) && nota > 0 ? Math.min(10, Math.round(nota * 10) / 10) : 0,
      shiny: o.shiny === 'so' || o.shiny === 'sem' ? o.shiny : 'todos',
      local: o.local === 'equipe' || o.local === 'colecao' ? o.local : 'ambos',
      postosXp: o.postosXp !== false,
      equipe: o.equipe === true,
      equipeVagas: Number.isFinite(vagas) && vagas > 0 ? Math.min(4, vagas) : 2,
      equipeOrigem: o.equipeOrigem === 'depot' || o.equipeOrigem === 'colecao' ? o.equipeOrigem : 'ambos',
      equipeIntervaloMin: Number.isFinite(intervalo) && intervalo > 0 ? Math.min(240, Math.max(5, intervalo)) : 15
    }
  }
```

- [ ] **Step 6: Rodar e ver passar**

Run: `npx vitest run tests/shared/treinador.test.ts tests/main/treinador-script.test.ts`
Expected: PASS (todos).

Run: `npm run typecheck`
Expected: 0 erros e 0 avisos. (O editor `TreinadorXp.svelte` usa `normalizarTreinador`, então já recebe os campos.)

- [ ] **Step 7: Commit**

```bash
git add src/shared/treinador.ts modulos/pokeidle-hub/treinador/treinador.js tests/shared/treinador.test.ts tests/main/treinador-script.test.ts
git commit -m "feat: config e estado da rotação da equipe no Treinador de XP

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: A fila com a rotação da equipe

**Files:**
- Modify: `modulos/pokeidle-hub/treinador/treinador.js` (seção `// ---------- fila ----------`, `passos`,
  `motivoParaNaoAgir`, `avisarNiveis`, `_interno`)
- Test: `tests/main/treinador-script.test.ts` (describe novo `treinador.js: rotação da equipe (fila)`)

**Interfaces:**
- Consumes: `cfg.postosXp`, `cfg.equipe`, `cfg.equipeVagas`, `cfg.equipeOrigem` (Task 1); helper de teste `CFG`.
- Produces (no script, expostos em `_interno`):
  - `MAX_EQUIPE = 5` (constante).
  - `vagasEquipe(eu, c) → [{ slot, atual, congelada }]` (as últimas `c.equipeVagas` vagas, `slot` crescente).
  - `candidatosEquipe(eu, c, nota, emTreino: Set, excluir: Set) → pk[]` na ordem da fila.
  - `planejar(eu, c, nota)` passa a devolver também
    `equipe: { vagas: [{ slot, atual, desejado, congelada }], trocas: number, abaixo: number }`
    (`{ vagas: [], trocas: 0, abaixo: 0 }` com a rotação desligada).
  - `passos(eu, plano)` não equipa Exp. Share em quem ainda vai entrar numa vaga de treino.
  - `motivoParaNaoAgir` devolve `'esperando a conta sincronizar (equipe)'` com a rotação ligada e `slot` inválido ou
    repetido.

- [ ] **Step 1: Escrever os testes que falham**

Acrescentar em `tests/main/treinador-script.test.ts`, depois do `describe('treinador.js: proximoPasso', …)`:

```ts
describe('treinador.js: rotação da equipe (fila)', () => {
  const { interno } = carregar()
  const EQ = (c: Pk = {}) => CFG({ equipe: true, equipeVagas: 2, ...c })
  const desejadosEq = (pl: any) => pl.equipe.vagas.map((v: Pk) => v.desejado)

  it('rotação desligada: sem vagas de equipe e postos/Exp. Share como hoje', () => {
    const eu = conta({ casas: [['rara', [null]]], xp: 1, pokemons: [pk(1, 10, { slot: 4 }), pk(2, 20)] })
    const pl = interno.planejar(eu, CFG(), semNota)
    expect(pl.equipe).toEqual({ vagas: [], trocas: 0, abaixo: 0 })
    expect(pl.postos.map((p: Pk) => p.desejado)).toEqual([1])
    expect(pl.xpShare.desejados).toEqual([2])
  })

  it('as últimas N vagas: quem chegou em X sai e o próximo da fila entra; as primeiras não mudam', () => {
    // 1 luta (vaga 0), 2 é forte (vaga 2), 3 treina na vaga 3 e já está em X, 4 treina na vaga 4 (nível 50).
    const eu = conta({ activeId: 1, travados: [], pokemons: [
      pk(1, 300, { slot: 0 }), pk(2, 250, { slot: 2 }), pk(3, 100, { slot: 3 }), pk(4, 50, { slot: 4 }), pk(5, 5), pk(6, 7)] })
    const pl = interno.planejar(eu, EQ(), semNota)
    expect(pl.equipe.vagas).toEqual([
      { slot: 3, atual: 3, desejado: 5, congelada: false },
      { slot: 4, atual: 4, desejado: 4, congelada: false }])
    expect(pl.equipe.trocas).toBe(1)
    expect(pl.equipe.abaixo).toBe(2)
  })

  it('a vaga de quem luta fica congelada (o Modo Pokédex trocou o pokémon de batalha)', () => {
    const eu = conta({ activeId: 4, travados: [], pokemons: [
      pk(1, 300, { slot: 0 }), pk(3, 100, { slot: 3 }), pk(4, 100, { slot: 4 }), pk(5, 5), pk(6, 7)] })
    const pl = interno.planejar(eu, EQ(), semNota)
    expect(pl.equipe.vagas).toEqual([
      { slot: 3, atual: 3, desejado: 5, congelada: false },
      { slot: 4, atual: 4, desejado: 4, congelada: true }])
    expect(pl.equipe.trocas).toBe(1)
  })

  it('origem: só Depot, só Coleção ★ ou os dois; membro em treino conta pela origem para onde voltaria', () => {
    // 3 e 5 são da Coleção ★; 4 e 6 do Depot. 3 e 4 treinam e já estão em X.
    const base = () => conta({ activeId: 1, travados: [3, 5], pokemons: [
      pk(1, 300, { slot: 0 }), pk(3, 100, { slot: 3 }), pk(4, 100, { slot: 4 }), pk(5, 5), pk(6, 7)] })
    const d = (origem: string) => desejadosEq(interno.planejar(base(), EQ({ equipeOrigem: origem }), semNota))
    expect(d('ambos')).toEqual([5, 6])
    expect(d('colecao')).toEqual([3, 5])
    expect(d('depot')).toEqual([6, 4])
  })

  it('membro em treino não vai para o posto, mesmo sendo o primeiro da fila', () => {
    const eu = conta({ activeId: 1, casas: [['rara', [null]]], travados: [3, 5, 6], pokemons: [
      pk(1, 300, { slot: 0 }), pk(3, 1, { slot: 4 }), pk(5, 5), pk(6, 50)] })
    const pl = interno.planejar(eu, EQ({ equipeVagas: 1 }), semNota)
    expect(pl.postos.map((p: Pk) => p.desejado)).toEqual([5])
    expect(desejadosEq(pl)).toEqual([3])
  })

  it('quem está num posto não entra na equipe (com Postos e Exp. Share desligado, o Hub não mexe no posto)', () => {
    const eu = conta({ activeId: 1, casas: [['rara', [5]]], travados: [5, 6], pokemons: [
      pk(1, 300, { slot: 0 }), pk(5, 5), pk(6, 50)] })
    const pl = interno.planejar(eu, EQ({ equipeVagas: 1, postosXp: false }), semNota)
    expect(pl.postos.map((p: Pk) => p.desejado)).toEqual([5])
    expect(pl.equipe.vagas).toEqual([{ slot: 4, atual: null, desejado: 6, congelada: false }])
    expect(pl.equipe.trocas).toBe(1)
  })

  it('sem candidato: a vaga fica com quem está (nenhuma troca)', () => {
    const eu = conta({ activeId: 1, travados: [], pokemons: [pk(1, 300, { slot: 0 }), pk(3, 100, { slot: 3 }), pk(4, 120, { slot: 4 })] })
    const pl = interno.planejar(eu, EQ({ equipeOrigem: 'colecao' }), semNota)
    expect(desejadosEq(pl)).toEqual([3, 4])
    expect(pl.equipe.trocas).toBe(0)
  })

  it('Exp. Share primeiro em quem treina na equipe; quem sai para o Depot perde o item', () => {
    // 2 Exp. Share: o 3 (sai da equipe, nível 100) segura um; 1 na mochila. 7 é da Coleção ★ (nível 30).
    const eu = conta({ activeId: 1, xp: 1, travados: [7], pokemons: [
      pk(1, 300, { slot: 0 }), pk(3, 100, { slot: 3, heldItemId: 70050 }), pk(4, 50, { slot: 4 }), pk(5, 5), pk(7, 30)] })
    const pl = interno.planejar(eu, EQ(), semNota)
    expect(desejadosEq(pl)).toEqual([5, 4])
    expect(pl.xpShare.desejados).toEqual([5, 4])
  })

  it('passos: não equipa Exp. Share em quem ainda vai entrar na equipe (só depois da ida ao Centro)', () => {
    const eu = conta({ activeId: 1, xp: 1, travados: [7], pokemons: [
      pk(1, 300, { slot: 0 }), pk(3, 100, { slot: 3, heldItemId: 70050 }), pk(4, 50, { slot: 4 }), pk(5, 5), pk(7, 30)] })
    const lista = interno.passos(eu, interno.planejar(eu, EQ(), semNota)).map((p: any) => p.msg)
    expect(lista).toEqual([{ t: 'xpshareheld.remover', pokemonId: 3 }, { t: 'xpshareheld.equipar', pokemonId: 4 }])
  })

  it('motivoParaNaoAgir: com a rotação, vaga da equipe repetida ou fora de 0..4 = esperando sincronizar', () => {
    const eu = conta({ pokemons: [pk(1, 10, { slot: 4 }), pk(2, 20, { slot: 4 })] })
    expect(interno.motivoParaNaoAgir(eu, EQ(), semNota)).toBe('esperando a conta sincronizar (equipe)')
    ;(eu.pokemons[1] as Pk).slot = 7
    expect(interno.motivoParaNaoAgir(eu, EQ(), semNota)).toBe('esperando a conta sincronizar (equipe)')
    expect(interno.motivoParaNaoAgir(eu, CFG(), semNota)).toBeNull()
  })
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/main/treinador-script.test.ts -t "rotação da equipe"`
Expected: FAIL (`pl.equipe` indefinido; `motivoParaNaoAgir` devolve null).

- [ ] **Step 3: Implementar a fila**

Em `modulos/pokeidle-hub/treinador/treinador.js`:

(a) Perto das outras constantes (depois de `const ORDENS = …`):

```js
  /** Equipe de até 5 (app.js do jogo: MAX_EQUIPE); vagas `pk.slot` 0..4. */
  const MAX_EQUIPE = 5
```

(b) Trocar a função `candidatos` inteira por estas três funções (o comportamento de `candidatos` não muda):

```js
  /** Passa nos filtros comuns às duas opções (shiny e nota mínima)? */
  function passaFiltros(pk, c, nota) {
    if (c.shiny === 'so' && !pk.shiny) return false
    if (c.shiny === 'sem' && pk.shiny) return false
    if (c.notaMin > 0) { const n = nota(pk); if (n == null || n < c.notaMin) return false }
    return true
  }
  /** Na ordem da fila: critério e direção da config; empate pelo id. */
  function ordenar(lista, c, nota) {
    const sinal = c.direcao === 'desc' ? -1 : 1
    const valor = new Map(lista.map((pk) => [pk, valorOrdem(pk, c.ordem, nota)]))
    return lista.sort((a, b) => (valor.get(a) - valor.get(b)) * sinal || cmpId(idDe(a.id), idDe(b.id)))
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
      if (passaFiltros(pk, c, nota)) out.push(pk)
    }
    return ordenar(out, c, nota)
  }

  /** As últimas N vagas da equipe (slot 5-N..4), com o ocupante; a de quem luta fica congelada. */
  function vagasEquipe(eu, c) {
    const ativoId = idDe(eu.activeId)
    const out = []
    for (let slot = MAX_EQUIPE - c.equipeVagas; slot < MAX_EQUIPE; slot++) {
      const pk = (eu.pokemons || []).find((p) => p && p.slot != null && Number(p.slot) === slot)
      const atual = pk ? idDe(pk.id) : null
      out.push({ slot, atual, congelada: atual != null && atual === ativoId })
    }
    return out
  }

  /**
   * Quem pode ocupar uma vaga de treino: os da origem escolhida fora da equipe e os membros em treino (que contam pela
   * origem para onde voltariam: travado = Coleção ★, senão Depot), menos o de batalha e os `excluir`, com shiny e nota.
   */
  function candidatosEquipe(eu, c, nota, emTreino, excluir) {
    const travados = travadosDe(eu)
    const ativoId = idDe(eu.activeId)
    const out = []
    for (const pk of eu.pokemons || []) {
      const id = pk ? idDe(pk.id) : null
      if (id == null || id === ativoId || excluir.has(id)) continue
      if (pk.slot != null && !emTreino.has(id)) continue
      const origem = travados.has(id) ? 'colecao' : 'depot'
      if (c.equipeOrigem !== 'ambos' && origem !== c.equipeOrigem) continue
      if (passaFiltros(pk, c, nota)) out.push(pk)
    }
    return ordenar(out, c, nota)
  }
```

(c) Trocar a função `planejar` inteira (com o comentário dela) por:

```js
  /**
   * Regras a–d (spec "A fila"): (a) quem ocupa e está abaixo de X; (b) os abaixo de X na ordem; (c) quem ocupa e está em
   * X ou acima; (d) o topo da ordem. Devolve quem ficou com vaga (`semLugar`, ainda sem vaga definida) e a prioridade
   * (abaixo de X primeiro, na ordem da fila).
   */
  function escolher(vagas, ids, porId, abaixo) {
    const escolhidos = new Set()
    const usar = (id) => { if (id != null && escolhidos.size < vagas.length) escolhidos.add(id) }
    for (const v of vagas) if (abaixo(v.atual)) usar(v.atual) // a
    for (const id of ids) if (abaixo(id)) usar(id) // b
    for (const v of vagas) if (porId.has(v.atual)) usar(v.atual) // c
    for (const id of ids) usar(id) // d
    const prioridade = [...ids.filter((id) => escolhidos.has(id) && abaixo(id)), ...ids.filter((id) => escolhidos.has(id) && !abaixo(id))]
    return { semLugar: new Set(escolhidos), prioridade }
  }
  /** Quem já ocupa uma vaga e foi escolhido fica nela; as vagas livres recebem os outros, na prioridade. */
  function preencher(lista, semLugar, prioridade) {
    for (const v of lista) if (semLugar.has(v.atual)) { v.desejado = v.atual; semLugar.delete(v.atual) }
    for (const v of lista) {
      if (v.desejado != null) continue
      const id = prioridade.find((x) => semLugar.has(x))
      if (id == null) break
      v.desejado = id
      semLugar.delete(id)
    }
  }
  /** Vaga que sobrou sem candidato fica com quem já está nela: esvaziar não daria XP a ninguém e gastaria um comando. */
  function manterSobra(vagas) { for (const v of vagas) if (v.desejado == null && v.atual != null) v.desejado = v.atual }

  /**
   * A rotação: quem fica em cada vaga de treino (regras a–d) e quem treina nelas na ordem da fila (`treino`, para o Exp.
   * Share). Fora: quem está num posto agora ou vai para um (lá só recebe a fatia da casa).
   */
  function planejarEquipe(eu, c, nota, vagasEq, emTreino, vagasPosto) {
    const noPosto = new Set(vagasPosto.flatMap((v) => [v.atual, v.desejado]).filter((id) => id != null))
    const cand = candidatosEquipe(eu, c, nota, emTreino, noPosto)
    const ids = cand.map((pk) => idDe(pk.id))
    const porId = new Map(cand.map((pk) => [idDe(pk.id), pk]))
    const abaixo = (id) => porId.has(id) && nivelDe(porId.get(id)) < c.nivelAlvo
    const livres = vagasEq.filter((v) => !v.congelada).map((v) => ({ atual: v.atual, desejado: null }))
    const { semLugar, prioridade } = escolher(livres, ids, porId, abaixo)
    preencher(livres, semLugar, prioridade)
    manterSobra(livres)
    let i = 0
    const vagas = vagasEq.map((v) => ({ slot: v.slot, atual: v.atual, desejado: v.congelada ? v.atual : livres[i++].desejado, congelada: v.congelada }))
    const desejados = new Set(vagas.filter((v) => !v.congelada).map((v) => v.desejado))
    return {
      vagas,
      trocas: vagas.filter((v) => v.desejado !== v.atual).length,
      abaixo: vagas.filter((v) => abaixo(v.desejado)).length,
      treino: ids.filter((id) => desejados.has(id))
    }
  }

  /**
   * A atribuição desejada. Postos e Exp. Share (com `postosXp`): quem fica com vaga pelas regras a–d; quem já está num
   * posto fica nele; os postos livres recebem os escolhidos na prioridade, inclusive quem hoje segura Exp. Share; o resto
   * segura Exp. Share. Rotação (com `equipe`): as vagas de treino têm a fila delas; quem treina nelas não disputa posto e
   * recebe o Exp. Share primeiro (na equipe o item vale 10%).
   */
  function planejar(eu, c, nota) {
    const vagasEq = c.equipe ? vagasEquipe(eu, c) : []
    const emTreino = new Set(vagasEq.map((v) => v.atual).filter((id) => id != null))
    const cand = candidatos(eu, c, nota).filter((pk) => !emTreino.has(idDe(pk.id)))
    const ids = cand.map((pk) => idDe(pk.id))
    const porId = new Map(cand.map((pk) => [idDe(pk.id), pk]))
    const abaixo = (id) => porId.has(id) && nivelDe(porId.get(id)) < c.nivelAlvo
    const postos = postosDe(eu)
    const atuaisXp = (eu.pokemons || []).filter(seguraXp).map((pk) => idDe(pk.id))
    const naBolsa = Math.max(0, Math.floor(Number(eu.items && eu.items[XP_SHARE_ID]) || 0))
    const totalXp = naBolsa + atuaisXp.length
    const vagasPosto = postos.map((p) => ({ atual: p.atual, desejado: null }))
    const vagasXp = Array.from({ length: totalXp }, (_, i) => ({ atual: atuaisXp[i] ?? null, desejado: null }))

    if (c.postosXp) {
      const vagas = [...vagasPosto, ...vagasXp]
      const { semLugar, prioridade } = escolher(vagas, ids, porId, abaixo)
      // Postos primeiro: quem segura Exp. Share ainda está em `semLugar` e disputa um posto livre (dá mais XP).
      preencher(vagasPosto, semLugar, prioridade)
      preencher(vagasXp, semLugar, prioridade)
      manterSobra(vagas)
    } else {
      for (const v of [...vagasPosto, ...vagasXp]) v.desejado = v.atual
    }
    let desejadosXp = vagasXp.map((v) => v.desejado).filter((id) => id != null)

    const eq = c.equipe ? planejarEquipe(eu, c, nota, vagasEq, emTreino, vagasPosto) : { vagas: [], trocas: 0, abaixo: 0, treino: [] }
    if (c.postosXp && eq.treino.length && totalXp > 0) {
      // Exp. Share: primeiro quem treina na equipe; depois os de hoje, abaixo de X antes, na ordem da fila.
      const rank = new Map(ids.map((id, k) => [id, k]))
      const pos = (id) => (rank.has(id) ? rank.get(id) : Infinity)
      const resto = desejadosXp.filter((id) => !eq.treino.includes(id))
        .sort((a, b) => Number(abaixo(b)) - Number(abaixo(a)) || pos(a) - pos(b))
      desejadosXp = [...eq.treino, ...resto].slice(0, totalXp)
    }

    return {
      postos: postos.map((p, i) => ({ ...p, desejado: vagasPosto[i].desejado })),
      xpShare: { atuais: atuaisXp, desejados: desejadosXp, total: totalXp, naBolsa },
      abaixo: ids.filter(abaixo).length,
      candidatos: cand.length,
      equipe: { vagas: eq.vagas, trocas: eq.trocas, abaixo: eq.abaixo }
    }
  }
```

(d) Em `passos`, logo depois da linha `const emPosto = new Set(...)`, acrescentar:

```js
    // quem ainda vai entrar numa vaga de treino só recebe o Exp. Share depois da ida ao Centro
    const entrando = new Set(((plano.equipe && plano.equipe.vagas) || [])
      .filter((v) => v.desejado != null && v.desejado !== v.atual).map((v) => v.desejado))
```

e trocar a condição do laço de equipar por:

```js
      if (seguram.has(id) || emPosto.has(id) || entrando.has(id) || livres <= 0) continue
```

(e) Em `motivoParaNaoAgir`, logo depois da linha que devolve `'não reconheci a Coleção ★ desta conta; nada será trocado'`:

```js
    if (c.equipe) {
      const slots = pokemons.filter((pk) => pk && pk.slot != null).map((pk) => Number(pk.slot))
      const fora = slots.some((s) => !Number.isInteger(s) || s < 0 || s >= MAX_EQUIPE)
      if (fora || new Set(slots).size !== slots.length) return 'esperando a conta sincronizar (equipe)'
    }
```

(f) Em `avisarNiveis`, trocar a linha do `naVaga` por:

```js
    const naVaga = new Set([
      ...plano.postos.map((p) => p.atual), ...plano.xpShare.atuais, ...plano.equipe.vagas.map((v) => v.atual)
    ].filter((id) => id != null))
```

(g) Em `_interno`, acrescentar `vagasEquipe, candidatosEquipe,` depois de `candidatos,`.

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/main/treinador-script.test.ts`
Expected: PASS (todos, inclusive os de antes: com `equipe: false` nada mudou).

- [ ] **Step 5: Commit**

```bash
git add modulos/pokeidle-hub/treinador/treinador.js tests/main/treinador-script.test.ts
git commit -m "feat: fila do Treinador de XP com as vagas de treino da equipe

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: A próxima troca da equipe e a hunt comum

**Files:**
- Modify: `modulos/pokeidle-hub/treinador/treinador.js` (seção `// ---------- passos ----------`, `_interno`)
- Test: `tests/main/treinador-script.test.ts` (describe novo `treinador.js: passoEquipe e naHuntComum`)

**Interfaces:**
- Consumes: `plano.equipe.vagas` (Task 2), `nomeDe`, `travadosDe`, `idDe`.
- Produces (expostos em `_interno`):
  - `naHuntComum(e) → boolean`: `huntSlug` preenchido e nada de `noCentro`, `safari.dentro`, `casa.dentro`,
    `boss.arena`, `torre`, `mistico`.
  - `passoEquipe(eu, plano) → passo | null`, com o formato dos passos de hoje (`{ chave, xp: false, msg, confere(e),
    texto }`). Chaves: `'equipe-tirar:<id>'` e `'equipe-por:<slot>:<id>'`.

- [ ] **Step 1: Escrever os testes que falham**

Acrescentar depois do describe da Task 2:

```ts
describe('treinador.js: passoEquipe e naHuntComum', () => {
  const { interno } = carregar()

  it('naHuntComum: hunt comum sim; Centro, Safari, casa, arena, torre, místico ou sem hunt não', () => {
    expect(interno.naHuntComum({ huntSlug: 'rota-1' })).toBe(true)
    for (const extra of [{ noCentro: true }, { safari: { dentro: true } }, { casa: { dentro: 5 } }, { boss: { arena: { key: 'x' } } }, { torre: { andar: 1 } }, { mistico: { speciesId: 1 } }]) {
      expect(interno.naHuntComum({ huntSlug: 'rota-1', ...extra })).toBe(false)
    }
    expect(interno.naHuntComum({ huntSlug: null })).toBe(false)
  })

  it('da última vaga para a primeira: tira o ocupante, depois põe o desejado', () => {
    const eu = conta({ activeId: 1, travados: [3], pokemons: [
      pk(1, 300, { slot: 0 }), pk(3, 100, { slot: 3 }), pk(4, 100, { slot: 4 }), pk(5, 5), pk(6, 7)] })
    const plano = { equipe: { vagas: [
      { slot: 3, atual: 3 as number | null, desejado: 5, congelada: false },
      { slot: 4, atual: 4 as number | null, desejado: 6, congelada: false }], trocas: 2, abaixo: 2 } }
    const p1 = interno.passoEquipe(eu, plano)
    expect(p1.msg).toEqual({ t: 'team.move', pokemonId: 4, slot: null })
    expect(p1.chave).toBe('equipe-tirar:4')
    expect(p1.xp).toBe(false)
    expect(p1.texto).toBe('#4 saiu da equipe (Depot)')
    expect(p1.confere(eu)).toBe(false)
    ;(eu.pokemons[2] as Pk).slot = null
    expect(p1.confere(eu)).toBe(true)

    plano.equipe.vagas[1].atual = null
    const p2 = interno.passoEquipe(eu, plano)
    expect(p2.msg).toEqual({ t: 'team.move', pokemonId: 6, slot: 4 })
    expect(p2.chave).toBe('equipe-por:4:6')
    expect(p2.texto).toBe('#6 entrou na equipe (vaga 5)')
    expect(p2.confere(eu)).toBe(false)
    ;(eu.pokemons[4] as Pk).slot = 4
    expect(p2.confere(eu)).toBe(true)

    plano.equipe.vagas[1].atual = 6
    const p3 = interno.passoEquipe(eu, plano)
    expect(p3.msg).toEqual({ t: 'team.move', pokemonId: 3, slot: null })
    expect(p3.texto).toBe('#3 saiu da equipe (Coleção ★)')
  })

  it('vaga congelada ou já certa: nenhum passo', () => {
    const plano = { equipe: { vagas: [
      { slot: 3, atual: 3, desejado: 3, congelada: false },
      { slot: 4, atual: 4, desejado: 9, congelada: true }], trocas: 0, abaixo: 0 } }
    expect(interno.passoEquipe(conta({ pokemons: [pk(3, 1, { slot: 3 }), pk(4, 1, { slot: 4 })] }), plano)).toBeNull()
  })
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/main/treinador-script.test.ts -t "passoEquipe"`
Expected: FAIL (`interno.naHuntComum is not a function`).

- [ ] **Step 3: Implementar**

Em `modulos/pokeidle-hub/treinador/treinador.js`, logo antes da função `proximoPasso`:

```js
  /** Numa hunt comum, de onde dá para ir ao Centro e voltar para ela depois? */
  function naHuntComum(e) {
    return !!(e && e.huntSlug) && !e.noCentro && !(e.safari && e.safari.dentro) && !(e.casa && e.casa.dentro) &&
      !(e.boss && e.boss.arena) && !e.torre && !e.mistico
  }
  const slotDe = (e, id) => {
    const pk = (e.pokemons || []).find((p) => p && idDe(p.id) === id)
    return pk && pk.slot != null ? Number(pk.slot) : null
  }
  /**
   * A próxima troca da equipe (só no Centro): da última vaga de treino para a primeira, tira o ocupante
   * (`team.move` com `slot: null`; quem é da Coleção ★ continua nela, o resto vai para o Depot) e depois põe o desejado.
   */
  function passoEquipe(eu, plano) {
    const vagas = [...plano.equipe.vagas].sort((a, b) => b.slot - a.slot)
    for (const v of vagas) {
      if (v.congelada || v.desejado === v.atual) continue
      if (v.atual != null) {
        const id = v.atual
        const destino = travadosDe(eu).has(id) ? 'Coleção ★' : 'Depot'
        return {
          chave: 'equipe-tirar:' + id, xp: false,
          msg: { t: 'team.move', pokemonId: id, slot: null },
          confere: (e) => slotDe(e, id) !== v.slot,
          texto: nomeDe(eu, id) + ' saiu da equipe (' + destino + ')'
        }
      }
      const id = v.desejado
      return {
        chave: 'equipe-por:' + v.slot + ':' + id, xp: false,
        msg: { t: 'team.move', pokemonId: id, slot: v.slot },
        confere: (e) => slotDe(e, id) === v.slot,
        texto: nomeDe(eu, id) + ' entrou na equipe (vaga ' + (v.slot + 1) + ')'
      }
    }
    return null
  }
```

Em `_interno`, acrescentar `naHuntComum, passoEquipe,` depois de `proximoPasso,`.

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/main/treinador-script.test.ts`
Expected: PASS (todos).

- [ ] **Step 5: Commit**

```bash
git add modulos/pokeidle-hub/treinador/treinador.js tests/main/treinador-script.test.ts
git commit -m "feat: próxima troca da equipe e checagem de hunt comum no Treinador de XP

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: A ida ao Centro no ciclo

**Files:**
- Modify: `modulos/pokeidle-hub/treinador/treinador.js` (constantes, seção `// ---------- ciclo ----------`,
  `publicar`, `// ---------- storage ----------`, `_interno`)
- Test: `tests/main/treinador-script.test.ts` (describe novo `treinador.js: ida ao Centro`)

**Interfaces:**
- Consumes: `planejar(...).equipe` (Task 2), `passoEquipe`, `naHuntComum` (Task 3), `cfg.equipeIntervaloMin` (Task 1).
- Produces:
  - Chave de storage `hub_treinador_viagem` = `{ viagem: null | { fase: 'ir'|'trocar'|'voltar', huntSlug, desde,
    faseDesde, nossa }, ultimaIdaEm }`.
  - `hub_treinador_estado` com `equipe`, `equipeTotal` e `proximaIdaEm` (para o editor da Task 5).
  - `_interno.envios()` (cópia dos envios da última hora) e `_interno.viagem()`.

- [ ] **Step 1: Escrever os testes que falham**

Acrescentar no fim de `tests/main/treinador-script.test.ts`:

```ts
describe('treinador.js: ida ao Centro', () => {
  async function ligado(eu: any, o: Opcoes & { cfg?: Pk } = {}) {
    const r = carregar({ ...o, storage: { hub_treinador: CFG({ equipe: true, equipeVagas: 1, ...o.cfg }), hub_treinador_ativo: true, ...(o.storage ?? {}) } })
    await tick()
    r.enviados.length = 0
    r.handlers.estado(eu)
    return r
  }
  /** Equipe: 1 luta (vaga 0); 4 treina na vaga 4 e já está em X; 5 (Depot, nível 5) espera a vaga. Na hunt rota-1. */
  const contaHunt = (extra: Pk = {}): any => ({
    ...conta({ activeId: 1, travados: [], pokemons: [pk(1, 300, { slot: 0 }), pk(4, 100, { slot: 4 }), pk(5, 5)] }),
    huntSlug: 'rota-1', noCentro: false, ...extra
  })
  /** O jogo aplica uma mudança e um estado novo chega 3 s depois (freio de 3 s vencido). */
  const passo = (r: any, eu: any, mudar?: (e: any) => void) => { if (mudar) mudar(eu); r.relogio.t += 3000; r.handlers.estado(eu) }
  const noCentro = (e: any) => { e.noCentro = true; e.huntSlug = null }
  const ALERTA_TROCA = { tipo: 'alerta', texto: 'Treinador: não consegui trocar a equipe; voltando para a hunt' }

  it('ida completa: centro.ir → tira → põe → volta para a hunt, confirmando cada passo', async () => {
    const eu = contaHunt()
    const r = await ligado(eu)
    expect(r.enviados).toEqual([{ t: 'centro.ir' }])
    expect(r.relatos).toContainEqual({ tipo: 'info', texto: 'Treinador: indo ao Centro para trocar a equipe' })
    expect(r.storage.hub_treinador_viagem).toMatchObject({ viagem: { fase: 'ir', huntSlug: 'rota-1', nossa: true } })
    passo(r, eu, noCentro)
    expect(r.enviados[1]).toEqual({ t: 'team.move', pokemonId: 4, slot: null })
    passo(r, eu, (e) => { e.pokemons[1].slot = null })
    expect(r.enviados[2]).toEqual({ t: 'team.move', pokemonId: 5, slot: 4 })
    passo(r, eu, (e) => { e.pokemons[2].slot = 4 })
    expect(r.enviados[3]).toEqual({ t: 'hunt.select', slug: 'rota-1' })
    passo(r, eu, (e) => { e.noCentro = false; e.huntSlug = 'rota-1' })
    expect(r.enviados).toHaveLength(4)
    expect(r.storage.hub_treinador_viagem).toEqual({ viagem: null, ultimaIdaEm: r.relogio.t })
    expect(r.relatos.map((x: any) => x.texto)).toEqual(expect.arrayContaining([
      'Treinador: no Centro Pokémon', 'Treinador: #4 saiu da equipe (Depot)',
      'Treinador: #5 entrou na equipe (vaga 5)', 'Treinador: de volta à hunt rota-1']))
  })

  it('não vai de novo antes do intervalo mínimo; o estado mostra a próxima ida', async () => {
    const eu = contaHunt()
    const ultima = 1_000_000 - 60_000
    const r = await ligado(eu, { storage: { hub_treinador_viagem: { viagem: null, ultimaIdaEm: ultima } } })
    expect(r.enviados).toEqual([])
    expect(r.storage.hub_treinador_estado).toMatchObject({ equipe: 1, equipeTotal: 1, proximaIdaEm: ultima + 15 * 60_000 })
    r.relogio.t += 14 * 60_000
    r.tr.ciclo()
    expect(r.enviados).toEqual([{ t: 'centro.ir' }])
  })

  it('fora de uma hunt comum (Safari): não sai', async () => {
    const r = await ligado(contaHunt({ safari: { dentro: true } }))
    expect(r.enviados).toEqual([])
  })

  it('a hunt não libera a saída em 10 min: desiste da ida e avisa', async () => {
    const eu = contaHunt({ centroLivreEm: 2_000_000_000, servidorAgora: 1 })
    const r = await ligado(eu)
    expect(r.enviados).toEqual([])
    expect(r.storage.hub_treinador_estado.proximo).toBe('esperando a hunt liberar a saída para o Centro')
    r.relogio.t += 601_000
    r.tr.ciclo()
    expect(r.relatos).toContainEqual({ tipo: 'alerta', texto: 'Treinador: a hunt não liberou a ida ao Centro em 10 min; a troca da equipe fica para a próxima' })
    expect(r.storage.hub_treinador_viagem).toEqual({ viagem: null, ultimaIdaEm: r.relogio.t })
    expect(r.enviados).toEqual([])
  })

  it('só sai se a ida inteira couber no limite de 60 por hora', async () => {
    const casas = Array.from({ length: 100 }, () => ['comum', [null]] as [string, (number | null)[]])
    const colecao = Array.from({ length: 100 }, (_, i) => pk(11 + i, 10))
    const time = [pk(1, 300, { slot: 0 }), pk(2, 100, { slot: 1 }), pk(3, 100, { slot: 2 }), pk(4, 100, { slot: 3 }), pk(5, 100, { slot: 4 })]
    const depot = [101, 102, 103, 104].map((id) => pk(id, 5))
    const eu: any = { ...conta({ activeId: 1, casas, travados: colecao.map((p) => p.id as number), pokemons: [...time, ...colecao, ...depot] }), huntSlug: 'rota-1', noCentro: false }
    const r = await ligado(eu, { cfg: { equipe: false } })
    const aplicar = () => {
      const m = r.enviados[r.enviados.length - 1] as any
      if (m?.t === 'xpshare.escolher') eu.casa.lista.find((c: any) => c.id === m.casaId).postos[m.slot] = m.pokemonId
    }
    for (let i = 0; i < 200 && r.enviados.length < 51; i++) { aplicar(); r.relogio.t += 4000; r.tr.ciclo() }
    expect(r.enviados).toHaveLength(51)
    r.mudar({ hub_treinador: CFG({ equipe: true, equipeVagas: 4 }) }) // 4 trocas = 10 comandos: 51 + 10 > 60
    for (let i = 0; i < 200 && r.enviados.length < 60; i++) { aplicar(); r.relogio.t += 4000; r.tr.ciclo() }
    expect(r.enviados).toHaveLength(60)
    expect(r.enviados.some((m: any) => m.t === 'centro.ir')).toBe(false)
  })

  it('conta já no Centro (o jogador foi à mão): troca sem esperar o intervalo e não leva para a hunt', async () => {
    const eu = contaHunt({ noCentro: true, huntSlug: null })
    const r = await ligado(eu, { storage: { hub_treinador_viagem: { viagem: null, ultimaIdaEm: 1_000_000 } } })
    expect(r.enviados).toEqual([{ t: 'team.move', pokemonId: 4, slot: null }])
    passo(r, eu, (e) => { e.pokemons[1].slot = null })
    passo(r, eu, (e) => { e.pokemons[2].slot = 4 })
    passo(r, eu)
    expect(r.enviados).toHaveLength(2)
    expect(r.storage.hub_treinador_viagem).toMatchObject({ viagem: null })
  })

  it('trocas que passam de 2 min: volta para a hunt com alerta', async () => {
    const eu = contaHunt()
    const r = await ligado(eu)
    passo(r, eu, noCentro) // chegou; manda tirar o 4, que o jogo nunca aplica
    r.relogio.t += 121_000
    r.tr.ciclo()
    expect(r.relatos).toContainEqual(ALERTA_TROCA)
    expect(r.enviados[r.enviados.length - 1]).toEqual({ t: 'hunt.select', slug: 'rota-1' })
  })

  it('troca recusada 3 vezes: desiste das trocas e volta para a hunt', async () => {
    const eu = contaHunt()
    const r = await ligado(eu)
    passo(r, eu, noCentro)
    for (let i = 0; i < 6; i++) { r.relogio.t += 16_000; r.tr.ciclo() }
    expect(r.enviados.filter((m: any) => m.t === 'team.move')).toHaveLength(3)
    expect(r.enviados[r.enviados.length - 1]).toEqual({ t: 'hunt.select', slug: 'rota-1' })
    expect(r.relatos).toContainEqual(ALERTA_TROCA)
  })

  it('volta recusada: repete com espera crescente, fora do limite por hora, e avisa uma vez', async () => {
    const eu = contaHunt({ noCentro: true, huntSlug: null })
    const viagem = { fase: 'voltar', huntSlug: 'rota-1', desde: 1, faseDesde: 1, nossa: true }
    const r = await ligado(eu, { storage: { hub_treinador_viagem: { viagem, ultimaIdaEm: 0 } } })
    expect(r.enviados).toEqual([{ t: 'hunt.select', slug: 'rota-1' }])
    for (let i = 0; i < 40; i++) { r.relogio.t += 16_000; r.tr.ciclo() }
    expect(r.enviados.filter((m: any) => m.t === 'hunt.select').length).toBeGreaterThanOrEqual(4)
    expect(r.relatos.filter((x: any) => x.texto === 'Treinador: não consegui voltar para a hunt rota-1; a conta está no Centro')).toHaveLength(1)
    expect(r.interno.envios()).toEqual([])
  })

  it('página recarregada no meio da ida: retoma pela fase gravada', async () => {
    const eu = contaHunt({ noCentro: true, huntSlug: null })
    const viagem = { fase: 'ir', huntSlug: 'rota-1', desde: 1_000_000, faseDesde: 1_000_000, nossa: true }
    const r = await ligado(eu, { storage: { hub_treinador_viagem: { viagem, ultimaIdaEm: 0 } } })
    expect(r.enviados).toEqual([{ t: 'team.move', pokemonId: 4, slot: null }])
    expect(r.storage.hub_treinador_viagem).toMatchObject({ viagem: { fase: 'trocar', huntSlug: 'rota-1', nossa: true } })
  })

  it('desligar o módulo no meio da ida: espera o comando em andamento, para as trocas e volta para a hunt', async () => {
    const eu = contaHunt()
    const r = await ligado(eu)
    passo(r, eu, noCentro) // manda tirar o 4
    passo(r, eu, (e) => { e.pokemons[1].slot = null }) // tirou: manda pôr o 5
    r.relogio.t += 3000
    r.mudar({ hub_treinador_ativo: false }) // o pôr ainda não foi confirmado
    expect(r.enviados).toHaveLength(3)
    passo(r, eu, (e) => { e.pokemons[2].slot = 4 })
    expect(r.enviados[r.enviados.length - 1]).toEqual({ t: 'hunt.select', slug: 'rota-1' })
    expect(r.enviados.filter((m: any) => m.t === 'team.move')).toHaveLength(2)
  })

  it('durante a ida, postos e Exp. Share esperam', async () => {
    const eu: any = { ...conta({ activeId: 1, casas: [['rara', [null]]], travados: [7], pokemons: [
      pk(1, 300, { slot: 0 }), pk(4, 100, { slot: 4 }), pk(5, 5), pk(7, 10)] }), huntSlug: 'rota-1', noCentro: false }
    const r = await ligado(eu)
    expect(r.enviados).toEqual([{ t: 'centro.ir' }])
    passo(r, eu, noCentro)
    expect(r.enviados[1]).toEqual({ t: 'team.move', pokemonId: 4, slot: null })
  })
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/main/treinador-script.test.ts -t "ida ao Centro"`
Expected: FAIL (nenhum `centro.ir` é enviado).

- [ ] **Step 3: Implementar**

Em `modulos/pokeidle-hub/treinador/treinador.js`:

(a) Constantes, depois de `const CHAVE_ESTADO = …`:

```js
  /** A ida ao Centro em andamento e a última ida: { viagem, ultimaIdaEm } (vai para o disco; muda poucas vezes). */
  const CHAVE_VIAGEM = 'hub_treinador_viagem'
  const FASES_VIAGEM = ['ir', 'trocar', 'voltar']
```

e depois de `const FREIO_ESTADO_MS = 5000`:

```js
  /** Ida ao Centro: trocas por no máximo 2 min; a hunt tem 10 min para liberar a saída; 3 recusas encerram um passo. */
  const PRAZO_TROCAR_MS = 120000
  const PRAZO_IR_MS = 600000
  const MAX_FALHAS = 3
```

(b) Na seção do ciclo, depois de `const falhas = new Map()`:

```js
  /** A ida ao Centro em andamento (null = nenhuma) e quando terminou a última. */
  let viagem = null
  let ultimaIdaEm = 0
  let voltaAvisada = false
  /** O último plano (para publicar o estado durante a volta, que não refaz a fila). */
  let ultimoPlano = null

  function gravarViagem() {
    try { chrome.storage.local.set({ [CHAVE_VIAGEM]: { viagem, ultimaIdaEm } }) } catch { /* storage indisponível */ }
  }
  function lerViagem(v) {
    const o = v && typeof v === 'object' ? v : {}
    ultimaIdaEm = Number(o.ultimaIdaEm) || 0
    const w = o.viagem
    viagem = w && typeof w === 'object' && FASES_VIAGEM.includes(w.fase)
      ? { fase: w.fase, huntSlug: typeof w.huntSlug === 'string' ? w.huntSlug : null, desde: Number(w.desde) || 0, faseDesde: Number(w.faseDesde) || 0, nossa: !!w.nossa }
      : null
  }
  function iniciarViagem(t, fase, huntSlug, nossa) {
    viagem = { fase, huntSlug, desde: t, faseDesde: t, nossa }
    gravarViagem()
  }
  function mudarFase(fase, t) {
    viagem = { ...viagem, fase, faseDesde: t }
    gravarViagem()
  }
  function fimViagem(t) {
    viagem = null
    ultimaIdaEm = t
    voltaAvisada = false
    // A próxima ida começa sem as esperas de falha desta.
    for (const k of [...falhas.keys()]) if (/^(equipe-|centro:|hunt:)/.test(k)) falhas.delete(k)
    gravarViagem()
  }
```

(c) Logo depois da função `falhar`, acrescentar:

```js
  /** Confere o passo enviado: 'esperando' (sem resposta, dentro do prazo) ou null (confirmado ou vencido: segue). */
  function conferirPendente(t) {
    if (!pendente) return null
    if (pendente.passo.confere(eu)) {
      falhas.delete(pendente.passo.chave)
      relatar('info', pendente.passo.texto)
      pendente = null
      return null
    }
    if (t < pendente.ate) return 'esperando'
    falhar(pendente.passo.chave, t)
    pendente = null
    return null
  }

  /**
   * Manda o passo se os freios deixam; devolve o que o estado deve mostrar ({ proximo, em }). `semLimite`: não conta no
   * limite por hora (a volta para a hunt: a conta não pode ficar parada no Centro).
   */
  function enviarPasso(p, t, semLimite) {
    if (t - ultimoEnvio < INTERVALO_MS) return { proximo: p.texto, em: ultimoEnvio + INTERVALO_MS }
    envios = envios.filter((e) => t - e < 3600000)
    if (!semLimite && envios.length >= MAX_POR_HORA) return { proximo: 'limite de 60 comandos por hora', em: envios[0] + 3600000 }
    if (bloqueado(p.chave, t)) return { proximo: 'esperando para tentar de novo', em: falhas.get(p.chave).ate }
    if (!PIH.enviar(p.msg)) return { proximo: 'sem conexão com o jogo', em: 0 }
    ultimoEnvio = t
    if (!semLimite) envios.push(t)
    if (p.xp) ultimoXp = t
    pendente = { passo: p, ate: t + PRAZO_CONFIRMA_MS }
    return { proximo: 'esperando o jogo confirmar', em: 0 }
  }

  /** Volta para a hunt guardada; confirmado com a conta fora do Centro e numa hunt (qualquer uma). */
  function voltar(t) {
    if (!eu.noCentro && eu.huntSlug) { fimViagem(t); publicar(ultimoPlano, '', 0); return }
    const slug = viagem.huntSlug
    if (!slug) {
      fimViagem(t)
      relatar('alerta', 'não sei para qual hunt voltar; a conta ficou no Centro')
      return
    }
    const p = {
      chave: 'hunt:volta', xp: false,
      msg: { t: 'hunt.select', slug },
      confere: (e) => !e.noCentro && !!e.huntSlug,
      texto: 'de volta à hunt ' + slug
    }
    const f = falhas.get(p.chave)
    if (f && f.n >= MAX_FALHAS && !voltaAvisada) {
      voltaAvisada = true
      relatar('alerta', 'não consegui voltar para a hunt ' + slug + '; a conta está no Centro')
    }
    const r = enviarPasso(p, t, true)
    publicar(ultimoPlano, r.proximo, r.em)
  }

  /**
   * Antes do resto do ciclo: a volta para a hunt sai mesmo com o módulo desligado ou o estado duvidoso. Rotação desligada,
   * trocas passando de 2 min ou a hunt sem liberar a saída por 10 min encerram a ida; um comando ainda sem resposta
   * decide onde a conta está, então é esperado antes. Devolve true quando o ciclo acaba aqui.
   */
  function vigiarViagem(t) {
    if (viagem.fase !== 'voltar') {
      const desligada = !ativo || !cfg.equipe
      const trocasVencidas = viagem.fase === 'trocar' && t - viagem.faseDesde > PRAZO_TROCAR_MS
      const idaVencida = viagem.fase === 'ir' && !eu.noCentro && t - viagem.desde > PRAZO_IR_MS
      if (!desligada && !trocasVencidas && !idaVencida) return false
      if (conferirPendente(t) === 'esperando') return true
      if (!desligada && trocasVencidas) relatar('alerta', 'não consegui trocar a equipe; voltando para a hunt')
      if (!desligada && idaVencida && !eu.noCentro) relatar('alerta', 'a hunt não liberou a ida ao Centro em 10 min; a troca da equipe fica para a próxima')
      if (!(viagem.nossa && eu.noCentro)) { fimViagem(t); return false }
      mudarFase('voltar', t)
    } else if (conferirPendente(t) === 'esperando') {
      publicar(ultimoPlano, 'esperando o jogo confirmar', 0)
      return true
    }
    voltar(t)
    return true
  }

  /** A ida ao Centro para trocar a equipe. Devolve true quando cuidou do ciclo (postos e Exp. Share esperam). */
  function cicloViagem(t, plano) {
    if (!viagem) {
      if (!plano.equipe.trocas) return false
      if (eu.noCentro) iniciarViagem(t, 'trocar', null, false)
      else {
        if (t < ultimaIdaEm + cfg.equipeIntervaloMin * 60000) return false
        if (!naHuntComum(eu)) return false
        envios = envios.filter((e) => t - e < 3600000)
        if (envios.length + 2 + 2 * plano.equipe.trocas > MAX_POR_HORA) return false
        iniciarViagem(t, 'ir', eu.huntSlug, true)
        relatar('info', 'indo ao Centro para trocar a equipe')
      }
    }
    if (viagem.fase === 'ir') {
      if (!eu.noCentro) {
        // A mesma trava do jogo para sair da hunt (3 s sem dano trocado); sem os campos, manda e confere.
        if (Number(eu.centroLivreEm) > Number(eu.servidorAgora)) {
          publicar(plano, 'esperando a hunt liberar a saída para o Centro', 0)
          return true
        }
        const ir = { chave: 'centro:ir', xp: false, msg: { t: 'centro.ir' }, confere: (e) => !!e.noCentro, texto: 'no Centro Pokémon' }
        const r = enviarPasso(ir, t, false)
        publicar(plano, r.proximo, r.em)
        return true
      }
      mudarFase('trocar', t)
    }
    if (viagem.fase === 'trocar') {
      const p = eu.noCentro ? passoEquipe(eu, plano) : null
      const desistir = !!p && (falhas.get(p.chave) || { n: 0 }).n >= MAX_FALHAS
      if (p && !desistir) {
        const r = enviarPasso(p, t, false)
        publicar(plano, r.proximo, r.em)
        return true
      }
      if (desistir) relatar('alerta', 'não consegui trocar a equipe; voltando para a hunt')
      if (!viagem.nossa) { fimViagem(t); publicar(plano, '', 0); return true }
      mudarFase('voltar', t)
    }
    voltar(t)
    return true
  }
```

(d) Em `publicar`, no objeto `est`, depois de `proximoEm: proximoEm || 0`:

```js
      proximoEm: proximoEm || 0,
      equipe: plano && plano.equipe ? plano.equipe.abaixo : 0,
      equipeTotal: plano && plano.equipe ? plano.equipe.vagas.length : 0,
      proximaIdaEm: plano && plano.equipe && plano.equipe.trocas > 0 && !viagem ? ultimaIdaEm + cfg.equipeIntervaloMin * 60000 : 0
```

(e) Trocar a função `ciclo` inteira por:

```js
  function ciclo() {
    const t = agora()
    if (!pronto || !eu || !Array.isArray(eu.pokemons)) return
    ultimoCiclo = t
    // A ida ao Centro vem antes de tudo: a volta para a hunt sai mesmo com o módulo desligado ou o estado duvidoso.
    if (viagem && vigiarViagem(t)) return
    if (!ativo || !eu.casa) return
    if (!especies) void carregarEspecies()
    if ((cfg.notaMin > 0 || cfg.ordem === 'nota') && !notaFn) {
      void carregarNota()
      publicar(null, 'carregando a nota do jogo', 0)
      return
    }
    const nota = criarNota()
    const motivo = motivoParaNaoAgir(eu, cfg, nota)
    if (motivo) { publicar(null, motivo, 0); return }
    const plano = planejar(eu, cfg, nota)
    ultimoPlano = plano
    avisarNiveis(eu, plano)
    avisarFila(plano)

    if (conferirPendente(t) === 'esperando') { publicar(plano, 'esperando o jogo confirmar', 0); return }
    if (cfg.equipe && cicloViagem(t, plano)) return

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
    const r = enviarPasso(p, t, false)
    publicar(plano, r.proximo, r.em)
  }
```

(f) Na seção do storage, trocar o `get` por:

```js
    chrome.storage.local.get([CHAVE_CFG, CHAVE_ATIVO, CHAVE_VIAGEM]).then((r) => {
      cfg = normalizar(r && r[CHAVE_CFG])
      ativo = !!(r && r[CHAVE_ATIVO])
      lerViagem(r && r[CHAVE_VIAGEM])
      pronto = true
      ciclo()
    }).catch(() => { /* storage indisponível */ })
```

(g) Em `_interno`, acrescentar `envios: () => envios.slice(), viagem: () => viagem,` depois de `pendente: () => pendente,`.

(h) Atualizar o comentário do topo do arquivo (linhas 2-4), acrescentando depois da primeira frase: `Com a rotação da
equipe ligada, troca também as últimas vagas da equipe no Centro Pokémon e volta para a hunt (hub_treinador_viagem).`

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/main/treinador-script.test.ts`
Expected: PASS (todos, inclusive os de antes: o caminho dos postos e do Exp. Share só ganhou o `enviarPasso`).

- [ ] **Step 5: Commit**

```bash
git add modulos/pokeidle-hub/treinador/treinador.js tests/main/treinador-script.test.ts
git commit -m "feat: Treinador de XP vai ao Centro trocar a equipe e volta para a hunt

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Editor do Treinador com as duas opções

**Files:**
- Modify: `src/renderer/components/TreinadorXp.svelte`
- Modify: `src/renderer/lib/i18n.ts` (dicionários `pt`, perto da linha 176, e `en`, perto da linha 506)

**Interfaces:**
- Consumes: `TreinadorCfg` (Task 1: `postosXp`, `equipe`, `equipeVagas`, `equipeOrigem`, `equipeIntervaloMin`) e
  `EstadoTreinador` (`equipe`, `equipeTotal`, `proximaIdaEm`).
- Produces: nada para outras tarefas.

- [ ] **Step 1: Chaves novas no i18n**

Em `src/renderer/lib/i18n.ts`, dicionário `pt`: trocar `'treinador.dica'` por

```ts
  'treinador.dica': 'Sobe os pokémons até o nível alvo, na ordem abaixo, com duas opções que funcionam juntas. Com "Postos das casas e Exp. Share" ligado, todos os postos e todos os Exp. Share da conta seguem esta fila.',
```

e acrescentar depois de `'treinador.novo'`:

```ts
  'treinador.postos_xp': 'Postos das casas e Exp. Share',
  'treinador.equipe': 'Rotação da equipe',
  'treinador.equipe_dica': 'Troca as últimas vagas da equipe pelo próximo da fila quando chegam no nível alvo. A troca é no Centro Pokémon: o Hub sai da hunt, troca e volta para ela. Quem luta nunca sai.',
  'treinador.equipe_vagas': 'Vagas de treino (as últimas)',
  'treinador.equipe_origem': 'Origem',
  'treinador.origem_ambos': 'Depot e Coleção ★',
  'treinador.origem_depot': 'Só Depot',
  'treinador.origem_colecao': 'Só Coleção ★',
  'treinador.equipe_intervalo': 'Intervalo mínimo entre idas ao Centro (min)',
  'treinador.equipe_estado': 'Equipe: {n} de {total} vagas de treino abaixo do nível alvo',
  'treinador.proxima_ida': 'Próxima ida ao Centro às {hora}',
  'treinador.proxima_ida_ja': 'Próxima ida ao Centro assim que a hunt liberar',
```

Dicionário `en`: trocar `'treinador.dica'` por

```ts
  'treinador.dica': 'Raises your pokémon to the target level, in the order below, with two options that work together. With "House posts and Exp. Share" on, every post and every Exp. Share of the account follows this queue.',
```

e acrescentar depois de `'treinador.novo'`:

```ts
  'treinador.postos_xp': 'House posts and Exp. Share',
  'treinador.equipe': 'Team rotation',
  'treinador.equipe_dica': 'Swaps the last team slots for the next in the queue when they reach the target level. Swapping happens at the Pokémon Center: the Hub leaves the hunt, swaps and goes back to it. The fighting pokémon never leaves.',
  'treinador.equipe_vagas': 'Training slots (the last ones)',
  'treinador.equipe_origem': 'Source',
  'treinador.origem_ambos': 'Depot and Collection ★',
  'treinador.origem_depot': 'Depot only',
  'treinador.origem_colecao': 'Collection ★ only',
  'treinador.equipe_intervalo': 'Minimum interval between Center trips (min)',
  'treinador.equipe_estado': 'Team: {n} of {total} training slots below the target level',
  'treinador.proxima_ida': 'Next Center trip at {hora}',
  'treinador.proxima_ida_ja': 'Next Center trip as soon as the hunt allows',
```

- [ ] **Step 2: O editor**

Em `src/renderer/components/TreinadorXp.svelte`, trocar todo o bloco `{#if pronto} … {/if}` (o markup) por:

```svelte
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
      <label>{$t('treinador.shiny')}
        <select value={cfg.shiny} onchange={(e) => salvar({ shiny: e.currentTarget.value as TreinadorCfg['shiny'] })}>
          <option value="todos">{$t('treinador.shiny_todos')}</option>
          <option value="so">{$t('treinador.shiny_so')}</option>
          <option value="sem">{$t('treinador.shiny_sem')}</option>
        </select></label>
    </div>

    <label class="check"><input type="checkbox" checked={cfg.postosXp} onchange={(e) => salvar({ postosXp: e.currentTarget.checked })} /> {$t('treinador.postos_xp')}</label>
    {#if cfg.postosXp}
      <div class="linha bloco">
        <label>{$t('treinador.local')}
          <select value={cfg.local} onchange={(e) => salvar({ local: e.currentTarget.value as TreinadorCfg['local'] })}>
            <option value="ambos">{$t('treinador.local_ambos')}</option>
            <option value="equipe">{$t('treinador.local_equipe')}</option>
            <option value="colecao">{$t('treinador.local_colecao')}</option>
          </select></label>
      </div>
    {/if}

    <label class="check"><input type="checkbox" checked={cfg.equipe} onchange={(e) => salvar({ equipe: e.currentTarget.checked })} /> {$t('treinador.equipe')}</label>
    {#if cfg.equipe}
      <span class="mudo bloco">{$t('treinador.equipe_dica')}</span>
      <div class="linha bloco">
        <label>{$t('treinador.equipe_vagas')}
          <input type="number" min="1" max="4" step="1" value={cfg.equipeVagas} onchange={(e) => salvar({ equipeVagas: Number(e.currentTarget.value) })} /></label>
        <label>{$t('treinador.equipe_origem')}
          <select value={cfg.equipeOrigem} onchange={(e) => salvar({ equipeOrigem: e.currentTarget.value as TreinadorCfg['equipeOrigem'] })}>
            <option value="ambos">{$t('treinador.origem_ambos')}</option>
            <option value="depot">{$t('treinador.origem_depot')}</option>
            <option value="colecao">{$t('treinador.origem_colecao')}</option>
          </select></label>
        <label>{$t('treinador.equipe_intervalo')}
          <input type="number" min="5" max="240" step="1" value={cfg.equipeIntervaloMin} onchange={(e) => salvar({ equipeIntervaloMin: Number(e.currentTarget.value) })} /></label>
      </div>
    {/if}

    {#if estado && estado.postosTotal + estado.xpShareTotal + estado.equipeTotal === 0}
      <span class="mudo">{estado.proximo ? $t('treinador.parado', { texto: estado.proximo }) : $t('treinador.sem_vagas')}</span>
    {:else if estado}
      {#if estado.postosTotal + estado.xpShareTotal > 0}
        <span class="sub">{$t('treinador.estado', { postos: estado.postos, postosTotal: estado.postosTotal, xp: estado.xpShare, xpTotal: estado.xpShareTotal, fila: estado.fila })}</span>
      {/if}
      {#if estado.equipeTotal > 0}
        <span class="sub">{$t('treinador.equipe_estado', { n: estado.equipe, total: estado.equipeTotal })}</span>
        {#if estado.proximaIdaEm > 0}
          <span class="mudo">{estado.proximaIdaEm > estado.em
            ? $t('treinador.proxima_ida', { hora: hora(estado.proximaIdaEm) })
            : $t('treinador.proxima_ida_ja')}</span>
        {/if}
      {/if}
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
```

E no `<style>`, acrescentar:

```css
  .check { display: flex; flex-direction: row; align-items: center; gap: 6px; color: var(--texto); }
  .bloco { margin-left: 22px; }
```

- [ ] **Step 3: Verificar**

Run: `npm run typecheck`
Expected: 0 erros e 0 avisos.

Run: `npx vitest run tests/renderer tests/shared`
Expected: PASS.

Conferir com busca que todas as chaves `treinador.*` usadas no componente existem nos dois dicionários e que nenhuma
chave `treinador.*` ficou sem uso (`'treinador.local'`, `'treinador.local_*'` continuam usadas):

Run: `grep -o "treinador\.[a-z_]*" src/renderer/components/TreinadorXp.svelte | sort -u`
Expected: cada chave listada aparece duas vezes em `src/renderer/lib/i18n.ts` (uma em `pt`, uma em `en`); as
`treinador.ordem_<o>` são montadas pelo `#each`.

- [ ] **Step 4: Commit**

```bash
git add src/renderer/components/TreinadorXp.svelte src/renderer/lib/i18n.ts
git commit -m "feat: editor do Treinador de XP com a rotação da equipe

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Documentação e verificação completa

**Files:**
- Modify: `modulos/pokeidle-hub/PATCHES.md` (item `treinador/treinador.js` em "Arquivos do Hub")
- Modify: `docs/teste-manual.md` (seção "Módulos do PokeIdle (nativos)", depois dos itens do Treinador)
- Modify: `docs/superpowers/specs/2026-12-09-treinador-rotacao-equipe-design.md` (linha "Estado:")

**Interfaces:**
- Consumes: tudo das Tasks 1-5.
- Produces: nada.

- [ ] **Step 1: PATCHES.md**

No item `treinador/treinador.js`, antes da última frase ("Ao trazer uma versão nova da extensão, mantenha a pasta
`treinador/` como está."), acrescentar:

```markdown
  Com a opção `equipe` da config (rotação da equipe, spec
  `docs/superpowers/specs/2026-12-09-treinador-rotacao-equipe-design.md`), troca também as últimas vagas da equipe
  (`team.move`): vai ao Centro (`centro.ir`), troca um membro por vez e volta para a mesma hunt (`hunt.select`, fora do
  limite por hora); a ida em andamento fica em `hub_treinador_viagem` para sobreviver a recarregar a página.
```

- [ ] **Step 2: Roteiro manual**

Em `docs/teste-manual.md`, depois do último item do Treinador de XP:

```markdown
- [ ] Treinador de XP, rotação da equipe: numa conta com equipe de 5 e um membro numa das últimas vagas perto do nível
  alvo, ligar "Rotação da equipe" (1 vaga, origem Depot e Coleção ★). Quando ele chegar no nível alvo, o Histórico
  mostra "indo ao Centro para trocar a equipe", "… saiu da equipe (Depot)", "… entrou na equipe (vaga 5)" e "de volta à
  hunt …", e a conta volta para a mesma hunt. Quem luta não sai. Avisar se o jogo recusar a troca ou a volta.
- [ ] Rotação da equipe com o intervalo mínimo: a segunda troca só acontece depois do intervalo; o editor mostra
  "Próxima ida ao Centro às …".
- [ ] Rotação da equipe ao recarregar a conta no meio da ida (já no Centro): ela termina as trocas e volta para a hunt.
- [ ] Rotação da equipe + Postos e Exp. Share: quem treina na equipe recebe o Exp. Share primeiro (depois de entrar na
  equipe) e ninguém das vagas de treino vai para um posto.
```

- [ ] **Step 3: Spec**

Na spec da rotação, trocar `Estado: aprovado no brainstorming, aguardando revisão da spec.` por
`Estado: implementado (aguardando teste manual numa conta real).`

- [ ] **Step 4: Verificação completa**

Run: `npm test`
Expected: PASS (todos; mais de 762 testes).

Run: `npm run typecheck`
Expected: 0 erros e 0 avisos.

Run: `npm run build`
Expected: termina sem erro e gera `out/`.

Run: `npx electron . --smoke-modulos`
Expected: sai 0 com `MODULOS OK` (janelas ocultas, `userData` temporário).

Run: `npx electron . --smoke`
Expected: sai 0 com `SMOKE OK`.

- [ ] **Step 5: Commit**

```bash
git add modulos/pokeidle-hub/PATCHES.md docs/teste-manual.md docs/superpowers/specs/2026-12-09-treinador-rotacao-equipe-design.md
git commit -m "docs: rotação da equipe do Treinador no PATCHES e no roteiro manual

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
