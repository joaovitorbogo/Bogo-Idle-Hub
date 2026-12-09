# Treinador de XP — rotação da equipe — design

Data: 09/12/2026 · Estado: implementado (aguardando teste manual numa conta real).
Complementa `2026-12-09-treinador-xp-design.md` (postos das casas e Exp. Share), que continua valendo.

## Objetivo

Os membros da equipe que não lutam ganham 5% do XP do pokémon que luta. A **rotação da equipe** usa isso para subir
pokémons até o mesmo nível alvo X do Treinador: quando alguém de uma vaga de treino chega em X, o Hub leva a conta ao
Centro Pokémon, troca esse membro pelo próximo da fila e volta para a hunt.

É uma **opção separada** da que mexe nos postos e no Exp. Share (pedido do João): as duas ligam e desligam sozinhas e,
ligadas juntas, dividem uma fila só.

## Como o jogo funciona (cliente lido em 09/12/2026)

- Equipe de até 5 (`MAX_EQUIPE = 5`), vagas `pk.slot` 0..4. Quem luta é `eu.activeId`.
- Fatia da equipe: cada membro que não luta recebe 5% do XP de cada abate. Na equipe **e** segurando Exp. Share: 10%
  (`aviso.v61EquipeItem`). Quem está num posto de casa recebe só a fatia da casa (não soma com a da equipe).
- Entrar na equipe: `{ t: 'team.move', pokemonId, slot }` numa vaga livre. Sair: `{ t: 'team.move', pokemonId, slot: null }`.
  Quem está na Coleção ★ (travado) continua nela ao sair; os outros vão para o Depot.
- A regra do nível do treinador (`podeUsarPokemon`: nível do pokémon ≤ nível do treinador + 5) vale para **lutar**
  (`team.active`), não para estar na equipe.
- Trocar a equipe só no Centro Pokémon (o Depot é só no Centro: `depot.soCentro`). Ir: `{ t: 'centro.ir' }`, liberado
  quando `eu.centroLivreEm` (relógio do servidor, `eu.servidorAgora`) venceu — 3 s sem dano trocado — ou entre ondas.
  No Centro: `eu.noCentro === true`.
- Voltar: `{ t: 'hunt.select', slug }`; na hunt, `eu.huntSlug === slug` e `!eu.noCentro`.
- O Exp. Share pode ficar com pokémon do Depot ("No Exp. Share, a Coleção aparece antes do Depot"): quem sai da equipe
  segurando o item não precisa tirá-lo antes.
- O Auto Hunt (`auto-capture/src/auto.js`) não faz nada com `eu.noCentro` e só troca de hunt quando já está numa
  (`huntAtual`): quem leva a conta de volta para a hunt é o Treinador. O Modo Pokédex põe para lutar o melhor membro da
  equipe em cada hunt (`team.active`).

## Decisões do brainstorming

- **Quando ir ao Centro:** assim que uma vaga de treino precisa de troca, mas no máximo uma ida a cada *intervalo mínimo*
  (configurável, padrão 15 min). Quem chegar em X nesse meio tempo vai na mesma ida.
- **Quem luta fica fixo:** o Hub nunca tira nem troca o `activeId`.
- **Vagas de treino = as últimas N da equipe** (N de 1 a 4, contadas a partir do `slot` 4). As primeiras ficam com os
  pokémons fortes do jogador (o Modo Pokédex escolhe entre eles).
- **Origem:** só Depot, só Coleção ★ ou os dois (filtro próprio da rotação).
- **Mesmos critérios do Treinador:** nível alvo, ordem e direção, nota mínima e shiny valem para as duas opções.
- **Duas opções independentes:** "Postos e Exp. Share" (o que existe, ligado por padrão) e "Rotação da equipe"
  (desligada por padrão). A flag do módulo (`hub_treinador_ativo`) continua sendo o liga/desliga geral.

## Config (`hub_treinador`, campos novos)

```ts
interface TreinadorCfg {
  // ...os campos de hoje (nivelAlvo, ordem, direcao, notaMin, shiny, local)
  /** Postos das casas e Exp. Share (o Treinador de hoje). */
  postosXp: boolean          // padrão true (quem já usa o Treinador não perde nada)
  /** Rotação da equipe. */
  equipe: boolean            // padrão false
  equipeVagas: number        // 1..4, padrão 2: as últimas N vagas da equipe
  equipeOrigem: 'ambos' | 'depot' | 'colecao'   // padrão 'ambos'
  equipeIntervaloMin: number // 5..240 minutos, padrão 15
}
```

