/**
 * Whose browser a sign-in is made in (core `SignInShare`). The person picks
 * who keeps a sign-in on its ask, before they take the browser over, so it
 * is made where those alone reach it, and nothing is moved out of a shared
 * browser afterwards:
 *
 * - its project: the project's browser, as any take-over.
 * - the asking agent alone: a browser of that agent's own (`agent:<door>`),
 *   on a profile of its own. Its door leads there from the take-over on
 *   (gate.ts `keyOfWorkspace`) and nowhere else: its pages in the project's
 *   browser close and open again there. A later ask to keep one to itself
 *   uses the same browser. It is removed as the chat ends for good.
 * - every project: a browser made for this one sign-in (`signin:<ask>`),
 *   which no door leads to. Once handed back, the hub reads what the person
 *   signed in to ({@link readForHub}), carries it to every browser
 *   ({@link putSignIn}) and removes this one.
 *
 * Either of the last two starts with nothing of the project's in it. A copy
 * would share a site's session id with the project's browser, and a site
 * that keeps that id through a sign-in signs both in at once: found on a toy
 * site (2026-12-26), where a sign-in changed no cookie at all, so what it
 * changed could not be told, nor taken out again. For the same reason a
 * later sign-in in an agent's own browser first clears the copies it holds.
 * An open page of another agent also goes on running through a take-over and
 * reads what the person's session answers, which only another browser stops.
 *
 * What an agent's own browser needs of the project's other sign-ins is
 * copied in at the hand-back (browsers.ts `bringDue`), never a site the
 * agent holds alone; a sign-in made on the project later is copied in then.
 *
 * What a sign-in is on is the sites the person's own page went through
 * (visits.ts) that kept anything: the one asked for, and an identity
 * provider they passed through.
 *
 * A take-over that ends with no hand-back (the browser stopped, or the agent
 * did) leaves the sign-in where it was made, so never wider than the pick:
 * an agent's own stays its own, and one meant for every project is dropped
 * with its browser, its agent told to ask again.
 */
import type {
  BrowserKey,
  BrowserShieldArgs,
  BrowserSignInsArgs,
  CarriedSignIn,
  SignInShare,
} from "@cawco/core/browser";
import { BROWSER_SLOTS, SignInPageMoved, sharersOf } from "@cawco/core/browser";
import { lookUntil } from "@cawco/core/effect/poll";
import { signInShareWords } from "@cawco/core/words/asks";
import { namedAndMore } from "@cawco/providers/names";
import { z } from "zod";
import { runPromise } from "../daemon-runtime";
import { fromPromise } from "../rejected";
import {
  type BrowserPorts,
  bringNow,
  dueOf,
  endBare,
  keepBare,
  ownBrowsersOf,
  removeBrowser,
  startBrowser,
  stopBrowser,
} from "./browsers";
import { CdpLink } from "./cdp-takeover";
import {
  gateOf,
  keyOfWorkspace,
  leaveOwnBrowser,
  moveDoor,
  sharedKeyOf,
} from "./gate";
import {
  clearSignIns,
  keepSessionCookies,
  readSignIns,
  siteOfOrigin,
  sitesWithCookies,
  storesOf,
  writeSignIns,
} from "./sign-ins";
import {
  agentKey,
  type BrowserRecord,
  changeBrowser,
  doorOf,
  endBrowser,
  type HeldSignIn,
  isSignInKey,
  NoBrowserPlace,
  portsOf,
  readBrowser,
  sitesHeld,
} from "./state";
import { watchVisits } from "./visits";

const why = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const devtoolsAt = (record: BrowserRecord): string =>
  `http://127.0.0.1:${portsOf(record).devtools}`;

/** `key`'s record, which a step here just saw. */
const recordOf = async (key: BrowserKey): Promise<BrowserRecord> => {
  const record = await readBrowser(key);
  if (!record) {
    throw new Error(`${key} has no record on this machine.`);
  }
  return record;
};

