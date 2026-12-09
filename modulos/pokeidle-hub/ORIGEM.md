# Origem

Cópia da extensão **PokeIdle Hub v1.0.4** (Chrome MV3), do mesmo autor do Bogo-Idle-Hub.

- Origem: pasta local `../pokeidle-hub` (sem repositório git; cópia feita em 2026-12-08).
- Copiado: `auto-capture/`, `potencial/`, `rate/`, `voto/`, `icons/`, `content_script.js`, `injected.js`,
  `items_db.js`, `cockpit.html`, `cockpit.js` e `manifest.json` (este só como referência da ordem e do momento
  de injeção; o Hub não carrega a pasta como extensão).
- Fora da cópia: `loja/` (material da Chrome Web Store), `background.js`, `popup.html` e `popup.js` (viram
  código do main e a seção "Módulos PokeIdle" do editor da conta).
- `voto/idlehub.js` e `cockpit.*` ficam aqui para as Tasks 21 e 22; a Task 20 não os injeta.

A pasta `comparador/` (Comparador PvE) é do Hub, não da extensão: veja o fim de `PATCHES.md`.

As alterações feitas nos arquivos copiados estão em `PATCHES.md`. Ao trazer uma versão nova da extensão,
copie de novo os mesmos arquivos e reaplique os patches.
