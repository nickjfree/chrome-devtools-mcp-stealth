/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * nodriver-inspired Chrome launch hardening.
 *
 * The default flag set is adapted from ultrafunkamsterdam/nodriver
 * (`nodriver/core/config.py`), whose anti-detection strength comes mostly from
 * *not* advertising automation rather than from JS patching. We add the classic
 * `--disable-blink-features=AutomationControlled` as belt-and-suspenders.
 *
 * These only apply when chrome-devtools-mcp *launches* Chrome. When connecting
 * to an existing browser (`--browserUrl`/`--wsEndpoint`), start that Chrome with
 * the same flags yourself (see STEALTH.md).
 */
export const STEALTH_CHROME_ARGS: readonly string[] = [
  // Hides navigator.webdriver even if --enable-automation slips through.
  '--disable-blink-features=AutomationControlled',
  '--no-first-run',
  '--no-default-browser-check',
  '--no-service-autorun',
  '--no-pings',
  '--password-store=basic',
  '--homepage=about:blank',
  '--disable-infobars',
  '--disable-breakpad',
  '--disable-session-crashed-bubble',
  '--disable-search-engine-choice-screen',
];

/**
 * Puppeteer's default launch args include `--enable-automation`, which sets
 * `navigator.webdriver === true` and shows the "controlled by automated test
 * software" infobar. Removing it via `ignoreDefaultArgs` kills the webdriver
 * signal at the source — the single most reliable bot tell.
 */
export const STEALTH_IGNORE_DEFAULT_ARGS: readonly string[] = [
  '--enable-automation',
];
