# Treinador de XP do PokeIdle — design

Data: 09/12/2026 · Estado: aprovado no brainstorming, aguardando revisão da spec.

## Objetivo

Usar sozinho os dois mecanismos do PokeIdle que repartem XP — os **postos das casas** e o item **Exp. Share** — para
subir os pokémons da conta até um **nível alvo X**, numa ordem escolhida pelo jogador. Quando nenhum pokémon filtrado
estiver abaixo de X, as vagas ficam com o **topo da ordem**, para o XP não ser desperdiçado.

## Como o jogo funciona (cliente 1.537.4, lido em 09/12/2026)

**Exp. Share (item segurado, id 70050, `shared/xp-share-held.mjs`)**
- Quem segura recebe 5% (`estado.xpShareHeld.pct`) do XP de cada abate do pokémon de batalha. Um item por pokémon.
- Comandos: `{ t: 'xpshareheld.equipar', pokemonId }` e `{ t: 'xpshareheld.remover', pokemonId }`.
- Espera de 60 s (`XP_SHARE_HELD_COOLDOWN_MS`) entre mexidas: "Espere 1 minuto antes de mexer no Exp. Share de novo".
- Quem está no posto de uma casa não pode segurar, e quem segura não pode ser registrado na casa (tem de remover antes).
- Itens na mochila: `eu.items[70050]`; equipado: `pk.heldItemId === 70050`.

**Casas (`shared/casas.mjs`)**
- Até 5 em uso (`eu.casa.maxEmUso`). Cada casa tem `bonecos` postos (1; a Lendária tem 2), e o posto recebe
  `xpShare` do XP da hunt: Comum 25%, Incomum 40%, Rara 75%, Mítica 100%, Lendária 100%.
- Lista: `eu.casa.lista[]` = `{ id, raridade, postos: [pokemonId | null], emUso, anunciada }`. Em uso =
  `!anunciada && emUso !== false`.
- Comando: `{ t: 'xpshare.escolher', casaId, slot, pokemonId }` (`pokemonId: null` esvazia o posto).
- Só pokémon da Equipe ou da Coleção ★; um pokémon ocupa um posto só. Não há espera documentada.

**Pokémon (`eu.pokemons[]`)**: `id`, `level`, `slot` (na Equipe quando não é null), `shiny`, `quality`,
`potencia`, `ivs`/`iv`, `heldItemId`. Coleção ★ = pokémons travados (`idsPokemonTravadoCliente`); o resto fora da
Equipe é Depot. Nota: `notaDePokemon(pk, especie)` de `shared/nota-pokemon.mjs`. Pokémon de batalha: `eu.activeId`.

## Decisões do brainstorming

- **Uma fila só:** os primeiros vão para os postos das casas (do maior % para o menor), os seguintes recebem Exp. Share.
- **Um critério de ordem com direção** (crescente/decrescente); empate cai na ordem do jogo (`id`).
- **Filtros:** nota mínima, shiny (todos / só shiny / sem shiny), local (Equipe + Coleção / só Equipe / só Coleção).
- **Fila vazia:** as vagas ficam com o topo da ordem (ignorando X).
- **Controle total:** com o Treinador ligado, todos os postos das casas em uso e todos os Exp. Share da conta seguem a
  fila, inclusive os ocupados à mão. Vaga que sobra sem candidato fica com quem já está nela (decisão do João em
  09/12/2026: esvaziar não daria XP a ninguém).

## Arquitetura

Módulo novo do Hub (código próprio, não vem da extensão), no mesmo molde do `comparador/`:

- `modulos/pokeidle-hub/treinador/treinador.js` — roda no mundo da página no `document_start`, depois do `hook.js` e do
  `game.js`. Usa `PIH.on('estado')` e `PIH.on('welcome')` para ler a conta e `PIH.enviar` para os comandos. Lê a
  nota com o `shared/nota-pokemon.mjs` do jogo e a espécie do catálogo do `game.js`.
