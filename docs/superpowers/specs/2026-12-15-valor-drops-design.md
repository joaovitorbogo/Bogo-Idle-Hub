# Valor dos drops da sessão (gemas/h e US$/h)

## Pedido

Enquanto caça, ver quanto os drops da sessão (Boss Token, Key Fragment, Sacrifice Bone, fragmentos, peças de TM…)
valem: pelo **menor preço em gemas** do Mercado, a média de **gemas por hora** na sessão inteira e quanto isso dá
em **dólar** pela cotação de saque de gemas do próprio jogo. Mostrar no cartão da conta do Hub (Início e Relatório).

## De onde vem cada coisa

- **Contagem:** o jogo já guarda a sessão em `localStorage['sessao-hunt:<nick>']` (`sessao-hunt.mjs`:
  `DROPS_SESSAO` com campo/id/nome de cada drop + `ms`). O Hub já lê e calcula total e média/h
  (`src/shared/sessao-jogo.ts`, `src/main/estatisticas.ts`).
- **Preço em gemas:** `{t:'market.itens'}` → resposta `{t:'market', aba:'itens', resumo:{<itemId>:{minGold,minOrb}}}`
  (o mesmo pedido do Rotom Sniper). `minOrb` = menor anúncio em gemas.
- **Cotação:** `{t:'orbs.painel'}` → `{t:'orbs', precos:{saque, compra, minimo}}`; `saque` = US$ por gema (o jogo
  mostra `≈ $` do saldo com ele). A resposta não tem efeito colateral no cliente.

## Peças

1. `modulos/pokeidle-hub/precos-drops/precos-drops.js` (código do Hub, mundo da página, carregado com o
   "Onde caçar? + Auto Hunt", depois do `hook.js`): importa `DROPS_SESSAO` de `/sessao-hunt.mjs`, ouve o socket do
   jogo (`PIH.socket`, reanexa após reconexão), pede `market.itens` e `orbs.painel` 30 s após abrir e depois a cada
   10 min, e grava `localStorage['hub-precos-drops'] = {ts, usdPorGema, gemas:{<campo>: minOrb}}`. Item sem anúncio
   em gemas mantém o último preço conhecido.
2. `src/shared/valor-drops.ts` (puro, testado): `sanearPrecos(texto)` e
   `valorDosDrops(ritmos, precos)` → `{gemasH, gemasTotal, usdH, usdTotal, porItem, semPreco, precosEm}`;
   gemas/h = Σ média/h × preço; US$ = gemas × cotação (null sem cotação). Item que caiu e não tem preço vai para
   `semPreco`.
3. Preload do jogo: inclui a chave `hub-precos-drops` nas entradas que já manda; o main (`EstatisticasJogo`) guarda os
   preços por conta e põe `valor` no `ResumoSessao` (só PokeIdle).
4. `CartaoSessao.svelte`: linha "💎 Drops ≈ X gemas/h · ≈ US$ Y/h", dica com total da sessão, preço de cada item e
   hora da consulta. Relatório: o total soma as contas. Textos pt/en.

## Fora do escopo

Preço em ouro, conversão para R$, preço de pokémon capturado.
