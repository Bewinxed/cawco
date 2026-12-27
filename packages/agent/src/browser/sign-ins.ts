/**
 * A browser's sign-ins as they carry from one Chromium to another: its
 * cookies, and the localStorage and IndexedDB of every origin its cookies
 * name; all of them, or a few sites' alone ({@link Wanted}). Read, written
 * and cleared over the daemon's own DevTools connection (cdp-takeover.ts
 * `CdpLink`), never the gate. What moves a local browser into a container
 * carries these rather than its profile dir: a profile is a Chromium
 * version's and a platform key's (a Mac's mock-keychain key is no Linux
 * key), and Chromium on Linux takes a newer version's profile as
 * `Type::kUnsupported` (chrome/browser/downgrade/downgrade_manager.cc).
 *
 * Cookies: `Storage.getCookies` answers every cookie of the default browser
 * context, httpOnly, session and partitioned ones among them, and
 * `Storage.setCookies` takes them back as `Network.CookieParam` (Storage.pdl,
 * Network.pdl). A host-only cookie is named by its URL, so it stays
 * host-only; one with an opaque partition key cannot be named and is not
 * carried.
 *
 * localStorage: `DOMStorage.getDOMStorageItems` and `setDOMStorageItem` act
 * on a frame of the page that holds the storage key, or answer "Frame not
 * found for the given storage id" (blink inspector_dom_storage_agent.cc
 * `FindStorageArea`). So each origin is opened on a page of the daemon's
 * own, its document answered empty by `Fetch.fulfillRequest` so no request
 * leaves the browser and no site's script runs, with service workers
 * bypassed.
 *
 * IndexedDB: CDP's IndexedDB domain reads but writes nothing, so on that same
 * page the IndexedDB API itself reads every database of the origin and makes
 * it again on the other side (sign-ins-page.ts), each database checked by
 * reading it back. An origin whose databases encode past
 * {@link IDB_CAP_CHARS} is not carried, and neither is one Chromium ends
 * over when anyone but its site answers for it ({@link WEB_STORE}).
 *
 * One store that can't be read or written costs only itself: Chromium keeps
 * each origin's databases in a LevelDB folder of its own and answers
 * "Internal error opening backing store for indexedDB.open" for one it can't
 * open (reproduced: its manifest gone, its files unreadable, its lock held),
 * at every read until that folder is mended. Each is named
 * ({@link Uncarried}), and the rest carry; whoever carries decides whether
 * it can do without it. A Chromium that ends while it is read costs what was
 * not read yet, and the origins it ended on are not opened in it again
 * ({@link endedOn}).
 *
 * A sign-in is a site's, and a site is a registrable domain by the public
 * suffix list, private suffixes among them ({@link siteOf}): what a browser
 * sends a cookie by, so a `github.io` page's is its own.
 */

import type { CarriedStores } from "@cawco/core/browser";
import { lookUntil } from "@cawco/core/effect/poll";
import { DAY_MS } from "@cawco/core/time";
import { getDomain } from "tldts";
import { z } from "zod";
import { runPromise } from "../daemon-runtime";
import { fromPromise } from "../rejected";
import { CdpLink, LINK_CLOSED } from "./cdp-takeover";
import { idbRead, idbWrite } from "./sign-ins-page";
import { httpAnswers, type TraceBrowser } from "./state";

/**
 * The most of one origin's IndexedDB that carries, in encoded characters:
 * 32 MiB, far past any sign-in and inside one DevTools message. My own call:
 * Chrome lets an origin keep "up to 60% of the total disk space"
 * (web.dev/articles/storage-for-the-web), so no source caps a carry.
 */
const IDB_CAP_CHARS = 32 * 1024 * 1024;

/** How long a page's script may take to read or write an origin's databases. */
const IDB_MS = 120_000;