/** The browser a take-over happens in: the one a sign-in's keepers alone reach, else the one asked about. */
export const placeOf = async (
  ports: BrowserPorts,
  { key, requestId, signIn, workspaceId }: BrowserShieldArgs
): Promise<BrowserKey> => {
  if (!signIn) {
    return key;
  }
  if (!(requestId && workspaceId)) {
    throw new Error("A sign-in is made for the ask of a session.");
  }
  const places: Record<SignInShare, () => BrowserKey | Promise<BrowserKey>> = {
    agent: () => agentKey(workspaceId),
    everyone: () => `signin:${requestId}`,
    project: () => sharedKeyOf(workspaceId, ports.machineId),
  };
  return await places[signIn.share]();
};

/** Whether `key`'s browser shares what it holds of `origin`'s site with anyone who will not keep a sign-in made there for `share`: an agent's own holds its project's copies, a project's what was given to every project. */
export const sharesBeyond = async (
  key: BrowserKey,
  share: SignInShare,
  origin = ""
): Promise<boolean> =>
  share === "agent" ||
  sitesHeld(await readBrowser(key), "everyone").has(siteOfOrigin(origin));

/** How long a page opened again has to come up before the person is shown it as it is. */
const COMES_UP_MS = 15_000;
const LOOK_MS = 250;

/** Where a page stands: its origin, and whether it has loaded. */
const Standing = z.object({
  result: z.object({ value: z.tuple([z.string(), z.boolean()]) }),
});

/** A page opened again for a sign-in, and the sites it went through as it came up. */
interface Opened {
  landed: string | null;
  targetId: string;
  visited: string[];
}

/**
 * `url` opened in a window of its own of the Chromium at `devtools`, and
 * where it came up: loaded, and on one origin for two looks running, since a
 * page can send itself on once its script runs.
 */
const openAt = async (
  devtools: string,
  url: string,
  own: (targetId: string) => void
): Promise<Opened> => {
  const link = await CdpLink.open(devtools);
  const visited = new Set<string>();
  let letGo: (() => void) | undefined;
  try {
    const { targetId } = await link.call("Target.createTarget", {
      url: "about:blank",
      newWindow: true,
    });
    if (typeof targetId !== "string") {
      throw new Error("The browser opened no page to sign in on.");
    }
    own(targetId);
    letGo = await watchVisits(devtools, targetId, (at) => visited.add(at));
    const session = await link.attach(targetId);
    link.post("Page.navigate", { url }, session);
    let before = "";
    const looked = await runPromise(
      lookUntil(
        { every: LOOK_MS, deadlineMs: COMES_UP_MS },
        fromPromise(async () => {
          const answer = await link
            .call(
              "Runtime.evaluate",
              {
                expression:
                  '[location.origin, document.readyState === "complete" && location.href !== "about:blank"]',
                returnByValue: true,
              },
              session
            )
            .catch(() => undefined);
          const read = Standing.safeParse(answer).data?.result.value;
          const [origin, loaded] = read ?? ["", false];
          const still = loaded && origin === before;
          before = loaded ? origin : "";
          return still ? origin : undefined;
        })
      )
    );
    const origin = looked.kind === "found" ? looked.value : before;
    return {
      targetId,
      // Chromium's own error page is on no origin.
      landed: origin && origin !== "null" ? origin : null,
      visited: [...visited],
    };
  } finally {
    letGo?.();
    link.close();
  }
};

/** Page `targetId` of the Chromium at `devtools` closed. */
const closePage = async (devtools: string, targetId: string): Promise<void> => {
  const link = await CdpLink.open(devtools);
  try {
    await link.call("Target.closeTarget", { targetId });
  } finally {
    link.close();
  }
};

/**
 * `record`'s browser rid of what it shares with anyone who will not keep the
 * sign-in on `site`, before it is made there: in an agent's own, every copy
 * it holds (brought again after, {@link BrowserRecord.due}); in a project's,
 * its copy of one given to every project on that very site. An identity
 * provider given to every project stays there for the person to use.
 * Answers how what went comes back when the sign-in is not made after all.
 */
