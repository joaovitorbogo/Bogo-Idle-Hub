# Bogo-Idle-Hub — Design

**Data:** 2026-12-08
**Status:** rascunho para revisão
**Nome:** Bogo-Idle-Hub (repositório `Bogo-Idle-Hub`, pasta local `idle-hub`)

## 1. Objetivo

App de desktop open source para Windows que roda várias contas de jogos idle de navegador
(PokeIdle, One Piece Idle e outros) numa janela só, com:

- cada conta de jogo isolada, com login salvo;
- uma conta da Twitch e uma da Kick ligadas a cada conta de jogo, farmando pontos de canal
  e **trocando recompensas customizadas automaticamente** (o bot do jogo entrega o item na
  conta vinculada dentro do jogo);
- **desempenho** como prioridade: consumo bem menor que abas do Chrome + lives abertas;
- um painel para ver o que está acontecendo sem abrir conta por conta;
- suporte a extensões MV3 do Chrome sem modificação (ex.: `pokeidle-hub`).

Substitui a VM `192.168.2.119` (TCPMv2 + miner da Kick): tudo roda dentro do Hub, no PC.

**Escala alvo:** 5 contas de jogo simultâneas (4 PokeIdle + 1 One Piece Idle) e até
10 contas de streaming (uma Twitch e uma Kick por conta de jogo).

**Metas de desempenho** (medidas com `app.getAppMetrics()`, Windows 11):

| Situação | RAM total | CPU média |
|---|---|---|
| Modo Painel, 5 contas + farm ativo | ≤ 1,5 GB | ≤ 3 % |
| Modo Foco, 1 conta a 60 fps | ≤ 1,8 GB | o que o jogo pedir + ≤ 3 % |

### Fora do escopo da v1

Mascote; anúncios/VIP; apostas (predictions) e drops da Twitch; Mac/Linux; sincronização
na nuvem; plugin nativo além da API `idleHub.report`.

## 2. Referências

- **TCPMv2** (`rdavydov/Twitch-Channel-Points-Miner-v2`, v2.0.7, clonado em
  `reference/tcpmv2`): referência de comportamento da Twitch. A VM `192.168.2.119`
  estava inacessível no dia do design, então vale o upstream do GitHub (mesmo projeto).
- **Kick Channel Points Miner** (`Baillora/Kick_Channel_Points_Miner`, clonado em
  `reference/kick-miner`): referência do protocolo da Kick.
- `reference/` fica no `.gitignore` e nunca é executado.
- **IdleDeck** (`idledeck.com.br`): referência de recursos (reconexão automática,
  bandeja, avisos, modos Grade/Painel/Foco, resumo do dia). Nada de nome, marca ou
  visual dele é copiado.
- **`pokeidle-hub`** (`../pokeidle-hub`): extensão de teste de compatibilidade.

## 3. Stack

- **Electron 45** (`WebContentsView`, `contextBridge.executeInMainWorld`, `session.extensions`) + **TypeScript 5.9**, build com `electron-vite` 6 / Vite 8.
- UI do painel em **Svelte 5** (compila para JS enxuto, sem runtime pesado).
- `electron-chrome-extensions` 4.10 (MIT) para `chrome.tabs`, `chrome.action` e popups.
- Histórico em **JSONL por dia** (`events/AAAA-MM-DD.jsonl`), sem dependência nativa.
- `electron-builder` (instalador NSIS) + `electron-updater` via GitHub Releases.
- Testes com `vitest`.

## 4. Arquitetura

```
MAIN PROCESS (coordena; sem lógica pesada)
 ├─ ProfileStore     perfis (profiles.json) + cofre de segredos (vault.bin, safeStorage)
 ├─ GameViewManager  1 WebContentsView por conta de jogo + abas extras da conta
 ├─ ExtensionHost    carrega extensões MV3 nas partitions; shims de APIs faltantes
 ├─ PerfGovernor     FPS e throttling por modo de visualização; mede CPU/RAM
 ├─ Watchdog         detecta queda/travamento → recarrega → registra
 ├─ Notifier         Windows / Discord (webhook) / Telegram (bot)
 ├─ TrayManager      bandeja, iniciar com o Windows
 ├─ EventLog         histórico (events/*.jsonl) — fonte única de eventos
 └─ KickBridge       executa requisições da Kick dentro da sessão Chromium da conta

RENDERER  Painel (Svelte) — modos Grade / Painel / Foco
UTILITY PROCESS  FarmEngine
 ├─ TwitchClient     porta do TCPMv2 (§6.1)
 ├─ KickClient       porta do miner da Kick, via KickBridge (§6.2)
 └─ Redeemer         regras de troca, fila, cooldowns, retry (§6.3)
```