/**
 * The Chrome Web Store's hosts: no page of the daemon's own opens one, or a
 * host under one. Chromium guards the store's answers against framing, and
 * reads the headers the network parsed for it: `CHECK(response_head->parsed_headers)`
 * (chrome/common/google_url_loader_throttle.cc `WillProcessResponse`). An
 * answer `Fetch.fulfillRequest` gives has none, so the check fails and the
 * whole browser ends (Chromium 155, 2026-12-27; the same on its main branch
 * that day). DevTools says nowhere which hosts these are, and a page stands
 * at one without that answer only by asking the site itself. The list is
 * Chromium's `extension_urls::IsWebstoreDomain`
 * (extensions/common/extension_urls.cc), and is kept as that is.
 */
const WEB_STORE = ["chrome.google.com", "chromewebstore.google.com"];

/** Whether Chromium holds `origin` for its Web Store ({@link WEB_STORE}). */
const isWebStore = (origin: string): boolean => {
  const { hostname } = new URL(origin);
  return WEB_STORE.some(
    (host) => hostname === host || hostname.endsWith(`.${host}`)
  );
};

/**
 * The origins being opened in a Chromium as it ended, by its DevTools
 * address: any of them may be what ended it, so none is opened there again
 * while this daemon runs, however often the copy is asked for.
 */
const endedOn = new Map<string, Set<string>>();

/**
 * How long a cookie that would end with the browser is kept once CawCo stops
 * or fills that browser ({@link keepSessionCookies}). A person's browser
 * drops one as they close it; CawCo's stops by itself after half an hour
 * unused, which is no one leaving. Our call: a month at rest.
 */
const SESSION_KEPT_MS = 30 * DAY_MS;

type Json = Record<string, unknown>;

/** One cookie as `Storage.setCookies` takes it. */
type CookieParam = Json;

/** A domain cookie's leading dot. */
const LEADING_DOT = /^\./u;

/** A store that did not carry. */
export interface Uncarried {
  /** Left out by rule, not by a failure: its databases encode past {@link IDB_CAP_CHARS}, or it is the Web Store's ({@link WEB_STORE}). */
  byRule: boolean;
  /** Whose, and which: `https://example.com's IndexedDB`. */
  what: string;
  why: string;
}

/** A trace's browser once it holds a copy of its project's sign-ins, but for what did not carry. */
export interface SignedInTraceBrowser extends TraceBrowser {
  uncarried: Uncarried[];
}

/** What carries: the cookies, each origin's localStorage items, and each origin's IndexedDB as one snapshot (sign-ins-page.ts); and what couldn't be read. */
export interface SignIns extends CarriedStores {
  uncarried: Uncarried[];
}

/** Which sign-ins: those of the sites `site` names, whose storage is at `origins` beside the ones their cookies name. */
export interface Wanted {
  origins?: readonly string[];
  site: (site: string) => boolean;
}

/** Every sign-in a browser has. */
const EVERY: Wanted = { site: () => true };

/** The site `host` is of, the leading dot of a cookie's domain aside: its registrable domain, or the host itself where it has none (an address, `localhost`). */
const siteOf = (host: string): string => {
  const name = host.replace(LEADING_DOT, "");
  return getDomain(name, { allowPrivateDomains: true }) ?? name;
};

/** The site origin `origin` is of ({@link siteOf}). */
export const siteOfOrigin = (origin: string): string =>
  siteOf(new URL(origin).hostname);

/** `what` did not carry because of `error`: said in the log, and named. */
const failed = (what: string, error: unknown): Uncarried => {
  const why = error instanceof Error ? error.message : String(error);
  console.warn(`[browser] ${what} was not carried: ${why}`);
  return { what, why, byRule: false };
};

/** `what` is not carried by rule, `why`: said in the log, and named. */
const leftOut = (what: string, why: string): Uncarried => {
  console.info(`[browser] ${what} was not carried: ${why}`);
  return { what, why, byRule: true };
};

/** A `Network.Cookie` as `Storage.getCookies` answers it. */
interface Cookie {
  domain: string;
  expires: number;
  httpOnly: boolean;
  name: string;
  partitionKey?: Json;
  partitionKeyOpaque?: boolean;
  path: string;
  priority?: string;
  sameSite?: string;
  secure: boolean;
  session: boolean;
  sourcePort?: number;
  sourceScheme?: string;
  value: string;
}

