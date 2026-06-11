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
    return;
  }

  // Optional runtime-fix mode override. `alwaysIsolated` is more robust on
  // redirecting SPAs / hard sensor WAFs (it acquires the context via
  // Page.createIsolatedWorld instead of the addBinding CustomEvent handshake,
  // which can race a redirect) at the cost of main-world `window.*` access.
  const mode = argValue(argv, '--stealth-runtime-mode');
  if (mode) {
    setDefault(
      'REBROWSER_PATCHES_RUNTIME_FIX_MODE',
      mode === 'off' ? '0' : mode,
    );
  }
}

/** Reads `--flag value` or `--flag=value` from raw argv (runs before yargs). */
function argValue(
  argv: readonly string[],
  name: string,
): string | undefined {
  const eq = argv.find(a => a.startsWith(`${name}=`));
  if (eq) {
    return eq.slice(name.length + 1);
  }
  const i = argv.indexOf(name);
  if (i !== -1 && argv[i + 1] && !argv[i + 1]!.startsWith('-')) {
    return argv[i + 1];
  }
  return undefined;
}
