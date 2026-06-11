/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Configures the patched puppeteer-core (see patches/puppeteer-core+25.1.0.patch)
 * through its `REBROWSER_PATCHES_*` environment variables.
 *
 * MUST run before puppeteer-core is first imported: `UTILITY_WORLD_NAME` is
 * evaluated at module-load time, so it cannot be changed afterwards. The bin
 * entrypoint calls this before the dynamic import of the server.
 *
 * - Stealth on (default): leave the vars unset so the patch uses its stealthy
 *   defaults (Runtime.enable fix = `addBinding`, utility world = `util`,
 *   sourceURL = `app.js`).
 * - Stealth off (`--no-stealth`): pin them to `0` to restore vanilla puppeteer.
 *
 * Any value the user already set in the environment is respected.
 */
export function applyStealthEnv(argv: readonly string[] = process.argv): void {
  const stealthDisabled =
    argv.includes('--no-stealth') || argv.includes('--stealth=false');

  const setDefault = (key: string, value: string): void => {
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  };

  if (stealthDisabled) {
    setDefault('REBROWSER_PATCHES_RUNTIME_FIX_MODE', '0');
    setDefault('REBROWSER_PATCHES_UTILITY_WORLD_NAME', '0');
    setDefault('REBROWSER_PATCHES_SOURCE_URL', '0');
  }
}