const unshared = async (
  ports: BrowserPorts,
  record: BrowserRecord,
  site: string
): Promise<() => Promise<unknown>> => {
  const { key } = record;
  if (doorOf(key)) {
    const own = sitesHeld(record, "agent");
    await keepBare(key);
    await clearSignIns(devtoolsAt(record), {
      site: (one) => !own.has(one),
      origins: record.copied ?? [],
    });
    await changeBrowser(key, ({ copied: _copied, ...now }) => ({
      ...now,
      due: "all",
      // The hub gives them again once the person lets go of this browser.
      signIns: now.signIns?.filter((one) => one.share === "agent"),
    }));
    // One made for this sign-in has no agent yet to miss them.
    return () => {
      endBare(key);
      return own.size > 0 ? bringNow(ports, key) : Promise.resolve();
    };
  }
  if (!sitesHeld(record, "everyone").has(site)) {
    return () => Promise.resolve();
  }
  await clearSignIns(devtoolsAt(record), {
    site: (one) => one === site,
    origins: (record.signIns ?? []).flatMap((one) => one.origins),
  });
  await changeBrowser(key, (now) => ({
    ...now,
    signIns: now.signIns?.map((one) => ({
      ...one,
      sites: one.sites.filter((held) => held !== site),
    })),
  }));
  // Named no longer, each is given again by the hub, whole.
  return () =>
    changeBrowser(key, (now) => ({
      ...now,
      signIns: now.signIns?.filter(
        ({ id }) =>
          !record.signIns?.some(
            (one) => one.id === id && one.sites.includes(site)
          )
      ),
    }));
};

/** What a sign-in's take-over starts from: the page, and the origins it went through already. */
export interface SignInPage {
  targetId: string;
  visited: string[];
}

/**
 * Sign-in `args` made ready in `args.key`, another browser than `asked`, the
 * one its page is open in, or the agent's own again: that browser started,
 * its gate closed, rid of what it shares ({@link unshared}), and the page
 * open there again on `url`. A page that comes up on another origin than the
 * asked one is told ({@link SignInPageMoved}), and any failure leaves the
 * agents what they had: the browser's gate open, its copies due again. A
 * browser made for this stays up a while, for the person to go on with
 * (browsers.ts `removeOver`).
 */
export const openForSignIn = async (
  ports: BrowserPorts,
  args: BrowserShieldArgs,
  asked: BrowserKey,
  url: string
): Promise<SignInPage> => {
  const { key, origin = "", requestId = "", signIn, workspaceId = "" } = args;
  const { relay } = (await readBrowser(asked)) ?? {};
  await startBrowser(ports, { key, ...(relay ? { relay } : {}) }).catch(
    async (error: unknown) => {
      if (error instanceof NoBrowserPlace) {
        const shared = await sharedKeyOf(workspaceId, ports.machineId);
        throw new Error(
          signInShareWords.noPlace(BROWSER_SLOTS, sharersOf(shared)),
          { cause: error }
        );
      }
      throw error;
    }
  );
  const gate = gateOf(key);
  gate?.closeAll();
  const record = await recordOf(key);
  const devtools = devtoolsAt(record);
  let page: Opened;
  let undo = (): Promise<unknown> => Promise.resolve();
  try {
    undo = await unshared(ports, record, siteOfOrigin(origin));
    page = await openAt(devtools, url, (targetId) => {
      if (!isSignInKey(key)) {
        gate?.give(targetId, workspaceId, url);
      }
    });
    if (page.landed !== origin && !signIn?.moved) {
      await closePage(devtools, page.targetId);
      throw new SignInPageMoved(page.landed);
    }
  } catch (error) {
    await undo();
    gate?.open();
    throw error;
  }
  if (doorOf(key)) {
    const made: HeldSignIn = {
      id: requestId,
      origin,
      origins: [origin],
      share: "agent",
      sites: [siteOfOrigin(origin)],
      since: Date.now(),
    };
    await changeBrowser(key, (now) => ({
      ...now,
      signIns: withSignIn(now.signIns, made),
    }));
    if (asked !== key) {
      await moveDoor(workspaceId, asked, key, url);
    }
  }
  return page;
};

