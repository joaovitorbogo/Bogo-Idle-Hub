# Teste manual

Checklist para rodar no app instalado (ou `npx electron .`), com contas reais. Marque cada item e anote o que falhar.

## Twitch

- [ ] Login por código: adicionar conta Twitch, o código aparece, `twitch.tv/activate` abre, autorizar, a conta fica "conectada".
- [ ] Farm por 1 h: assistir 1 ou 2 canais e comparar o saldo de pontos antes e depois com o da própria Twitch (deve bater, com a margem do bônus).
- [ ] Saldo via PubSub após uma troca: depois de trocar, o saldo no Hub atualiza sozinho, sem esperar o próximo ciclo.
- [ ] Troca real numa recompensa barata: criar a regra, deixar disparar e conferir na Twitch que a recompensa foi resgatada.
- [ ] Troca real no Chromium: `uploadData` e headers da requisição de troca chegam certos (o molde capturado reproduz a troca).
- [ ] Diagnóstico: o botão de diagnóstico faz uma troca real e mostra sucesso ou o motivo da falha.
- [ ] Modo aprender: "Ensinar a troca" captura o molde; depois a troca automática usa o molde (com Client-Integrity, na página oculta).

## Kick

- [ ] Login: abrir a janela da Kick, entrar e fechar; a conta fica conectada.
- [ ] Farm: o saldo de pontos sobe nos canais assistidos.
- [ ] Cloudflare: se aparecer o desafio, o botão "Resolver" abre a janela, e ao fechar a conta volta a farmar.
- [ ] Troca de recompensa na Kick (endpoint e molde).

## Jogos e contas

- [ ] Perfil com PokeIdle: logar no jogo e ver a sessão persistir ao reabrir o app.
- [ ] pokeidle-hub: instalar a extensão (Configurações), ligar no perfil e abrir o jogo real: a UI do `auto-capture` aparece, e `potencial`, `rate` (inclusive em iframes), `voto` e `content_script.js` rodam; `items_db.js` e `injected.js` carregam do pokeidle.io.
- [ ] Popup da pokeidle-hub funciona com o jogo aberto; o cockpit (`chrome.windows.create` tipo popup) abre numa janela filha.
- [ ] Modos painel, foco e grade: trocar entre eles, FPS reduzido nas contas fora de foco, áudio mudo nas que não são a do foco.
- [ ] Queda de rede simulada: desligar o Wi-Fi por alguns minutos e religar; o watchdog recarrega e as contas voltam sozinhas.

## Módulos do PokeIdle (nativos)

- [ ] Editor do perfil PokeIdle mostra a seção "Módulos PokeIdle" com todos os switches e o campo do intervalo do auto capturar (mín. 150 ms).
- [ ] Ligar "Onde caçar?": o ranking e o Auto Hunt aparecem no jogo; desligar e a injeção some após recarregar.
- [ ] Ligar "Auto capturar": captura os pokémon da lista, inclusive com a aba oculta (via WebSocket).
- [ ] "Potencial" mostra o selo nos cards; "/rate" e "/rate Mercado" respondem na ficha.
- [ ] Toggle "ao vivo" (auto capturar, potencial, passe, voto, Rotom Sniper) tem efeito imediato, sem recarregar.
- [ ] Toggle sem chave ao vivo (onde caçar, rate, manter ativo) recarrega a view da conta.
- [ ] Com a extensão "PokeIdle Hub" ligada no mesmo perfil, os módulos nativos não são injetados e o editor avisa.
- [ ] Duas contas com módulos diferentes não misturam configuração (cada perfil tem o seu store).
- [ ] Rotom Sniper: ligar, abrir o Cockpit pelo botão do cartão/barra, definir uma regra e conferir que a compra acontece só na conta daquele Cockpit.
- [ ] Cockpit de duas contas abertos ao mesmo tempo: nenhum comando vaza para a outra conta (sem compra duplicada).
- [ ] Exportar e importar regras no Cockpit salva o arquivo em Downloads.
- [ ] Voto automático: logar no idlehub.io pelo botão "Entrar no idlehub.io nesta conta", ligar o voto, e ver o voto sair sozinho quando disponível; o editor mostra "último" e "próximo".
- [ ] Voto que precisa de você (login, captcha): a janela aparece e o evento "precisa de você" é registrado e notificado.
- [ ] Voto certo no idlehub.io: a janela some sozinha (o site mostra "Voto registrado ✓") e nada aparece depois; com a
  janela à vista por uma falha, votar nela à mão também a fecha e o "último" vira sucesso.
