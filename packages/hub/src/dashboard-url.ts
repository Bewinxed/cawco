import { isIP } from "node:net";
import { hostname } from "node:os";
// Where the hub listens and the dashboard's port, for the composed fallback below.
import { BIND_HOST, DASHBOARD_PORT, HUB_LISTENS } from "./config";
import type { RegistryShape } from "./registry";

/**
 * The explicit answer, for a hub whose public URL it cannot see: behind a
 * reverse proxy or a tunnel, the origin a browser used is the proxy's, not the
 * one the operator wants in a link.
 */
const DASHBOARD_URL_OVERRIDE = Bun.env.CAWCO_DASHBOARD_URL;

/**
 * The dashboard's address on the hub machine's tailnet name while the hub
 * serves HTTPS there (tailnet-https.ts), else null: what every device on the
 * tailnet opens in a secure context.
 */
let tailnetDashboard: string | null = null;

/** An IPv6 host's brackets, as `URL.hostname` keeps them. */
const IPV6_BRACKETS = /^\[|\]$/gu;

/** The names that are the delegate's browser's own machine, not the hub's. */
const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1"]);

/** The binds every one of the machine's names reaches (`HOST` unset is the first). */
const WILDCARD_BINDS = new Set(["0.0.0.0", "::"]);

/**
 * The host a composed link names: the machine's hostname when the hub binds
 * every interface, else the address it binds, the one place it answers. A
 * hub bound to loopback (a scratch fleet's, `HOST=127.0.0.1`) answers no
 * name of the machine's: on a Debian-style host that name is 127.0.1.1,
 * where nothing listens, and inside a workspace's boundary srt's proxy
 * refuses it outright ("Connection to <host> blocked: resolved to a
 * loopback address"), while loopback itself goes direct (`no_proxy`). A hub
 * its record keeps on this computer is `localhost`, the name the installer
 * opened it at: a browser's cookie is its host's own, so the same page at
 * 127.0.0.1 would ask a paired browser to pair again.
 */
const composedHost = (): string => {
  if (HUB_LISTENS === "here") {
    return "localhost";
  }
  const bound = BIND_HOST.trim().replace(IPV6_BRACKETS, "");
  if (bound === "" || WILDCARD_BINDS.has(bound)) {
    return hostname();
  }
  return isIP(bound) === 6 ? `[${bound}]` : bound;
};

/** HTTPS on the tailnet name began (its dashboard address) or stopped (null). */
export const noteTailnetDashboard = (url: string | null): void => {
  tailnetDashboard = url;
};

/**
 * Where a delegate's browser opens the dashboard (core injected.ts
 * `withDashboardLine`). That browser runs in a container (agent
 * browser/container-host.ts) whose loopback is its own, and it signs in to
 * nothing: an address in front of the hub (a tunnel behind an access gate,
 * the operator's {@link DASHBOARD_URL_OVERRIDE}) may stop it at a sign-in
 * page. So it is told, in order:
 * - `own`: an address on the hub machine's own names, which nothing stands
 *   in front of: the tailnet name's https address while the hub serves it,
 *   else the newest origin a dashboard reached the hub from whose host is
 *   one of `ownNames` (its LAN or tailnet address, its hostname);
 * - `elsewhere`: when it knows none, the override or the newest origin
 *   observed, an address the person opens that may not open for it;
 * - `none`: no address at all. The composed guess {@link dashboardUrl}
 *   falls back to is never one: the container's resolver may not know it.
 */
export const delegateDashboard = (
  registry: RegistryShape,
  ownNames: readonly string[]
): { kind: "own" | "elsewhere"; url: string } | { kind: "none" } => {
  const own = new Set(
    ownNames
      .map((name) => name.toLowerCase())
      .filter((name) => !LOOPBACK.has(name))
  );
  const onOwnName = [DASHBOARD_URL_OVERRIDE, ...registry.dashboardOrigins()]
    .filter((one): one is string => one !== undefined && URL.canParse(one))
    .find((one) =>
      own.has(new URL(one).hostname.replace(IPV6_BRACKETS, "").toLowerCase())
    );
  const ownUrl = tailnetDashboard ?? onOwnName;
  if (ownUrl) {
    return { kind: "own", url: ownUrl };
  }
  const elsewhere = DASHBOARD_URL_OVERRIDE ?? registry.dashboardOrigins()[0];
  return elsewhere ? { kind: "elsewhere", url: elsewhere } : { kind: "none" };
};

