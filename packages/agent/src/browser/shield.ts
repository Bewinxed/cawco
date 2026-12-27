/**
 * The shield (Projects spec §5.11, "Private"): from Take over to Hand back
 * nothing the person types or sees reaches any agent. Take over closes the
 * browser's gate (every agent connection cut with 4423, new ones refused
 * with one sentence), brings the asking workspace's page to the front, and
 * gives the person control: a {@link CdpTakeover} of that page on either
 * host, in the layout of the device they hold. neko is the container
 * host's picture only while nobody holds the browser; no viewer ever hosts
 * it (its controls are locked, and only its admin gives them). Hand back
 * ends the take-over's view, whose DevTools link takes the person's layout
 * with it once any sharp picture it asked for has answered, and every page
 * is set to its window's own size (own-size.ts: a link cut mid-picture
 * leaves its page at the picture's size), so the agent's page is the
 * desktop's again before the gate opens,
 * loads the front page again by GET (nothing typed survives in a field),
 * empties neko's clipboard on the container host (the local host's
 * headless Chromium has no clipboard the person could fill), opens the
 * gate, and answers the page's origin and nothing else.
 *
 * The machine is the one truth of a take-over: its record's `takeover`
 * (with `shield.json` beside it for the page), written here
 * alone, and told to the hub on every change. It ends in one place,
 * {@link release}, whichever way it ends:
 *
 * - the person's Hand back (`browser.handback`), answered to the hub's call;
 * - no view open for {@link TAKEOVER_UNWATCHED_MS}: the daemon hands back
 *   itself, and tells the hub ({@link BrowserHandedBackFrame}) before the
 *   record's frame, which carries no origin; the ask's session is told once
 *   the record's frame says the gate is open;
 * - the browser stopped (`cawco browser stop`, a stop route, its process or
 *   container gone): the registry clears the record's `takeover`, the watch
 *   below releases it and tells the hub, with no page.
 *
 * A browser ask that is a sign-in names who keeps it, and is taken over in
 * the browser of those alone (sign-in-browsers.ts `placeOf`), whichever it
 * was asked about; what came of it is kept before the gate opens.
 *
 * A daemon that restarts mid-take-over holds it again from the record
 * ({@link restoreShields}), its gate closed from the registry's first gate
 * (browsers.ts `gateFor`); the hub reads the machine's rows as it registers
 * and sends nothing again. A container runtime that is away ends nothing: the
 * browser is not known to have stopped, so its take-over stands.
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { BackoffPolicy } from "@cawco/core/backoff";
import { readWithin } from "@cawco/core/bounded";
import {
  BROWSER_VIEW_HANDED_BACK,
  type BrowserAskedPage,
  type BrowserHandback,
  type BrowserHandedBackFrame,
  type BrowserKey,
  type BrowserPageArgs,
  type BrowserPasskeyAnswerArgs,
  type BrowserRow,
  type BrowserShieldArgs,
  type BrowserSignInsArgs,
  isBrowserKey,
  TAKEOVER_UNWATCHED_MS,
} from "@cawco/core/browser";
import { backoffSchedule } from "@cawco/core/effect/backoff-schedule";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import {
  browserAskWords,
  browserFaultWords,
  passkeyHereWords,
} from "@cawco/core/words/browser";
import { Duration, Effect, Fiber, Schedule } from "effect";
import { z } from "zod";
import type { AgentPorts } from "../agent-ports";
import { every, runFork } from "../daemon-runtime";
import { fromPromise, type Rejected } from "../rejected";
import {
  bringNow,
  browserRows,
  browsersChanged,
  notePasskeys,
  readyPasskeys,
  startBrowser,
  stopBrowser,
} from "./browsers";
import {
  CdpLink,
  CdpTakeover,
  type CdpViewer,
  cdpInputOf,
} from "./cdp-takeover";
import { endWatch, watchView } from "./cdp-watch";
import { nekoLogin } from "./container-host";
import {
  frontTarget,
  isChromiumUi,
  onFrontMoved,
  setFront,
} from "./front-origin";
import { type Gate, gateOf } from "./gate";
import { restoreWindows } from "./own-size";
import { PasskeyBridge } from "./passkey-bridge";
import {
  bringToAsker,
  changeSignIns,
  closeSignInPage,
  forsakeSignIn,
  keepSignIn,
  openForSignIn,
  pagesNow,
  placeOf,
  type SignInTaken,
  sharesBeyond,
  spreadToOwn,
} from "./sign-in-browsers";
import {
  allBrowsers,
  type BrowserRecord,
  browserDir,
  changeBrowser,
  portsOf,
  readBrowser,
} from "./state";
import { watchVisits } from "./visits";

/** How often a take-over's views are counted against {@link TAKEOVER_UNWATCHED_MS}. */
const WATCH_MS = 5000;

/**
 * How a hand-back the daemon starts itself (no view for
 * {@link TAKEOVER_UNWATCHED_MS}, or the person's did not finish) is tried again when a step of it fails:
 * from 5 s, doubling to a minute, six times in a row (about three minutes);
 * then it gives up, and the browser is stopped ({@link giveUpHandBack}). It
 * used to try again at every count, every 5 s, for ever: on 2026-11-19
 * build-box's agent logged a failed hand-back of one project's browser 120
 * times in 10 minutes, its Chromium down inside its running container. Our
 * call.
 */
const HAND_BACK: BackoffPolicy = {
  firstMs: 5000,
  mostMs: 60_000,
  giveUp: { afterTries: 6 },
};

/** Each take-over the daemon is handing back itself: its tries on {@link HAND_BACK} ({@link handBackItself}). */
const handBacks = new Map<BrowserKey, Fiber.Fiber<void, Rejected>>();

/** `key`'s own hand-back let go: a view came back, or the take-over ended. */
const dropHandBack = (key: BrowserKey): void => {
  const handing = handBacks.get(key);
  handBacks.delete(key);
  if (handing) {
    runFork(Fiber.interrupt(handing));
  }
};

/** How long neko has to answer a control or clipboard call. */
const NEKO_MS = 5000;

/** How long a take-over's view, still starting as the take-over ends, is waited for before the gate opens. Our call. */
const VIEW_START_MS = 5000;

/** How long the browser's pages have to be set to their windows' size before the gate opens: up to three moves of two settled steps (a second each at most) for each of a couple of windows; a healthy browser takes well under one. Our call. */
const RESTORE_MS = 15_000;