const isCookie = (value: unknown): value is Cookie =>
  typeof value === "object" &&
  value !== null &&
  "name" in value &&
  typeof value.name === "string" &&
  "domain" in value &&
  typeof value.domain === "string";

const cookiesOf = (result: Json): Cookie[] =>
  Array.isArray(result.cookies) ? result.cookies.filter(isCookie) : [];

/** The scheme a cookie was set from: https for a secure one or one set over TLS. */
const schemeOf = (cookie: Cookie): "https" | "http" =>
  cookie.secure || cookie.sourceScheme === "Secure" ? "https" : "http";

/** The origin a cookie's host stands for, its port when it was set from another. */
const originOf = (cookie: Cookie): string => {
  const scheme = schemeOf(cookie);
  const host = cookie.domain.replace(LEADING_DOT, "");
  const port = cookie.sourcePort;
  const usual = scheme === "https" ? 443 : 80;
  return port && port > 0 && port !== usual
    ? `${scheme}://${host}:${port}`
    : `${scheme}://${host}`;
};

/**
 * `cookie` as `Storage.setCookies` takes it: a domain cookie by its domain,
 * a host-only one by its URL (a domain given makes it a domain cookie), a
 * session cookie with no expiry.
 */
const paramOf = (cookie: Cookie): CookieParam => ({
  name: cookie.name,
  value: cookie.value,
  ...(cookie.domain.startsWith(".")
    ? { domain: cookie.domain }
    : { url: `${originOf(cookie)}${cookie.path}` }),
  path: cookie.path,
  secure: cookie.secure,
  httpOnly: cookie.httpOnly,
  ...(cookie.sameSite ? { sameSite: cookie.sameSite } : {}),
  ...(cookie.session ? {} : { expires: cookie.expires }),
  ...(cookie.priority ? { priority: cookie.priority } : {}),
  ...(cookie.sourceScheme ? { sourceScheme: cookie.sourceScheme } : {}),
  ...(cookie.sourcePort ? { sourcePort: cookie.sourcePort } : {}),
  ...(cookie.partitionKey ? { partitionKey: cookie.partitionKey } : {}),
});

/** A page of the daemon's own in a browser, which opens any origin without asking its site. */
interface BlankPage {
  close: () => Promise<void>;
  /** Stands at `origin`, on an empty document. */
  open: (origin: string) => Promise<void>;
  session: string;
}

/** How many pages of the daemon's own a copy goes over a browser's origins on at once: our call, each a process of its own (site isolation). */
const PAGES_AT_ONCE = 8;

/**
 * Of `origins`, those a page of the daemon's own opens in the Chromium at
 * `devtools`, each other named in `uncarried` as `what` says it.
 */
const openable = (
  devtools: string,
  origins: readonly string[],
  uncarried: Uncarried[],
  what: (origin: string) => string
): string[] =>
  origins.filter((origin) => {
    if (isWebStore(origin)) {
      uncarried.push(
        leftOut(
          what(origin),
          "Chromium ends when anyone but the site answers for its Web Store"
        )
      );
      return false;
    }
    if (endedOn.get(devtools)?.has(origin)) {
      uncarried.push(
        failed(what(origin), "the browser ended as it was opened before")
      );
      return false;
    }
    return true;
  });

/**
 * `work` on each of `origins` in the Chromium at `devtools`, each on a page
 * of the daemon's own, {@link PAGES_AT_ONCE} at once; answers once every
 * page is done with. A browser that ends on the way fails it, and what was
 * open then is kept ({@link endedOn}).
 */
