/**
 * CawCo's browser extension (apps/chrome-extension), as the dashboard finds
 * it and speaks to it. A page can use a passkey only on the passkey's own
 * site, so the extension makes an agent's request again there, in a window
 * the person opened, and hands the dashboard the answer.
 *
 * The dashboard adds {@link PASSKEY_LINK_PAGE}, a page of the extension's, to
 * itself as a hidden frame, and the two speak by `postMessage`. The browser
 * vouches for who the frame stands in, so a page can't say it is a CawCo it
 * isn't.
 */
import type { PasskeyAnswer, PasskeyRequest } from "./browser";

/**
 * The extension's public key, which its manifest carries (wxt.config.ts), and
 * the id a browser makes of it (the first half of the key's SHA-256, a letter
 * a to p for each hex digit): the same wherever it is installed from.
 */
export const PASSKEY_EXTENSION_KEY =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAniE0g1sw2DBD8umhR/4kWmX1+iCwy+eLDXxn6Pglz3lZOrpfsYySPx69aJ0OIvKCFxh/r2BZaZGkASh/PjXst49otcD5fymuBT0t6JWGN0lXq+QFMZb9qQ1PchxfSimA14rC9ibqlyDgohNE11PUz5AW6ob4tJyIR2o26Vg3lAfu3Bh+B4U6StjXWXt2YBE1jt7otH3QGBZtsfS7bSWpkqr+38aqzd1Sv7kMBIgSftSP/oIl4UlUz07p8No3HrOzRPPUcacwmBuo1E2tjTsuHoK0RTmDWu5RvHTU/pTSagzB3hvWkBRql+sxxU++VtFjj7hOZAzEMPBWAZy4DYs/awIDAQAB";
export const PASSKEY_EXTENSION_ID = "hfgbmeojgmcmbdpffkmojiclncfpgeil";

/** The extension's origin, which its frame's messages come from. */
export const PASSKEY_EXTENSION_ORIGIN = `chrome-extension://${PASSKEY_EXTENSION_ID}`;

/** The page the dashboard frames. It answers a fetch only where the extension is installed. */
export const PASSKEY_LINK_PAGE = `${PASSKEY_EXTENSION_ORIGIN}/link.html`;

/**
 * Its page in the Chrome Web Store, which every Chromium browser installs
 * from: `https://chromewebstore.google.com/detail/${PASSKEY_EXTENSION_ID}`
 * once Google has published it. Null until then, and nothing offers to add
 * it; a browser that has it already is offered it all the same.
 */
export const PASSKEY_EXTENSION_STORE: string | null = null;

/** Which CawCo the browser is connected to, seen from the page that asks. */
export type PasskeyConnected = "here" | "elsewhere" | "nowhere";

/** What the dashboard says to the extension's frame. */
export type PasskeyAsk =
  /** Asks for a passkey on `origin`; asked again, brings its window forward. */
  | {
      type: "cawco:passkey_request";
      /** Where else this CawCo's dashboard is reached. */
      addresses: string[];
      /** The session that asks, by its title. */
      asker?: string | undefined;
      /** The site's origin. */
      origin: string;
      request: PasskeyRequest;
    }
  /** The request ended elsewhere: its window goes. */
  | { type: "cawco:passkey_over"; ceremony: string };

/** What the extension's frame says to the dashboard. */
export type PasskeyTold =
  | { type: "cawco:passkey_ready"; connected: PasskeyConnected }
  | {
      type: "cawco:passkey_answer";
      ceremony: string;
      answer: PasskeyAnswer;
    }
  /**
   * No answer: the person said no, closed a window or has no passkey for a
   * sign-in (`declined`), or the site could not be asked on (`site`).
   */
  | {
      type: "cawco:passkey_answer";
      ceremony: string;
      failed: "declined" | "site";
    };
