/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 *
 * Pre-grant browser permissions (nodriver's `grant_all_permissions`).
 *
 * Many sites gate content on a permission (geolocation is common — e.g. a
 * telecom/maps SPA), or pop a permission bubble. Under automation nobody clicks
 * it, so the page hangs. Granting these up-front means the permission-gated API
 * resolves immediately (geolocation pairs with the 0,0 override McpContext
 * already applies) and no prompt blocks the page.
 *
 * The granting CDP session is returned and must be kept attached for the grant
 * to persist — detaching it reverts the override.
 */

import type {Browser, CDPSession, Protocol} from '../third_party/index.js';

const STEALTH_PERMISSIONS: Protocol.Browser.PermissionType[] = [
  'geolocation',
  'notifications',
  'midi',
  'clipboardReadWrite',
  'clipboardSanitizedWrite',
  'idleDetection',
  'backgroundSync',
];

/**
 * Grants {@link STEALTH_PERMISSIONS} for every origin in the browser's default
 * context. Best-effort: if a permission name is unknown to the running Chrome
 * (older versions), it retries one-by-one so a single bad name can't drop the
 * rest. Returns the CDP session (keep it attached); never throws.
 */
export async function grantStealthPermissions(
  browser: Browser,
): Promise<CDPSession | undefined> {
  let session: CDPSession | undefined;
  try {
    session = await browser.target().createCDPSession();
    await session.send('Browser.grantPermissions', {
      permissions: STEALTH_PERMISSIONS,
    });
  } catch {
    // A permission name may be unsupported on this Chrome — grant individually.
    if (session) {
      for (const permission of STEALTH_PERMISSIONS) {
        await session
          .send('Browser.grantPermissions', {permissions: [permission]})
          .catch(() => {});
      }
    }
  }
  return session;
}
