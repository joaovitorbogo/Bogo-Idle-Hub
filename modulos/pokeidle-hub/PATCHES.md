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
