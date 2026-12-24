/**
 * The passkey card over an agent's browser (Component Story Format 3, live
 * components): each state its relay reaches, sent as the hub sends it.
 */
import type { PasskeyStatusFrame } from "@cawco/core/browser";
import { takePasskeyStatus } from "../stores/passkey-relay.svelte";
import PasskeyQr from "./PasskeyQr.svelte";

const key = "project:passkey-story" as const;

const told =
  (status: PasskeyStatusFrame["status"], scanningMachines?: string[]) =>
  (): void =>
    takePasskeyStatus({
      kind: "passkey_status",
      key,
      status,
      ...(scanningMachines ? { scanningMachines } : {}),
    });

export default {
  title: "Browser/Passkey sign-in",
  component: PasskeyQr,
  args: {
    browserKey: key,
    frame: {
      kind: "passkey_qr",
      key,
      machineId: "nixbox",
      raisedAt: Date.now(),
      rpOrigin: "https://accounts.google.com",
      fidoUri:
        "FIDO:/0987654321098765432109876543210987654321098765432109876543210987654321098765432109876543210987654321098765432109876543210987654321098765432109876543210987654321098765",
    },
  },
};

/** The site wants a passkey, and the Mac listens for the phone. */
export const Listening = {
  beforeEach: told("scanning", ["Omars-MacBook-Pro"]),
};

/** The phone was heard, and Face ID is next. */
export const Heard = { beforeEach: told("captured") };

/** macOS keeps Bluetooth from the agent. */
export const BluetoothRefused = {
  beforeEach: told("denied", ["Omars-MacBook-Pro"]),
};

/** No machine has Bluetooth. */
export const NoBluetooth = { beforeEach: told("no_ble") };