/** A sign-in's take-over: its ask, who keeps it, and every origin the person's page went through. */
export interface SignInTaken {
  origin: string;
  requestId: string;
  share: SignInShare;
  visited: readonly string[];
  workspaceId: string;
}

/** `entries` with `made` in place of what any other held of its sites. */
const withSignIn = (
  entries: readonly HeldSignIn[] | undefined,
  made: HeldSignIn
): HeldSignIn[] => [
  ...(entries ?? [])
    .filter((one) => one.id !== made.id)
    .map((one) => ({
      ...one,
      sites: one.sites.filter((site) => !made.sites.includes(site)),
    }))
    // One given to every project stays named with no site left, so the hub
    // does not give it again.
    .filter((one) => one.share === "everyone" || one.sites.length > 0),
  made,
];

/**
 * What came of sign-in `taken`, made in `key`'s browser, before its gate
 * opens: the sites it is on, none when nothing was signed in. `ended`, the
 * page's origin as it was handed back, is what they signed in to; the asked
 * one when no page was in front. Any other site they passed through (an
 * identity provider's, the asked page's own when it was one), and one an
 * earlier sign-in of the browser is on stays that one's.
 *
 * The sites are named by the browser's cookies, with the one they ended on
 * whatever it keeps its sign-in in: naming them opens no page. A browser
 * that does not answer has every site they went through named, so each can
 * still be taken back, and is handed back all the same.
 */
export const keepSignIn = async (
  key: BrowserKey,
  { origin, requestId, share, visited: went }: SignInTaken,
  ended: string | null
): Promise<string[]> => {
  const record = await recordOf(key);
  const devtools = devtoolsAt(record);
  const visited = [...new Set([...went, ...(ended ? [ended] : [])])];
  const through = [...new Set(visited.map(siteOfOrigin))];
  const cookied = await sitesWithCookies(devtools).catch((error: unknown) => {
    console.warn(
      `[browser] ${key}: which sites its sign-in is on was not read, so every one it went through is named: ${why(error)}`
    );
    return new Set(through);
  });
  const asked = siteOfOrigin(origin);
  const signedIn = ended ? siteOfOrigin(ended) : asked;
  const sites = through.filter(
    (site) => cookied.has(site) || (ended && site === signedIn)
  );
  const earlier = sitesHeld(
    { signIns: record.signIns?.filter((one) => one.id !== requestId) },
    "agent"
  );
  const made: HeldSignIn = {
    id: requestId,
    origin,
    origins: visited,
    own: [signedIn],
    share,
    // What they signed in to named first, as the person is shown it.
    sites: [signedIn, ...sites.filter((site) => site !== signedIn)].filter(
      (site) =>
        sites.includes(site) &&
        (site === asked ||
          (share === "project" ? site === signedIn : !earlier.has(site)))
    ),
    since: Date.now(),
  };
  await changeBrowser(key, (now) => ({
    ...now,
    signIns:
      made.sites.length > 0
        ? withSignIn(now.signIns, made)
        : now.signIns?.filter((one) => one.id !== requestId),
  }));
  if (sites.length > 0) {
    await keepSessionCookies(devtools).catch((error: unknown) =>
      console.warn(
        `[browser] ${key}: a sign-in kept in session cookies goes as its browser ends: ${why(error)}`
      )
    );
  }
  const door = doorOf(key);
  const holds = sitesHeld(await recordOf(key), share).size > 0;
  if (door && !holds) {
    await leaveOwnBrowser(door);
  } else if (isSignInKey(key) && !holds) {
    await endBrowser(key);
  }
  return sites;
};

/** The origins of the pages agent door `door` has, in the one browser it reaches now: what its hand-back names. */
export const pagesNow = async (
  ports: BrowserPorts,
  door: string
): Promise<string[]> => {
  const gate = gateOf(await keyOfWorkspace(door, ports.machineId));
  const pages = (await gate?.pagesKept(door)) ?? [];
  return [...new Set(pages.map((page) => new URL(page).origin))];
};

