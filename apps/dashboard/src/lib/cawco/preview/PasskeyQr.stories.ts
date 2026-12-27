/**
 * The passkey card over an agent's browser (Component Story Format 3, live
 * components): each state its relay reaches, sent as the hub sends it.
 */
import type { PasskeyStatusFrame } from "@cawco/core/browser";
import { passkeyHereWords } from "@cawco/core/words/browser";
import { dismissPasskeyQr } from "../stores/passkey-qr.svelte";
import { takePasskeyStatus } from "../stores/passkey-relay.svelte";
import PasskeyQr from "./PasskeyQr.svelte";
import { frame, here, key, stand } from "./passkey-fixture";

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

const listening = told("scanning", ["Robin-MacBook-Pro"]);

/** You can use a passkey on this computer instead. */
export const OnThisComputer = { args: { here }, beforeEach: listening };

/** You pressed it, and the store's page is open to add CawCo. */
export const Adding = {
  args: { here: { ...here, step: "adding" } },
  beforeEach: listening,
};

/** The sign-in window is open, maybe behind this one. */
export const Asking = {
  args: { here: { ...here, step: "asking" } },
  beforeEach: listening,
};

/** The site's page wouldn't open on this computer. */
export const CouldNotAsk = {
  args: {
    here: {
      ...here,
      failure: passkeyHereWords.failed.site("accounts.google.com"),
    },
  },
  beforeEach: listening,
};

/** You approved after the page had given up. */
export const AlreadyOver = {
  args: { here: { ...here, failure: passkeyHereWords.failed.over } },
  beforeEach: listening,
};

/** This browser answers another CawCo. */
export const AnotherCawCo = {
  args: { here: { ...here, failure: passkeyHereWords.failed.elsewhere } },
  beforeEach: listening,
};