- `src/shared/modulos.ts` — flag nova `treinador` ("Treinador de XP", padrão desligada, `chaveAoVivo:
  'hub_treinador_ativo'`: desligar não precisa recarregar).
- `src/main/modulos/manifesto.ts` — injeta `treinador/treinador.js` com a flag; `nucleo` passa a incluir `treinador`
  (precisa do `hook.js` e do `game.js`).
- `src/shared/treinador.ts` — tipos, `CHAVE_TREINADOR = 'hub_treinador'`, `CHAVE_TREINADOR_ESTADO`,
  `normalizarTreinador` e `estadoTreinadorDe` (o script repete a validação, como o `auto.js` do One Piece).
- `src/renderer/components/TreinadorXp.svelte` — editor no `EditorPerfil` (seção do PokeIdle, como o `AutoHunt.svelte`),
  textos em `i18n.ts` (pt e en).
- `modulos/pokeidle-hub/PATCHES.md` — o `treinador/` entra em "Arquivos do Hub"; `ORIGEM.md` não muda.

## Config (`hub_treinador`, por conta)

```ts
interface TreinadorCfg {
  nivelAlvo: number          // 1..200 (o teto real do jogo vale; acima dele ninguém chega a X)
  ordem: 'nivel' | 'nota' | 'qualidade' | 'potencia' | 'iv' | 'recentes'
  direcao: 'asc' | 'desc'
  notaMin: number            // 0 = sem filtro; nota desconhecida não passa quando > 0
  shiny: 'todos' | 'so' | 'sem'
  local: 'ambos' | 'equipe' | 'colecao'
}
```
Padrão: `nivelAlvo 100, ordem 'nivel', direcao 'asc', notaMin 0, shiny 'todos', local 'ambos'`. Ligar/desligar é a
flag do módulo (`hub_treinador_ativo`).

## A fila (função pura `planejar(conta, cfg)`)

1. **Candidatos:** `eu.pokemons` que passam no local (nunca Depot), no shiny e na nota mínima, menos o `activeId`.
2. **Ordem:** pelo critério e direção; empate por `id` crescente. Nível/qualidade/potência/IV/recentes usam os campos
   do pokémon (`recentes` = `id`); nota usa `notaDePokemon`.
3. **Vagas:** postos das casas em uso, da casa de maior `xpShare` para a menor (empate pelo `id` da casa), cada posto
   na ordem do `slot`; depois N vagas de Exp. Share, N = itens na mochila + equipados.
4. **Preenchimento com pouca troca:**
   a. fica quem já ocupa uma vaga, passa nos filtros e está abaixo de X;
   b. as vagas livres recebem, na ordem, os candidatos abaixo de X ainda sem vaga (postos antes do Exp. Share);
   c. sobrando vaga, fica quem já ocupa uma e está em X ou acima (e passa nos filtros);
   d. o resto das vagas recebe, na ordem, os candidatos em X ou acima ainda sem vaga.
   Assim, um pokémon abaixo de X que surge (captura nova, filtro mudou) toma a vaga de quem já passou de X, e quem
   está abaixo de X só sai ao chegar em X ou deixar de passar nos filtros. Onde cada um fica: quem já está num posto fica nele; os postos livres
   recebem os escolhidos na prioridade (abaixo de X primeiro), inclusive quem segura Exp. Share; o resto segura Exp.
   Share (quem já segura continua). Vaga que sobrar sem nenhum escolhido (menos candidatos que vagas) fica com quem já
   ocupa (posto ou Exp. Share), mesmo fora dos filtros; vazia continua vazia.
5. **Saída:** a atribuição desejada (`posto → pokemonId`, conjunto de quem segura Exp. Share) e a lista de passos
   para chegar nela.

## Os passos (função pura `proximoPasso(conta, desejado, relogio)`)