- [ ] Passe de Batalha: o resgate automático acontece quando o prêmio aparece.
- [ ] Recompensas do PvP: com uma quest pronta na aba Quests do PvP, ligar o módulo; em segundos ela aparece como
  "Resgatada", o aviso de prêmio fecha sozinho, o Histórico mostra "PvP: … quest resgatada: …" e o editor, o "último".
- [ ] Treinador de XP: numa conta com casas em uso e Exp. Share, ligar o módulo, escolher nível alvo e ordem; os postos
  e o Exp. Share vão para os primeiros da fila (um comando a cada poucos segundos; o Exp. Share de 1 em 1 min) e o
  editor mostra "Postos x/y · Exp. Share x/y · N abaixo do nível alvo". Quem chega no nível alvo sai e o próximo entra;
  o Histórico mostra "Treinador: … entrou no posto da Casa #…" e "… chegou ao nível …".
- [ ] Treinador de XP com todos os filtrados no nível alvo: um alerta "todos os filtrados chegaram ao nível …" e as vagas
  ficam com o topo da ordem. Desligar o módulo: nada mais é trocado (sem recarregar a conta).
- [ ] Treinador de XP ao recarregar/reconectar a conta: nenhum posto é esvaziado e nenhum Exp. Share é tirado enquanto
  a conta sincroniza. Se o editor mostrar "Parado: não reconheci a Coleção ★ desta conta", avisar (o formato do jogo
  mudou). Com nota mínima > 0, os pokémons filtrados batem com a nota mostrada no jogo.
- [ ] Treinador de XP, rotação da equipe: numa conta com equipe de 5 e um membro numa das últimas vagas perto do nível
  alvo, ligar "Rotação da equipe" (1 vaga, origem Depot e Coleção ★). Quando ele chegar no nível alvo, o Histórico
  mostra "indo ao Centro para trocar a equipe", "… saiu da equipe (Depot)", "… entrou na equipe (vaga 5)" e "de volta à
  hunt …", e a conta volta para a mesma hunt. Quem luta não sai. Avisar se o jogo recusar a troca ou a volta.
- [ ] Treinador de XP com metas (ex.: 100, 200 e 500): o editor mostra "Meta atual: nível 100 (1ª de 3)"; quando todos
  os filtrados chegam a 100, o Histórico mostra "todos os filtrados chegaram ao nível 100; agora a meta é o nível 200" e
  a fila passa a subir todos até 200; depois de 500, o alerta "todos os filtrados chegaram ao nível 500; as vagas ficam
  com o topo da ordem". Capturar um pokémon de nível baixo faz a meta voltar para a 1ª.
- [ ] Replicar para todas as outras contas (PokeIdle): a config do Treinador de XP (metas, ordem, filtros e a rotação da
  equipe) aparece igual no editor das outras contas do mesmo jogo.
- [ ] Rotação da equipe com o intervalo mínimo: a segunda troca só acontece depois do intervalo; o editor mostra
  "Próxima ida ao Centro às …".
- [ ] Rotação da equipe ao recarregar a conta no meio da ida (já no Centro): ela termina as trocas e volta para a hunt.
- [ ] Rotação da equipe + Postos e Exp. Share: quem treina na equipe recebe o Exp. Share primeiro (depois de entrar na
  equipe) e ninguém das vagas de treino vai para um posto.
- [ ] Rotação da equipe numa hunt ativa: anotar quanto tempo a ida ao Centro leva para sair depois que um membro chega
  no nível alvo (deve sair entre ondas ou 3 s depois do último dano).
- [ ] Rotação da equipe com a equipe incompleta (3 pokémons) e vagas de treino vazias: o próximo da fila entra na vaga
  vazia.
- [ ] Troca que o jogo recusa (ex.: pokémon anunciado no Mercado): um alerta só, a conta volta para a hunt e não fica
  indo ao Centro a cada intervalo.
- [ ] Zerar sessão (Relatório e Início): o ↺ no canto de um cartão PokeIdle zera só aquela conta (o painel de sessão
  do jogo não fica aberto se estava fechado); "Zerar todas" pede confirmação e zera todas as contas PokeIdle ligadas.
  Repetir em menos de 5 s mostra "Aguarde alguns segundos". One Piece não mostra os botões.
- [ ] Regra de troca para todos os canais: editor da conta Twitch/Kick → Adicionar regra → marcar "Todos os canais" →
  escolher a recompensa. A linha mostra "Todos os canais"; o Histórico mostra as trocas com o canal real de cada uma.
