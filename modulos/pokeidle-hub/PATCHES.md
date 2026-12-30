# Patches sobre a PokeIdle Hub v1.0.4

O Hub injeta cada arquivo no mundo da página (pelo preload do jogo, com `webFrame.executeJavaScript`, que não
passa pelo CSP da página), embrulhado em `(function(chrome){ ... })(window.__bogoChrome)`. O `chrome` de dentro
é o shim do Hub (`src/preload/chrome-shim.ts`): `storage.local`, `storage.onChanged` e `runtime`, com os dados
guardados por conta em `%APPDATA%/Bogo-Idle-Hub/modulos/<perfilId>.json`.

Por isso só três arquivos mudaram:

1. **`content_script.js`** — não cria mais `<script src="chrome-extension://.../items_db.js">` nem
   `injected.js` (função `injectScript` removida). O Hub injeta os dois logo depois dele, em document_start, na
   ordem do manifest (ponte, catálogo, motor). A leitura de `rotom_sniper_*` e o `INIT_SNIPER` continuam iguais;
   a resposta do storage chega depois que o motor já está ouvindo o `message`.
2. **`rate/rate.js`** — removido o ramo `if (chrome?.runtime?.getURL ...) injeta 'src/rate.js'`. Na extensão
   ele nunca era tomado (no mundo MAIN não há `chrome.runtime`) e `src/rate.js` nem existe; no Hub o shim tem
   `runtime.getURL`, então o ramo seria tomado e o /rate não rodaria.
3. **`rate/mercado.js`** — o mesmo para `src/mercado.js`.

Nenhum script usa `window.chrome` nem `chrome` fora do escopo do embrulho (conferido com busca por `chrome`
nos arquivos injetados). Os scripts que na extensão rodavam no mundo isolado (`auto-capture/content.js`,
`content_script.js`, `potencial/content.js`, `voto/jogo.js`, `voto/passe.js`) rodam no mundo da página sem
alteração: só usam DOM, `chrome.storage` e `chrome.runtime`, e o embrulho impede que as declarações de topo
(`const`, `function`) colidam com as do jogo. `items_db.js` continua funcionando embrulhado porque exporta
tudo o que o `injected.js` usa em `window.*`.

## Patch 4: Auto Hunt configurado no Hub (`auto-capture/src/auto.js`)

Pedido do teste manual (Task 24). Mudanças mínimas, todas marcadas com `PATCH Hub` ou ligadas a ele:

- A config passa a viver na chave `hub_auto_hunt` do `chrome.storage.local` (shim do Hub), com o campo novo
  `soOutland` (padrão `false`). A leitura inicial segue síncrona pelo `localStorage`; logo depois o storage é
  lido e vence (sem a chave, migra o `localStorage`). `gravarCfg` grava nos dois; `storage.onChanged` atualiza o
  `cfg` ao vivo, redesenha o bloco do painel e reavalia, sem regravar o eco. Sem `chrome.storage` (extensão
  antiga), o comportamento é o de antes.
- `escolherTopo(linhas, soOutland)`: com `soOutland`, a primeira hunt de Outland não inviável; sem nenhuma, não
  troca. O Modo Pokédex não muda. Checkbox "Só Outland" no bloco do painel do jogo.
- `publicarLoja`: grava `hub_auto_loja` (`[{chave, nome, preco, grupo}]`, sem ícone), só se mudou, para o editor do Hub.
  Desde o teste manual 2, o `welcome` já publica a loja (com o jogo carregado), sem esperar "Repor o estoque"
  ligado nem o ciclo de 30 s do `avaliar`: o editor do Hub mostra os itens logo que a conta conecta.
  Cada item publicado leva `icone` como URL absoluta do jogo (`location.origin` + caminho), porque o editor
  não roda no pokeidle.io.
- `publicarEstoque`: grava `hub_auto_estoque` (`{ chave: quantidade }` dos itens da loja) a cada `estado`,
  só se mudou e no máximo a cada 5 s (a última mudança sai no fim da espera), porque o storage vai para o
  disco a cada gravação e as bolas mudam várias vezes por minuto caçando.