**Comunicação:** tudo passa pelo main via IPC com tipos definidos (`src/shared/ipc.ts`).
O painel nunca fala direto com o FarmEngine nem com as views; ele assina eventos
(`profile:status`, `farm:points`, `farm:redeemed`, `ext:report`, `perf:sample`).

**Isolamento de falhas:** se o FarmEngine cair, o main o reinicia com backoff (1 s, 5 s,
30 s, depois 5 min) sem afetar as views. Se uma view cair (`render-process-gone`), o
Watchdog a recarrega sem afetar o resto.

**Por que o KickBridge fica no main:** o `utilityProcess` não acessa `session`s do
Chromium, e a sessão (cookies + `cf_clearance`) é o que passa pelo Cloudflare. O
FarmEngine pede, e o main executa `session.fromPartition(p).fetch(...)` (e abre o
WebSocket dentro de um `webContents` oculto da partition, se o protocolo exigir).

## 5. Perfis e contas

```ts
// Catálogo — games/*.json no repositório; a comunidade adiciona jogos por PR
interface Game {
  id: string;                 // "pokeidle"
  nome: string;
  url: string;                // "https://pokeidle.io/app"
  icone: string;
  heartbeat?: { urlPattern: string; maxSilencioMin: number };
  urlVinculo?: string;        // página do jogo onde se vincula Twitch/Kick
}

interface Profile {           // uma conta de jogo
  id: string;
  gameId: string;
  apelido: string;            // "Principal", "Alt · Caverna"
  cor: string;
  partition: string;          // "persist:game-<uuid>"
  twitchId?: string;          // StreamAccount.id
  kickId?: string;
  extensoes: string[];        // ids de extensões ligadas nesta conta
  abasExtras: { titulo: string; url: string }[];
  vinculoConfirmado: { twitch: boolean; kick: boolean };
  autoRelogin: boolean;       // usa credenciais do cofre se a sessão expirar
}

interface StreamAccount {     // entidade própria: pode trocar de perfil sem migração
  id: string;
  plataforma: "twitch" | "kick";
  usuario: string;
  userId?: string;
  partition?: string;         // Kick: "persist:kick-<uuid>"
  canais: CanalFarm[];        // ordem = prioridade de farm
}
```

**Login:**
- **Jogo:** o usuário loga normalmente na view da conta; a sessão fica na partition.
  Se `autoRelogin`, e-mail/senha vão para o cofre e o Watchdog preenche o login quando a
  sessão expira (seletor de campos definido no `Game`; sem seletor, só notifica).
- **Twitch:** device code flow idêntico ao TCPMv2 (§6.1). O Hub mostra o código e abre
  `twitch.tv/activate` numa janela; o token vai para o cofre.
- **Kick:** o Hub abre `kick.com` numa janela com a partition da conta; o usuário loga
  normalmente (2FA/captcha incluídos). A sessão fica salva na partition.

**Vínculo com o jogo:** acontece dentro do jogo; o Hub não consegue verificar. O perfil
tem um checkbox "já vinculei no jogo" por plataforma e um atalho que abre `urlVinculo`
na view da conta. **Sem vínculo confirmado, o Redeemer não troca** (farma, mas não gasta).

**Arquivos** (`%APPDATA%/idle-hub/`): `profiles.json` (sem segredos), `vault.bin`
(cifrado com `safeStorage`/DPAPI, preso ao usuário do Windows), `events/`,
`Partitions/` (Chromium), `extensions/`.

**Exportar/importar:** um `.json` com perfis, canais, regras e abas — **sem tokens,
cookies ou senhas**. No outro PC o usuário só faz login de novo.

## 6. Farm e trocas

### 6.1 Twitch — igual ao TCPMv2

O `TwitchClient` é uma porta para TypeScript do TCPMv2 v2.0.7 (`reference/tcpmv2`).

- **Login:** device code flow com o client-id da Android TV (`ue6666qo983tsx6so1t0vnawi233wa`):
  `POST id.twitch.tv/oauth2/device` (scopes do TCPMv2), polling em `/oauth2/token` no
  `interval` devolvido. Headers de login iguais aos do TCPMv2 (`Origin`/`Referer`
  `android.tv.twitch.tv`, `User-Agent` da TV, `X-Device-Id` de 32 caracteres aleatórios,
  persistido por conta). O `user_id` vem de `GetIDFromLogin`.