/**
 * A take-over of `key` ended with its browser stopped, no hand-back: what
 * the person did there may be half done. One meant for every project goes
 * with its browser; an agent's own keeps the sites the person's page went
 * through as its own.
 */
export const forsakeSignIn = async (
  key: BrowserKey,
  { requestId, share, visited }: SignInTaken
): Promise<void> => {
  endBare(key);
  if (share === "everyone") {
    await endBrowser(key);
    return;
  }
  if (share === "agent") {
    await changeBrowser(key, (now) => ({
      ...now,
      signIns: now.signIns?.map((one) =>
        one.id === requestId
          ? {
              ...one,
              origins: [...new Set([...one.origins, ...visited])],
              sites: [...new Set([...one.sites, ...visited.map(siteOfOrigin)])],
            }
          : one
      ),
    }));
  }
};

/**
 * `key` is nobody's to hold any more, its gate still closed: an agent's own
 * browser is brought its project's sign-ins, and a sign-in made on the
 * project reaches the asker's own browser, so its agent goes on signed in.
 */
export const bringToAsker = async (
  ports: BrowserPorts,
  key: BrowserKey,
  taken: SignInTaken | undefined
): Promise<void> => {
  if (doorOf(key)) {
    endBare(key);
    await bringNow(ports, key);
  } else if (taken?.share === "project") {
    await dueOf(ports, agentKey(taken.workspaceId), taken.visited);
  }
};

/**
 * `key`'s browser is its agents' again, after a take-over whose page went
 * through `visited`. What the person signed in to in a browser agents share
 * is every one's of them, whoever asked or no one, so each one's own browser
 * is brought it, and what waited for the person to let go of this one.
 */
export const spreadToOwn = async (
  ports: BrowserPorts,
  key: BrowserKey,
  visited: readonly string[]
): Promise<void> => {
  for (const { key: own, due } of await ownBrowsersOf(ports, key)) {
    if (visited.length > 0 || due) {
      await dueOf(ports, own, visited).catch((error: unknown) =>
        console.warn(
          `[browser] ${own} was not brought ${key}'s sign-in; it is as it next starts: ${why(error)}`
        )
      );
    }
  }
};

/** The page a sign-in kept by its project was made on closed in `key`'s browser, where its asker's door leads to its own. */
export const closeSignInPage = async (
  ports: BrowserPorts,
  key: BrowserKey,
  { share, workspaceId }: SignInTaken
): Promise<void> => {
  if (
    share === "project" &&
    (await keyOfWorkspace(workspaceId, ports.machineId)) !== key
  ) {
    await gateOf(key)?.forget(workspaceId, false);
  }
};

/** The sign-in `key`'s browser was made for, whole, as the hub asks for it (core `BROWSER_SIGN_IN_READ`). */
export const readForHub = async (
  ports: BrowserPorts,
  key: BrowserKey
): Promise<CarriedSignIn> => {
  const [made] = (await readBrowser(key))?.signIns ?? [];
  if (!(made && isSignInKey(key))) {
    throw new Error(`${key} holds no sign-in to carry.`);
  }
  await startBrowser(ports, { key });
  const { uncarried, ...carried } = await readSignIns(
    devtoolsAt(await recordOf(key)),
    { site: (site) => made.sites.includes(site), origins: made.origins }
  );
  if (uncarried.length > 0) {
    console.warn(
      `[browser] ${key}: ${uncarried.length} store(s) of its sign-in are not carried`
    );
  }
  const { id, origin, own = made.sites, since, sites } = made;
  return { id, origin, share: "everyone", since, sites, own, carried };
};

/**
 * Sign-in `put`, given to every project, written into `key`'s browser: the
 * sites the person signed in to in place of what it had of them, and any
 * other they passed through only where it had nothing, so an identity
 * provider's session there stays as it was. A site its agent alone holds is
 * left as it is, and so is one its project signed in to since.
 */