Revisão: a sincronização é por campo. A página guarda o que o storage conhece (`base`) e grava só a diferença
(`alterados`); o `StoreModulos.set` funde `hub_auto_hunt` por campo e, em `regras`, por item, validando números
(>= 0, `alvo >= min`); o Hub também manda só os campos alterados. Na inicialização, antes de o `get` voltar,
`gravarCfg` não escreve no storage; depois, storage + alterações locais (as locais vencem nos campos alterados)
e o que o storage não tem é migrado do cache. O valor que chega pelo `onChanged` é normalizado, e um eco igual
ao `cfg` atual não redesenha nem reavalia.

## Patch 6: Auto Hunt no lugar mesmo com o "Apontar" (`auto-capture/src/ui.js`)

`ancora()`: o pokémon apontado à mão só vira o modo flutuante (`pih-fixo`) quando fica FORA do painel "Em campo"
ou quando o layout padrão (`#p-ativo` + `#ativo-card`) não existe. Apontado dentro do "Em campo" (por exemplo o
próprio `#ativo-card`), o botão fica na barra, no fluxo, entre o título e o card; flutuando ele cobria o título
"Em campo" (e o Comparador PvE, que fica logo acima do Auto Hunt, ia junto). Marcado com `PATCH Hub`.

## Patch 5: o voto usa o nick da conta do jogo (`voto/idlehub.js`)

O Hub abre a página de voto com `?jogador=<nick>` (o `#tr-nick` lido no jogo pela `voto/jogo.js`). Se o
formulário vier com outro nick (o site lembra o do último voto daquela conta do idlehub.io), o `idlehub.js`
troca pelo da URL antes de enviar, marcado com `PATCH Hub`. Sem o parâmetro, nada muda.

## Patch 7: nick e link do voto pedidos ao jogo (`voto/jogo.js`)

O `#tr-nick` do topo nem sempre é o identificador que o idlehub.io espera para o voto. O `jogo.js` agora faz o
mesmo pedido do modal "Votar" do jogo (`POST /idlehub/me` com o token da `localStorage.sessao`) e manda o
`identificador` como nick e o `url` oficial junto do `VOTO_DISPONIVEL` (o main só aceita esse link se for https no
idlehub.io; senão monta o padrão). Não avisa quando o jogo diz que o voto está desligado (`ativo`) ou ainda em
espera (`esperaMs`). O `#tr-nick` fica de reserva quando o pedido falha. Também responde a `VOTO_INFO`
(`chrome.runtime.onMessage`), que o botão "Testar voto agora" do painel usa. Marcado com `PATCH Hub`.

## Patch 8: o voto espera o clique no desafio da Cloudflare (`voto/idlehub.js`)

Quando o Turnstile não passa sozinho em 45 s, a janela aparece (`VOTO_AUTO_ATENCAO`) como antes, mas o script
agora espera mais 3 min (`ESPERA_CLIQUE_MS`) a pessoa marcar o "Confirme que é humano" e então conclui o voto
sozinho; antes desistia na hora e a pessoa tinha de clicar em "Votar" à mão. Marcado com `PATCH Hub`.

## Patch 10: o voto reconhece o "Voto registrado ✓" do site (`voto/idlehub.js`)

No voto certo o idlehub.io troca a caixa inteira (com o formulário) pelo quadro `.voto-feito` ("Voto registrado ✓"); o
`.resultado-voto` que o script olhava sai da página parado em "Registrando o voto…", e depois de 60 s o script
concluía "Sem resposta do site após votar" e trazia a janela à frente, com o voto já feito. Agora o sucesso é o
`.voto-feito` (o título e a mensagem do site viram o texto do resultado) e o erro é o resultado com a classe `erro`;
um texto novo sem essa classe continua valendo como sucesso. Depois de uma falha com a janela à vista, o script ainda
espera 10 min (`VIGIA_MS`) o voto feito à mão: se aparecer, manda o sucesso e a janela fecha. O mesmo vale se a pessoa
votar enquanto o script espera o desafio da Cloudflare. Marcado com `PATCH Hub`.

## Patch 9: pulso do Auto Hunt para o Hub (`auto-capture/src/auto.js`)

A cada minuto (o primeiro aos 30 s) grava `hub_pulso` = `{ em, ativo, semJogoDesde }` no storage do perfil: `ativo`
com a troca de hunt ou a reposição ligada; `semJogoDesde` = desde quando a página está sem o socket do jogo aberto
(`PIH.socket`) ou sem estado (0 = conectada). O `MonitorPulso` do Hub (`src/main/modulos/monitor-pulso.ts`) recarrega
a conta quando o pulso para ou o jogo não volta em 10 min, e avisa se continuar depois de recarregar. A chave fica só
na memória do Hub (não vai para o disco). Marcado com `PATCH Hub`.