- **GQL:** `POST gql.twitch.tv/gql` com `Authorization: OAuth <token>`, `Client-Id` da TV,
  `Client-Session-Id` (16 bytes hex por sessão), `Client-Version` (lido de
  `window.__twilightBuildID` em `twitch.tv`, com fallback fixo), `User-Agent` e
  `X-Device-Id`. Mesmos persisted queries e hashes de `constants.py`.
- **Assistir** (`send_minute_watched_events`): a cada ciclo, até **2 canais** ao vivo há
  mais de 30 s, escolhidos por prioridade (ordem da lista; watch streak primeiro quando
  faltando, como `Priority.STREAK`). Para cada canal: `PlaybackAccessToken` →
  `usher.ttvnw.net/api/channel/hls/<login>.m3u8?sig&token` → última linha (menor
  qualidade) → penúltima linha da playlist → `HEAD` no segmento → `POST` na `spade_url`
  com `data=base64(JSON [{event:"minute-watched", properties:{channel_id, broadcast_id,
  player:"site", user_id, live:true, channel}}])`; sucesso = 204. Intervalo de
  `20 / n_canais` s entre envios. A `spade_url` vem da página do canal → `settings*.js`.
  Info da live (`VideoPlayerStreamInfoOverlayChannel`) é atualizada a cada 120 s.
- **Eventos:** PubSub `wss://pubsub-edge.twitch.tv/v1`, até 50 tópicos por conexão,
  `LISTEN` com nonce de 30 caracteres e `auth_token` nos tópicos de usuário, `PING` a cada
  25–30 s, reconexão se não houver `PONG` em 5 min (espera 30 s antes de reconectar).
  Tópicos: `community-points-user-v1.<user_id>` (`points-earned`, `points-spent`,
  `claim-available`), `video-playback-by-id.<channel_id>` (`stream-up`, `stream-down`,
  `viewcount`), `raid.<channel_id>` (`raid_update_v2` → `JoinRaid`). Mensagens repetidas
  (mesmo tipo+tópico+canal+timestamp) são descartadas.
- **Bônus:** `claim-available` → `ClaimCommunityPoints {channelID, claimID}`; também
  `ChannelPointsContext` ao iniciar e a cada 30 min nos canais ao vivo (lê saldo,
  `availableClaim` e a lista de recompensas customizadas).
- **Fora da v1:** apostas, drops, moments, community goals e chat IRC.

### 6.2 Kick — igual ao Kick Channel Points Miner

- **Login:** o usuário loga em `kick.com` numa janela com a partition da conta. O Bearer é
  o valor do cookie `session_token` (URL-decoded) dessa partition — o mesmo token que o
  miner manda copiar do DevTools.
- **HTTP:** toda requisição REST da Kick passa pelo `KickBridge`
  (`session.fromPartition(p).fetch`), que usa a pilha de rede do Chromium — o equivalente
  do `curl_cffi impersonate=chrome` do miner, com os cookies (`cf_clearance`) reais.
  Headers do miner: `Authorization: Bearer`, `X-Client-Token`, `X-Requested-With`,
  `Origin`/`Referer` `kick.com`.
- **Ao vivo:** a cada `Check_interval` (120 s ± 20 %), `GET /api/v2/channels/<slug>/livestream`
  (fallback `/api/v2/channels/<slug>`) → `livestream.id` ou nada.
- **Assistir:** até **2 canais** por conta (`max_concurrent`), por prioridade, com 3–8 s
  de intervalo entre inícios. Para cada canal: `GET /api/v2/channels/<slug>` (`id`,
  `user_id`) → `GET websockets.kick.com/viewer/v1/token` com `X-Chatroom` e `X-User-Id`
  → WebSocket `wss://websockets.kick.com/viewer/v1/connect?token=…`. Envia
  `channel_handshake {channelId}` + `ping` ao conectar e a cada 25–35 s;
  `user_event {name:"tracking.user.watch.livestream", channel_id, livestream_id}` a cada
  9,5–12,5 s; responde `ping` com `pong`. Reconexão: 5 tentativas com espera
  `min(5·2^(n-1), 120)` s.
- **Saldo:** `GET /api/v2/channels/<slug>/points` (fallback `data.user.points` do canal)
  a cada 120–180 s.
- **Cloudflare:** 403 → reinicia a sessão uma vez; segundo 403 → estado `precisa_atencao`,
  Notifier avisa, um clique abre a janela da partition para o usuário resolver.
- **WebSocket:** abre no `utilityProcess` com o `WebSocket` nativo do Node. Se a Kick
  recusar por fingerprint, a conexão passa para um `webContents` oculto da partition
  (transporte trocável atrás da interface `KickSocket`).

