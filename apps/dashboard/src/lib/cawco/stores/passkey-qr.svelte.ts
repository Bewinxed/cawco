/**
 * A passkey QR from a browser's page during a take-over: the hub broadcasts
 * it, the dashboard renders a QR in the take-over view for the person to
 * scan with their phone. The QR expires after {@link PASSKEY_QR_TTL_MS}.
 */

import type { BrowserKey, PasskeyQrFrame } from "@cawco/core/browser";
import { PASSKEY_QR_TTL_MS } from "@cawco/core/browser";
import { SvelteMap } from "svelte/reactivity";
import type { FrameOf } from "../hub/frames";

/** The active passkey QR for each browser, by key; gone once expired or dismissed. */
const active = new SvelteMap<BrowserKey, PasskeyQrFrame>();

/** A passkey QR frame arrived from the hub: keep it, expiring the old one for that browser. */
export function takePasskeyQr(frame: FrameOf<"passkey_qr">): void {
  const { key, raisedAt } = frame;
  active.set(key, frame);
  // Auto-expire it.
  const left = raisedAt + PASSKEY_QR_TTL_MS - Date.now();
  if (left <= 0) {
    active.delete(key);
    return;
  }
  setTimeout(() => {
    const held = active.get(key);
    if (held?.raisedAt === raisedAt) {
      active.delete(key);
    }
  }, left);
}

/** Dismiss the passkey QR for a browser (the person scanned it, or handed back). */
export function dismissPasskeyQr(key: BrowserKey): void {
  active.delete(key);
}

/** Every passkey QR let go as the hub is reached again: it sends each one that still stands, and an end told while the line was down was not heard. */
export function forgetPasskeyQrs(): void {
  active.clear();
}

/** The active passkey QR for a browser, if any and not expired. */
export function activePasskeyQr(
  key: BrowserKey | undefined
): PasskeyQrFrame | null {
  if (!key) {
    return null;
  }
  return active.get(key) ?? null;
}
