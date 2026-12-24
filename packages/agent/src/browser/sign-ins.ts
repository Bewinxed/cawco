/**
 * A browser's sign-ins as they carry from one Chromium to another: its
 * cookies, and the localStorage of every origin its cookies name. Read and
 * written over the daemon's own DevTools connection (cdp-takeover.ts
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
 * {@link IDB_CAP_CHARS} is not carried.
 *
 * One store that can't be read or written costs only itself: Chromium keeps
 * each origin's databases in a LevelDB folder of its own and answers
 * "Internal error opening backing store for indexedDB.open" for one it can't
 * open (reproduced: its manifest gone, its files unreadable, its lock held),
 * at every read until that folder is mended. Each is named
 * ({@link Uncarried}), and the rest carry; whoever carries decides whether
 * it can do without it.
 */

import { lookUntil } from "@cawco/core/effect/poll";
import { z } from "zod";
import { runPromise } from "../daemon-runtime";
import { fromPromise } from "../rejected";
import { CdpLink } from "./cdp-takeover";
import { idbRead, idbWrite } from "./sign-ins-page";

/**
 * The most of one origin's IndexedDB that carries, in encoded characters:
 * 32 MiB, far past any sign-in and inside one DevTools message. My own call:
 * Chrome lets an origin keep "up to 60% of the total disk space"
 * (web.dev/articles/storage-for-the-web), so no source caps a carry.
 */
const IDB_CAP_CHARS = 32 * 1024 * 1024;

/** How long a page's script may take to read or write an origin's databases. */
const IDB_MS = 120_000;

type Json = Record<string, unknown>;

/** One cookie as `Storage.setCookies` takes it. */
type CookieParam = Json & { name: string; value: string };

/** A store that did not carry. */
export interface Uncarried {
  /** Its databases encode past {@link IDB_CAP_CHARS}: left out by rule, not by a failure. */
  tooLarge: boolean;
  /** Whose, and which: `https://example.com's IndexedDB`. */
  what: string;
  why: string;
}

/** What carries: the cookies, each origin's localStorage items, and each origin's IndexedDB as one snapshot (sign-ins-page.ts); and what couldn't be read. */
export interface SignIns {
  cookies: CookieParam[];
  databases: { origin: string; snapshot: string }[];
  storage: { items: [string, string][]; origin: string }[];
  uncarried: Uncarried[];
}

/** `what` did not carry because of `error`: said in the log, and named. */
const failed = (what: string, error: unknown): Uncarried => {
  const why = error instanceof Error ? error.message : String(error);
  console.warn(`[browser] ${what} was not carried: ${why}`);
  return { what, why, tooLarge: false };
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

/** A domain cookie's leading dot. */
const LEADING_DOT = /^\./u;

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

/** A page of the daemon's own on `link`, each origin it opens answered with an empty document. */
const blankPage = async (
  link: CdpLink
): Promise<{
  close: () => Promise<void>;
  open: (origin: string) => Promise<void>;
  session: string;
}> => {
  const { targetId } = await link.call("Target.createTarget", {
    url: "about:blank",
  });
  if (typeof targetId !== "string") {
    throw new Error("The browser made no page to carry its sign-ins on.");
  }
  const session = await link.attach(targetId);
  link.onEvent = (message) => {
    if (
      message.method === "Fetch.requestPaused" &&
      message.sessionId === session
    ) {
      link.post(
        "Fetch.fulfillRequest",
        {
          requestId: message.params?.requestId,
          responseCode: 200,
          responseHeaders: [{ name: "Content-Type", value: "text/html" }],
          body: "",
        },
        session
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
      link.onEvent = () => undefined;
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
    const why = `it encodes past ${read.over} characters, over the ${IDB_CAP_CHARS}-character cap`;
    console.info(`[browser] ${origin}'s IndexedDB was not carried: ${why}`);
    return { what: `${origin}'s IndexedDB`, why, tooLarge: true };
  }
  return read.databases?.length ? answer : undefined;
};

const storageId = (origin: string): Json => ({
  securityOrigin: origin,
  isLocalStorage: true,
});

/** Every origin `cookies` name, once each. */
const originsOf = (cookies: Cookie[]): string[] => [
  ...new Set(cookies.map(originOf)),
];

/** The sign-ins of the Chromium whose DevTools answer at `devtools` (`http://127.0.0.1:<port>`). */
export const readSignIns = async (devtools: string): Promise<SignIns> => {
  const link = await CdpLink.open(devtools);
  try {
    const cookies = cookiesOf(await link.call("Storage.getCookies"));
    const page = await blankPage(link);
    const storage: SignIns["storage"] = [];
    const databases: SignIns["databases"] = [];
    const uncarried: Uncarried[] = [];
    try {
      for (const origin of originsOf(cookies)) {
        try {
          await page.open(origin);
        } catch (error) {
          uncarried.push(
            failed(`${origin}'s localStorage and IndexedDB`, error)
          );
          continue;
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
        if (items.length > 0) {
          storage.push({ origin, items });
        }
        const found = await readDatabases(link, page.session, origin).catch(
          (error: unknown) => failed(`${origin}'s IndexedDB`, error)
        );
        if (typeof found === "string") {
          databases.push({ origin, snapshot: found });
        } else if (found) {
          uncarried.push(found);
        }
      }
    } finally {
      await page.close();
    }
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

/** Writes `signIns` into the Chromium whose DevTools answer at `devtools`: answers each store it did not take. */
export const writeSignIns = async (
  devtools: string,
  signIns: SignIns
): Promise<Uncarried[]> => {
  const link = await CdpLink.open(devtools);
  const uncarried: Uncarried[] = [];
  try {
    if (signIns.cookies.length > 0) {
      uncarried.push(...(await setCookies(link, signIns.cookies)));
    }
    if (signIns.storage.length === 0 && signIns.databases.length === 0) {
      return uncarried;
    }
    const page = await blankPage(link);
    try {
      for (const { origin, snapshot } of signIns.databases) {
        try {
          await page.open(origin);
          await evaluate(link, page.session, idbWrite(snapshot), IDB_MS);
        } catch (error) {
          uncarried.push(failed(`${origin}'s IndexedDB`, error));
        }
      }
      for (const { origin, items } of signIns.storage) {
        try {
          await page.open(origin);
          for (const [key, value] of items) {
            await link.call(
              "DOMStorage.setDOMStorageItem",
              { storageId: storageId(origin), key, value },
              page.session
            );
          }
        } catch (error) {
          uncarried.push(failed(`${origin}'s localStorage`, error));
        }
      }
    } finally {
      // A browser that ended fails this too, so its end is never read as
      // stores that did not carry.
      await page.close();
    }
    return uncarried;
  } finally {
    link.close();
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
  signIns: SignIns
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