### 6.3 Redeemer — troca automática (novo; o TCPMv2 não faz)

```ts
interface RegraTroca {
  canal: string;              // canal onde a recompensa existe
  rewardId: string;           // escolhido de uma lista buscada do canal
  rewardTitulo: string;       // só para exibir
  modo: "sempre" | "manter_reserva";
  reserva?: number;           // pontos que nunca são gastos
  maxPorDia?: number;
  ativa: boolean;
}
```

- **Lista de recompensas:** Twitch vem de `ChannelPointsContext`
  (`communityPointsSettings.customRewards`: id, título, custo, `isEnabled`, `isPaused`,
  `isInStock`, `cooldownExpiresAt`, limites, `isUserInputRequired`). Kick vem de
  `GET /api/v2/channels/<slug>/rewards` (formato confirmado no modo aprender, abaixo).
- **Twitch:** troca com a mutation GQL `RedeemCustomReward` (`{channelID, cost, prompt:null,
  rewardID, title, transactionID}`) usando o token da TV. Recompensas com
  `isUserInputRequired` não são suportadas na v1 (o vínculo é feito no jogo).
- **Kick:** endpoint de troca via KickBridge.
- **Modo aprender (as duas plataformas):** os endpoints de troca não estão nos miners de
  referência. Se a troca automática falhar com erro de protocolo (404, 400, operação
  desconhecida, integrity), o Hub pede ao usuário que troque **uma vez à mão** na janela
  da plataforma dentro do Hub; o `webRequest` da partition grava método, URL, headers
  relevantes e corpo da requisição de troca, e o Redeemer passa a repetir esse molde
  (trocando só `rewardId`, `cost` e `transactionID`). Na Twitch, se o molde exigir
  `Client-Integrity`, a troca é feita de dentro de uma página `twitch.tv` oculta da
  partition, onde o próprio site gera o token de integridade.
- **Antes de cada troca**, relê o estado da recompensa e pula se estiver pausada,
  desabilitada, sem estoque, em cooldown, ou se o limite por stream/por usuário foi
  atingido. Também pula se o saldo não cobre `custo + reserva` ou se `maxPorDia` foi
  atingido.
- **Fila serial por conta de streaming**, com intervalo aleatório de 3–10 s entre trocas.
- **Gatilho:** sempre que o saldo muda (evento de pontos) e a cada 5 min por varredura.

### 6.4 Erros

| Situação | Reação |
|---|---|
| Rate limit / 429 | backoff exponencial (30 s → 30 min), conta segue farmando |
| Token inválido/expirado (Twitch) | estado `relogar`, para de farmar, Notifier avisa |
| Sessão expirada / Cloudflare (Kick) | estado `precisa_atencao`, Notifier avisa |
| Troca recusada por regra do canal | registra o motivo, tenta de novo no próximo gatilho |
| Troca falhou 3 vezes seguidas com erro desconhecido | desativa a regra e avisa |

Todo evento vai para o `EventLog`.

## 7. Contas de jogo: Watchdog e desempenho

**Watchdog** — sinais por conta:
1. `render-process-gone` → recarrega na hora;
2. `did-fail-load` / offline → tenta de novo com backoff (5 s, 15 s, 60 s, depois 5 min);
3. heartbeat do jogo (`Game.heartbeat`): nenhuma requisição batendo em `urlPattern` por
   `maxSilencioMin` → considera travada e recarrega.

Como cada `session` aceita um só listener por evento de `webRequest`, um
`WebRequestHub` por sessão multiplexa os assinantes (heartbeat do Watchdog no
`onCompleted`, modo aprender no `onBeforeRequest`).

Estados: `conectada`, `sem_conexao`, `recarregando`, `voltou_sozinha`, `precisa_atencao`.

**PerfGovernor** — todas as views com `backgroundThrottling: false` (o jogo nunca
desacelera); o que muda por modo é a taxa de quadros. Como `webContents.setFrameRate` só
vale para renderização offscreen, o limite é aplicado por um **limitador de
`requestAnimationFrame`** instalado no mundo da página pelo preload do jogo
(`contextBridge.executeInMainWorld`), com o fps alvo enviado pelo main via IPC; timers e
rede não são afetados:

| Modo | Conta em destaque / sob o mouse | Demais |
|---|---|---|
| Grade | 30 fps | 5 fps |
| Foco | 60 fps | 1 fps (view fora da janela) |
| Painel | — | 1 fps (todas fora da janela) |

Também: áudio mudo por padrão em contas fora de foco, corretor ortográfico desligado,
amostra de CPU/RAM por conta a cada 10 s para o painel.