## Arquivos do Hub (não vêm da extensão): `comparador/`, `treinador/`, `chocadeira/`, `pvp-quests/`, `precos-drops/` e `para-o-jogo/`

O **Comparador PvE** e o **Treinador de XP** são do Hub, não da PokeIdle Hub v1.0.4; nenhum arquivo copiado mudou por
causa deles. Ao trazer uma versão nova da extensão, mantenha as pastas `comparador/`, `treinador/`, `chocadeira/`,
`pvp-quests/`, `precos-drops/` e `para-o-jogo/` como estão.

- `comparador/motor.js` — porte fiel do motor do "Comparador de melhoria PvE" (`comparador.html`: `PokeIdlePvePower`,
  `PokeIdleComparator`, `parseFicha`, `validate`), em IIFE no `__pokeidleHunt.comparadorMotor`. Do Hub, sem par no
  original: `ordenarConta` (a lista "Da conta" por poder estimado — todos no nível da comparação ou, em branco, no
  maior nível da conta —, nível, nota, IV total ou nome). As espécies vêm do
  catálogo que `PIH.carregarJogo()` (game.js) monta ao vivo, convertidas por `especieDoJogo`; os 630 KB do
  `window.PI_ESPECIES` do HTML não vêm para o Hub. Duas diferenças, as duas regras do próprio jogo: TM elemental física
  (`tmFisico`, só o pokémon do jogo informa) e, na página, lendário/mítico pelo `ehLendarioOuMitico` do
  `shared/mistico.mjs` (a lista do original fica de reserva). O teste `tests/main/comparador-motor.test.ts` roda o
  motor original (`tests/fixtures/comparador-original/`) e este com os mesmos dados e confere o mesmo poder.
- `comparador/comparador.js` — o botão "Comparador PvE" logo acima do Auto Hunt no "Em campo" (`#p-ativo`) e o painel.
  Regra de posição "estar antes de" (do Auto Hunt; sem ele, do card), a mesma forma da do ui.js, para os
  reposicionamentos (ui.js, content.js e este) não brigarem; a classe não é `pih-barra` (o content.js procura o Auto
  Hunt por ela). Sprites pelo `sprites.mjs` do jogo (a página tem CSP `img-src 'self' data:`, o PokeAPI não carrega).
- `comparador/comparador.css` — só o que é do comparador; a moldura do painel é a do `auto-capture/src/ui.css`, que
  passa a ser injetado também com o módulo `comparador` ligado.
- `treinador/treinador.js` — o **Treinador de XP** (spec `docs/superpowers/specs/2026-12-09-treinador-xp-design.md`):
  com o módulo `treinador` ligado (`hub_treinador_ativo`), põe os pokémons nos postos das casas em uso
  (`xpshare.escolher`) e no Exp. Share (`xpshareheld.equipar`/`remover`) até o nível alvo, na ordem da config
  `hub_treinador` (até 3 metas de nível: com todos os filtrados numa meta, a fila passa para a próxima); publica `hub_treinador_estado` para o editor do Hub. Lê a conta pelo `PIH.on('estado')` do hook.js,
  as espécies pelo `PIH.carregarJogo()` do game.js e a nota pelo `shared/nota-pokemon.mjs` do jogo (só quando a config
  usa a nota). Freios: 3 s entre comandos, 60 por hora, 61 s entre mexidas no Exp. Share. Com a opção `equipe` da config
  (rotação da equipe, spec `docs/superpowers/specs/2026-12-09-treinador-rotacao-equipe-design.md`), troca também as últimas vagas da equipe
  (`team.move`): vai ao Centro (`centro.ir`), troca um membro por vez e volta para a mesma hunt (`hunt.select`, fora do
  limite por hora); a ida em andamento fica em `hub_treinador_viagem` para sobreviver a recarregar a página.
  A trava de saída da hunt (`saidaLivre`, o campo pelos pacotes `campo.init`/`campo` e o `desvio` do relógio do
  servidor) é copiada do `auto-capture/src/auto.js`, sem mudar o arquivo da extensão.
  Ao trazer uma versão nova da extensão, mantenha a pasta `treinador/` como está.
