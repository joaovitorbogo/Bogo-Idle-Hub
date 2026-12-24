# Bogo-Idle-Hub

Many idle-game accounts (PokeIdle, One Idle Piece, Rubinidle and more) in a single window, with Twitch and Kick channel-point farming and automatic reward redemption. Everything runs on your own PC, on Windows 10/11.

> Screenshots: `docs/prints/` (added at publication time).

[Versão em português](README.md)

## Features

- **One window, many accounts.** Each profile is an isolated game account (its own session and cookies), with three modes: panel, focus (one big account) and grid (all side by side).
- **Always running.** Accounts are not paused when the window is in the background; a watchdog detects a drop (no heartbeat) and reloads it by itself. An FPS and audio policy lowers the cost of accounts you are not looking at.
- **Twitch and Kick point farming.** Up to 2 watched channels per streaming account, without opening the player.
- **Automatic reward redemption** by rules (channel, reward, minimum balance), with diagnostics and a learn mode.
- **Profile to streaming-account link**, so the game knows which account the balance comes from.
- **Per-profile Chrome MV3 extensions**, with popups and the `window.idleHub` API so extensions can report to the Hub.
- **Native PokeIdle modules** (auto capture, where to hunt, Rotom Sniper, potential, /rate, pass, vote), toggled per account, with no extension to install.
- **System tray**, start with Windows, close to tray.
- **Notifications** on Windows, Discord (webhook) and Telegram.
- **Export and import** profiles and accounts (without secrets).
- **Automatic updates** through GitHub Releases.

## Installation

1. Download `Bogo-Idle-Hub-Setup-<version>.exe` from the [Releases](https://github.com/joaovitorbogo/Bogo-Idle-Hub/releases) page.
2. Run the installer. The app is not code-signed yet, so Windows SmartScreen may warn you: click **More info → Run anyway**.
3. Pick the install folder and finish.

Data lives in `%APPDATA%/Bogo-Idle-Hub/`.

## Getting started

1. **Create a profile:** "New profile" button, pick the game and a nickname.
2. **Log in to the game:** open the profile (focus mode) and sign in to the game account as usual. The session is saved in that profile.
3. **Connect Twitch with the code:** under Accounts, add a Twitch account; the Hub shows a code and opens `twitch.tv/activate` for you to authorize.
4. **Connect Kick:** add a Kick account and log in in the window that opens.
5. **Confirm the link:** in the profile, choose which Twitch/Kick account belongs to it and confirm the link (redemption only happens on linked, confirmed accounts).
6. **Create a redemption rule:** on the streaming account, pick the channel and reward, the cost and the conditions. Use diagnostics to test a real redemption.

### Learn mode

If automatic redemption fails (the endpoint changed, or Twitch demands integrity), use **Teach the redemption**: redeem manually in a Hub window and it stores the request "template" (in the vault) to repeat it later. With Client-Integrity, the redemption runs in a hidden Twitch page.

## Extensions

Install MV3 extensions from a folder (with `manifest.json`) or a `.zip` in Settings, and enable them per profile. Enabling or disabling an extension reopens the account view.

### Extension compatibility

Verified automatically (`--smoke-ext`, Electron 45 + electron-chrome-extensions 4.10.0):

- The pokeidle-hub 1.0.4 extension installs unmodified and loads in the profile session; its service worker starts and `chrome.power` exists.
- The popup opens from the account bar action, and inside it `chrome.runtime.sendMessage` and `chrome.tabs.query` exist.
- A `world: "MAIN"` content script at `document_start` already sees `window.idleHub`; the isolated one has `chrome.runtime.id`; `chrome.storage.local` reads and writes in the service worker; `window.idleHub.report()` becomes an event in the right profile's History.
- Removing a profile with an enabled extension closes its view without errors.

Only manually verifiable on the real pokeidle.io: pokeidle-hub's content scripts, the `web_accessible_resources`, the popup with the game open and the cockpit in a child window.

Known limitations:

- Electron does not deliver `chrome.webRequest` events to extensions in a session where the app itself uses `webRequest` (the Hub uses its own for the watchdog).
- Extensions only in persistent sessions (all Hub sessions are).
- `chrome.commands`, `chrome.action.enable/disable` and part of `chrome.tabs` are not implemented in the library.

## PokeIdle modules

For PokeIdle profiles the Hub ships **natively** everything the pokeidle-hub extension does, **toggled per account** (profile editor → "PokeIdle modules"), with no extension to install. If the profile also has the "PokeIdle Hub" extension enabled, the native modules are not injected (avoiding duplicate hooks and purchases) and the editor warns you.

- **Auto capture**, **Where to hunt? + Auto Hunt**, **Final-evolution potential**, **/rate and /rate Market**, **Battle Pass claim** and **Keep active in background**.
- **Rotom Sniper and Cockpit:** rule-based automatic buying on the Community Market, with a Cockpit (rules, radar, market, announcements) in one window per account. Cockpit commands only reach that Cockpit's own account, never the others.
- **Automatic IdleHub vote:** votes on idlehub.io when the vote becomes available, in a hidden window in the account's session (requires being logged in to idlehub.io on that account). The editor shows the last and next vote/pass.

Some modules have a "live" key (immediate effect); the others control injection and reload the account view when changed.

## Performance

Measured with `node scripts/bench.mjs` (cycles panel, focus and grid, one third of the time each, sampling CPU and RAM every 10 s).

| Accounts on | Mode | Avg RAM (MB) | Peak RAM (MB) | Avg CPU (%) | Peak CPU (%) |
|---|---|---|---|---|---|
| to be measured | Panel | to be measured | to be measured | to be measured | to be measured |
| to be measured | Focus | to be measured | to be measured | to be measured | to be measured |
| to be measured | Grid | to be measured | to be measured | to be measured | to be measured |

Final numbers come from testing with real accounts.

## Privacy

Everything is local. Nothing is sent to project servers (there is no server). Secrets (tokens, passwords, webhooks, redemption templates) live only in the **vault** (`vault.bin`), encrypted with Windows DPAPI (`safeStorage`) and tied to your Windows user. `profiles.json` and the export file never contain secrets. The only connections are to the games, Twitch, Kick, the notifications you configure and the update check on GitHub.

## Terms of use notice

Automating channel points, reward redemptions and in-game actions may **violate the terms of service** of Twitch, Kick and the games themselves, and may get accounts suspended. This project is not affiliated with any of these companies. **Use at your own risk**: the author takes no responsibility for bans, losses or any damage.

## Credits

- [Twitch Channel Points Miner v2 (TCPMv2)](https://github.com/rdavydov/Twitch-Channel-Points-Miner-v2), GPL-3.0: basis of the Twitch farming protocol.
- Kick Channel Points Miner: reference for Kick farming.
- [electron-chrome-extensions](https://github.com/samuelmaddock/electron-chrome-extensions): Chrome extension support.
- Electron, Svelte, Vite, electron-vite, electron-builder and electron-updater.

## Development

```
npm ci
npm run dev          # development
npm test             # tests (vitest)
npm run typecheck
npm run dist         # installer in release/
npx electron . --smoke        # app smoke test
npx electron . --smoke-ext    # extensions smoke test
node scripts/bench.mjs 1800   # benchmark (30 min)
# contas reais: node scripts/bench.mjs 1800 --dados="%APPDATA%/Bogo-Idle-Hub" (app fechado)
# o bench-<data>.json fica na raiz do projeto
```

## License

GPL-3.0-or-later. See [LICENSE](LICENSE).