- [ ] Auto Hunt inteligente (só dá para ver com evento de XP real): editor da conta PokeIdle → Auto Hunt → Trocar de
  hunt sozinho → Auto Hunt inteligente e a %. Com evento >= X%, o Histórico mostra "Auto Hunt: evento de +N% XP, indo
  para a melhor hunt de XP" e a conta vai ao topo do ranking por XP em qualquer região; no fim, "evento de XP acabou"
  e ela volta à Outland/Pokédex/ordem do painel.
- [ ] AutoBoost XP: com uma regra de buff XP (de preferência "Só durante evento de XP") na conta Twitch/Kick vinculada,
  o farm resgata até o buff cobrir o fim do evento (pode passar em até um resgate). Sem regra, o editor do Auto Hunt
  avisa.
- [ ] Limite do dia da Outland: editor da conta PokeIdle → Auto Hunt → Trocar de hunt sozinho → Só Outland → Sair da
  Outland quando acabar o limite do dia. Com o jogo aberto nessa conta, em até 1 min aparece "Hoje, no servidor inteiro:
  Chave N/5.000…" com os mesmos números da janela Estatísticas do jogo (topo da Wiki), e o seletor lista as hunts por
  região. Quando um dos três chega a 5.000, o Histórico mostra "Auto Hunt: acabou o limite de hoje do …" e a conta vai
  para a hunt escolhida (ou a melhor de XP); depois da meia-noite de Brasília, "renovou" e ela volta para a Outland.
- [ ] Degrau da Outland: conta PokeIdle caçando na Outland com Trocar de hunt sozinho ligado. No Mapa do jogo, escolher um
  degrau menor que o que o nível libera: em até 1 min o jogo mostra "agora você caça na Outland N", já no maior, e em
  seguida o Histórico do Hub, "Auto Hunt: subiu para a Outland N (drops raros ×M)". Se aparecer "o jogo não aceitou
  subir", o servidor recusou. Com "Na Outland, subir sozinho para o maior degrau…" desmarcado no editor da conta, fica o
  escolhido no Mapa.
- [ ] Botão Passar para o jogo: aparece no Início (em Resumo das contas) e no topo da página do jogo, com o PokeIdle ou
  "Todos" escolhido, e some na aba de outro jogo. Com a janela em 960 px, nada do topo sai cortado.
- [ ] Passar para o jogo: a tela lista as contas ligadas com o que vai para a janela Automações do jogo em cada uma; "Radar
  do RMT" vem desmarcado e nada é mandado antes do clique em "Passar para N conta(s)".
- [ ] "Salvar e passar para o jogo" no editor da conta (Módulos PokeIdle): salva o que foi mudado, fecha o editor e abre a
  mesma tela. O que a passagem desligou continua desligado ao abrir o editor de novo.
- [ ] Depois de passar, a janela Automações do jogo está como a prévia mostrou (Repor itens, EXP Share, XP da Casa,
  Chocadeira e Pokebola). O que a tela marcou como "desligado no Hub" aparece desligado no editor da conta, sem recarregar
  a conta, e o Histórico mostra "Passado para as Automações do jogo: …".
- [ ] Passar de novo sem mudar nada: tudo que passou aparece como "o jogo já está assim".
- [ ] Passar para o jogo numa conta sem VIP: as escolhas ficam guardadas no jogo e nada é desligado no Hub.
- [ ] Passar para o jogo com o Auto Hunt em Modo Pokédex: "Pokebola" aparece como "nada a passar", com o motivo, e o Auto
  capturar continua ligado no Hub.
- [ ] Passar para o jogo com "Radar do RMT" marcado: as buscas que já estavam no jogo continuam lá, e só as regras do Rotom
  Sniper que passaram ficam desligadas no Cockpit.
- [ ] Passar para o jogo com uma conta ainda carregando ou com a verificação de humano na tela: ela mostra o motivo, nada é
  mandado nela e as outras seguem.

## One Piece Idle

- [ ] Vote e Ganhe: na conta One Piece, ligar "Votar sozinho no TopIdle e no IdleHub"; entrar no TopIdle e no
  idlehub.io pelos botões da seção (a janela fecha sozinha depois do login) e ver "Conectado no …".
- [ ] "🧪 Testar voto agora" na barra da conta abre à vista o voto dos sites que o servidor do jogo ligou; o resultado
  aparece em "último" de cada site e o diamante cai no jogo.