`normalizarTreinador` (`src/shared/treinador.ts`) e o `normalizar` do script ganham os campos, com os mesmos limites.
O filtro `local` continua sendo só dos postos e do Exp. Share.

## A fila com as duas opções

`planejar(eu, cfg, nota)` passa a devolver também a parte da equipe. Com `equipe` desligada, o resultado dos postos e
do Exp. Share é exatamente o de hoje (os testes atuais continuam valendo).

1. **Vagas de treino:** as vagas `slot` de `5 - equipeVagas` a 4. Vaga ocupada pelo `activeId` fica **congelada**
   (desejado = atual) enquanto ele lutar. O ocupante de uma vaga de treino é "membro em treino".
2. **Postos** (só com `postosXp`): como hoje, mas os membros em treino não são candidatos a posto (perderiam os 5% da
   equipe e ocupariam a vaga à toa).
3. **Vagas de treino:** candidatos = pokémons da origem escolhida (Coleção ★ = travados fora da equipe; Depot = o
   resto fora da equipe) mais os membros em treino atuais, menos quem é desejado num posto e quem está num posto agora
   (lá só recebe a fatia da casa; com `postosXp` desligado o Hub não o tira de lá), com os filtros de shiny e
   nota e a mesma ordem. Membro em treino conta como da origem para onde voltaria (travado → Coleção ★, senão Depot);
   se essa origem não está no filtro, ele não passa. Preenchimento com pouca troca, as mesmas regras a–d dos postos:
   fica quem está abaixo de X; vaga livre recebe o próximo abaixo de X; sobrando vaga, fica quem está em X ou acima; o
   resto recebe o topo da ordem; vaga sem candidato fica com quem está nela (vazia continua vazia).
4. **Exp. Share** (só com `postosXp`): os desejados nas vagas de treino vêm **primeiro** na prioridade (na ordem da
   fila), porque na equipe o item vale 10%; depois os candidatos de hoje. Quem vai sair da equipe para o Depot não é
   candidato (o filtro de hoje não aceita Depot e o item seria tirado logo depois de qualquer jeito). Quem ainda vai
   entrar numa vaga de treino só recebe o item depois da ida ao Centro (o passo de equipar espera, como espera quem
   está num posto).
5. **Saída extra:** `equipe: [{ slot, atual, desejado }]` e `trocasEquipe` = quantas vagas têm `desejado !== atual`.

## A ida ao Centro (máquina de estados no script)

Estado da ida: `null` ou `{ fase: 'ir' | 'trocar' | 'voltar', huntSlug, desde, nossa }`, gravado em
`hub_treinador_viagem` (vai para o disco; só muda no começo, na troca de fase e no fim) para sobreviver a recarregar a
página ou reiniciar o Hub.

**Começar** (`fase: 'ir'`) quando tudo isto vale:
- `equipe` ligada e `trocasEquipe > 0`;
- passou `equipeIntervaloMin` desde o fim da última ida (gravado junto, `ultimaIdaEm`);
- a conta está numa hunt comum: `eu.huntSlug` e nada de `noCentro`, `safari.dentro`, `casa.dentro`, `boss.arena`,
  `torre`, `mistico`;
- cabe no limite por hora a ida inteira: `1 + 2 × trocas + 1` comandos;
- não há passo de posto ou Exp. Share confirmando agora.

Se a conta **já está no Centro** (o jogador foi à mão), as trocas acontecem lá com `nossa: false` e o Hub **não** a leva
para a hunt depois.

**Passos** (um comando por vez, os freios de hoje: 3 s entre comandos, 60 por hora, confirmação no estado em até 15 s,
recusa → espera 5 s, 10 s, 20 s… até 5 min):
1. `ir`: só com a saída da hunt livre, a mesma regra do Auto Hunt (`saidaLivre` do auto.js): campo sem selvagem vivo
   (pacotes `campo`), `combateOndaSeq < ondaSeq` (entre ondas) ou o relógio do servidor (`servidorAgora` + o tempo local
   desde então) passando de `centroLivreEm` + 500 ms, com um alarme para esse vencimento; sem `centroLivreEm`, manda e
   confere. `centro.ir`; confirma `eu.noCentro`. Passa para `trocar`.
2. `trocar`: para cada vaga de treino com troca, da última para a primeira: tira o ocupante (`team.move` com
   `slot: null`; confirma que ele saiu da vaga), depois põe o desejado (`team.move` com a vaga; confirma `pk.slot`). O
   plano é refeito a cada estado; quando nenhuma vaga tem troca, passa para `voltar`.