- `chocadeira/chocadeira.js` — a **Chocadeira automática**: com o módulo `chocadeira` ligado (`hub_chocadeira_ativo`),
  põe os ovos da Bolsa (`eu.items`) nas chocadeiras livres (`eu.chocadeira`, lida como o `normalizarChocadeira` do
  `shared/chocadeira.mjs` do jogo) com o mesmo comando do botão "Chocar aqui" (`chocadeira.colocar` `{ slot, ovo }`),
  na ordem Shiny → P4 → P3 → P2 e só os tipos marcados na config `hub_chocadeira`. O servidor choca sozinho quando o
  tempo acaba e manda `ovoChocou` dentro de um pacote `batalha`; o script escuta o socket (`PIH.socket` do hook.js, sem
  mudar o hook), registra no Histórico (`idleHub.report`; shiny = `conquista`) e, com `fecharAviso`, clica no `#rc-ok`
  do aviso `#recompensa` cujo `#rc-nome` termina no nome do pokémon (até 10 min, se o aviso estiver na fila). Freios:
  3 s entre comandos, 30 por hora, espera o estado confirmar (15 s) e recua 5 s → 5 min em recusa (`erro`
  `chocadeira.*`). Publica `hub_chocadeira_estado` para o editor do Hub.
- `pvp-quests/pvp-quests.js` — o **Resgate das recompensas do PvP**: com o módulo `pvpQuests` ligado (`hub_pvp_auto`),
  manda o comando do botão "Resgatar tudo" da aba Quests do PvP (`pvp.quest.resgatarTudo`) quando há quest pronta. Quem
  decide é o `resgataveis` do `shared/pvp-quests.mjs` do jogo, importado ao vivo, sobre o `eu.pvpQuests` do estado e a
  hora do servidor. A resposta é o pacote `pvp` com `questResgate` `{ quests, premios }`: vai para o Histórico e para
  `hub_pvp_ultimo`, e os avisos `#recompensa.rc-quests` que ela abre são fechados pelo `#rc-ok`; resgate feito à mão não é
  tocado. Com `#desafio-humano` na tela, nada é enviado. Freios: 5 s entre comandos, 20 por hora, 15 s para confirmar e
  recuo de 5 s → 5 min em recusa (`erro` `pq.*`). Formatos conferidos no jogo 1.595.14 em 29/12/2026.
- `precos-drops/precos-drops.js` — preços dos drops da sessão de hunt (spec
  `docs/superpowers/specs/2026-12-15-valor-drops-design.md`), carregado com o "Onde caçar?" depois do `auto.js`. Ouve o
  socket do jogo (`PIH.socket` do hook.js) e pede `market.itens` e `orbs.painel` 30 s depois de carregar e a cada 10 min.
  Grava em `localStorage['hub-precos-drops']` o menor anúncio em gemas (`minOrb`) de cada drop de `DROPS_SESSAO`
  (importado do `sessao-hunt.mjs` do jogo) e a cotação de saque das gemas (`precos.saque`). Só leitura; o Hub calcula
  gemas/h e US$/h dos drops em `src/shared/valor-drops.ts`.
- `para-o-jogo/para-o-jogo.js` — o botão **"Passar para o jogo"** do painel (Início, topo da página do jogo e editor da conta): grava na janela
  Automações do próprio jogo o que já está configurado no Hub. Não é um módulo: fica fora do manifesto, não roda
  sozinho e só entra na página no clique do botão, por `executeJavaScript` (`src/main/modulos/para-o-jogo.ts`).
  `ler` devolve o retrato da conta (o que o hook.js já guardou do `welcome` e do `estado`), a conversão é pura e fica em
  `src/shared/para-o-jogo.ts`, e `enviar` manda `compras.auto`, `xpfila.salvar`, `casafila.salvar`, `chocadeira.auto`,
  `auto.set` e `radar.salvar`, um por vez, com 2 s entre eles. Cada comando passa antes pelo validador do jogo que está
  no ar (`shared/reposicao.mjs`, `fila-xp.mjs` e `radar-mercado.mjs`; o `auto.set` é montado pelo `auto-set.mjs`) e só
  conta como feito quando o jogo confirma (repete em 4 s, desiste em 8 s). Com o desafio de humano na tela
  (`#desafio-humano`), para e avisa: quem responde é o jogador. O que passou fica em `hub_para_o_jogo`
  (`{ grupo: quando }`), para o botão continuar funcionando depois que a automação do Hub é desligada. Formatos
  conferidos no jogo 1.588.11 em 27/12/2026.

