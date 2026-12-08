# Correções da revisão final (review-final.md)

Verificação final: `npm test` 47 arquivos / 400 testes OK; `npm run typecheck` 0 erros; `npm run build` OK;
`--smoke`, `--smoke-ext`, `--smoke-modulos`, `--smoke-cockpit` todos com "OK".

## I1 — remover conta limpa tudo (commit 265e9d5)
- Novo `src/main/limpeza-conta.ts` (`limparConta`, pura: ações injetadas). Apaga `twitch:<id>`, `kick:<id>`, `molde:<id>` do cofre;
  cancela o aprender (`ModoAprender.cancelar`), o login device-code, a janela de ativação e a página oculta; limpa
  a partition (`clearStorageData` na Twitch; Kick via `KickBridge.descartar`); esquece o estado de stream (inclui N3) e atualiza o tooltip.
- O callback do aprender só grava `molde:<id>` se a conta ainda existe.
- RED: `tests/main/limpeza-conta.test.ts` -> "Cannot find module ... limpeza-conta"; `aprender.test.ts` -> "m.cancelar is not a function".
  GREEN: 4 + 11 testes passando.

## I2 — máx. por dia (commit 54d4f94)
- Abordagem sugerida: `EventLog.trocasHoje(contaId)` (conta `troca_ok` com `regraId` do dia, em memória, que no boot vem do JSONL);
  `ContaFarm.trocasHoje {dia, porRegra}`; `Redeemer.trocasHoje = max(local, base do main)` quando o dia coincide. `diaLocal` em
  `shared/relogio.ts` (dia com o `Relogio`). O evento `troca_ok` da regra leva `regraId`; o diagnóstico não (não conta).
- Para a base não ficar velha: o main reenvia a config ao retomar (antes do `pausar false`) e ao receber `pronto` do farm
  (o host reenvia a última config, que tem a contagem de antes da queda).
- Limite: EventLog em memória guarda os últimos 5000 eventos do dia.
- RED: 4 testes falhando (regraId, retomar não zera, reiniciar com 1/2, `trocasHoje` do EventLog). GREEN: 194 testes de farm + event-log.
- Não coberto por teste automatizado: o reenvio de config no `index.ts` (fiação do Electron).

## I3 — sem bandeja, fechar sai (commit 1640c54)
- `src/main/fechar-janela.ts` (`fecharVaiParaBandeja`) usado no `close`. RED: módulo inexistente; GREEN: 3 testes.

## Minors + N1/N2 (commit dos Minors)
- `event-log.ts`: `appendFileSync` em try/catch (teste: EISDIR não lança, evento em memória e emitido).
- `twitch-account.ts`: `unauthorized` (em `errors` ou `res.error`) -> `transitorio: true`, mensagem de relogar (teste em trocadores.test.ts).
- `farm-host.ts`: `pausar` antes da config no `pronto` (teste de ordem).
- `cockpit.ts`: `will-download` uma vez por sessão (WeakSet). Sem teste (depende do Electron); coberto pelo `--smoke-cockpit`.
- N1: `--screenshot` com tratadores de exceção/rejeição e limite de 60 s.
- N2: `motivoContaParada(pausado)` no diagnóstico; a lista de recompensas pausada registra um aviso no histórico (testado `motivoContaParada`).
- N3: feito junto do I1 (`esquecerEstado`).
- RED: 3 testes (event-log, unauthorized, ordem do host) falhando antes das correções.
