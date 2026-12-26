/**
 * The passkey card over an agent's browser (Component Story Format 3, live
 * components): each state its relay reaches, sent as the hub sends it.
 */
import type { PasskeyStatusFrame } from "@cawco/core/browser";
import { dismissPasskeyQr } from "../stores/passkey-qr.svelte";
import { takePasskeyStatus } from "../stores/passkey-relay.svelte";
import PasskeyQr from "./PasskeyQr.svelte";
import { frame, key, stand } from "./passkey-fixture";

const told =
  (status: PasskeyStatusFrame["status"], scanningMachines?: string[]) =>
  async (): Promise<void> => {
    await stand();
    takePasskeyStatus({
      kind: "passkey_status",
      key,
      status,
      ...(scanningMachines ? { scanningMachines } : {}),
    });
  };

export default {
  title: "Browser/Passkey sign-in",
  component: PasskeyQr,
  args: {
    browserKey: key,
    frame,
    onclose: () => dismissPasskeyQr(key),
  },
};

/** The site wants a passkey, and the Mac listens for the phone. */
export const Listening = {
  beforeEach: told("scanning", ["Robin-MacBook-Pro"]),
};

/** The phone was heard, and Face ID is next. */
export const Heard = { beforeEach: told("captured") };

/** macOS keeps Bluetooth from the agent. */
export const BluetoothRefused = {
  beforeEach: told("denied", ["Robin-MacBook-Pro"]),
};

/** No machine has Bluetooth. */
export const NoBluetooth = { beforeEach: told("no_ble") };

/** You opened the browser yourself, so nobody asked. */
export const NobodyAsked = {
  args: { frame: { ...frame, asked: undefined } },
  beforeEach: told("scanning", ["Robin-MacBook-Pro"]),
};
