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
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAyIflVqGmoUxaqghJXiznRZsW6StsfcTOpmtOBugwsRGKaIuDsody+9W8wfRcKovO9XBOgopn4xaoWS4HMj2FVI3gaqVWP7ek1QkMvrPjJYNNq8S+aieUrBcaZJGLR+J0zHGc0OKs6D8GRX474ilESWjNwK8WAtLQPqnolFd+60FWX/lgALQDe5J/LsZXS9+xTvi80oKKvhN05RK9SFBNC3oHncUeYTNHgyfgyDqLt4MrrzU0y1/x65lU+cT74HopRV+HYOzpDsjLiSnMFBR0eCnMOAfdlBKhklNfuD8M7pVagwYGYv0gzGfhwO5WIUPUt9Ey3hLN4+txy6eushluCQIDAQAB";
export const PASSKEY_EXTENSION_ID = "gbkellachbkjkblegcekomlkfhoggamg";

/** The extension's origin, which its frame's messages come from. */
export const PASSKEY_EXTENSION_ORIGIN = `chrome-extension://${PASSKEY_EXTENSION_ID}`;

/** The page the dashboard frames. It answers a fetch only where the extension is installed. */
export const PASSKEY_LINK_PAGE = `${PASSKEY_EXTENSION_ORIGIN}/link.html`;

/** Its page in the Chrome Web Store, which every Chromium browser installs from. */
export const PASSKEY_EXTENSION_STORE = `https://chromewebstore.google.com/detail/${PASSKEY_EXTENSION_ID}`;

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
   * No answer: the person said no, closed a window or has no passkey for the
   * site (`declined`), or the site could not be asked on (`site`).
   */
  | {
      type: "cawco:passkey_answer";
      ceremony: string;
      failed: "declined" | "site";
    };