const onPages = async (
  devtools: string,
  link: CdpLink,
  origins: readonly string[],
  work: (page: BlankPage, origin: string) => Promise<void>
): Promise<void> => {
  const left = origins.values();
  const open = new Set<string>();
  link.onClose = () => {
    endedOn.set(devtools, new Set([...(endedOn.get(devtools) ?? []), ...open]));
  };
  const pages = await Promise.allSettled(
    Array.from(
      { length: Math.min(PAGES_AT_ONCE, origins.length) },
      async () => {
        const page = await blankPage(link);
        try {
          for (const origin of left) {
            open.add(origin);
            await work(page, origin);
            open.delete(origin);
          }
        } finally {
          await page.close();
        }
      }
    )
  );
  // Closed by its opener from here on, which is no browser's end.
  link.onClose = () => undefined;
  const lost = pages.find((one) => one.status === "rejected");
  if (lost) {
    throw lost.reason;
  }
};

/** A {@link BlankPage} on `link`: every request of the pages made on it is answered with an empty document. */
const blankPage = async (link: CdpLink): Promise<BlankPage> => {
  // Behind the page in front, which the person may be watching.
  const { targetId } = await link.call("Target.createTarget", {
    url: "about:blank",
    background: true,
  });
  if (typeof targetId !== "string") {
    throw new Error("The browser made no page to carry its sign-ins on.");
  }
  const session = await link.attach(targetId);
  link.onEvent = (message) => {
    if (message.method === "Fetch.requestPaused") {
      link.post(
        "Fetch.fulfillRequest",
        {
          requestId: message.params?.requestId,
          responseCode: 200,
          responseHeaders: [{ name: "Content-Type", value: "text/html" }],
          body: "",
        },
        message.sessionId
      );
    }
  };
  await link.call("Network.enable", {}, session);
  await link.call("Network.setBypassServiceWorker", { bypass: true }, session);
  await link.call("Fetch.enable", { patterns: [{ urlPattern: "*" }] }, session);
  return {
    session,
    // Standing at `origin` once the page's own document says so: a script
    // evaluated as the navigation commits can still run in the one before.
    open: async (origin) => {
      await link.call("Page.navigate", { url: `${origin}/` }, session);
      const looked = await runPromise(
        lookUntil(
          {
            every: OPEN_POLL_MS,
            deadlineMs: OPEN_MS,
            until: (at: unknown) => at === origin,
          },
          fromPromise(() =>
            evaluate(link, session, "location.origin", CALL_SHORT_MS)
          )
        )
      );
      if (looked.kind === "deadline") {
        throw new Error(`The page did not stand at ${origin}.`);
      }
    },
    close: async () => {
      await link.call("Target.closeTarget", { targetId });
    },
  };
};

/** How long a page has to stand at an origin it opens, and how often it is asked. */
const OPEN_MS = 10_000;
const OPEN_POLL_MS = 50;
const CALL_SHORT_MS = 5000;

/** `Runtime.evaluate`'s answer, as far as the evaluation is read. */
const EvaluateAnswer = z.object({
  exceptionDetails: z
    .object({
      exception: z.object({ description: z.string().optional() }).optional(),
      text: z.string().optional(),
    })
    .optional(),
  result: z.object({ value: z.unknown().optional() }).optional(),
});

/** `expression` evaluated on `session`'s page, its promise awaited: its value, or why it threw. */
const evaluate = async (
  link: CdpLink,
  session: string,
  expression: string,
  ms: number
): Promise<unknown> => {
  const { result, exceptionDetails } = EvaluateAnswer.parse(
    await link.call(
      "Runtime.evaluate",
      { expression, awaitPromise: true, returnByValue: true },
      session,
      ms
    )
  );
  if (exceptionDetails) {
    throw new Error(
      exceptionDetails.exception?.description ??
        exceptionDetails.text ??
        "the page's script threw"
    );
  }
  return result?.value;
};

/**
 * The page's origin's IndexedDB as one snapshot: undefined when it has no
 * database, and what did not carry when they encode past
 * {@link IDB_CAP_CHARS}.
 */
