# Bogo-Idle-Hub

Várias contas de jogos idle (PokeIdle, One Idle Piece, Rubinidle e outros) numa janela só, com farm de pontos de canal da Twitch e da Kick e troca automática de recompensas. Tudo roda no seu PC, no Windows 10/11.

> Prints: `docs/prints/` (adicionados na publicação).

[English version](README.en.md)

## Recursos

- **Uma janela, várias contas.** Cada perfil é uma conta de jogo isolada (sessão própria, cookies próprios), em três modos: painel, foco (uma conta grande) e grade (todas lado a lado).
- **Sempre rodando.** As contas não são pausadas quando a janela fica em segundo plano; um watchdog detecta queda (sem heartbeat) e recarrega sozinho. Uma política de FPS e áudio reduz o consumo das contas que você não está olhando.
- **Farm de pontos da Twitch e da Kick.** Até 2 canais assistidos por conta de streaming, sem abrir o player.
- **Troca automática de recompensas** por regras (canal, recompensa, saldo mínimo), com diagnóstico e modo aprender.
- **Vínculo perfil ↔ conta de streaming**, para o jogo saber de qual conta sai o saldo.
- **Extensões Chrome MV3 por perfil**, com popups e a API `window.idleHub` para as extensões avisarem o Hub.
- **Módulos nativos do PokeIdle** (auto capturar, onde caçar, Rotom Sniper, potencial, /rate, passe, voto), com liga/desliga por conta, sem instalar extensão.
- **Bandeja do sistema**, iniciar com o Windows, fechar para a bandeja.
- **Notificações** no Windows, no Discord (webhook) e no Telegram.
- **Exportar e importar** perfis e contas (sem segredos).
- **Atualização automática** pelo GitHub Releases.

## Instalação

