# Kick sem Google, Relatório por hora e layout novo — desenho

Data: 2026-12-08. Aprovado pelo João no chat (respostas: guia + token; média + ritmo recente; navegação, Início,
Colunas + Objetivos e Extensões por conta; paleta nova).

Referência de layout: o app Hubzy (hubzy.io). Copiamos **organização e funções**, nunca imagens, marca ou código
(o repositório é público, GPL-3.0, e o Hubzy é de uma empresa).

## A. Kick sem Google

O Google recusa login em navegador embutido de propósito; a regra do projeto é não burlar. Então:

1. **Página-guia.** Na janela de login da Kick (`KickBridge.abrirLogin`), toda navegação ou popup para um host de
   login do Google (`accounts.google.com`, `accounts.youtube.com`) é cancelada e a janela carrega uma página local
   (HTML em `data:` gerado por função pura) que explica: o Google bloqueia; se a conta da Kick foi criada pelo Google,
   clique em "Forgot password?" na Kick, receba o e-mail, crie uma senha e entre com e-mail e senha; ou use o token.
   Botão "Voltar ao login da Kick" (link para `https://kick.com/login`).
   - Função pura `ehLoginGoogle(url): boolean` (`src/main/kick/sem-google.ts`), com teste.
2. **Entrar com token do navegador.** No editor da conta Kick: campo (tipo senha) "session_token" + botão "Entrar".
   IPC novo `hub:kickToken {contaId, token}`: o main valida (string 20–2000 caracteres, sem espaço/;), grava o cookie
   `session_token` (encodeURIComponent) em `https://kick.com` na partition da conta, chama `lerUsuario`; se não
   achar usuário, apaga o cookie e devolve erro. O token fica só no cookie da partition (igual ao login normal);
   nunca em `profiles.json`, logs ou export. Instruções em i18n (F12 → Application → Cookies → kick.com →
   session_token).

## B. Estatísticas do jogo e Relatório por hora

**Fonte:** o PokeIdle grava `localStorage['sessao-hunt:<nick minúsculo>']` a cada 2 s com
`{ xpTreinador, xpPokemon, gold, abates, capturas, shiniesVistos, shinies, <12 drops>, bolas, pocoes, revives,
tokens, ms }`. O jogo declara isso no catálogo: `games/pokeidle.json` ganha `"sessao": { "prefixo": "sessao-hunt:" }`
(campo opcional `sessao?: { prefixo: string }` em `Game`).

- **Preload (`game.ts`):** se o main informar o prefixo (via resposta síncrona já existente ou canal novo), a cada
  20 s (`setTimeout`, roda com a conta oculta) lê as chaves com o prefixo, escolhe a sessão e manda
  `hub:sessaoJogo` com `{ nick, dados }`. Sem `localStorage` (página `data:`), não faz nada (try/catch).
- **Puro (`src/shared/sessao-jogo.ts`):**
  - `METRICAS_SESSAO`: lista ordenada `{ chave, grupo: 'principal'|'shiny'|'drop' }` (xpTreinador, xpPokemon,
    gold, abates, capturas, shiniesVistos, shinies, bossTokens, fragChave, fragShiny, fragBicicleta,
    ossoSacrificio, fragMega, fragMegaShiny, tmPeca, tmPecaAoe, ticketMistico, ticketSafari, fragOvoShiny).
  - `sanearSessao(bruto)`: só números finitos ≥ 0 das métricas + `ms`; null se inválido.
  - `escolherSessao(entradas: {chave, valor}[], nick?)`: a do nick (quando o `#tr-nick` existe), senão a de maior `ms`.
  - `ritmos(amostras: {ts, s}[], agora)`: por métrica `{ total, mediaH, recenteH? }`. `mediaH = total / ms × 3,6e6`
    (null com ms < 60 s). `recenteH` = delta entre a amostra mais antiga dentro de 60 min (após o último reset,
    detectado quando algum contador ou `ms` diminui) e a atual, normalizado por hora; null com menos de 5 min.
- **Main (`src/main/estatisticas.ts`):** `EstatisticasJogo` guarda por perfil as amostras (no máximo 1/min, 70 min)
  e a última; emite para o painel e o relatório `hub:estatisticas` (`Record<perfilId, ResumoSessao>`), com no
  máximo 1 envio a cada 5 s. Perfil removido/desligado: some.
- **Config:** `Configuracoes.relatorio = { metricas: string[]; ritmo: 'media'|'recente'|'ambos' }`, padrão
  `{ metricas: ['xpTreinador','gold','abates','shiniesVistos','shinies','drops'], ritmo: 'ambos' }`
  (`'drops'` = todos os drops com valor > 0). Editável na ⚙ do relatório e nas Configurações.