const readDatabases = async (
  link: CdpLink,
  session: string,
  origin: string
): Promise<string | Uncarried | undefined> => {
  const answer = String(
    await evaluate(link, session, idbRead(IDB_CAP_CHARS), IDB_MS)
  );
  const read = z
    .object({
      databases: z.array(z.unknown()).optional(),
      over: z.number().optional(),
    })
    .parse(JSON.parse(answer));
  if (read.over !== undefined) {
    return leftOut(
      `${origin}'s IndexedDB`,
      `it encodes past ${read.over} characters, over the ${IDB_CAP_CHARS}-character cap`
    );
  }
  return read.databases?.length ? answer : undefined;
};

const storageId = (origin: string): Json => ({
  securityOrigin: origin,
  isLocalStorage: true,
});

/** Every origin `cookies` name and every one of `known` of a site `wanted` names, once each. */
const originsOf = (cookies: Cookie[], wanted: Wanted): string[] => [
  ...new Set([
    ...cookies.map(originOf),
    ...(wanted.origins ?? []).filter((one) => wanted.site(siteOfOrigin(one))),
  ]),
];

/** The cookies on `link`'s Chromium of the sites `wanted` names. */
const cookiesWanted = async (
  link: CdpLink,
  wanted: Wanted
): Promise<Cookie[]> =>
  cookiesOf(await link.call("Storage.getCookies")).filter((cookie) =>
    wanted.site(siteOf(cookie.domain))
  );

/** The sites the Chromium at `devtools` holds a cookie of. */
export const sitesWithCookies = async (
  devtools: string
): Promise<ReadonlySet<string>> => {
  const link = await CdpLink.open(devtools);
  try {
    const cookies = await cookiesWanted(link, EVERY);
    return new Set(cookies.map((cookie) => siteOf(cookie.domain)));
  } finally {
    link.close();
  }
};

/** The part of `stores` of the sites `site` names. */
export const storesOf = (
  stores: CarriedStores,
  site: Wanted["site"]
): CarriedStores => ({
  cookies: stores.cookies.filter((cookie) =>
    site(siteOf(String(cookie.domain ?? new URL(String(cookie.url)).hostname)))
  ),
  databases: stores.databases.filter(({ origin }) =>
    site(siteOfOrigin(origin))
  ),
  storage: stores.storage.filter(({ origin }) => site(siteOfOrigin(origin))),
});

/**
 * The sign-ins of the Chromium whose DevTools answer at `devtools`
 * (`http://127.0.0.1:<port>`): every one, or those `wanted`. A Chromium that
 * ends on the way has its cookies, read first, and each origin read by then
 * answered, and the rest named: reading it again would end it again.
 */
export const readSignIns = async (
  devtools: string,
  wanted: Wanted = EVERY
): Promise<SignIns> => {
  const link = await CdpLink.open(devtools);
  try {
    const cookies = await cookiesWanted(link, wanted);
    const storage: SignIns["storage"] = [];
    const databases: SignIns["databases"] = [];
    const uncarried: Uncarried[] = [];
    const both = (origin: string) => `${origin}'s localStorage and IndexedDB`;
    const unread = new Set(
      openable(devtools, originsOf(cookies, wanted), uncarried, both)
    );
    await onPages(devtools, link, [...unread], async (page, origin) => {
      try {
        await page.open(origin);
      } catch (error) {
        if (!link.closed) {
          unread.delete(origin);
          uncarried.push(failed(both(origin), error));
        }
        return;
      }
      // An origin the page did not land on (Chromium upgraded its http
      // to https) has no frame holding its storage key: said, and passed.
      const read = await link
        .call(
          "DOMStorage.getDOMStorageItems",
          { storageId: storageId(origin) },
          page.session
        )
        .catch((error: unknown) => {
          console.info(
            `[browser] ${origin}'s localStorage was not read: ${error instanceof Error ? error.message : String(error)}`
          );
        });
      const entries = read?.entries;
      const items = (Array.isArray(entries) ? entries : []).filter(
        (entry): entry is [string, string] =>
          Array.isArray(entry) &&
          typeof entry[0] === "string" &&
          typeof entry[1] === "string"
      );
      const found = await readDatabases(link, page.session, origin).catch(
        (error: unknown) =>
          link.closed ? undefined : failed(`${origin}'s IndexedDB`, error)
      );
      if (link.closed) {
        return;
      }
      unread.delete(origin);
      if (items.length > 0) {
        storage.push({ origin, items });
      }
      if (typeof found === "string") {
        databases.push({ origin, snapshot: found });
      } else if (found) {
        uncarried.push(found);
      }
    }).catch((error: unknown) => {
      if (!link.closed) {
        throw error;
      }
      uncarried.push(
        ...[...unread].map((origin) => failed(both(origin), LINK_CLOSED))
      );
    });
    return {
      cookies: cookies
        .filter((cookie) => !cookie.partitionKeyOpaque)
        .map(paramOf),
      databases,
      storage,
      uncarried,
    };
  } finally {
    link.close();
  }
};

