# Idle Hub — Design

**Data:** 2026-12-08
**Status:** rascunho para revisão
**Nome de trabalho:** `idle-hub` (nome público a decidir; `idlehub.io` já existe — ver §11)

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

- **TCPMv2** (Twitch Channel Points Miner v2, fork `rdavydov`), na versão instalada na VM
  `192.168.2.119`: referência de comportamento da Twitch. O código da VM é a fonte de
  verdade (é o que funciona hoje); o primeiro passo do plano é copiá-lo para
  `reference/` (fora do build, no `.gitignore`).
- **Miner da Kick** instalado na mesma VM: referência para o protocolo da Kick
  (copiado para `reference/` da mesma forma).
- **IdleDeck** (`idledeck.com.br`): referência de recursos (reconexão automática,
  bandeja, avisos, modos Grade/Painel/Foco, resumo do dia). Nada de nome, marca ou
  visual dele é copiado.
- **`pokeidle-hub`** (`../pokeidle-hub`): extensão de teste de compatibilidade.

## 3. Stack

- **Electron** (≥ 30, por causa do `WebContentsView`) + **TypeScript**, build com `electron-vite`.
- UI do painel em **Svelte 5** (compila para JS enxuto, sem runtime pesado).
- `electron-chrome-extensions` para `chrome.tabs`, `chrome.action` e popups.
- `better-sqlite3` para o histórico.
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
 ├─ EventLog         histórico (events.db, SQLite) — fonte única de eventos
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
(cifrado com `safeStorage`/DPAPI, preso ao usuário do Windows), `events.db`,
`Partitions/` (Chromium), `extensions/`.

**Exportar/importar:** um `.json` com perfis, canais, regras e abas — **sem tokens,
cookies ou senhas**. No outro PC o usuário só faz login de novo.

## 6. Farm e trocas

### 6.1 Twitch — igual ao TCPMv2

O `TwitchClient` é uma porta para TypeScript do comportamento do TCPMv2 da VM. Em caso
de divergência entre este texto e o código da VM, **vale o código da VM**.

- **Login:** device code flow com o client-id da Android TV usado pelo TCPMv2
  (`POST id.twitch.tv/oauth2/device`, depois polling em `/oauth2/token`). As requisições
  GQL usam os mesmos headers do TCPMv2 (`Authorization: OAuth`, `Client-Id` da TV,
  `User-Agent` da TV, `X-Device-Id`, `Client-Session-Id`).
- **Assistir:** mesmo mecanismo de "minute-watched" do TCPMv2, com o mesmo intervalo,
  **no máximo 2 canais por conta ao mesmo tempo** (limite da Twitch), escolhidos pela
  prioridade da lista `canais` entre os que estão ao vivo. Sem vídeo.
- **Eventos:** o mesmo canal de eventos em tempo real que o TCPMv2 usa (tópicos de pontos
  do usuário e de estado das lives), com o mesmo ping/reconexão.
- **Bônus:** resgata o baú ("claim") pelo mesmo GQL do TCPMv2, ao receber o evento e
  também por varredura ao entrar no canal.
- **Também portado da v1:** watch streak e seguir raids (o TCPMv2 faz por padrão e
  rendem pontos). Apostas e drops ficam fora (§1).
- **Status ao vivo:** mesma checagem do TCPMv2.

### 6.2 Kick — igual ao miner da VM

O `KickClient` porta o comportamento do miner da Kick da VM, com toda requisição
autenticada passando pelo `KickBridge` (sessão Chromium da conta). Se a Kick devolver um
desafio do Cloudflare, a conta vai para o estado `precisa_atencao`, o Notifier avisa e
um clique abre a janela da partition para o usuário resolver.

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

- **Twitch:** troca com a mutation GQL `RedeemCustomReward` (custo atual + id da
  recompensa; recompensas que pedem texto não são suportadas na v1, porque o vínculo é
  feito no jogo).
- **Kick:** endpoint equivalente, via KickBridge.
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

Estados: `conectada`, `sem_conexao`, `recarregando`, `voltou_sozinha`, `precisa_atencao`.

**PerfGovernor** — todas as views com `backgroundThrottling: false` (o jogo nunca
desacelera); o que muda por modo é a taxa de quadros (`webContents.setFrameRate`):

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
  (sem tokens) e comparação dos payloads com os que o código da VM produz.
- **Integração manual (checklist no repositório):** login Twitch por device code, farm
  de 1 h comparando o saldo com o TCPMv2 na VM, troca real numa recompensa barata,
  `pokeidle-hub` funcionando, queda de rede simulada.
- **Benchmark de desempenho:** script que abre os 5 perfis, roda 30 min em cada modo e
  grava RAM/CPU; o resultado vai para o README.

## 11. Open source

- **Licença: GPL-3.0.** O TCPMv2 é GPL-3.0 e a parte da Twitch será uma porta direta
  dele; manter a mesma licença permite reaproveitar a lógica sem risco jurídico, com
  crédito no README.
- **Nome:** `idlehub.io` já é um site de jogos idle (a própria `pokeidle-hub` tem
  permissão nele); o nome público precisa ser outro. Decidir antes do primeiro release.
- **README:** aviso de que farmar pontos automaticamente e ter várias contas pode
  violar os termos da Twitch, da Kick e dos jogos; uso por conta e risco de quem usa.
- **Distribuição:** GitHub Releases (instalador NSIS sem assinatura → aviso do
  SmartScreen documentado no README); atualização automática pelo `electron-updater`.

## 12. Ordem de construção

1. **Referências:** copiar o TCPMv2 e o miner da Kick da VM para `reference/`.
2. **Spike da troca na Twitch (1 dia):** login TV + `RedeemCustomReward` numa
   recompensa real. É o maior risco técnico; se o client-id da TV não puder trocar, o
   desenho da troca muda antes de qualquer outra coisa.
3. **Casca:** janela, ProfileStore + cofre, GameViewManager, modos de visualização,
   PerfGovernor, Watchdog, EventLog.
4. **Twitch:** TwitchClient (login, assistir, bônus, streak, raids) + Redeemer.
5. **Kick:** KickBridge + KickClient + Redeemer.
6. **Extensões:** ExtensionHost, shims, `idleHub.report`, aceite com `pokeidle-hub`.
7. **Painel completo, Notifier, bandeja, autostart, exportar/importar.**
8. **Release:** benchmark, README, licença, instalador, auto-update.
