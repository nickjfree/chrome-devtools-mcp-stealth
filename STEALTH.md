# Stealth mode (nodriver-style anti-detection)

This is a fork of [ChromeDevTools/chrome-devtools-mcp](https://github.com/ChromeDevTools/chrome-devtools-mcp)
that ports the anti-bot-detection ideas of [nodriver](https://github.com/ultrafunkamsterdam/nodriver)
onto its Puppeteer stack. Stealth is **on by default**; pass `--no-stealth` for upstream behavior.

## What it does

Four layers, in rough order of importance:

1. **Drops the automation launch flags** ([src/stealth/args.ts](src/stealth/args.ts)).
   Puppeteer launches Chrome with `--enable-automation`, which forces
   `navigator.webdriver === true` and shows the automation infobar. We remove it via
   `ignoreDefaultArgs` and add nodriver's curated flag set
   (`--disable-blink-features=AutomationControlled`, `--no-first-run`, … ). This is the
   single highest-signal fix and applies when **the server launches Chrome**.

2. **Fixes the CDP `Runtime.enable` leak** ([patches/puppeteer-core+25.1.0.patch](patches/puppeteer-core+25.1.0.patch)).
   This is the subtle one nodriver is known for. Stock Puppeteer calls `Runtime.enable`,
   which sophisticated detectors (rebrowser, Cloudflare, DataDome) probe for. The patch is a
   hand-port of [rebrowser-patches](https://github.com/rebrowser/rebrowser-patches) to
   puppeteer-core 25.1.0 (no prebuilt rebrowser build exists for that version). It acquires
   execution-context ids lazily via `Runtime.addBinding` + `Page.createIsolatedWorld` instead
   of enabling the Runtime domain globally. Applied on every install through `patch-package`
   (`postinstall`). **Works on both the launch and the connect paths.**

3. **Injects fingerprint evasions** ([src/stealth/evasions.ts](src/stealth/evasions.ts)) into
   every page via `Page.addScriptToEvaluateOnNewDocument`: `navigator.webdriver`, `window.chrome`,
   `permissions.query`, and headless-only gaps (`plugins`/`languages` filled only when empty,
   WebGL vendor/renderer rewritten only when it reports a software renderer). Consistency-preserving
   by design, so it is safe against a real browser over CDP. **Works on launch and connect.**

4. **Strips `Headless` from the user-agent** when actually running headless
   (`HeadlessChrome/x` → `Chrome/x`). A real headful browser's UA is never touched.

## Usage

Launch mode (server starts Chrome — all four layers apply):

```bash
npx chrome-devtools-mcp-stealth@latest            # stealth on
npx chrome-devtools-mcp-stealth@latest --no-stealth
```

Connect mode (`--browserUrl` / `--wsEndpoint`): layers **2–4** apply automatically. Layer 1
(launch flags) is up to you — start your Chrome with at least:

```bash
google-chrome --remote-debugging-port=9222 \
  --disable-blink-features=AutomationControlled \
  --no-first-run --no-default-browser-check \
  --user-data-dir=/path/to/profile
```

then point the server at it with `--browserUrl http://127.0.0.1:9222`.

## Environment variables (advanced)

The patched puppeteer-core honors the rebrowser env vars. Defaults (stealth on) are stealthy;
`--no-stealth` pins them to `0` before puppeteer-core loads ([src/stealth/env.ts](src/stealth/env.ts)).

| Variable | Default | Effect |
| --- | --- | --- |
| `REBROWSER_PATCHES_RUNTIME_FIX_MODE` | `addBinding` | `addBinding` \| `alwaysIsolated` \| `enableDisable` \| `0` (off) |
| `REBROWSER_PATCHES_UTILITY_WORLD_NAME` | `util` | utility world name (`0` = puppeteer default) |
| `REBROWSER_PATCHES_SOURCE_URL` | `app.js` | sourceURL used for injected scripts |
| `REBROWSER_PATCHES_DEBUG` | unset | set to `1` for verbose patch logging (to stderr) |

## Verifying

```bash
npm run build
# start a debuggable Chrome, then:
node scripts/stealth-test.mjs --browser-url http://127.0.0.1:9222
node scripts/stealth-test.mjs --browser-url http://127.0.0.1:9222 --no-stealth   # baseline
```

Check the three targets (screenshots land in `./stealth-shots/`):

- **bot.sannysoft.com** — `webdriver`, UA, plugins rows should be green.
- **bot-detector.rebrowser.net** — with the default `addBinding` mode you get
  `navigatorWebdriver` 🟢, `pwInitScripts` 🟢, `dummyFn` 🟢 (main-world objects reachable
  *without* the Runtime.enable leak), and `sourceUrlLeak` 🟢 (`puppeteer://` masked to `app.js`).
  `mainWorldExecution` turns 🔴 only if you *deliberately* run code in the main world via
  `page.evaluate()` — that is a separate axis from the Runtime.enable leak. Switch to
  `REBROWSER_PATCHES_RUNTIME_FIX_MODE=alwaysIsolated` to clear it too, at the cost of losing
  main-world object access (`dummyFn` then goes untriggered). `addBinding` is the right default
  for an automation tool that needs to read page globals.
- **creepjs** — no `HeadlessChrome`, no `webdriver`.

The script's own `page.evaluate()` round-trips through the patched puppeteer-core, so if the
Runtime fix were broken, the run would throw rather than silently mislead.

## Limitations (be honest)

- The puppeteer-core patch is **version-pinned to 25.1.0**. Bumping puppeteer means regenerating
  the patch (`npx patch-package puppeteer-core` after re-applying the changes).
- Stealth ≠ invincibility. It does not solve CAPTCHAs and does not defeat IP reputation, TLS/JA3
  fingerprinting, or behavioral analysis. For the strongest result, run **headful** (under
  `xvfb-run` on Linux) with a real, warmed-up profile and a residential proxy.
- This is a security/automation tool. Use it only where you are authorized to.

## Keeping in sync with upstream

The original project is the `upstream` git remote:

```bash
git fetch upstream && git merge upstream/main
```

Reference clones of both projects live under `_research/` (gitignored).