/**
 * `cookies` set on `link`, all at once; Chromium refuses the whole call for
 * one it won't take, so then each on its own: the ones refused.
 */
const setCookies = async (
  link: CdpLink,
  cookies: CookieParam[]
): Promise<Uncarried[]> => {
  const set = (some: CookieParam[]) =>
    link.call("Storage.setCookies", { cookies: some });
  try {
    await set(cookies);
    return [];
  } catch {
    const refused: Uncarried[] = [];
    for (const cookie of cookies) {
      await set([cookie]).catch((error: unknown) =>
        refused.push(
          failed(`the cookie ${cookie.name} (${cookieKey(cookie)})`, error)
        )
      );
    }
    return refused;
  }
};

/** Writes `signIns` into the Chromium whose DevTools answer at `devtools`: answers each store it did not take. Fails when that Chromium ends on the way: what it took may not be on its disk. */
export const writeSignIns = async (
  devtools: string,
  signIns: CarriedStores
): Promise<Uncarried[]> => {
  const link = await CdpLink.open(devtools);
  const uncarried: Uncarried[] = [];
  try {
    if (signIns.cookies.length > 0) {
      uncarried.push(...(await setCookies(link, signIns.cookies)));
    }
    const snapshots = new Map(
      signIns.databases.map(({ origin, snapshot }) => [origin, snapshot])
    );
    const stores = new Map(
      signIns.storage.map(({ origin, items }) => [origin, items])
    );
    const held = (origin: string) =>
      `${origin}'s ${[snapshots.has(origin) && "IndexedDB", stores.has(origin) && "localStorage"].filter(Boolean).join(" and ")}`;
    const origins = openable(
      devtools,
      [...new Set([...snapshots.keys(), ...stores.keys()])],
      uncarried,
      held
    );
    await onPages(devtools, link, origins, async (page, origin) => {
      const put = (what: string, work: () => Promise<unknown>) =>
        work().catch((error: unknown) => {
          uncarried.push(failed(`${origin}'s ${what}`, error));
        });
      const snapshot = snapshots.get(origin);
      const items = stores.get(origin);
      try {
        await page.open(origin);
      } catch (error) {
        uncarried.push(failed(held(origin), error));
        return;
      }
      if (snapshot) {
        await put("IndexedDB", () =>
          evaluate(link, page.session, idbWrite(snapshot), IDB_MS)
        );
      }
      if (items) {
        await put("localStorage", async () => {
          for (const [key, value] of items) {
            await link.call(
              "DOMStorage.setDOMStorageItem",
              { storageId: storageId(origin), key, value },
              page.session
            );
          }
        });
      }
    });
    return uncarried;
  } finally {
    link.close();
  }
};

/** A page of the browser, and the address it is on. */
interface OpenPage {
  targetId: string;
  url: string;
}

const PageInfo = z.object({
  targetId: z.string(),
  type: z.literal("page"),
  url: z.string(),
});

/** An address of a site's, never one of the browser's own pages. */
const WEB_PAGE = /^https?:/u;

