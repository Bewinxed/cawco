/**
 * What address a browser an agent uses may be sent to, by its agent (agent
 * browser/gate.ts) or by the person who holds it (`TakeoverInput` `go`): a
 * web page, and never one of the machine's own loopback addresses. The
 * person's follows the agent's rule, since the page they leave there is the
 * agent's again at the hand-back.
 */

/** IPv4 loopback (127.0.0.0/8) as the URL parser writes it, and its IPv6-mapped form (`::ffff:7f00:0/104`). */
const LOOPBACK_V4 = /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/u;
const LOOPBACK_MAPPED = /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/u;
/** A fully qualified name's root dot (`localhost.`). */
const TRAILING_DOT = /\.$/u;

/**
 * The origin of `url` when its host is the machine's own loopback
 * (`localhost` and the names under it, 127.0.0.0/8, `::1`, `0.0.0.0`), as
 * the URL parser writes it, so `127.1` and `[0:0::1]` are read as such;
 * undefined for any other address.
 */
export const loopbackOrigin = (url: unknown): string | undefined => {
  if (typeof url !== "string" || !URL.canParse(url)) {
    return;
  }
  const parsed = new URL(url);
  const host = parsed.hostname.toLowerCase().replace(TRAILING_DOT, "");
  const loopback =
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "[::1]" ||
    host === "0.0.0.0" ||
    LOOPBACK_V4.test(host) ||
    LOOPBACK_MAPPED.test(host);
  return loopback ? parsed.origin : undefined;
};

const WEB = /^https?:$/u;
const NAMED_SCHEME = /^[a-z][a-z\d+.-]*:\/\//iu;
/** A word alone, no dot, port or path: a search, not an address. */
const ONE_WORD = /^[^.:/[\]]+$/u;
/** An IP address, or a name with no dot, as the URL parser writes a host. */
const NO_TLS_HOST = /^(?:[\d.]+|\[.*\]|[^.]+)$/u;

/** Whether `url` is a web page's. */
export const isWebPage = (url: string): boolean =>
  URL.canParse(url) && WEB.test(new URL(url).protocol);

/** Where a typed address leads, or why it leads nowhere: no web address, or one of the machine's own. */
export type TypedAddress =
  { url: string } | { refused: "not-an-address" | "own-machine" };

/**
 * The page the words a person typed as an address name. Typed with no
 * scheme it is https, or http for an IP address or a name with no dot, as
 * Chrome's own address bar takes one (blog.chromium.org/2021/03/a-safer-default-for-navigation-https.html).
 */
export const typedAddress = (typed: string): TypedAddress => {
  const text = typed.trim();
  if (text === "" || ONE_WORD.test(text)) {
    return { refused: "not-an-address" };
  }
  const named = NAMED_SCHEME.test(text);
  const whole = named ? text : `https://${text}`;
  if (!isWebPage(whole)) {
    return { refused: "not-an-address" };
  }
  const url = new URL(whole);
  if (loopbackOrigin(url.href)) {
    return { refused: "own-machine" };
  }
  if (!named && NO_TLS_HOST.test(url.hostname)) {
    return { url: new URL(`http://${text}`).href };
  }
  return { url: url.href };
};
