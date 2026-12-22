/**
 * The key a paired browser's page proves itself with, beside the browser's
 * cookie. A browser sends a cookie to every port of its host (RFC 6265
 * §8.5), so any other server on that name holds the cookie too; the key is
 * in the page's own storage, which a browser keeps apart by scheme, host and
 * port, so no other port reads it. The hub takes the cookie alone for a
 * reader (hub cookie-reads.ts), and both for the person: every write and
 * every socket needs the key.
 *
 * The page makes the key and never hands it to anything but its own
 * dashboard: on a request in {@link PAGE_KEY_HEADER}, on a socket, which a
 * page puts no header on, as a second subprotocol. The hub keeps its sha256,
 * from the moment the person lets the browser in.
 */

/** Where the dashboard's page keeps it, in `localStorage`. */
export const PAGE_KEY_KEPT = "cawco:page-key";

/** The page's key on a request. */
export const PAGE_KEY_HEADER = "x-cawco-page-key";

/** The subprotocol every socket of the dashboard speaks: first in its list, so it is the one the hub answers. */
const HUB_PROTOCOL = "cawco";
/** What the key's own entry in a socket's list of subprotocols starts with. */
const KEY_PROTOCOL = "cawco-key.";

/** A key: 32 random bytes, base64url. */
const PAGE_KEY = /^[A-Za-z0-9_-]{43}$/u;

/** Whether `said` is a page key's shape. */
export const isPageKey = (said: string | null | undefined): said is string =>
  !!said && PAGE_KEY.test(said);

/** A new key, from the browser's own randomness (`crypto.getRandomValues`, which plain http has too). */
export const newPageKey = (): string => {
  let binary = "";
  for (const byte of crypto.getRandomValues(new Uint8Array(32))) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
};

/** The subprotocols a page's socket names, with its `key`; none for a page that holds none. */
export const keyedProtocols = (key: string | null): string[] =>
  key ? [HUB_PROTOCOL, `${KEY_PROTOCOL}${key}`] : [];

/** The page key a request or a socket's handshake carries; undefined without one. */
export const pageKeyOf = (
  header: (name: string) => string | null | undefined
): string | undefined => {
  const said =
    header(PAGE_KEY_HEADER) ??
    header("sec-websocket-protocol")
      ?.split(",")
      .map((one) => one.trim())
      .find((one) => one.startsWith(KEY_PROTOCOL))
      ?.slice(KEY_PROTOCOL.length);
  return isPageKey(said) ? said : undefined;
};
