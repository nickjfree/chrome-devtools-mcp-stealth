/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 *
 * Stealth verification harness.
 *
 * Connects to a running Chrome over CDP (the same way the MCP server does with
 * --browserUrl/--wsEndpoint), applies the same stealth bundle, visits the
 * well-known bot-detection pages, screenshots them, and prints the key signals.
 *
 * It exercises the patched puppeteer-core (Runtime.enable fix is on by default)
 * plus the page evasions, so a clean run here means the connect path is stealthy.
 *
 * Usage:
 *   node scripts/stealth-test.mjs --browser-url http://127.0.0.1:9222
 *   node scripts/stealth-test.mjs --ws-endpoint ws://127.0.0.1:9222/devtools/browser/<id>
 *   node scripts/stealth-test.mjs --browser-url http://127.0.0.1:9222 --no-stealth   # baseline
 *
 * Start a debuggable Chrome first, ideally with the stealth launch flags:
 *   google-chrome --remote-debugging-port=9222 \
 *     --disable-blink-features=AutomationControlled --no-first-run \
 *     --user-data-dir=/tmp/stealth-profile
 */

import {mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';

import puppeteer from 'puppeteer-core';

import {
  STEALTH_PAGE_SCRIPT,
  cleanHeadlessUserAgent,
} from '../build/src/stealth/evasions.js';

function arg(name) {
  const i = process.argv.indexOf(name);
  return i !== -1 ? (process.argv[i + 1] ?? true) : undefined;
}

const browserURL = arg('--browser-url');
const wsEndpoint = arg('--ws-endpoint');
const stealth = !process.argv.includes('--no-stealth');

if (!browserURL && !wsEndpoint) {
  console.error(
    'Provide a CDP endpoint: --browser-url http://127.0.0.1:9222  (or --ws-endpoint ws://...)',
  );
  process.exit(1);
}

const PAGES = [
  {name: 'sannysoft', url: 'https://bot.sannysoft.com/'},
  {name: 'rebrowser-bot-detector', url: 'https://bot-detector.rebrowser.net/'},
  {name: 'creepjs', url: 'https://abrahamjuliot.github.io/creepjs/'},
];

const outDir = path.resolve('stealth-shots');

async function main() {
  await mkdir(outDir, {recursive: true});
  console.error(
    `Connecting to ${browserURL ?? wsEndpoint} (stealth=${stealth}, runtimeFix=${
      process.env.REBROWSER_PATCHES_RUNTIME_FIX_MODE ?? 'addBinding(default)'
    })`,
  );
  const browser = await puppeteer.connect({
    browserURL,
    browserWSEndpoint: wsEndpoint,
    defaultViewport: null,
  });

  try {
    for (const {name, url} of PAGES) {
      const page = await browser.newPage();
      if (stealth) {
        await page.evaluateOnNewDocument(STEALTH_PAGE_SCRIPT);
        const ua = cleanHeadlessUserAgent(await browser.userAgent());
        if (ua !== (await browser.userAgent())) {
          await page.setUserAgent(ua);
        }
      }
      console.error(`\n→ ${name}: ${url}`);
      await page.goto(url, {waitUntil: 'networkidle2', timeout: 60_000}).catch(
        e => console.error(`  navigation warning: ${e.message}`),
      );
      // Give client-side detectors a moment to run.
      await new Promise(r => setTimeout(r, 4000));

      // This evaluate() round-trips through the patched puppeteer-core: if the
      // Runtime.enable fix broke evaluation, this throws.
      const signals = await page.evaluate(() => {
        const gl = (() => {
          try {
            const c = document.createElement('canvas');
            const g = c.getContext('webgl');
            const ext = g.getExtension('WEBGL_debug_renderer_info');
            return {
              vendor: g.getParameter(ext.UNMASKED_VENDOR_WEBGL),
              renderer: g.getParameter(ext.UNMASKED_RENDERER_WEBGL),
            };
          } catch {
            return {vendor: 'n/a', renderer: 'n/a'};
          }
        })();
        return {
          webdriver: navigator.webdriver,
          userAgent: navigator.userAgent,
          languages: navigator.languages,
          plugins: navigator.plugins.length,
          hasChrome: typeof window.chrome !== 'undefined',
          hasChromeRuntime: !!(window.chrome && window.chrome.runtime),
          webglVendor: gl.vendor,
          webglRenderer: gl.renderer,
        };
      });
      console.error('  signals:', JSON.stringify(signals));

      const shot = path.join(outDir, `${name}${stealth ? '' : '-baseline'}.png`);
      await page.screenshot({path: shot, fullPage: true}).catch(() => {});
      console.error(`  screenshot: ${shot}`);
      await page.close().catch(() => {});
    }
  } finally {
    await browser.disconnect();
  }
  console.error('\nDone. Review screenshots in ./stealth-shots/');
}

main().catch(err => {
  console.error('FATAL:', err);
  process.exit(1);
});