/** A take-over as the browser's dir keeps it. */
const KeptSchema = z.object({
  /** The person handed it back, and its release has not finished: nobody's to look at or type in, its gate still closed ({@link release}). */
  handedBack: z.boolean().optional(),
  origin: z.string().optional(),
  requestId: z.string().optional(),
  /** A sign-in's: who keeps it (sign-in-browsers.ts). */
  share: z.enum(["agent", "project", "everyone"]).optional(),
  since: z.number(),
  /** The page brought to the front: the one handed back reloads. */
  targetId: z.string().optional(),
  /** Every origin the person's page went through (visits.ts). */
  visited: z.array(z.string()).optional(),
  workspaceId: z.string().optional(),
});
type Kept = z.infer<typeof KeptSchema>;

/** A take-over this process holds. */
interface Held extends Kept {
  /** The take-over's view of its page, started once (restore or shield, whichever comes first). */
  cdp?: Promise<CdpTakeover | undefined>;
  /** Views the hub counts (its sockets for neko or the CDP bridge). */
  hubViewers: number;
  /** The bridge to the browser's WebAuthn proxy extension (passkey-bridge.ts). */
  passkey?: Promise<PasskeyBridge | undefined>;
  /** Since when no view was open; undefined while one is. */
  unwatchedSince?: number;
  /** Lets go of what hears the sites the person's page goes through ({@link hearVisits}). */
  visits?: Promise<() => void>;
}

const held = new Map<BrowserKey, Held>();

/** A browser's take-overs and hand-backs, one at a time: a take-over asked for while the last one is released starts after its gate opened, and closes it again. */
const turns = makeKeyedLock<BrowserKey>();

/** What the shield tells the hub through: the registry's frames, and a take-over it ended itself, each of this machine. */
export type ShieldPorts = Pick<
  AgentPorts,
  "browsers" | "machineId" | "passkeyQr" | "passkeyStatus" | "shield"
>;

/** The browsers whose passkey bridge failed last, so a streak is said once. */
const passkeyFailing = new Set<BrowserKey>();

const shieldFile = (key: BrowserKey): string =>
  join(browserDir(key), "shield.json");

const keep = (key: BrowserKey, take: Held): Promise<void> => {
  const {
    cdp: _cdp,
    passkey: _p,
    hubViewers: _h,
    unwatchedSince: _u,
    visits: _v,
    ...kept
  } = take;
  return writeStateFile(shieldFile(key), `${JSON.stringify(kept, null, 2)}\n`, {
    mode: 0o600,
  });
};

const why = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Who owns which of `key`'s pages, and the address each was last seen on or taken to, as its gate holds them now. */
const ownedIn = async (
  key: BrowserKey
): Promise<Awaited<ReturnType<Gate["owned"]>>> =>
  (await gateOf(key)?.owned()) ?? { addresses: {}, targets: {} };

const originOf = (url: string | undefined): string | undefined => {
  if (!(url && URL.canParse(url))) {
    return;
  }
  const { origin } = new URL(url);
  return origin === "null" ? undefined : origin;
};

/**
 * A page the person had open while they held the browser, as the daemon's
 * log, or a hand-back's refusal (the panel's line, the log's "was not
 * handed back"), may name it: its origin (scheme, host and port) and
 * nothing past it. The log is read for diagnosis and quoted into reports, and a sign-in's
 * redirect or popup carries its code, state or token in its query or
 * fragment; nothing the person sees reaches it. An address with no origin
 * says its scheme alone (an `about:` page its name too, never a query), so
 * a `data:` page's content stays out as well.
 */
const pageForLog = (url: string): string => {
  if (!URL.canParse(url)) {
    return "an address that does not parse";
  }
  const parsed = new URL(url);
  if (parsed.origin !== "null") {
    return parsed.origin;
  }
  return parsed.protocol === "about:"
    ? `about:${parsed.pathname}`
    : parsed.protocol;
};

interface Page {
  targetId: string;
  url: string;
}

/** A target of Chromium's list that is a page. */
const PAGE_TARGET = z.object({
  targetId: z.string(),
  type: z.literal("page"),
  url: z.string().optional(),
});

/** The browser's pages, as Chromium lists them, its own window's pieces left out. */
const pagesOf = async (link: CdpLink): Promise<Page[]> => {
  const { targetInfos } = await link.call("Target.getTargets");
  return (Array.isArray(targetInfos) ? targetInfos : []).flatMap((info) => {
    const page = PAGE_TARGET.safeParse(info);
    return page.success && !isChromiumUi(page.data.url ?? "")
      ? [{ targetId: page.data.targetId, url: page.data.url ?? "" }]
      : [];
  });
};

/** A navigation-history entry, as Chromium lists it. */
const HISTORY_ENTRY = z.object({ url: z.string().optional() });

/**
 * The page door `workspaceId` has open on `origin`: the one it drove last
 * when it has several there (gate.ts `drivenBy`), else the newest it
 * opened; none when it has none there. A page that shows no site yet (still
 * on its way, or its site did not answer) is on the one it was taken to.
 */
const pageOn = async (
  key: BrowserKey,
  link: CdpLink,
  { origin, workspaceId }: { origin: string; workspaceId: string }
): Promise<string | undefined> => {
  const { addresses, targets: owners } = await ownedIn(key);
  const at = new Map(
    (await pagesOf(link)).map(({ targetId, url }) => [
      targetId,
      originOf(url) ?? originOf(addresses[targetId]),
    ])
  );
  const own = Object.keys(owners).filter(
    (target) => owners[target] === workspaceId && at.get(target) === origin
  );
  const driven = gateOf(key)?.drivenBy(workspaceId);
  return driven && own.includes(driven) ? driven : own.at(-1);
};

/**
 * A browser ask's page once the one it was pinned to is gone. The ask
 * outlives the session's process and the browser's run, either of which
 * takes its pages with it: the pages the door had open again (gate.ts
 * `restore`), and its page on the asked origin is the one. Refused when the
 * door has none there: the agent closed it.
 */
const pageAgain = async (
  key: BrowserKey,
  link: CdpLink,
  { origin, workspaceId }: Pick<BrowserShieldArgs, "origin" | "workspaceId">
): Promise<string> => {
  if (origin && workspaceId) {
    await gateOf(key)?.restore(workspaceId);
    const again = await pageOn(key, link, { origin, workspaceId });
    if (again) {
      return again;
    }
  }
  throw new Error(browserAskWords.pageClosed);
};

