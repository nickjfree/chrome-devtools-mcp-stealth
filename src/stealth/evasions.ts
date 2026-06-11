/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 *
 * Page-side fingerprint evasions. Curated from concepts in
 * puppeteer-extra-plugin-stealth (MIT, berstend et al.).
 *
 * Philosophy (per nodriver): the primary defense is architectural — dropping
 * the automation flags, the puppeteer-core Runtime.enable patch, and running a
 * real (ideally headful) Chrome with a normal profile. These JS patches only
 * close the residual gaps and are written to *preserve consistency* rather than
 * blindly overwrite real values (e.g. plugins/languages are only filled when
 * empty, WebGL is only rewritten when it reports a headless software renderer),
 * so they are safe to run against a real browser over a CDP connection.
 */

import type {Page} from '../third_party/index.js';

/**
 * Injected into every new document via `Page.addScriptToEvaluateOnNewDocument`.
 * Self-contained, defensive (each patch is isolated in try/catch), and idempotent.
 */
export const STEALTH_PAGE_SCRIPT = String.raw`
(() => {
  'use strict';
  const patch = (fn) => { try { fn(); } catch (e) {} };

  // Make replaced builtins read as native to Function.prototype.toString.
  const nativeStrings = new WeakMap();
  const toStringProxy = (() => {
    const orig = Function.prototype.toString;
    const proxy = function () {
      if (nativeStrings.has(this)) return nativeStrings.get(this);
      return orig.call(this);
    };
    nativeStrings.set(proxy, orig.call(orig));
    return proxy;
  })();
  patch(() => { Function.prototype.toString = toStringProxy; });
  const masquerade = (fn, name) => {
    nativeStrings.set(fn, 'function ' + name + '() { [native code] }');
    return fn;
  };

  // 1) navigator.webdriver -> false (matches a non-automated Chrome).
  patch(() => {
    Object.defineProperty(Object.getPrototypeOf(navigator), 'webdriver', {
      get: () => false,
      configurable: true,
      enumerable: false,
    });
  });

  // 2) window.chrome.runtime stub (present in real Chrome, missing under automation/headless).
  patch(() => {
    if (!window.chrome) {
      Object.defineProperty(window, 'chrome', {
        value: {}, writable: true, enumerable: true, configurable: true,
      });
    }
    if (window.chrome && !window.chrome.runtime) {
      window.chrome.runtime = {};
    }
  });

  // 3) permissions.query for "notifications" must agree with Notification.permission.
  patch(() => {
    const orig = window.navigator.permissions.query;
    const patched = function query(parameters) {
      if (parameters && parameters.name === 'notifications') {
        return Promise.resolve({
          state: Notification.permission,
          onchange: null,
          name: 'notifications',
        });
      }
      return orig.apply(this, arguments);
    };
    window.navigator.permissions.query = masquerade(patched, 'query');
  });

  // 4) navigator.languages -> fill only if empty (headless sometimes reports []).
  patch(() => {
    if (!navigator.languages || navigator.languages.length === 0) {
      Object.defineProperty(Object.getPrototypeOf(navigator), 'languages', {
        get: () => ['en-US', 'en'],
        configurable: true,
      });
    }
  });

  // 5) navigator.plugins -> fill a plausible set only if empty (headless gap).
  patch(() => {
    if (navigator.plugins && navigator.plugins.length > 0) return;
    const fake = [
      {name: 'PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format'},
      {name: 'Chrome PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format'},
      {name: 'Chromium PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format'},
      {name: 'Microsoft Edge PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format'},
      {name: 'WebKit built-in PDF', filename: 'internal-pdf-viewer', description: 'Portable Document Format'},
    ];
    const arr = Object.create(PluginArray.prototype);
    fake.forEach((p, i) => {
      const plugin = Object.create(Plugin.prototype);
      Object.defineProperties(plugin, {
        name: {value: p.name, enumerable: true},
        filename: {value: p.filename, enumerable: true},
        description: {value: p.description, enumerable: true},
        length: {value: 1, enumerable: true},
      });
      Object.defineProperty(arr, i, {value: plugin, enumerable: true});
      Object.defineProperty(arr, p.name, {value: plugin});
    });
    Object.defineProperty(arr, 'length', {value: fake.length});
    Object.defineProperty(Object.getPrototypeOf(navigator), 'plugins', {
      get: () => arr,
      configurable: true,
    });
  });

  // 6) WebGL -> only rewrite the headless software-renderer tell (SwiftShader),
  //    keyed off the RENDERER string, and then rewrite vendor+renderer together
  //    so they stay consistent. Real-GPU values (incl. the normal Windows ANGLE
  //    "Google Inc." vendor) are left untouched.
  patch(() => {
    const spoof = (proto) => {
      if (!proto) return;
      const getParameter = proto.getParameter;
      const patched = function (parameter) {
        // 37445 = UNMASKED_VENDOR_WEBGL, 37446 = UNMASKED_RENDERER_WEBGL
        if (parameter === 37445 || parameter === 37446) {
          let renderer = '';
          try {
            renderer = String(getParameter.call(this, 37446));
          } catch (e) {}
          if (/SwiftShader/i.test(renderer)) {
            return parameter === 37445
              ? 'Intel Inc.'
              : 'Intel(R) UHD Graphics 630';
          }
        }
        return getParameter.apply(this, arguments);
      };
      proto.getParameter = masquerade(patched, 'getParameter');
    };
    if (typeof WebGLRenderingContext !== 'undefined') spoof(WebGLRenderingContext.prototype);
    if (typeof WebGL2RenderingContext !== 'undefined') spoof(WebGL2RenderingContext.prototype);
  });
})();
`;

const stealthApplied = new WeakSet<Page>();

/**
 * Registers the evasion bundle on a page so it runs in every new document.
 * Idempotent per Page (guarded by a WeakSet). Safe to call from the page
 * creation chokepoint for both launched and connected browsers.
 */
export async function applyStealthToPage(page: Page): Promise<void> {
  if (stealthApplied.has(page)) {
    return;
  }
  stealthApplied.add(page);
  try {
    await page.evaluateOnNewDocument(STEALTH_PAGE_SCRIPT);
  } catch (error) {
    stealthApplied.delete(page);
    throw error;
  }
}

/**
 * Removes the "Headless" marker from a Chrome user-agent string
 * (e.g. `HeadlessChrome/120` -> `Chrome/120`). Returns the input unchanged when
 * there is nothing to strip. Application is left to the caller so it can use the
 * project's existing user-agent plumbing.
 */
export function cleanHeadlessUserAgent(userAgent: string): string {
  return userAgent.replace(/HeadlessChrome/g, 'Chrome').replace(/Headless/g, '');
}
