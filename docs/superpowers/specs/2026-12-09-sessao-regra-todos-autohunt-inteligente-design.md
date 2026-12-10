# Zerar sessão, regra de troca para todos os canais e Auto Hunt inteligente — design

Data: 09/12/2026. Três pedidos do PokeIdle, independentes entre si (a parte 3 usa as regras de troca da parte 2,
mas não depende dela).

## 1. Zerar sessão (Relatório e Início)

**Objetivo:** zerar a sessão de hunt pelo Hub, como o botão "Reset" do painel de sessão do PokeIdle.

**Como o jogo faz** (`app.js` 1.537): `#cena-sessao` abre/fecha o painel (`alternarSessao`); o HTML do painel
só é montado aberto (`pintarSessao`), e é nele que fica `#sessao-reset` → `resetarSessao()`, que troca
`estado.sessao` por `sessaoNova()` e grava `sessao-hunt:<nick>` na hora. Depois de um reset o jogo bloqueia outro
por 5 s (`SESSAO_RESET_MS`, botão `disabled`). Gravar o `localStorage` direto não serve: o jogo regrava a sessão da
memória a cada 2 s.

**Catálogo:** `games/pokeidle.json` → `sessao.reset = { "abrir": "#cena-sessao", "painel": "#sessao-painel",
"botao": "#sessao-reset" }`. Jogo sem `sessao.reset` (One Piece) não mostra os botões.

**Script do reset** (função pura que monta o código, testada): na página da conta, por `executeJavaScript`:
1. painel aberto = `#sessao-painel` existe e não tem a classe `hidden`;
2. fechado → clica `abrir`;
3. `botao` ausente → `sem_botao`; `disabled` → `espera`; senão clica → `ok`;
4. se o Hub abriu o painel, clica `abrir` de novo para fechar.

Clique de DOM não depende de quadros: funciona com a conta oculta.

**Main:** `zerarSessao(perfilIds)` roda o script em cada conta ligada e conectada; com `ok`, `EstatisticasJogo.zerar
(perfilId)` limpa as amostras e a base de níveis (o cartão zera na hora, sem esperar a leitura de 20 s). Conta
desligada/sem conexão → `pulada`. Resultado por conta volta para a tela. Evento `info` no Histórico: "Sessão zerada
(N contas)".

**IPC:** canal novo `hub:zerarSessao` (painel) com `{ perfilIds?: string[] }` (ausente = todas as contas ligadas
do jogo com `sessao.reset`); no relatório, `relatorioAcao({ acao: 'zerar', perfilId? })`. Ids validados contra a store.

**Interface:**
- Cartões de conta do Relatório e do "Resumo das contas" do Início: botão ↺ pequeno no canto (irmão do botão do
  cartão, posicionado por cima: botão dentro de botão não é HTML válido). Título: "Zerar sessão".
