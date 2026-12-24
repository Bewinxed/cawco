/**
 * Passkey relay status as the hub broadcasts it: each browser that needs
 * a passkey has a {@link PasskeyStatusFrame} while the relay is in flight.
 */
import type { BrowserKey, PasskeyStatusFrame } from "@cawco/core/browser";
import { SvelteMap } from "svelte/reactivity";
import type { FrameOf } from "../hub/frames";
import { dismissPasskeyQr } from "./passkey-qr.svelte";

const statusByKey = new SvelteMap<BrowserKey, PasskeyStatusFrame>();

/** Take a `passkey_status` frame from the hub's socket: a ceremony that ended takes its QR with it. */
export function takePasskeyStatus(frame: FrameOf<"passkey_status">): void {
  if (frame.status === "ended") {
    statusByKey.delete(frame.key);
    dismissPasskeyQr(frame.key);
    return;
  }
  statusByKey.set(frame.key, frame);
}

/** The passkey relay status for `key`, or undefined while none is in flight. */
export function passkeyStatus(key: BrowserKey): PasskeyStatusFrame | undefined {
  return statusByKey.get(key);
}