/**
 * The page a take-over brings to the front. A browser ask's is the page it
 * was pinned to as it parked ({@link askedPage}), or that page open again
 * ({@link pageAgain}). A take-over from a session's panel
 * (no ask) brings the session's newest page, else keeps the page the view
 * shows now (front-origin.ts). Never the browser's first page as it lists
 * them: that is any tab at all (an extension's, another session's).
 */
const frontPage = async (
  key: BrowserKey,
  link: CdpLink,
  args: Pick<BrowserShieldArgs, "origin" | "targetId" | "workspaceId">
): Promise<string | undefined> => {
  const open = new Set((await pagesOf(link)).map((page) => page.targetId));
  if (args.targetId) {
    return open.has(args.targetId)
      ? args.targetId
      : await pageAgain(key, link, args);
  }
  if (args.workspaceId) {
    const { targets: owners } = await ownedIn(key);
    const own = Object.keys(owners).filter(
      (target) => owners[target] === args.workspaceId && open.has(target)
    );
    const newest = own.at(-1);
    if (newest) {
      return newest;
    }
  }
  const shown = frontTarget(key);
  return shown && open.has(shown) ? shown : undefined;
};

/**
 * A browser ask as it parks (core `BROWSER_PAGE`): the page of `key` that
 * door `workspaceId` has open on `origin` ({@link pageOn}). The
 * ask is pinned to it, so a take-over shows the page the agent asked about
 * whatever tab opens after (a site's pop-up, an extension's page, another
 * session's). A browser asleep is woken first, as the door's browser tool
 * wakes it (gate.ts `wake`), and the pages it had as it last ended, or as
 * the browser's last run ended, open again (gate.ts `restore`). Refused in
 * the agent's words when it has none open there, and in a failed start's
 * own words when the browser does not start.
 */
export const askedPage = async ({
  key,
  origin,
  workspaceId,
}: BrowserPageArgs): Promise<BrowserAskedPage> => {
  const gate = gateOf(key);
  if (!gate) {
    throw new Error(browserAskWords.noBrowser(origin));
  }
  // Asleep, it is woken as the door's browser tool wakes it as it connects
  // (gate.ts `wake`): a delegate reopened after its browser slept asks
  // about the pages it had all the same.
  const failed = await gate.wake(workspaceId).then(
    () => undefined,
    (error: unknown) => error
  );
  const record = await readBrowser(key);
  if (failed !== undefined || record?.state !== "live") {
    throw new Error(record?.why ?? browserAskWords.noBrowser(origin), {
      cause: failed,
    });
  }
  // A door that ended, or whose browser slept, and came back (a delegate's
  // item reopened, in a clone cut again or not) asks about the pages it
  // had: they open again first.
  await gate.restore(workspaceId);
  const link = await CdpLink.open(
    `http://127.0.0.1:${portsOf(record).devtools}`
  ).catch((error: unknown) => {
    throw new Error(browserAskWords.noBrowser(origin), { cause: error });
  });
  try {
    const targetId = await pageOn(key, link, { origin, workspaceId });
    if (!targetId) {
      throw new Error(browserAskWords.noPage(origin));
    }
    return { targetId };
  } finally {
    link.close();
  }
};

/**
 * The daemon's one admin session in each browser's neko, by its container:
 * every login in neko's multiuser provider is a session of its own
 * (`id := fmt.Sprintf("%s-%s", username, token)`), and neko judges a call by
 * the session it comes as (`HostsOnly`: `session.IsHost()`), so the control
 * the admin takes and the clipboard it empties must be one session's.
 */
const admins = new Map<string, string>();

