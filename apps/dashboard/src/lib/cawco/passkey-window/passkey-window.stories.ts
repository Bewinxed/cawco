/**
 * The CawCo extension's own windows (Component Story Format 3, live
 * components), in the order a first sign-in meets them.
 */
import PasskeyWindowLive from "./passkey-window-live.svelte";

export default {
  title: "Browser/Passkey on this computer",
  component: PasskeyWindowLive,
  args: { address: "buildpc-example1.tail0a1b2c.ts.net:3455" },
};

/** The first time, it asks whether this address is your CawCo. */
export const FirstTime = { args: { shows: "connect" } };

/** Every time after, it asks once before it signs in. */
export const EveryTime = { args: { shows: "sign-in" } };

/** Bitwarden or Touch ID is asking you. */
export const Waiting = { args: { shows: "waiting" } };

/** You pressed the extension's icon. */
export const Connected = { args: { shows: "icon" } };

/** You pressed the icon before any CawCo was connected. */
export const NotConnected = { args: { address: undefined, shows: "icon" } };