1. Baixe `Bogo-Idle-Hub-Setup-<versão>.exe` na página de [Releases](https://github.com/joaovitorbogo/Bogo-Idle-Hub/releases).
2. Execute o instalador. Como o aplicativo ainda não é assinado, o Windows SmartScreen pode avisar: clique em **Mais informações → Executar assim mesmo**.
3. Escolha a pasta de instalação e conclua.

Os dados ficam em `%APPDATA%/Bogo-Idle-Hub/`.

## Primeiros passos

1. **Criar um perfil:** botão "Novo perfil", escolha o jogo e um apelido.
2. **Logar no jogo:** abra o perfil (modo foco) e entre normalmente na conta do jogo. A sessão fica salva naquele perfil.
3. **Conectar a Twitch pelo código:** em Contas, adicione uma conta Twitch; o Hub mostra um código e abre `twitch.tv/activate` para você autorizar.
4. **Conectar a Kick:** adicione uma conta Kick e faça login na janela que abre.
5. **Marcar o vínculo:** no perfil, escolha qual conta Twitch/Kick pertence a ele e confirme o vínculo (a troca só acontece em contas vinculadas e confirmadas).
6. **Criar uma regra de troca:** na conta de streaming, escolha o canal e a recompensa, o custo e as condições. Use o diagnóstico para testar uma troca real.

### Modo aprender

Se a troca automática falhar (o endpoint muda, ou a Twitch exige integridade), use **Ensinar a troca**: faça uma troca manual numa janela do Hub e ele grava o "molde" da requisição (no cofre) para repetir depois. Com Client-Integrity, a troca roda numa página oculta da Twitch.

## Extensões

Instale extensões MV3 por pasta (com `manifest.json`) ou `.zip` em Configurações, e ligue-as por perfil. Ligar ou desligar uma extensão reabre a view da conta.

### Compatibilidade de extensões

Conferido automaticamente (`--smoke-ext`, Electron 45 + electron-chrome-extensions 4.10.0):

- A extensão pokeidle-hub 1.0.4 instala sem modificação e carrega na sessão do perfil; o service worker sobe e o `chrome.power` existe.
- O popup abre pela ação da barra da conta, e dentro dele `chrome.runtime.sendMessage` e `chrome.tabs.query` existem.
- Content script com `world: "MAIN"` em `document_start` já vê `window.idleHub`; o isolado tem `chrome.runtime.id`; `chrome.storage.local` grava e lê no service worker; `window.idleHub.report()` vira evento no Histórico do perfil certo.
- Remover um perfil com extensão ligada fecha a view sem erro.

Só confirmável manualmente no pokeidle.io real: os content scripts da pokeidle-hub, os `web_accessible_resources`, o popup com o jogo aberto e o cockpit em janela filha.

Limitações conhecidas:

- O Electron não entrega eventos de `chrome.webRequest` a extensões numa sessão onde o app usa `webRequest` (o Hub usa o dele para o watchdog).
- Extensões só em sessões persistentes (todas as do Hub são).
- `chrome.commands`, `chrome.action.enable/disable` e parte de `chrome.tabs` não existem na biblioteca.

## Módulos do PokeIdle

Para perfis do PokeIdle, o Hub traz de forma **nativa** tudo o que a extensão pokeidle-hub faz, com **liga/desliga por conta** (Editor do perfil → "Módulos PokeIdle"), sem instalar a extensão. Se o perfil também tiver a extensão "PokeIdle Hub" ligada, os módulos nativos não são injetados (evita hooks e compras duplicados) e o editor avisa.

- **Auto capturar**, **Onde caçar? + Auto Hunt**, **Potencial da evolução final**, **/rate e /rate Mercado**, **Resgate do Passe de Batalha**, **Resgate das recompensas do PvP** (o "Resgatar tudo" da aba Quests) e **Manter ativo em segundo plano**.
- **Rotom Sniper e Cockpit:** compra automática no Mercado da Comunidade por regras, com um Cockpit (regras, radar, mercado, anúncios) numa janela por conta. Os comandos do Cockpit chegam só à conta daquele Cockpit, nunca às outras.
- **Voto automático no IdleHub:** vota no idlehub.io quando o voto fica disponível, numa janela oculta na sessão da conta (exige login no idlehub.io nessa conta). O editor mostra o último e o próximo voto/passe.
- **Passar para o jogo:** botão no Início, no topo da página do jogo e no editor da conta que grava na janela Automações do próprio jogo o que já está configurado no Hub (Repor itens, EXP Share, XP da Casa, Chocadeira, Pokebola e, se marcado, Radar do RMT), em todas as contas ligadas de uma vez. Antes de enviar, mostra o que vai mudar em cada conta; depois, desliga no Hub só o que o jogo confirmou. As automações do jogo precisam de VIP.

Alguns módulos têm chave "ao vivo" (efeito imediato); os demais controlam a injeção e recarregam a view da conta ao mudar.

## Desempenho

Medido com `node scripts/bench.mjs` (alterna painel, foco e grade, 1/3 do tempo em cada, e amostra CPU e RAM a cada 10 s).

| Contas ligadas | Modo | RAM média (MB) | RAM pico (MB) | CPU média (%) | CPU pico (%) |
|---|---|---|---|---|---|
| a medir | Painel | a medir | a medir | a medir | a medir |
| a medir | Foco | a medir | a medir | a medir | a medir |
| a medir | Grade | a medir | a medir | a medir | a medir |

Os números finais vêm do teste com as contas reais.

## Privacidade

Tudo é local. Nada é enviado a servidores do projeto (não existe servidor). Segredos (tokens, senhas, webhooks, moldes de troca) ficam só no **cofre** (`vault.bin`), cifrado pelo DPAPI do Windows (`safeStorage`) e ligado ao seu usuário do Windows. `profiles.json` e o arquivo de exportação nunca contêm segredos. As únicas conexões são as dos jogos, da Twitch, da Kick, das notificações que você configurar e da checagem de atualização no GitHub.

## Aviso de termos de uso

Automatizar pontos de canal, trocas de recompensa e ações em jogos pode **violar os termos de uso** da Twitch, da Kick e dos próprios jogos, e pode levar a suspensão de contas. Este projeto não tem vínculo com nenhuma dessas empresas. **Uso por sua conta e risco**: o autor não se responsabiliza por banimentos, perdas ou qualquer dano.

## Créditos

- [Twitch Channel Points Miner v2 (TCPMv2)](https://github.com/rdavydov/Twitch-Channel-Points-Miner-v2), GPL-3.0: base do protocolo de farm da Twitch.
- Kick Channel Points Miner: referência para o farm da Kick.
- [electron-chrome-extensions](https://github.com/samuelmaddock/electron-chrome-extensions): suporte a extensões Chrome.
- Electron, Svelte, Vite, electron-vite, electron-builder e electron-updater.

## Desenvolvimento

```
npm ci
npm run dev          # desenvolvimento
npm test             # testes (vitest)
npm run typecheck
npm run dist         # instalador em release/
npx electron . --smoke        # fumaça do app
npx electron . --smoke-ext    # fumaça das extensões
node scripts/bench.mjs 1800   # benchmark (30 min)
# contas reais: node scripts/bench.mjs 1800 --dados="%APPDATA%/Bogo-Idle-Hub" (app fechado)
# o bench-<data>.json fica na raiz do projeto
```

## Licença

GPL-3.0-or-later. Veja [LICENSE](LICENSE).