/** One POST to neko's REST as `token`'s session. */
const nekoPost = async (
  record: BrowserRecord,
  token: string,
  path: string,
  body: unknown
): Promise<Response> => {
  const read = await readWithin(NEKO_MS, (signal) =>
    fetch(`http://127.0.0.1:${portsOf(record).http}/api${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal,
    })
  );
  if (read.kind === "unanswered") {
    throw new Error(`neko did not answer ${path} within ${NEKO_MS / 1000} s.`);
  }
  return read.value;
};

/** Calls neko's REST as the daemon's admin session, logged in again only when neko no longer knows it (a new container). */
const neko = async (
  record: BrowserRecord,
  path: string,
  body?: unknown
): Promise<void> => {
  const container = record.container?.id ?? record.key;
  let token = admins.get(container);
  if (!token) {
    token = await nekoLogin(record, "admin");
    admins.set(container, token);
  }
  let response = await nekoPost(record, token, path, body);
  if (response.status === 401) {
    await response.body?.cancel();
    token = await nekoLogin(record, "admin");
    admins.set(container, token);
    response = await nekoPost(record, token, path, body);
  }
  if (!response.ok) {
    throw new Error(
      `neko refused ${path} (HTTP ${response.status}): ${(await response.text()).trim()}`
    );
  }
  await response.body?.cancel();
};

const rowOf = async (key: BrowserKey): Promise<BrowserRow> => {
  const row = (await browserRows()).find((one) => one.key === key);
  if (!row) {
    throw new Error(`${key} has no record on this machine.`);
  }
  return row;
};

/** Writes the record's `takeover` as the shield holds it now, and tells the hub. */
const recordTakeover = async (
  ports: ShieldPorts,
  key: BrowserKey,
  take: Held
) => {
  await changeBrowser(key, (record) => ({
    ...record,
    lastUsedAt: Date.now(),
    takeover: {
      by: take.workspaceId ?? null,
      since: take.since,
      ...(take.requestId ? { requestId: take.requestId } : {}),
    },
  }));
  browsersChanged(ports);
};

/**
 * The take-over's view of its page, on either host: started once, whoever
 * asks first. The page it shows is the address's (a sign-in's popup while
 * it stands).
 */
const viewFor = (
  key: BrowserKey,
  record: BrowserRecord,
  take: Held
): Promise<CdpTakeover | undefined> | undefined => {
  if (!take.targetId) {
    return;
  }
  take.cdp ??= CdpTakeover.start(
    `http://127.0.0.1:${portsOf(record).devtools}`,
    take.targetId
  ).then(
    (view) => {
      view.onShown = (targetId) => setFront(key, targetId);
      return view;
    },
    (error: unknown): undefined => {
      console.warn(
        `[browser] ${key}'s take-over view did not start: ${why(error)}`
      );
    }
  );
  return take.cdp;
};

/** The sign-in `take` was for, when it was one. */
const signInOf = (take: Kept | undefined): SignInTaken | undefined =>
  take?.share && take.requestId && take.workspaceId
    ? {
        origin: take.origin ?? "",
        requestId: take.requestId,
        share: take.share,
        visited: take.visited ?? [],
        workspaceId: take.workspaceId,
      }
    : undefined;

/** Every site the person's page goes through from here kept with the take-over, as it happens, a restart of this daemon included: what a sign-in made in it is on. */
const hearVisits = (
  key: BrowserKey,
  record: BrowserRecord,
  take: Held
): void => {
  if (!take.targetId) {
    return;
  }
  const heard = (origin: string): void => {
    if (take.visited?.includes(origin)) {
      return;
    }
    take.visited = [...(take.visited ?? []), origin];
    keep(key, take).catch((error: unknown) =>
      console.warn(
        `[browser] ${key}: a site its take-over went through was not kept: ${why(error)}`
      )
    );
  };
  take.visits = watchVisits(
    `http://127.0.0.1:${portsOf(record).devtools}`,
    take.targetId,
    heard
  );
  take.visits.catch((error: unknown) =>
    console.warn(
      `[browser] ${key}: the sites its take-over goes through are not heard: ${why(error)}`
    )
  );
};

/** The address of the page the ask is pinned to in `args.key`'s browser, woken when it sleeps, that page open again when it went ({@link frontPage}). */
const askedAddress = async (
  ports: ShieldPorts,
  args: BrowserShieldArgs
): Promise<string> => {
  await startBrowser(ports, { key: args.key });
  const record = await readBrowser(args.key);
  if (!record) {
    throw new Error(`${args.key} has no record on this machine.`);
  }
  const link = await CdpLink.open(
    `http://127.0.0.1:${portsOf(record).devtools}`
  );
  try {
    const targetId = await frontPage(args.key, link, args);
    const page = (await pagesOf(link)).find((one) => one.targetId === targetId);
    return originOf(page?.url) && page ? page.url : (args.origin ?? "");
  } finally {
    link.close();
  }
};

/**
 * Take over: the gate closed, the asking workspace's page in front, control
 * the person's. Sent again for a browser already held, it keeps the
 * take-over as it stands. A sign-in is taken over in the browser of those
 * who keep it ({@link placeOf}), its page open again there.
 */
export const shieldBrowser = async (
  ports: ShieldPorts,
  args: BrowserShieldArgs
): Promise<BrowserRow> => {
  const { key } = args;
  if (!isBrowserKey(key)) {
    throw new Error(`${String(key)} is no browser key.`);
  }
  const place = await placeOf(ports, args);
  return await turns.run(place, () =>
    takeOver(ports, { ...args, key: place }, key)
  );
};

/**
 * What the hub has `args.key`'s browser take or give up of the sign-ins
 * given to every project or to its agent alone (core `BROWSER_SIGN_INS`):
 * never while the person holds it. Its row after, or null when it is gone.
 */
export const carrySignIns = async (
  ports: ShieldPorts,
  args: BrowserSignInsArgs
): Promise<BrowserRow | null> => {
  const { key } = args;
  return await turns.run(key, async () => {
    if (held.has(key)) {
      throw new Error(`${key} is in the person's hands now.`);
    }
    await changeSignIns(ports, args);
    browsersChanged(ports);
    return (await browserRows()).find((row) => row.key === key) ?? null;
  });
};

/** A take-over as it starts, of page `targetId`, which went through `visited` already. */
const newTake = (
  { origin, requestId, signIn, workspaceId }: BrowserShieldArgs,
  targetId: string | undefined,
  visited: readonly string[] = []
): Held => ({
  since: Date.now(),
  hubViewers: 0,
  unwatchedSince: Date.now(),
  ...(workspaceId ? { workspaceId } : {}),
  ...(origin ? { origin } : {}),
  ...(requestId ? { requestId } : {}),
  ...(targetId ? { targetId } : {}),
  ...(signIn ? { share: signIn.share } : {}),
  visited: [...new Set([...(origin ? [origin] : []), ...visited])],
});

/** {@link shieldBrowser}'s work, in the turn of the browser it happens in; `asked`, the one the page was asked about in. */
const takeOver = async (
  ports: ShieldPorts,
  { signIn, ...args }: BrowserShieldArgs,
  asked: BrowserKey
): Promise<BrowserRow> => {
  const { key } = args;
  const standing = held.get(key);
  // One handed back whose release failed is over: this is another.
  const before = standing?.handedBack ? undefined : standing;
  // A sign-in kept by others than those who share the browser its page was
  // asked about in: made ready in their own first.
  const opened =
    signIn &&
    !before &&
    (key !== asked || (await sharesBeyond(key, signIn.share, args.origin)))
      ? await openForSignIn(
          ports,
          { ...args, signIn },
          asked,
          await askedAddress(ports, { ...args, key: asked })
        )
      : undefined;
  // Closed before anything else: no agent reads the page from here on.
  gateOf(key)?.closeAll();
  // A take-over this daemon holds already (sent again) keeps its browser
  // as it runs: it is never started again under the person.
  if (!(before || opened)) {
    await startBrowser(ports, { key });
  }
  const gate = gateOf(key);
  if (!gate) {
    throw new Error(
      `${key}'s gate is not served on this machine, so it could not be closed; nothing was given to the person.`
    );
  }
  gate.closeAll();
  const record = await readBrowser(key);
  if (!record) {
    throw new Error(`${key} has no record on this machine.`);
  }
  // The page to bring forward, found before anything is held: an ask's page
  // closed since it parked refuses the take-over, and the agents have the
  // browser back as they had it.
  const front = before
    ? undefined
    : await (async () => {
        const link = await CdpLink.open(
          `http://127.0.0.1:${portsOf(record).devtools}`
        );
        try {
          const targetId =
            opened?.targetId ?? (await frontPage(key, link, args));
          if (targetId) {
            await link.call("Target.activateTarget", { targetId });
          }
          return targetId;
        } finally {
          link.close();
        }
      })().catch((error: unknown) => {
        // One handed back opens it as its own release ends ({@link release}).
        if (!standing) {
          gate.open();
          browsersChanged(ports);
        }
        throw error;
      });
  const take: Held =
    before ??
    newTake({ ...args, ...(signIn ? { signIn } : {}) }, front, opened?.visited);
  if (!before) {
    dropHandBack(key);
    hearVisits(key, record, take);
  }
  held.set(key, take);
  await keep(key, take);
  await recordTakeover(ports, key, take);
  // The band names the page in front, the one the person sees.
  if (take.targetId) {
    setFront(key, take.targetId);
  }
  // The views watching the page while nobody held it open again on the
  // take-over's own screencast.
  endWatch(key, "The person took the browser over.");
  await viewFor(key, record, take);
  await keep(key, take);
  await recordTakeover(ports, key, take);
  watch(ports);
  watchPasskey(ports, key, take).catch(() => undefined);
  console.info(
    `[browser] ${key} taken over${take.workspaceId ? ` for workspace ${take.workspaceId}` : ""}`
  );
  return rowOf(key);
};

/**
 * The front page made new: what the person typed is gone, and the page is
 * asked for again by GET; answers its origin.
 *
 * The page is cleared first with `about:blank`, which commits inside the
 * browser, no site involved, so nothing typed survives in any field however
 * the site answers (or whether it does): `Page.navigate` answers only once a
 * navigation commits, which for a site's URL waits on its response. The
 * page's own URL is then asked for by GET (never a reload, so a page a form
 * posted to is not posted again), and its answer is the site's to give: the
 * hand-back does not wait on it, and the agent's tool sees it load. A clear
 * that does not commit means the page itself is stuck, and the hand-back
 * fails with what the page was.
 */
const reloadFront = async (
  record: BrowserRecord,
  targetId: string | undefined
): Promise<string | null> => {
  const link = await CdpLink.open(
    `http://127.0.0.1:${portsOf(record).devtools}`
  );
  try {
    const pages = await pagesOf(link);
    const page = pages.find((one) => one.targetId === targetId) ?? pages[0];
    if (!page) {
      return null;
    }
    const session = await link.attach(page.targetId);
    const history = await link.call("Page.getNavigationHistory", {}, session);
    const index =
      typeof history.currentIndex === "number" ? history.currentIndex : -1;
    const current = Array.isArray(history.entries)
      ? HISTORY_ENTRY.safeParse(history.entries[index]).data
      : undefined;
    const url = current?.url ?? page.url;
    if (!url || url === "about:blank") {
      return null;
    }
    await link
      .call("Page.navigate", { url: "about:blank" }, session)
      .catch((error: unknown) => {
        throw new Error(
          `the page at ${pageForLog(url)} did not clear (${why(error)})`,
          { cause: error }
        );
      });
    link.post("Page.navigate", { url }, session);
    return originOf(url) ?? null;
  } finally {
    link.close();
  }
};

/**
 * Hand back: the take-over's view ended (the person's input and layout
 * gone with its DevTools link), the front page loaded again by GET, the
 * clipboard emptied, the gate open; answers the page's origin.
 *
 * On the container host the clipboard is the headful Chromium's own, which
 * a page's copy (a code's Copy button, the person's own copy) fills while
 * the person holds it. neko serves it only to its host (its room routes
 * are `HostsOnly`), so the daemon's admin takes control (`control/take`),
 * empties it, and gives control up again (`control/reset`), leaving nobody
 * hosting. A step that fails is said in the log and answered to the hub,
 * and the gate stays closed: the private period ends only whole.
 *
 * Answers once the person's part is over and kept: nobody holds the browser,
 * and what they signed in to is in its record. Its gate opens after
 * ({@link release}), when its agents have what is theirs, which takes as
 * long as the project has sites; the hub tells the session as it does.
 */
export const handBackBrowser = async (
  ports: ShieldPorts,
  key: BrowserKey
): Promise<BrowserHandback> => {
  if (!isBrowserKey(key)) {
    throw new Error(`${String(key)} is no browser key.`);
  }
  // The daemon's own tries give way to the person's.
  dropHandBack(key);
  const over = Promise.withResolvers<BrowserHandback>();
  turns
    .run(key, () => handBack(ports, key, "person", over.resolve))
    .catch(over.reject);
  return await over.promise;
};

/**
 * {@link handBackBrowser}'s work, in the browser's turn; `said`: how it came
 * to be handed back, the person's Hand back or the daemon's own. `over`
 * hears its answer once the person's part of it is.
 */
const handBack = async (
  ports: ShieldPorts,
  key: BrowserKey,
  said: BrowserHandedBackFrame["why"],
  over: (answer: BrowserHandback) => void = () => undefined
): Promise<void> => {
  const take = held.get(key) ?? (await keptOf(key));
  const record = await readBrowser(key);
  const taken = signInOf(take);
  let origin: string | null = null;
  let sites: string[] = [];
  if (record && take) {
    const step = async <T>(
      what: string,
      work: () => Promise<T>
    ): Promise<T> => {
      try {
        return await work();
      } catch (error) {
        const failure = `${key} was not handed back: ${what} failed (${why(error)}); its gate stays closed.`;
        console.warn(`[browser] ${failure}`);
        throw new Error(failure, { cause: error });
      }
    };
    // The view's DevTools link closed first: the person's input stops,
    // and the layout it set goes with it, so the page the agent gets back
    // is laid out as the desktop's.
    await endView(take);
    origin = await step("loading the page again", () =>
      reloadFront(record, take.targetId)
    );
    if (taken) {
      // Nothing private stands open for a sign-in that was not kept, so it
      // never holds the browser back from the person's agents.
      sites = await keepSignIn(key, taken, origin).catch((error: unknown) => {
        console.warn(
          `[browser] ${key} is handed back without its sign-in kept: ${why(error)}`
        );
        return [];
      });
    }
    if (record.host === "container") {
      await step("taking neko's control to reach its clipboard", () =>
        neko(record, "/room/control/take")
      );
      await step("emptying the clipboard", () =>
        neko(record, "/room/clipboard", { text: "" })
      );
      await step("leaving the browser with no host", () =>
        neko(record, "/room/control/reset")
      );
    }
  }
  const answer: BrowserHandback = {
    key,
    origin,
    ...(take?.requestId ? { requestId: take.requestId } : {}),
    ...(taken
      ? {
          signIn: {
            pages: await pagesNow(ports, taken.workspaceId),
            share: taken.share,
            sites,
          },
        }
      : {}),
  };
  await release(ports, key, answer, said, over);
  console.info(
    `[browser] ${key} handed back${origin ? ` on ${origin}` : ""}, its gate open`
  );
};

/**
 * Ends a take-over's view: its DevTools link closed at once, which takes
 * the person's layout with it, whether Chromium answers or the link is
 * already gone ({@link CdpTakeover.stop} waits on nothing). A view still
 * starting is waited for {@link VIEW_START_MS}; one that has not started
 * by then has had no view attached, so it laid nothing out, and the gate
 * need not wait on it: it is ended as soon as it starts.
 */
const endView = async (take: Held): Promise<void> => {
  take.passkey?.then((opened) => opened?.close()).catch(() => undefined);
  take.passkey = undefined;
  take.visits?.then((letGo) => letGo()).catch(() => undefined);
  take.visits = undefined;
  const starting = take.cdp;
  if (!starting) {
    return;
  }
  // Stopped below: a view opened after this is another.
  take.cdp = undefined;
  const read = await readWithin(VIEW_START_MS, () => starting);
  if (read.kind === "answered") {
    await read.value?.stop();
    return;
  }
  starting.then((view) => view?.stop()).catch(() => undefined);
};

/**
 * Every page of `key`'s browser at its window's own size before the gate
 * opens (own-size.ts): a take-over's link that closed while its sharp
 * picture was being taken, which no stop can rule out (a dropped
 * connection, a daemon that died), leaves the page laid out at the
 * picture's size. Within {@link RESTORE_MS}; a browser that stopped has no
 * page to set right.
 */
const restorePages = async (key: BrowserKey): Promise<void> => {
  const record = await readBrowser(key);
  if (record?.state !== "live") {
    return;
  }
  const read = await readWithin(RESTORE_MS, () =>
    restoreWindows(`http://127.0.0.1:${portsOf(record).devtools}`)
  ).catch((error: unknown) => {
    console.warn(
      `[browser] ${key}'s pages were not set to their windows' size: ${why(error)}`
    );
  });
  if (!read) {
    return;
  }
  if (read.kind === "unanswered") {
    console.warn(
      `[browser] ${key}'s pages were not set to their windows' size within ${RESTORE_MS / 1000} s`
    );
    return;
  }
  const { stuck, again, loaded } = read.value;
  if (stuck.length > 0) {
    // Each page by its origin alone (pageForLog): the restore answers full
    // addresses, and what the person had open stays out of the log.
    const pages = (urls: string[]) =>
      urls.length > 0
        ? `${urls.length} (${urls.map(pageForLog).join(", ")})`
        : "none";
    console.info(
      `[browser] ${key}: off their window's size after the take-over: ${pages(stuck)}; moved again: ${again.length > 0 ? `${again.length} (${again.map((one) => `${pageForLog(one.url)}, ${one.moves} moves`).join("; ")})` : "none"}; loaded again: ${pages(loaded)}`
    );
  }
};

/**
 * The one place a take-over ends: the hub told, the gate open, and the
 * take-over forgotten here and in the browser's dir. The hand-back is told
 * first, whoever ended it (`said`): it carries the page's origin, which the
 * record's frame does not, and ends the passkey QR and the scan for the
 * phone's advert. The record is cleared next, which is the end of the
 * person's part (`over`), and the gate opened once its agents have what is
 * theirs, so its last frame says the browser is the agents' again (core
 * `BrowserRow` `closed`), and the hub tells the ask's session then. Until
 * the record is cleared it is kept as handed back: a step that fails, or a
 * daemon that restarts in between, leaves the gate closed and the watch to
 * finish it ({@link watchOnce}). The take-over's view is
 * ended and every page set to its window's size before the gate opens,
 * whichever way it ends: the layout its DevTools link set dies with the
 * link, a page a cut link left at its sharp picture's size is set right,
 * and no agent meets the person's. A sign-in's agents have it, and no
 * other does, before the gate opens: the record says nobody holds the
 * browser first, which lets what is due reach the asker's own
 * (sign-in-browsers.ts `bringToAsker`).
 */
const release = async (
  ports: ShieldPorts,
  key: BrowserKey,
  answer: BrowserHandback,
  said: BrowserHandedBackFrame["why"],
  over: (answer: BrowserHandback) => void = () => undefined
): Promise<void> => {
  const take = held.get(key);
  tellHub(ports, answer, said);
  if (take) {
    take.handedBack = true;
    await keep(key, take);
    await endView(take);
  }
  await restorePages(key);
  passkeyFailing.delete(key);
  setFront(key, null);
  const taken = signInOf(take);
  if (taken && said === "stopped") {
    await forsakeSignIn(key, taken);
  }
  await changeBrowser(key, (record) =>
    // One that stopped has none: the registry cleared it.
    record.takeover
      ? { ...record, lastUsedAt: Date.now(), takeover: null }
      : record
  );
  held.delete(key);
  // One left behind is let go at the next start ({@link restoreShields}).
  await rm(shieldFile(key), { force: true }).catch((error: unknown) =>
    console.warn(
      `[browser] ${key}'s ended take-over was not let go: ${why(error)}`
    )
  );
  browsersChanged(ports);
  over(answer);
  if (said !== "stopped") {
    await bringToAsker(ports, key, taken).catch((error: unknown) =>
      console.warn(
        `[browser] ${key}: its project's sign-ins were not brought to its agent's own browser; they are as it next starts: ${why(error)}`
      )
    );
  }
  gateOf(key)?.open(take?.workspaceId);
  browsersChanged(ports);
  if (taken) {
    await closeSignInPage(ports, key, taken).catch((error: unknown) =>
      console.warn(
        `[browser] ${key}: the page its sign-in was made on was not closed: ${why(error)}`
      )
    );
  }
  // Work let go: the other agents' own browsers are brought it one by one.
  spreadToOwn(ports, key, take?.visited ?? []).catch((error: unknown) =>
    console.warn(
      `[browser] ${key}: its sign-in did not reach its agents' own browsers: ${why(error)}`
    )
  );
};

const keptOf = async (key: BrowserKey): Promise<Held | undefined> => {
  const kept = await readRecord(shieldFile(key), KeptSchema).catch(
    () => undefined
  );
  return kept ? { ...kept, hubViewers: 0 } : undefined;
};

/** How many views of `key`'s take-over the hub counts now. */
export const browserViewers = (key: BrowserKey, count: number): void => {
  const take = held.get(key);
  if (take) {
    take.hubViewers = Math.max(0, count);
  }
};

/**
 * A view of a browser (the machine's preview listener's
 * `/__cawco/browser/<key>/cdp`): while the person holds it, the take-over's
 * frames and their input onto the page, on either host; while nobody does,
 * the local host's page in front's frames alone, its input dropped
 * (cdp-watch.ts), the container host's being neko's. Closed as handed back
 * where a take-over just ended and the screen has yet to hear so; undefined
 * when a take-over's view did not start, and when a local `key` is not live
 * or shows no page.
 */
export const cdpView = async (
  key: BrowserKey,
  viewer: CdpViewer
): Promise<
  { input: (text: string) => void; leave: () => void } | undefined
> => {
  const handedBack = () => {
    viewer.close(
      BROWSER_VIEW_HANDED_BACK,
      "The person handed the browser back."
    );
    return { input: () => undefined, leave: () => undefined };
  };
  const take = held.get(key);
  if (!take) {
    const record = await readBrowser(key);
    if (record?.host === "container") {
      return handedBack();
    }
    if (record?.state !== "live") {
      return;
    }
    const leave = await watchView(
      key,
      `http://127.0.0.1:${portsOf(record).devtools}`,
      viewer
    );
    return leave ? { input: () => undefined, leave } : undefined;
  }
  const cdp = take.handedBack ? undefined : await take.cdp;
  if (!cdp) {
    // A view that did not start, or a take-over with no page, is a failure
    // the screen says; one that ended ({@link endView}) was handed back.
    const failed = !take.handedBack && (take.cdp || !take.targetId);
    return failed ? undefined : handedBack();
  }
  const leave = await cdp.attach(viewer);
  return {
    input: (text) => {
      const input = cdpInputOf(text);
      if (input) {
        cdp
          .input(input)
          .catch((error: unknown) =>
            console.warn(
              `[browser] ${key}: an input did not land: ${why(error)}`
            )
          );
      }
    },
    leave,
  };
};

/** The count of every take-over's views, every {@link WATCH_MS} while one stands ({@link watch}); its stop. */
let watching: (() => void) | undefined;

/** Counts every take-over's views; one unwatched for two minutes, one handed back whose release did not finish, or one whose browser stopped, is handed back. */
const watch = (ports: ShieldPorts): void => {
  watching ??= every(
    "take-over watch",
    WATCH_MS,
    fromPromise(() => watchOnce(ports)),
    (error) => `[browser] take-overs not counted: ${why(error)}`
  );
};

const watchOnce = async (ports: ShieldPorts): Promise<void> => {
  if (held.size === 0 && watching) {
    watching();
    watching = undefined;
    return;
  }
  const now = Date.now();
  for (const [key, take] of held) {
    // Being taken or released now.
    if (turns.isBusy(key)) {
      continue;
    }
    const record = await readBrowser(key);
    // The browser stopped (Stop, its machine, its container), and the
    // registry cleared its take-over: answered as a hand-back with no page.
    if (!record?.takeover) {
      dropHandBack(key);
      await turns.run(key, () =>
        release(
          ports,
          key,
          {
            key,
            origin: null,
            ...(take.requestId ? { requestId: take.requestId } : {}),
          },
          "stopped"
        )
      );
      continue;
    }
    if (take.handedBack) {
      if (!handBacks.has(key)) {
        console.info(`[browser] ${key}: its hand-back did not finish: resumed`);
        handBacks.set(key, runFork(handBackItself(ports, key, "person")));
      }
      continue;
    }
    // While the take-over stands, its browser's WebAuthn ceremonies are bridged.
    watchPasskey(ports, key, take).catch(() => undefined);
    const views = Math.max(take.hubViewers, (await take.cdp)?.viewers ?? 0);
    if (views > 0) {
      take.unwatchedSince = undefined;
      // A view came back: the daemon's own hand-back stops trying.
      dropHandBack(key);
      continue;
    }
    take.unwatchedSince ??= now;
    if (
      now - take.unwatchedSince < TAKEOVER_UNWATCHED_MS ||
      handBacks.has(key)
    ) {
      continue;
    }
    console.info(
      `[browser] ${key}: no view of its take-over for ${TAKEOVER_UNWATCHED_MS / 60_000} minutes: handed back`
    );
    handBacks.set(key, runFork(handBackItself(ports, key, "unwatched")));
  }
};

/**
 * The daemon's own hand-back of `key`, unwatched, or the person's that did
 * not finish: a step that fails leaves
 * the gate closed (handBackBrowser says which), and it is tried again on
 * {@link HAND_BACK}, or, past its tries, given up ({@link giveUpHandBack}).
 */
const handBackItself = (
  ports: ShieldPorts,
  key: BrowserKey,
  said: "person" | "unwatched"
) =>
  Effect.retryOrElse(
    fromPromise(() => turns.run(key, () => handBack(ports, key, said))),
    backoffSchedule(HAND_BACK).pipe(
      Schedule.tap(({ duration }) =>
        Effect.logInfo(
          `[browser] ${key}: its hand-back is tried again in ${Math.round(Duration.toMillis(duration) / 1000)} s`
        )
      )
    ),
    (error, tries) =>
      fromPromise(() =>
        giveUpHandBack(ports, key, tries.tries, tries.failingMs, error.cause)
      )
  ).pipe(
    Effect.asVoid,
    // Its end, however it ended, lets the next count start another.
    Effect.ensuring(
      Effect.withFiber((fiber) =>
        Effect.sync(() => {
          if (handBacks.get(key) === fiber) {
            handBacks.delete(key);
          }
        })
      )
    )
  );

/**
 * A hand-back given up: the browser does not answer the steps that end the
 * private period (its page loaded again, its clipboard emptied), so it is
 * stopped, which ends the take-over the one other way it ends (the record's
 * take-over cleared, the watch's next count releases it and opens the gate)
 * and leaves nothing the person typed in a running browser. Its record says
 * why, in the person's words, on the browser's view; the view and the next
 * agent connection start it again, as they start any browser at rest.
 */
const giveUpHandBack = async (
  ports: ShieldPorts,
  key: BrowserKey,
  tries: number,
  failingMs: number,
  error: unknown
): Promise<void> => {
  handBacks.delete(key);
  const seconds = Math.round(failingMs / 1000);
  console.warn(
    `[browser] ${key}: its hand-back failed ${tries} times over ${seconds} s (${why(error)}); given up, and the browser is stopped`
  );
  try {
    await stopBrowser(ports, key);
    await changeBrowser(key, (record) =>
      record.state === "asleep"
        ? {
            ...record,
            state: "failed",
            why: browserFaultWords.handBackGaveUp,
            handBackGaveUp: true,
          }
        : record
    );
    browsersChanged(ports);
  } catch (stopped) {
    console.warn(
      `[browser] ${key} did not stop after its hand-back gave up: ${why(stopped)}`
    );
  }
};

/**
 * The take-over's passkey bridge (passkey-bridge.ts), opened as the
 * take-over starts, and again at a count once it closed or where it did not
 * open: what its browser's row then says of passkeys follows
 * (browsers.ts `notePasskeys`). Each QR it makes for a WebAuthn ceremony goes
 * to the hub as a `passkey_qr` frame.
 */
const watchPasskey = async (
  ports: ShieldPorts,
  key: BrowserKey,
  take: Held
): Promise<void> => {
  // One count's bridge is still opening: this count leaves it be.
  if (passkeyBusy.has(key)) {
    return;
  }
  passkeyBusy.add(key);
  try {
    await openPasskeyBridge(ports, key, take);
  } finally {
    passkeyBusy.delete(key);
  }
};

/** The browsers whose passkey bridge is being opened now. */
const passkeyBusy = new Set<BrowserKey>();

const openPasskeyBridge = async (
  ports: ShieldPorts,
  key: BrowserKey,
  take: Held
): Promise<void> => {
  const { machineId, passkeyQr, passkeyStatus } = ports;
  const said = (error: unknown): void => {
    if (!passkeyFailing.has(key)) {
      passkeyFailing.add(key);
      console.info(`[browser] ${key}: passkey bridge: ${why(error)}`);
    }
  };
  // None yet, one that failed to open, or one whose browser connection closed.
  const current = await take.passkey;
  if (current && !current.closed) {
    return;
  }
  const record = await readBrowser(key);
  if (!record) {
    return;
  }
  take.passkey = readyPasskeys(key)
    .then(() =>
      PasskeyBridge.open(`http://127.0.0.1:${portsOf(record).devtools}`, {
        front: () => frontTarget(key),
        onFail: said,
        onQr: (qr) => {
          passkeyFailing.delete(key);
          passkeyQr({ kind: "passkey_qr", machineId, key, ...qr });
          console.info(`[browser] ${key}: passkey QR for ${qr.rpOrigin}`);
        },
        onStatus: (status) =>
          passkeyStatus({ kind: "passkey_status", key, status }),
      })
    )
    .then(
      (bridge) => {
        notePasskeys(ports, key);
        return bridge;
      },
      (error: unknown): undefined => {
        said(error);
        notePasskeys(ports, key, error);
      }
    );
  const opened = await take.passkey;
  // The take-over ended while the bridge opened: endView let it go already.
  if (opened && held.get(key) !== take) {
    opened.close();
  }
};

/**
 * A phone's advert relayed to this machine for `key`: true when the
 * take-over's passkey bridge has a ceremony that owns it.
 */
export const heardPasskeyAdvert = async (
  key: BrowserKey,
  serviceData: Buffer
): Promise<boolean> =>
  (await held.get(key)?.passkey)?.advert(serviceData) ?? false;

/** A passkey on the person's own computer answered request `ceremony` of `key`'s take-over: its page is signed in, or why the answer was not taken. */
export const answerPasskey = async ({
  answer,
  ceremony,
  key,
}: BrowserPasskeyAnswerArgs): Promise<void> => {
  const bridge = await held.get(key)?.passkey;
  if (!bridge) {
    throw new Error(passkeyHereWords.failed.over);
  }
  await bridge.answer(ceremony, answer);
};

/** The person closed `key`'s passkey card: its page hears a refusal, and every screen and scan the end. */
export const refusePasskey = async (key: BrowserKey): Promise<void> => {
  (await held.get(key)?.passkey)?.refuse();
};

onFrontMoved((key) => {
  held
    .get(key)
    ?.passkey?.then((bridge) => bridge?.frontMoved())
    .catch(() => undefined);
});

/**
 * Every take-over's passkey ceremony, or that it has none, told to the hub
 * again as the machine registers: a hub that restarted knows of no
 * ceremony, and one this machine ended while its line was down still shows.
 */
export const replayPasskeys = (): void => {
  for (const take of held.values()) {
    take.passkey?.then((bridge) => bridge?.say()).catch(() => undefined);
  }
};

const tellHub = (
  { machineId, shield }: ShieldPorts,
  answer: BrowserHandback,
  said: BrowserHandedBackFrame["why"]
): void => {
  shield({
    kind: "browser_handback",
    machineId,
    key: answer.key,
    origin: answer.origin,
    ...(answer.requestId ? { requestId: answer.requestId } : {}),
    ...(answer.signIn ? { signIn: answer.signIn } : {}),
    why: said,
  });
};

/**
 * The daemon starting: every browser its records say is taken over is held
 * again (its `shield.json`, else what its record's `takeover` says), with
 * its view of its page started again, until the person hands back.
 * Its gate starts closed: the registry closes a gate it makes for a record
 * that holds a take-over (browsers.ts `gateFor`). A browser that stopped
 * meanwhile has its take-over released by the watch. An agent's own that was
 * being brought its project's sign-ins as the last daemon ended is brought
 * them now (browsers.ts `bringNow`).
 */
export const restoreShields = async (ports: ShieldPorts): Promise<void> => {
  const keys: BrowserKey[] = [];
  for (const record of await allBrowsers()) {
    const kept = await keptOf(record.key);
    if (!record.takeover) {
      if (kept) {
        await rm(shieldFile(record.key), { force: true });
      }
      bringNow(ports, record.key).catch((error: unknown) =>
        console.warn(
          `[browser] ${record.key} was not brought its project's sign-ins; it is as it next starts: ${why(error)}`
        )
      );
      continue;
    }
    const { by, since, requestId } = record.takeover;
    const take: Held = {
      since,
      ...(by ? { workspaceId: by } : {}),
      ...(requestId ? { requestId } : {}),
      ...kept,
      hubViewers: 0,
      unwatchedSince: Date.now(),
    };
    held.set(record.key, take);
    keys.push(record.key);
    // Handed back as the last daemon ended: the watch finishes it.
    if (take.handedBack) {
      continue;
    }
    if (take.targetId) {
      setFront(record.key, take.targetId);
    }
    viewFor(record.key, record, take);
    hearVisits(record.key, record, take);
    watchPasskey(ports, record.key, take).catch(() => undefined);
  }
  if (keys.length === 0) {
    return;
  }
  console.info(
    `[browser] held privately across the restart: ${keys.join(", ")}`
  );
  watch(ports);
};