- [ ] Com o voto liberado no jogo (selo no botão "Votar"), o Hub vota sozinho em até 10 min, sem janela à vista; o
  "próximo" passa a mostrar o horário seguinte.
- [ ] Verificação que não passa sozinha (Turnstile, hCaptcha, pergunta anti-robô) ou a defesa contra várias contas na
  mesma rede: a janela aparece e o evento "Voto no TopIdle precisa de você" é registrado; nada é resolvido sozinho.
- [ ] Depois dessa falha, votar à mão na janela à vista: com o "Voto confirmado" do TopIdle a janela fecha sozinha.
- [ ] Entrar ao recarregar (ligado por padrão): recarregar a conta One Piece; da página inicial ela clica em "Entrar"
  e, em "Você está conectado como…", em "Zarpar", e o jogo abre. Em "Entrar com outra conta" (sem vir da página
  inicial) nada é clicado. Nenhum "Login expirado"/"precisa de atenção" aparece nesse caminho (o aviso só sai se a
  conta ficar 30 s parada na tela de entrar).
- [ ] Capturar as sombras: ligar, escolher o frasco e caçar; cada sombra recebe o frasco (o Histórico do jogo mostra
  "Selou …"/"escapou"), cromas primeiro; sem o frasco, o estado da conta avisa e nada é lançado.
- [ ] Auto-zarpar com "Nível do pirata selecionado no jogo": trocar de pirata no jogo e ver a "ilha do nível" da conta
  acompanhar o nível dele.
- [ ] Aviso de sombra (padrão "Croma ou Lendária para cima"): ao aparecer uma, o Histórico mostra "One Piece: sombra
  Lendária de … apareceu em …" e depois "selou a …"/"escapou do frasco"; com as notificações das extensões ligadas,
  chega no Discord/Telegram. Escolher "Só croma" e ver que as lendárias não avisam mais.
- [ ] Sem o frasco (e sem a reposição dele ligada): o Histórico avisa "acabou o Frasco …" uma vez. Com "Comprar itens
  sozinho" e berries abaixo da reserva: "sem berries para repor …" uma vez por item.
- [ ] Objetivos do One Piece: as diárias "Votar no TopIdle" e "Votar no IdleHub" aparecem e se marcam sozinhas quando
  o voto automático de cada site dá certo.

## Rubinidle

- [ ] Conta nova: o jogo abre direto (sem o site em volta) na tela "Entre com a Twitch". Em 3 min parada ali, o Histórico
  avisa que a conta está na tela de login. Depois de entrar, tudo começa sozinho, sem ligar nada no editor.
- [ ] O que cai no chão (baú perdido, brilho azul, altar, ladrão) e o monstro raro são pegos sozinhos, com a conta à vista e
  fora da tela; no editor, "do chão" e "monstros raros" sobem.
- [ ] Bags e baús abrem sem animação, as missões prontas são recebidas e o melhor item é vestido. Com 40 pedaços de
  chave do Campeão, o baú dele abre sozinho perto da fase mais alta.
- [ ] Editor → Itens: "Subir o tier dos itens" e "Sortear os slots vazios" vêm ligados, também em conta que já existia; "Usar
  Lucky Stone e sortear de novo" vem desmarcado. Deixar rodar uma hora: a "última ação" fala de tier ou de status, "tiers" e
  "status sorteados" sobem, o número de Lucky Stones do jogo não cai e nenhum status que já tinha saído é trocado.
- [ ] Desligar "Subir o tier dos itens" e "Sortear os slots vazios": o Mystic Dust só sobe e nenhum item muda.
- [ ] Item novo melhor que o vestido, que tinha tier: em segundos o tier passa para o novo, por moedas.
- [ ] Item na lista "Nunca vender" do jogo: não sai da bolsa e não é gasto num tier.
- [ ] Editor → Heróis: em "Automática", a árvore de um herói é refeita quando outra divisão rende mais (a "última ação" diz
  "refiz a árvore de …") e em menos de um minuto todos os pontos voltam. Com um ramo escolhido, ela não muda mais sozinha.
- [ ] Epic que não serve para ninguém, com a raridade em "Automático": sai da bolsa sozinho (o jogo pergunta, a automação
  confirma). Item de um conjunto salvo e com cadeado ficam.
- [ ] Editor → Hunt em "Mista" (o padrão, também para quem estava no padrão antigo, "mais forte"): o grupo farma na indicada e
  avança enquanto a fase da frente rende pelo menos metade do XP dela (em conta nova, passa a maior parte do tempo na indicada);
  quando cai, volta para a indicada e depois tenta a fase mais alta de novo sozinho.