/**
 * Where a link the hub hands out (a session's page, the app's web dashboard)
 * sends the reader.
 *
 * Observed rather than configured, because a hub cannot know its own
 * externally-reachable address: it may be reached by tailnet name, by LAN
 * address, through a container's published port or a proxy, and nothing in its
 * own environment distinguishes those. But it is the thing dashboards connect
 * TO — so rather than being told an address, it watches one arrive. Every
 * dashboard websocket carries the `Origin` its browser reached the hub from,
 * which is by construction a URL that worked for a real client, which is
 * exactly the property a link sent to a phone needs.
 *
 * In precedence order: the operator's override, then the tailnet name's https
 * address while the hub serves it (a link that opens in a secure context on
 * every device of the tailnet), then the last origin observed (loopback and
 * unparseable ones already discarded by the registry), then a URL composed
 * from where the hub listens ({@link composedHost}: this machine's hostname,
 * or the one address it binds) — the best guess available on a hub no
 * dashboard has ever connected to, and better than no link at all.
 */
export const dashboardUrl = (registry: RegistryShape): string =>
  DASHBOARD_URL_OVERRIDE ??
  tailnetDashboard ??
  registry.dashboardOrigins()[0] ??
  `http://${composedHost()}:${DASHBOARD_PORT}`;

/**
 * The dashboard's https address, or null when none is known: where a sign-in
 * that may only return over https (OpenRouter's OAuth callback, which takes
 * "https URLs and localhost/127.0.0.1 URLs") sends the person back to. The
 * operator's override when it is https, else the tailnet name's while the
 * hub serves it, else the last https origin a dashboard connected from.
 * Never composed: an https address the hub only guessed would send the
 * sign-in somewhere nothing answers.
 */
export const secureDashboardUrl = (registry: RegistryShape): string | null =>
  (DASHBOARD_URL_OVERRIDE?.startsWith("https://")
    ? DASHBOARD_URL_OVERRIDE
    : undefined) ??
  tailnetDashboard ??
  registry.secureDashboardOrigin() ??
  null;

/** `url`'s origin with its port written out (`https://name:443`), or undefined for one that is no http(s) URL. */
const withPort = (url: string): string | undefined => {
  if (!URL.canParse(url)) {
    return;
  }
  const parsed = new URL(url);
  const { protocol } = parsed;
  if (protocol !== "http:" && protocol !== "https:") {
    return;
  }
  const explicit = parsed.port || (protocol === "https:" ? "443" : "80");
  return `${protocol}//${parsed.hostname}:${explicit}`;
};

/**
 * Every origin the hub knows its dashboard at, each with its port written
 * out: the operator's override, the tailnet name's https address while the
 * hub serves it, and every origin a dashboard reached it from. What a
 * project's browser sends through its dashboard door, wherever the person
 * opens the dashboard (agent browser/dashboard-door.ts), and so what an
 * agent's browser opens signed in as itself.
 */
export const dashboardOrigins = (registry: RegistryShape): string[] => [
  ...new Set(
    [DASHBOARD_URL_OVERRIDE, tailnetDashboard, ...registry.dashboardOrigins()]
      .filter((one): one is string => typeof one === "string")
      .map(withPort)
      .filter((one): one is string => one !== undefined)
  ),
];

/** Of {@link dashboardOrigins}, the https ones, each as a browser writes a page's origin: what the person's CawCo extension takes as this CawCo (core passkey-extension.ts). */
export const secureDashboardOrigins = (registry: RegistryShape): string[] =>
  dashboardOrigins(registry)
    .map((one) => new URL(one).origin)
    .filter((origin) => origin.startsWith("https://"));

/**
 * Every host the dashboard is known by: the operator's override, the
 * tailnet name's while the hub serves it, each origin a dashboard reached
 * the hub from. What usability feedback takes out of a report before it is
 * posted (usability-feedback.ts).
 */
export const dashboardHosts = (registry: RegistryShape): string[] =>
  [DASHBOARD_URL_OVERRIDE, tailnetDashboard, ...registry.dashboardOrigins()]
    .filter((one): one is string => !!one && URL.canParse(one))
    .map((one) => new URL(one).hostname.replace(IPV6_BRACKETS, ""))
    .filter((host) => !LOOPBACK.has(host));