/** The pages open on a site `wanted` names. */
const pagesOn = async (link: CdpLink, wanted: Wanted): Promise<OpenPage[]> => {
  const { targetInfos } = await link.call("Target.getTargets");
  return z
    .array(z.unknown())
    .parse(targetInfos)
    .flatMap((one) => {
      const page = PageInfo.safeParse(one).data;
      return page &&
        URL.canParse(page.url) &&
        WEB_PAGE.test(page.url) &&
        wanted.site(siteOf(new URL(page.url).hostname))
        ? [{ targetId: page.targetId, url: page.url }]
        : [];
    });
};

/**
 * Every kind of storage a page keeps what it was signed in with in, cookies
 * aside ({@link clearSignIns} drops those itself), as
 * `Storage.clearDataForOrigin` takes them; a named storage bucket's contents
 * go with its databases. Named one by one because "all" takes 173 ms an
 * origin where these take 1 (Chromium 159, 2026-12-26, 40 origins).
 */
const SITE_STORES =
  "file_systems,indexeddb,local_storage,service_workers,cache_storage";

/**
 * Clears the sign-ins `wanted` names from the Chromium at `devtools`: their
 * cookies, and every kind of storage ({@link SITE_STORES}) at each origin their cookies, their open pages and `wanted.origins` name,
 * and the browser's HTTP cache, which keeps answers a site gave the signed-in
 * person. Cookies first, so nothing loaded from then on is signed in; then
 * each page open on those sites is left blank, so no script of one writes
 * back what it held in memory, and its storage goes. Then `fill`, when given,
 * writes what takes their place, and each of those pages loads its address
 * again.
 */
export const clearSignIns = async (
  devtools: string,
  wanted: Wanted,
  fill: () => Promise<void> = () => Promise.resolve()
): Promise<void> => {
  const link = await CdpLink.open(devtools);
  try {
    const page = await blankPage(link);
    try {
      const dropCookies = async (): Promise<Cookie[]> => {
        const cookies = await cookiesWanted(link, wanted);
        // Asked together: Chromium answers each in its own time (124 ms on
        // a busy machine), whatever the number under way.
        await Promise.all(
          cookies.map(({ name, domain, path, partitionKey }) =>
            link.call(
              "Network.deleteCookies",
              { name, domain, path, ...(partitionKey ? { partitionKey } : {}) },
              page.session
            )
          )
        );
        return cookies;
      };
      const cookies = await dropCookies();
      const open = await pagesOn(link, wanted);
      const sessions = new Map<string, string>();
      await Promise.all(
        open.map(async ({ targetId, url }) => {
          const session = await link.attach(targetId);
          sessions.set(session, url);
          await link.call("Page.navigate", { url: "about:blank" }, session);
        })
      );
      const origins = originsOf(cookies, {
        ...wanted,
        origins: [
          ...(wanted.origins ?? []),
          ...open.map(({ url }) => new URL(url).origin),
        ],
      });
      for (const origin of origins) {
        await link.call(
          "Storage.clearDataForOrigin",
          { origin, storageTypes: SITE_STORES },
          page.session
        );
      }
      await dropCookies();
      await link.call("Network.clearBrowserCache", {}, page.session);
      await fill();
      for (const [session, url] of sessions) {
        link.post("Page.navigate", { url }, session);
      }
    } finally {
      await page.close();
    }
  } finally {
    link.close();
  }
};

/**
 * Every cookie of the Chromium at `devtools` that would end with it given an
 * expiry {@link SESSION_KEPT_MS} away, so a sign-in a site keeps in one
 * outlives a stop that is CawCo's own.
 */
export const keepSessionCookies = async (devtools: string): Promise<void> => {
  const link = await CdpLink.open(devtools);
  try {
    const expires = (Date.now() + SESSION_KEPT_MS) / 1000;
    const cookies = (await cookiesWanted(link, EVERY))
      .filter((cookie) => cookie.session && !cookie.partitionKeyOpaque)
      .map((cookie) => ({ ...paramOf(cookie), expires }));
    if (cookies.length > 0) {
      await setCookies(link, cookies);
    }
  } finally {
    link.close();
  }
};