## Patch: Auto Hunt inteligente (eventos de XP) — `auto-capture/src/auto.js`

- Config nova em `hub_auto_hunt`: `inteligente`, `eventoMinPct` (1–1000, padrão 50) e `autoBoostXp` (este só é lido
  pelo Hub, para os resgates da Twitch/Kick). `sanitizar` aceita os três.
- `pctEventoXp`/`modoEvento`: com `trocarHunt` + `inteligente` e `eu.evento` ativo com XP >= `eventoMinPct` (a maior
  % entre treinador e pokémon, como a faixa do evento do jogo), `decidirHunt` pede o ranking por XP
  (`ordem: 'xp'`) e vai ao primeiro viável de qualquer região; o Modo Pokédex fica pausado (`modoPokedex` falso e
  `restaurarAntes`). O pedido leva `regiao: 'todas'` para ignorar a aba de região salva no painel (`prefs.regiao`).
  Sem evento, o caminho de sempre.
- Avisa o Hub (`idleHub.report` tipo `info`) só na virada: "evento de +N% XP, indo para a melhor hunt de XP" e
  "evento de XP acabou, voltando para a hunt normal". O rótulo do bloco mostra "evento +N% XP".

## Patch: Shield do Novato pela mediana do servidor — `auto-capture/src/engine.js`

- `escudoDoNovato` lê `eu.loja.medianaServidor` (o que o `escudoDoNovato` do app.js usa; conferido no jogo 1.539.5 em 10/12/2026) no
  lugar de `eu.loja.alvoAtrasados`. Com o campo velho, quem estava acima da mediana e abaixo do alvo do Boost dos
  Atrasados ganhava no cálculo um escudo que não tem: o selvagem do tipo do dia entrava como num dia comum, e o
  "Onde caçar?" e o Auto Hunt escolhiam hunts cheias dele (ex.: Monferno no dia de Lutador).

## Patch: tipo do dia pelo estado do jogo e reavaliação na virada — `auto-capture/src/engine.js`, `ui.js`, `auto.js`

- `engine.js`: `tipoDoDia(eu)` lê `eu.diaSazonal.tipo` (o mesmo que o `tipoDoDiaSazonal` do app.js usa; conferido
  no jogo 1.539.8 em 10/12/2026). Devolve `undefined` quando o estado não traz `diaSazonal`.
- `ui.js`: o `tipoDoDia()` do "Onde caçar?" e do Auto Hunt usa o do estado e só cai no ícone `#cena-dia-tipo` sem
  ele. O jogo só repinta o ícone com ele à vista (hunt em campo ou praça do Centro): fora disso, depois da virada
  das 18:00, o cálculo seguia com o tipo de ontem. Exposto como `PIH.tipoDoDia`.
- `auto.js`: a cada estado, `vigiarTipoDoDia` compara o tipo com o último visto; mudou, reavalia a hunt na hora
  (`reavaliarJa`, sem esperar o ciclo de 30 s; no meio de uma avaliação, roda outra quando ela acaba) e, com a
  troca de hunt ligada, avisa o Hub: "o tipo do dia mudou (DARK → FIRE), reavaliando a hunt".

## Patch: Só Outland por abates/h, hunt normal por XP/h — `auto-capture/src/auto.js`

- `escolherTopo`: com `soOutland`, vai à hunt de Outland viável com mais abates/h (`kph`, já com o tempo parado
  para curar); empate, a de mais XP/h do pokémon. Antes era a primeira de Outland na ordem do ranking (XP/h).
- `decidirHunt`: fora do evento de XP, o ranking é pedido sempre com `ordem: 'xp'` (não segue mais a ordem salva no
  painel, Ouro/h ou Shiny/h); com `soOutland`, também `regiao: 'outland'`, para a aba de região salva no painel não
  esconder as hunts de Outland. No evento, nada muda (XP/h em todas as regiões).
- O rótulo do bloco no jogo passa a ser "Só Outland (mais abates/h)".

## Patch: sair da Outland quando acaba o limite de drops do dia — `auto-capture/src/hook.js`, `auto.js`

