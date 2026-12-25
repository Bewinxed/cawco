/**
 * The passkey card from the code coming together to the phone reading it
 * (Component Story Format 3, live components).
 */
import { frame, stand } from "./passkey-fixture";
import PasskeyQrLive from "./passkey-qr-live.svelte";

export default {
  title: "Browser/Passkey sign-in, live",
  component: PasskeyQrLive,
  args: { again: 0, frame, scanned: false },
  beforeEach: stand,
};

/** The code comes together, then pours into Caw once your phone reads it. */
export const Live = {};