const putSignIn = async (
  ports: BrowserPorts,
  key: BrowserKey,
  put: CarriedSignIn
): Promise<void> => {
  await startBrowser(ports, { key });
  const record = await recordOf(key);
  if (record.signIns?.some((one) => one.id === put.id)) {
    return;
  }
  const devtools = devtoolsAt(record);
  // What its agent alone holds, or its project signed in to since, stays.
  const stays = new Set(
    (record.signIns ?? [])
      .filter(
        (one) =>
          one.share === "agent" ||
          (one.share === "project" && one.since > put.since)
      )
      .flatMap((one) => one.sites)
  );
  const had = await sitesWithCookies(devtools);
  const sites = put.sites.filter(
    (site) => !stays.has(site) && (put.own.includes(site) || !had.has(site))
  );
  const stores = storesOf(put.carried, (site) => sites.includes(site));
  const origins = [
    ...new Set(
      [...stores.storage, ...stores.databases].map((one) => one.origin)
    ),
  ];
  if (sites.length > 0) {
    await clearSignIns(
      devtools,
      { site: (site) => sites.includes(site), origins },
      async () => {
        const missed = await writeSignIns(devtools, stores);
        if (missed.length > 0) {
          console.warn(
            `[browser] ${key}: ${missed.length} store(s) of a sign-in were not taken`
          );
        }
      }
    );
    await keepSessionCookies(devtools);
  }
  const { id, origin, since } = put;
  await changeBrowser(key, (now) => ({
    ...now,
    signIns: withSignIn(now.signIns, {
      id,
      origin,
      origins,
      share: "everyone",
      sites,
      since,
    }),
  }));
  console.info(
    `[browser] ${key} took a sign-in given to every project, on ${namedAndMore(sites) || "no site"}`
  );
};

/**
 * Sign-in `id` cleared from `key`'s browser, woken for it when it sleeps and
 * back to sleep after. An agent's own browser left with none of its own is
 * removed, its agent back on the browser it shares; one left with others is
 * brought what the project has of the sites this one was on.
 */
const dropSignIn = async (
  ports: BrowserPorts,
  key: BrowserKey,
  id: string
): Promise<void> => {
  const record = await recordOf(key);
  const taken = record.signIns?.find((one) => one.id === id);
  if (!taken) {
    return;
  }
  const others = record.signIns?.filter((one) => one.id !== id) ?? [];
  if (taken.share === "agent" && !others.some((one) => one.share === "agent")) {
    const door = doorOf(key);
    if (door) {
      await leaveOwnBrowser(door);
    }
    await removeBrowser(ports, key);
    return;
  }
  const slept = record.state !== "live";
  await startBrowser(ports, { key });
  await clearSignIns(devtoolsAt(await recordOf(key)), {
    site: (site) => taken.sites.includes(site),
    origins: taken.origins,
  });
  await changeBrowser(key, (now) => ({
    ...now,
    signIns: now.signIns?.filter((one) => one.id !== id),
  }));
  if (taken.share === "agent") {
    await dueOf(ports, key, taken.origins);
  }
  if (taken.share === "project") {
    // Its copies in its agents' own browsers go with it.
    for (const { key: own } of await ownBrowsersOf(ports, key)) {
      await dueOf(ports, own, taken.origins);
    }
  }
  if (slept && !gateOf(key)?.held) {
    await stopBrowser(ports, key);
  }
  console.info(`[browser] ${key} gave up a sign-in the person took back`);
};

/** What the hub has `key`'s browser take or give up (core `BROWSER_SIGN_INS`), in its turn, nobody holding it (shield.ts `carrySignIns`). */
export const changeSignIns = async (
  ports: BrowserPorts,
  { drop, key, put }: BrowserSignInsArgs
): Promise<void> => {
  if (drop) {
    await dropSignIn(ports, key, drop);
  }
  if (put) {
    await putSignIn(ports, key, put);
  }
};
