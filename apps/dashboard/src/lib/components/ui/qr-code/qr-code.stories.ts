/**
 * The kit's QrCode (Component Story Format 3, live components), mounted as
 * itself: the light quiet zone and dark modules hold in either scheme, so a
 * camera reads it by night as by day.
 */
import QrCode from "./qr-code.svelte";

export default {
  title: "Kit/QR code",
  component: QrCode,
  args: {
    value: "https://studio-mac.tailnet.ts.net:3455/pair/7f3k-q9xd",
    label: "QR code for studio-mac.tailnet.ts.net",
  },
};

/** Beside the steps that go with it, the address tray's size. */
export const Beside = {};

/** Alone in a card, the passkey's size. */
export const Alone = { args: { size: "lg" } };

/** A phone read it: the dots have gone into Caw's head. */
export const Taken = { args: { size: "lg", taken: true } };