- [ ] Live com a Meta de todos em andamento: a Fúria sai assim que fica pronta; com o Berserk ligado, volta a esperar o boss.
- [ ] Editor → Heróis: desligar "Gastar os pontos" mostra o aviso da Garra.
- [ ] Editor → Hunt em "Ficar na indicada pelo jogo": em segundos o grupo vai para a "Melhor fase para farmar" do Mapa do jogo e
  fica nela (o "Avançar sozinho" do jogo desliga). Quando o jogo passa a indicar outra, o grupo vai junto. Se a indicada for a
  última fase vencida, ele tenta a próxima e, se perder, volta. Em "Seguir automaticamente a mais forte" vai para a fase mais
  alta e o "Avançar sozinho" liga de novo; em "Eu escolho no jogo", nada troca de fase.
- [ ] Editor → Itens: pôr Common em "Desmanchar" e Epic em "Guardar"; na próxima bag os Common viram Mystic Dust e os
  Epic que não melhoram ninguém ficam na bolsa. Item com cadeado, único ou Sanguine nunca sai. O "Vender sozinho" da Bolsa do
  jogo fica em "Desligado" (de fábrica ele vende todo Common que chega, e o Common também vira Mystic Dust) e volta a "até
  Common" com Common em "Vender".
- [ ] Clicar em algum lugar do jogo: por 20 s a automação não veste, não vende e não compra (a coleta continua).
- [ ] Durante a live: o Baú da live é pego sozinho (o Histórico mostra os pontos), e a conta entra na Raid e usa a Fúria na luta;
  no fim, o Histórico mostra o resultado.
- [ ] A Palavra da live e o "Ainda está aí?" só geram aviso; nada é respondido sozinho.
- [ ] Sessão do jogo caída (apagar os cookies de rubini.live, com a Twitch ainda logada na conta): o Hub clica em "Entrar com
  a Twitch" e volta ao jogo; se não voltar em 10 min, avisa.
- [ ] Desligar "Jogar sozinho" para tudo na hora; ligar de novo volta em segundos, sem recarregar a conta.
- [ ] Replicar para as outras contas leva as opções do Rubinidle para as outras contas dele.

## Automação parada (os três jogos)

- [ ] Com o Auto Hunt (PokeIdle), o Rubinidle ou alguma automação do One Piece ligada, matar a conexão do jogo (DevTools da conta →
  Network → Offline) por mais de 10 min: o Hub registra "Automação parada (… sem o servidor do jogo): recarregando" e
  recarrega a conta; se continuar parada mais 10 min, registra "A automação continua parada…" (precisa de atenção).

## Bandeja, autostart e notificações

- [ ] Menu da bandeja: abrir, pausar/retomar farm e sair funcionam.
- [ ] Tooltip da bandeja mostra contas ligadas e farmando, e atualiza.
- [ ] Fechar a janela esconde na bandeja (as contas continuam rodando); "Sair" encerra de verdade.
- [ ] Iniciar com o Windows: ligar na configuração, reiniciar o PC e conferir que o app sobe escondido na bandeja; desligar remove a entrada.
- [ ] Notificação real no Windows (toast), no Discord (webhook) e no Telegram, pelo botão de teste e por um evento real (queda, precisa de atenção).
- [ ] Aviso de teste mostra o resultado por canal, sem expor o segredo.
- [ ] Atividade: os pontos ganhos por assistir e os bônus da Twitch/Kick ficam só na aba "Pontos da Twitch/Kick"; a aba
  "Avisos" mostra o resto, e o filtro de tipo mostra só os tipos da aba aberta.
- [ ] Resumo (Início e Relatório): cada conta mostra "Nível N" e "+M nesta sessão"; no One Piece, o nível do capitão; no
  Rubinidle, a soma dos levels dos heróis, com XP, moedas, abates e Legendary encontrados por hora.
  Subir um nível no jogo aumenta o "+M" em até 20 s; zerar a sessão no jogo volta para +0.

## Dados

- [ ] Exportar: o diálogo "Salvar" abre; o arquivo não tem tokens, senhas nem webhooks.
- [ ] Importar: o diálogo "Abrir" abre; perfis e contas voltam, e o login precisa ser refeito onde o segredo não vai no arquivo.
- [ ] Atualização automática (instalado): com uma release nova no GitHub, o app baixa e avisa em até 30 s do boot.
- [ ] Instalador: SmartScreen "Mais informações → Executar assim mesmo", pasta de instalação escolhível, atalho criado.