/** What the running Chromium says of its processes, as far as its browser process. */
const ProcessInfo = z.object({
  processInfo: z.array(z.object({ id: z.number(), type: z.string() })),
});

/** How long a Chromium has to answer before it is ended with no word from it. */
const CLOSING_ASK_MS = 2000;

/**
 * Asks the Chromium whose DevTools answer at `devtools` to end with its
 * sign-ins on its disk, those of session cookies too
 * ({@link keepSessionCookies}): it writes its cookies out before its browser
 * process goes. Ended by a signal instead, that process goes first and the
 * network process with it, mid-write (Chromium 159, 2026-12-26: 113 of 350
 * cookie stores empty or half written after a SIGTERM, none of 230 after
 * `Browser.close`). Answers its browser process's id, for its host to wait
 * on; undefined when it did not take the ask, or is not process `own` where
 * its host knows it, and runs on.
 */
export const closeChromium = async (
  devtools: string,
  own?: number
): Promise<number | undefined> => {
  if (!(await httpAnswers(`${devtools}/json/version`, CLOSING_ASK_MS))) {
    return;
  }
  try {
    const link = await CdpLink.open(devtools);
    try {
      const { processInfo } = ProcessInfo.parse(
        await link.call("SystemInfo.getProcessInfo")
      );
      const pid = processInfo.find(({ type }) => type === "browser")?.id;
      if (pid === undefined || (own !== undefined && own !== pid)) {
        return;
      }
      await keepSessionCookies(devtools);
      link.post("Browser.close");
      return pid;
    } finally {
      link.close();
    }
  } catch (error) {
    console.warn(
      `[browser] the Chromium at ${devtools} did not close when asked, so what its sites kept in its last half minute may be lost: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};

/** A cookie's identity: what makes it the one cookie it is. */
const cookieKey = (cookie: Json): string =>
  [
    cookie.name,
    cookie.domain ?? new URL(String(cookie.url)).hostname,
    cookie.path,
    JSON.stringify(cookie.partitionKey ?? null),
  ].join(" ");

/**
 * What of `signIns` the Chromium at `devtools` does not hold, one line per
 * cookie or item, read back as {@link readSignIns} reads: empty when it
 * holds every one.
 */
export const missingSignIns = async (
  devtools: string,
  signIns: CarriedStores
): Promise<string[]> => {
  const held = await readSignIns(devtools);
  const cookies = new Map(
    held.cookies.map((cookie) => [cookieKey(cookie), cookie.value])
  );
  const missing = signIns.cookies
    .filter((cookie) => cookies.get(cookieKey(cookie)) !== cookie.value)
    .map((cookie) => `the cookie ${cookie.name} (${cookieKey(cookie)})`);
  const items = new Map(
    held.storage.flatMap(({ origin, items: kept }) =>
      kept.map(([key, value]) => [`${origin} ${key}`, value] as const)
    )
  );
  for (const { origin, items: carried } of signIns.storage) {
    for (const [key, value] of carried) {
      if (items.get(`${origin} ${key}`) !== value) {
        missing.push(`${origin}'s localStorage item ${key}`);
      }
    }
  }
  const databases = new Map(
    held.databases.flatMap(({ origin, snapshot }) =>
      databasesOf(snapshot).map(
        (one) => [`${origin} ${one.name}`, one] as const
      )
    )
  );
  for (const { origin, snapshot } of signIns.databases) {
    for (const one of databasesOf(snapshot)) {
      if (!Bun.deepEquals(databases.get(`${origin} ${one.name}`), one)) {
        missing.push(`${origin}'s IndexedDB database ${one.name}`);
      }
    }
  }
  return missing;
};

/** The databases of a snapshot, each as it was read: name, version, stores and records. */
const databasesOf = (snapshot: string): { name: string }[] =>
  z
    .object({ databases: z.array(z.object({ name: z.string() })) })
    .parse(JSON.parse(snapshot)).databases;