Um comando por vez; o primeiro que couber nesta ordem:
1. **Postos**, da vaga de maior % para a menor, para cada posto cujo ocupante não é o desejado:
   - desejado vazio: só acontece com o posto já vazio (a vaga sem candidato fica com quem está), então nada a fazer;
   - o desejado está noutro posto: esvazia aquele outro posto primeiro (como o cliente do jogo faz);
   - o desejado segura Exp. Share: remove o item dele primeiro (`xpshareheld.remover`, sujeito à espera de 61 s;
     enquanto espera, este posto fica para depois e os outros seguem);
   - senão: põe o desejado (`xpshare.escolher` com o id; o ocupante anterior sai junto).
2. **Exp. Share**: remover de quem não deve segurar; depois equipar em quem deve segurar e não segura (só com item
   na mochila). Um por vez, com a espera de 61 s entre eles.

Freios:
- 3 s entre dois comandos quaisquer e no máximo 60 por hora (como o Auto Hunt);
- 61 s entre mexidas no Exp. Share (contado do último envio);
- depois de enviar, espera o estado mudar (o posto/`heldItemId` refletir) ou 15 s; recusa ou nada mudou → aquele
  passo espera 5 s, 10 s, 20 s… até 5 min antes de repetir;
- nada é feito antes do primeiro `estado` com `casa` e `pokemons`.

O ciclo roda a cada `estado` (no máx. 1×/s) e a cada 10 s com `setTimeout` (conta oculta não tem quadros).

## Retorno para o jogador

- `hub_treinador_estado` (gravado com freio de 5 s): postos ocupados/total, Exp. Share equipados/itens, quantos da
  fila ainda abaixo de X, a última ação e o próximo passo com o horário (ex.: "Exp. Share em 0:42").
- Histórico (`idleHub.report` tipo `info`): "Treinador: Pikachu chegou ao nível 100", "Treinador: Eevee entrou no
  posto da Casa #000123 (Rara, 75%)", "Treinador: Exp. Share em Bulbasaur".
- Um **alerta** (`idleHub.report` tipo `alerta`) quando a fila esvaziar: "Treinador: todos os filtrados chegaram ao
  nível X; as vagas ficam com o topo da ordem". Uma vez até a fila voltar a ter alguém.

## Editor no Hub (`TreinadorXp.svelte`)

Aparece na conta PokeIdle com o módulo ligado: nível alvo (número), "Ordenar por" (lista) + direção (crescente/
decrescente), nota mínima (número), Shiny (todos/só shiny/sem shiny), Local (Equipe e Coleção/só Equipe/só Coleção)
e o estado publicado pela página. Gravações sobre o dado mais recente do storage.

## Erros e casos de borda

- Sem casas em uso e sem Exp. Share: o Treinador não faz nada e o estado diz isso.
- Pokémon some (vendido, solto) no meio: o próximo `estado` refaz a fila.
- Casa anunciada/guardada: sai das vagas; o jogo já tira os pokémons dela.
- Auto Hunt no Modo Pokédex troca o pokémon de batalha: o novo `activeId` sai dos candidatos no próximo ciclo.
- Desligar o módulo: para de mandar comandos; nada é desfeito.

## Testes

- `tests/shared/treinador.test.ts`: `normalizarTreinador` e `estadoTreinadorDe`.
- `tests/main/treinador-script.test.ts` (vm, como `auto-hunt-script.test.ts`): ordem por cada critério e direção,
  filtros, preenchimento a–d (inclusive "não troca a cada nível" e "captura nova toma a vaga de quem passou de X"),
  vagas por % da casa, a sequência de passos (remover Exp. Share antes do posto, espera de 61 s, freio de 3 s,
  repetição com espera crescente), alerta de fila vazia uma vez.
- `tests/main/manifesto-modulos.test.ts`: o script entra com a flag e traz o núcleo junto.
- `--smoke-modulos`: o script é injetado na página de teste.
- Manual (`docs/teste-manual.md`): conta com casas e Exp. Share; ver postos e item trocando até o nível alvo.

## Fora do escopo

IV por stat como critério, segundo critério de desempate, exceções manuais por pokémon, travar postos, e o Treinador
para o One Piece Idle.