- O jogo passou a limitar os drops do servidor inteiro: 5.000 por dia de cada fragmento da Outland (70011 Chave,
  70012 Shiny Stone, 70013 Bicicleta). A contagem é a da janela "Estatísticas do jogo": o cliente manda
  `{ t: 'wiki.economia' }` e o servidor responde `{ t: 'tetosDoDia', faltaMs, tetos: [{ itemId, hoje, teto }] }`;
  `faltaMs` é quanto falta para zerar (meia-noite de Brasília). Com a janela fechada, o jogo só guarda a resposta.
  Formato conferido no cliente 1.588.11 em 27/12/2026.
- Da mesma lista ficam de fora o Boss Token (70000), que também cai na Outland, mas é 25 vezes mais comum e tem limite
  de 200.000 (os fragmentos acabam antes), e o Fragmento de Ovo Shiny (70017), que não cai lá. O degrau da Outland
  escolhido no Mapa (`outlandTier`, até ×20) vale para todas as hunts de Outland: não muda qual é a melhor.
- `hook.js`: repassa também o `tetosDoDia` (`PIH.on('tetosDoDia')`).
- `auto.js`: config nova em `hub_auto_hunt`: `outlandLimite` (desligada por padrão) e `outlandDepois` (slug da hunt;
  vazio = a melhor de XP). Com `trocarHunt`, `soOutland` e `outlandLimite`, `decidirHunt` pede a contagem a cada 5 min
  (sem contagem, a cada 1 min; depois de 3 consultas sem resposta, de volta aos 5). A consulta vai direto por
  `PIH.enviar`, sem gastar o freio das ações. Quando o primeiro fragmento acaba, pede o ranking por XP em todas as
  regiões e vai à hunt escolhida, se estiver liberada e for viável, ou à primeira viável. Quando a contagem zera, volta
  para a Outland.
- A primeira decisão espera a contagem por até 10 s, para não ir à Outland e voltar a cada recarga. Sem resposta do
  servidor, tudo segue como antes. O evento de XP e o Modo Pokédex continuam na frente.
- Publica `hub_auto_hunts` (as hunts do jogo, para o seletor do editor) e `hub_auto_limite` (a contagem de hoje, só na
  memória do Hub). Avisa o Hub só na virada: "acabou o limite de hoje do … na Outland, indo para …" e "o limite de drops
  da Outland renovou, voltando para lá"; o que já foi avisado fica no localStorage até a contagem zerar, para a recarga
  da página não repetir. O rótulo do bloco mostra "limite da Outland".

## Patch: subir para o maior degrau da Outland — `auto-capture/src/auto.js`, `game.js`

- A Outland tem degraus liberados pelo nível da conta (no 1.588.11 são 40: do `tier` 101, nível 150 e ×1, ao 140, nível
  65.000 e ×20). Mapa, selvagens e nível deles são os mesmos em todos: só muda a chance do Boss Token, dos fragmentos e
  do Osso do Sacrifício. A escolha é da conta (`eu.outlandTier`; sem ela, o primeiro), feita no seletor da Outland do
  Mapa, que manda `{ t: 'outland.tier', tier }`. O jogo não sobe sozinho, nem pelas Automações dele. Conferido no cliente
  e numa conta logada em 27/12/2026: o servidor aceita.
- `auto.js`: config nova `outlandDegrau` em `hub_auto_hunt`, ligada por padrão (não gasta nada). Com `trocarHunt` e a hunt
  atual na Outland (com ou sem o Só Outland), o ciclo de 30 s escolhe o maior degrau que o nível libera e pede, se for
  melhor que o atual. Nunca desce. O pedido sai depois da troca de hunt e nas mesmas condições dela: saída liberada, 12 s
  depois de entrar, fora do centro, do Safari, da casa e do boss, com o freio das ações.
- A lista é a do `welcome.outlandTiers`; sem ela, a do módulo do cliente (`game.js`: `degraus` em `MODULOS_OPCIONAIS`).
- Só vale como feito quando o estado traz o degrau pedido: aí avisa o Hub "subiu para a Outland N (drops raros ×M)". Sem
  efeito, pede de novo depois de 1, 2, 4, 8 e, daí em diante, 10 min; no quarto pedido, avisa uma vez que o jogo não aceitou.