- **Relatório:** janela maior (700×540, mín. 300). Topo "Relatório · N de M online"; bloco resumo (contas abertas ·
  RAM; Twitch · lives · pontos hoje; Kick idem; total /h de XP e ouro somando as contas). Grupo por jogo, cartões em
  grade responsiva: estado, apelido, "sessão de 3 h 12 min"; chips de shiny e drops; linhas das métricas "total
  (+X/h · última h Y/h)". Mini continua sendo a faixa dos totais. Sem dados da sessão: "Sem dados de hunt ainda".
- Fora de escopo: a Mochila (o preload não vê o inventário).

## C. Paleta

`:root` em `App.svelte`: `--fundo #0e0e10`, `--painel #141416`, `--cartao #1b1b1e`, `--campo #232327`,
`--hover #26262a`, `--selecao #2c2c32`, `--borda #2a2a2f`, `--borda2 #3a3a40`, `--texto #ededf0`,
`--texto2 #8e8e96`, `--acento #8b5cf6`, `--raio 10px`. Botões/inputs com raio 8 px; cartões 12 px.

## D. Navegação

- **Páginas** (`pagina` store): `inicio` | `jogo` | `atividade` | `extensoes` | `configuracoes`. Só em `jogo` as
  views dos jogos aparecem; nas outras o main recebe o retângulo zero. Editor de conta continua modal.
- **Barra lateral** (256 px, recolhível para 64 px, lembrada no localStorage): marca "Bogo Idle Hub"; Início;
  Atividade (badge = eventos de aviso/erro desde a última visita); "Meus jogos" (+ adiciona conta): cada jogo
  expansível com "contas ligadas/total" e as contas (avatar com iniciais na cor, apelido, "Estado · 306 MB",
  clique = página do jogo focada nela; ✎ editar), "+ Nova conta"; Farming: Twitch e Kick com nº de lives
  assistidas (clique = Início); Extensões; Configurações.
- **Topo do jogo:** ícone + nome, segmentado Grade | Colunas | Foco | Resumo, Relatório, Objetivos, "N de M contas",
  ⬆ Atualizar quando houver.
- **Cabeçalho por conta** na Grade e Colunas (28 px): bolinha de estado, apelido, "estado · MB", ⋮ (editar,
  recarregar). O main reserva a faixa: `layoutGrade/layoutColunas` vão para `src/shared/layout.ts` com parâmetro
  `topo` (altura do cabeçalho); o painel usa a mesma função para desenhar os cabeçalhos.
- **Rodapé** (26 px): CPU · RAM · esta conta · Twitch · Kick · N contas abertas … Relatório flutuante · versão.

## E. Início

- Faixa "Tudo rodando" / "N contas precisam de atenção" + "N contas abertas · N lives tocando"; cartões Contas,
  Twitch (+pts hoje), Kick, Extensões (ligadas), Atividade (novidades). Fundo em degradê, sem ilustração.
- Resumo das contas (cartões com chips e /h da parte B) + botão Relatório flutuante.
- Monitor: anéis de CPU e RAM (SVG), sparkline das últimas 60 amostras, "Para onde vai a memória" (barra empilhada
  de `partes`).
- Farming: hoje Twitch/Kick (+pontos, trocas); "Lives agora" (canal, plataforma, conta, saldo).

## F. Colunas e Objetivos

- `ModoVisual` ganha `'colunas'`. `layoutColunas(area, n, gap, topo)`: uma linha, colunas iguais.
- **Objetivos** (painel à direita, 300 px, liga no topo do jogo; reduz a área das views):
  `Configuracoes.objetivos: Record<gameId, { diarias: Tarefa[]; semanais: Tarefa[]; resetHora: number;
  resetDia: number }>` com `Tarefa = { id, texto, feitoEm?: number, auto?: 'voto' }`. Puro
  (`src/shared/objetivos.ts`): `ultimoReset(agora, 'dia'|'semana', hora, dia)`, `proximoReset`, `feita(t, ...)`.
  Abas Diárias n/m e Semanais n/m, adicionar/remover/marcar, "Próximos resets" com contagem.
  PokeIdle começa com a tarefa automática "Votar no idlehub.io" (marcada quando o voto do Hub registra sucesso).

## G. Extensões por conta

Página Extensões: topo "N instaladas · em uso em X contas" + instalar (pasta/.zip). Lista: nome, versão, pasta;
interruptor "Todas" (liga/desliga em todas as contas) e pílula por conta (alterna `perfil.extensoes`), Remover.
Seção "Módulos do PokeIdle" com as mesmas pílulas sobre `perfil.modulos`. Gravação sobre `get(dados)`.

## Testes

Vitest antes da implementação para: `ehLoginGoogle`, página-guia, `sanearSessao`, `escolherSessao`, `ritmos`,
`layoutColunas`/topo, `ultimoReset`/`proximoReset`/`feita`, alternar extensão/módulo por conta, contador de
atividade. Verificação final: `npm test`, `npm run typecheck`, `npm run build`, `--smoke`, `--smoke-modulos`,
`--smoke-ext`, captura `--screenshot` das telas.