3. `voltar` (só com `nossa`): `hunt.select` com o `huntSlug` guardado; confirma `!eu.noCentro` e `eu.huntSlug`
   preenchido (qualquer hunt: se o jogador escolheu outra nesse meio tempo, ela vale). Fim da ida: `viagem = null`,
   `ultimaIdaEm = agora`.

Enquanto há ida em andamento, os passos dos postos e do Exp. Share esperam.

**A conta nunca fica presa no Centro:**
- `trocar` com mais de 2 min (`desde`) ou um passo de troca recusado 3 vezes → desiste das trocas que faltam, passa
  para `voltar` e manda um alerta ("Treinador: não consegui trocar a equipe; voltando para a hunt").
  O pokémon dessa troca fica 6 h fora da rotação (vaga congelada, ou deixa de ser candidato) e o alerta não se repete.
- O `hunt.select` da volta **não conta** no limite por hora (só respeita os 3 s); recusado, repete com a espera
  crescente e manda um alerta uma vez ("Treinador: não consegui voltar para a hunt X; a conta está no Centro").
- Página recarregada no meio: a ida lida do storage continua da fase gravada (no `ir`, se a conta já está no Centro,
  pula para `trocar`; se ainda está na hunt, segue tentando ir).
- `ir` sem sair do lugar por 10 min (a hunt nunca libera): desiste da ida, grava `ultimaIdaEm` e avisa uma vez.
- Módulo ou rotação desligados no meio de uma ida `nossa`: as trocas param, mas a volta para a hunt ainda acontece.

**Fail-closed:** o `motivoParaNaoAgir` de hoje vale para as duas opções. Novo motivo: algum membro da equipe sem `slot`
válido (fora de 0..4) ou duas vagas iguais → "esperando a conta sincronizar (equipe)". Com motivo, nada é enviado —
exceto a volta para a hunt de uma ida `nossa` já no Centro.

## Retorno para o jogador

- `hub_treinador_estado` ganha `equipe` (membros em treino abaixo de X), `equipeTotal` (vagas de treino) e
  `proximaIdaEm` (0 = sem ida prevista). O editor mostra "Equipe: 2 de 2 em treino · próxima ida ao Centro às 14:32".
- Histórico (`idleHub.report` tipo `info`): "Treinador: indo ao Centro para trocar a equipe", "Treinador: Pikachu saiu da
  equipe (Depot)", "Treinador: Eevee entrou na equipe (vaga 5)", "Treinador: de volta à hunt X".
- Alertas (tipo `alerta`): os da seção anterior, uma vez cada até a situação mudar.

## Editor no Hub (`TreinadorXp.svelte`)

Dois blocos com caixa de marcar própria:
- **Postos e Exp. Share** (`postosXp`): o filtro "Local" de hoje fica dentro dele.
- **Rotação da equipe** (`equipe`): "Vagas de treino" (1 a 4, com a dica "as últimas da equipe; quem luta nunca sai"),
  "Origem" (Depot e Coleção ★ / só Depot / só Coleção ★) e "Intervalo mínimo entre idas ao Centro (min)".

Nível alvo, ordem, nota mínima e shiny ficam em cima, comuns às duas. Textos novos nos dois dicionários do `i18n.ts`.

## Testes

- `tests/shared/treinador.test.ts`: os campos novos do `normalizarTreinador` (padrões, limites, valores inválidos).
- `tests/main/treinador-script.test.ts` (vm):
  - fila: rotação desligada = resultado de hoje; últimas N vagas; vaga do `activeId` congelada (inclusive quando o
    Modo Pokédex muda quem luta); origem depot/colecao/ambos; membro em treino não vai para posto; Exp. Share primeiro
    em quem treina; quem sai para o Depot não é candidato a Exp. Share; as regras a–d nas vagas de treino;
  - ida: não começa antes do intervalo, fora de hunt comum, sem orçamento para a ida inteira; sequência
    ir → tirar → pôr → voltar com confirmações; várias trocas numa ida; conta já no Centro (`nossa: false`, não volta);
    `trocar` passando de 2 min volta com alerta; volta recusada repete sem gastar o limite por hora; recarregar no meio
    retoma pela fase gravada; desligar no meio ainda volta; postos e Exp. Share esperam a ida terminar.
- `--smoke-modulos`: continua injetando o script (nada novo a injetar).
- Manual (`docs/teste-manual.md`): conta com equipe de 5, uma vaga de treino perto de X; ver a ida, a troca, a volta e
  o Histórico; recarregar a conta no meio da ida.

## Fora do escopo

Escolher vagas de treino uma a uma, trocar quem luta, curar no Centro, e voltar para outra hunt que não a de antes.