- Topo do Relatório e cabeçalho do Resumo: "Zerar todas" → confirmação na própria tela ("Zerar a sessão de N
  contas? Sim · Não").
- Retorno: "Sessão zerada", "Aguarde alguns segundos" (`espera`), "Conta desconectada" (`pulada`).

## 2. Regra de troca para todos os canais

**Objetivo:** uma regra só vale para todos os canais da conta Twitch/Kick (as recompensas do jogo têm o mesmo nome
em todos os parceiros).

**Dado:** `RegraTroca.canal = '*'` = todos os canais da conta (`StreamAccount.canais`, na ordem de prioridade). A
regra guarda `rewardTitulo`; `rewardId` fica o do canal onde foi escolhida (só informativo para `'*'`).

**Farm (`Redeemer`):** nova dependência `canais: () => string[]`. Na passada, a regra `'*'` vira uma lista de
canais; em cada um, a recompensa é achada por `casarRecompensa(lista, regra)` (pura, testada): por id quando o
canal é fixo; por título normalizado (minúsculas, sem espaços nas pontas e com espaços repetidos colapsados; se mais de uma casar, a primeira) quando `'*'`. Canal sem
saldo para o custo conhecido da recompensa não é atualizado nem tentado (evita buscar a lista de 10 canais à toa).
A ordem é a dos canais da conta; "máx. por dia" conta o total da regra; com buff, as trocas de qualquer canal
somam no mesmo `trocasBuff` (o buff do jogo é um por plataforma), então quando o buff enche os outros canais param.
Evento de troca leva o canal real.

**Editor (`RegrasTroca.svelte`):** no "Adicionar regra", o canal ganha a opção "Todos os canais da conta" (a lista
de recompensas é buscada no primeiro canal da conta, ou no canal digitado). A linha da regra mostra "Todos os
canais". Regras antigas de um canal não mudam.

## 3. Auto Hunt inteligente + AutoBoost XP

**Evento do jogo:** `eu.evento = { xpTreinadorPct, xpPokemonPct, farmPct, minutos, terminaEm }`, um por vez,
ativo enquanto `terminaEm > agora`. A % é a que o jogo mostra na faixa do evento (`textoCurtoDoEvento`): o número
único quando treinador = pokémon; quando diferem, vale o maior. Função pura `pctEventoXp(ev, agora)` → número ou 0
(em `src/shared/evento-xp.ts`, espelhada no `auto.js`).

**Config** (`hub_auto_hunt`, `src/shared/auto-hunt.ts` e `sanitizar` do `auto.js`):
`inteligente: boolean` (padrão false), `eventoMinPct: number` (inteiro 1–1000, padrão 50),
`autoBoostXp: boolean` (padrão false). Só agem com `trocarHunt`. O Replicar já copia `hub_auto_hunt`.

**Editor (`AutoHunt.svelte`):** abaixo de "Só Outland", com "Trocar de hunt sozinho" ligado:
- ☐ "Auto Hunt inteligente (eventos de XP)" → "a partir de [X] % de XP do evento"
  - ☐ "AutoBoost XP (Twitch/Kick)": dica "Resgata o XP da Twitch/Kick até o fim do evento, pelas regras de troca
    com buff XP"; aviso quando nenhuma conta de stream vinculada tem regra ativa com buff XP.

**Hunt (`auto.js`, PATCH Hub):** em `decidirHunt`, com `inteligente` e `pctEventoXp(eu.evento) >= eventoMinPct`:
não roda o Modo Pokédex (restaura o "antes" como hoje), chama `PIH.analisarAtivo({ soLiberadas: true, ordem: 'xp'
})` e usa `linhas[0]` viável, sem filtro de região. Fora disso, o caminho de hoje (Pokédex, "Só Outland" com a
melhor Outland liberada pelo nível, ou a ordem do painel). A escolha fica numa função pura testada
(`escolherTopoComEvento(linhas, cfg, pct)`). Na virada (entrou/saiu do modo evento) manda `idleHub.report` tipo
`info`: "Evento +N% XP: indo para <hunt>" / "Evento de XP acabou: voltando para a hunt normal". O painel do Auto
Hunt no jogo mostra "Modo evento (+N% XP)" quando ativo.

**AutoBoost:**
- `observador-plataformas.ts` acrescenta `evento: { xpTreinadorPct, xpPokemonPct, terminaEm }` ao recorte;
  `sanearPlataformas` → `DadosPlataformas.evento?: { pct, terminaEm }` (só ativo e com pct > 0).
- Main (`enviarBuffs`): para cada conta de stream, entre as contas PokeIdle ligadas que a usam com `trocarHunt`,
  `inteligente`, `autoBoostXp` e evento lido com `pct >= eventoMinPct`, o maior `terminaEm` vira
  `BuffsConta.xpAte`. Lê `hub_auto_hunt` do `StoreModulos` e reenvia quando ele muda.
- Regra nova: `RegraTroca.soEvento?: boolean` ("Só durante evento de XP", só para buff XP).
  `regraDeBuff` = `buff && (manterHoras > 0 || soEvento)`.
- `avaliar` (pura): alvo do buff = máx(`manterHoras` h, `xpAte − agora` quando o buff é XP e há `xpAte`). Regra
  `soEvento` sem `xpAte` → `fora_evento` (não troca). Troca enquanto o restante < alvo: pode passar do fim do
  evento em no máximo um resgate. Reserva, "máx. por dia", saldo e o resto continuam valendo.
- Regra só com buff XP sem `manterHoras` nem `soEvento` segue "sempre" (como hoje).

## Testes e verificação

- vitest antes do código: `pctEventoXp`, `escolherTopoComEvento` (script), normalização da config nova,
  `sanearPlataformas` com evento, `xpAte` por conta de stream, `avaliar` com `xpAte`/`soEvento`, `casarRecompensa`,
  passada do `Redeemer` com `'*'`, script de reset e `EstatisticasJogo.zerar`.
- `npm test`, `npm run typecheck`, `npm run build`, `--smoke-modulos` (auto.js) e `--smoke` (IPC).
- Sem evento real não dá para ver a troca de hunt nem o resgate ao vivo: cobertos por testes com evento simulado.
- Docs: `PATCHES.md` (auto.js) e `docs/teste-manual.md`.