## 8. Extensões

- O usuário adiciona uma extensão **descompactada** (pasta) ou `.crx`/`.zip`; o Hub a
  copia para `extensions/<id>/`.
- Cada perfil liga quais extensões quer; o `ExtensionHost` chama
  `session.loadExtension` na partition desses perfis.
- `electron-chrome-extensions` fornece `chrome.tabs`, `chrome.action` e os popups. O
  botão de cada extensão aparece na barra da conta.
- **Shims** para o que o Electron não tem, começando por `chrome.power`
  (→ `powerSaveBlocker`). Lista de shims cresce conforme as extensões testadas.
- **API opcional `window.idleHub`** (via preload + `contextBridge`, visível no mundo
  `MAIN`):
  ```ts
  idleHub.report({ tipo: "info" | "conquista" | "alerta", texto: string, valor?: number });
  ```
  Os relatórios vão para o `EventLog` e o painel. Extensões checam `if (window.idleHub)`
  e continuam funcionando normalmente no Chrome.
- **Critério de aceite:** `pokeidle-hub` 1.0.4 roda sem modificação — content scripts
  (incluindo `world: "MAIN"`), service worker, `chrome.storage` e popup.

## 9. Painel (UI)

- **Barra lateral:** perfis agrupados por jogo, cada um com bolinha de estado, apelido e
  ícones Twitch/Kick (verde = farmando; amarelo = sem live; vermelho = precisa de atenção).
- **Modo Grade:** as contas lado a lado.
- **Modo Foco:** uma conta grande; barra da conta com recarregar, extensões, abas extras.
- **Modo Painel:** card por perfil (estado, tempo ligado, quedas hoje, RAM, saldo Twitch e
  Kick por canal, próxima troca prevista, últimos 5 eventos) e **resumo do dia** no topo
  (contas ligadas, horas, quedas, memória total, pontos ganhos, trocas feitas).
- **Histórico** filtrável por perfil e tipo de evento.
- **Notificações:** regras por tipo (conta caiu N vezes, troca feita, troca falhou, relogar).
- Idiomas: pt-BR e en.

## 10. Testes

- **Unitários (vitest), com relógio falso:** regras do Redeemer, escolha dos 2 canais,
  máquina de estados do Watchdog, backoffs, PerfGovernor por modo.
- **Contrato do TwitchClient/KickClient:** fixtures gravadas a partir de requisições reais
  (sem tokens) e comparação dos payloads com os que o código de `reference/` produz.
- **Integração manual (checklist no repositório):** login Twitch por device code, farm
  de 1 h comparando o saldo ganho com o TCPMv2, troca real numa recompensa barata,
  `pokeidle-hub` funcionando, queda de rede simulada.
- **Benchmark de desempenho:** script que abre os 5 perfis, roda 30 min em cada modo e
  grava RAM/CPU; o resultado vai para o README.

## 11. Open source

- **Licença: GPL-3.0.** O TCPMv2 é GPL-3.0 e a parte da Twitch será uma porta direta
  dele; manter a mesma licença permite reaproveitar a lógica sem risco jurídico, com
  crédito no README.
- **Nome:** Bogo-Idle-Hub (evita conflito com `idlehub.io`, que já é um site de jogos idle).
- **README:** aviso de que farmar pontos automaticamente e ter várias contas pode
  violar os termos da Twitch, da Kick e dos jogos; uso por conta e risco de quem usa.
- **Distribuição:** GitHub Releases (instalador NSIS sem assinatura → aviso do
  SmartScreen documentado no README); atualização automática pelo `electron-updater`.

## 12. Ordem de construção

1. **Referências:** TCPMv2 e Kick miner clonados em `reference/` (feito).
2. **Ferramenta de diagnóstico** dentro do Hub: login TV + `RedeemCustomReward` numa
   recompensa real escolhida pelo usuário, e o modo aprender. É o maior risco técnico e
   só pode ser validado com uma conta real do usuário.
3. **Casca:** janela, ProfileStore + cofre, GameViewManager, modos de visualização,
   PerfGovernor, Watchdog, EventLog.
4. **Twitch:** TwitchClient (login, assistir, bônus, streak, raids) + Redeemer.
5. **Kick:** KickBridge + KickClient + Redeemer.
6. **Extensões:** ExtensionHost, shims, `idleHub.report`, aceite com `pokeidle-hub`.
7. **Painel completo, Notifier, bandeja, autostart, exportar/importar.**
8. **Release:** benchmark, README, licença, instalador, auto-update.
