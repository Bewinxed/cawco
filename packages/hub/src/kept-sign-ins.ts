/**
 * The sign-ins the person made for their agents, on their browser asks (core
 * `SignInShare`): what they gave is the hub's record (schema.ts
 * `keptSignIns`), and where each one is, each machine's own word (its
 * browsers' `signIns`).
 *
 * One given to every project is made in a browser no agent reaches (agent
 * sign-in-browsers.ts). Handed back, it is read from there once, kept here
 * sealed, written into the asker's browser before its session is told, and
 * that browser is removed ({@link KeptSignIns.carry}). Every other browser
 * of the fleet is given it as it runs, a new one as it first starts, by
 * holding what a browser's machine says it has against what the person gave
 * ({@link reconcile}): so a machine that was away, a hub that restarted or a
 * call that failed is made good by the machine's next word.
 *
 * One the person takes back has its secret deleted here at once, and each
 * browser that holds it gives it up, woken for it when it sleeps. Its row
 * stands, taken back, while a machine still says it has it (one that is
 * away); the last one done, it goes. An agent's own goes with its browser,
 * as its chat ends for good, and a project's with its.
 *
 * No cookie, value or name, is in a log line or a frame: the secret passes
 * between a machine and the hub in the answer to the hub's own call, and is
 * kept in one sealed column.
 */
import type { Bounded } from "@cawco/core/bounded";
import {
  BROWSER_REMOVE,
  BROWSER_SIGN_IN_READ,
  BROWSER_SIGN_INS,
  type BrowserKey,
  type BrowserRow,
  type BrowserSignInsArgs,
  type KeptSignIn,
  type KeptSignInsFrame,
} from "@cawco/core/browser";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import type { InstanceRow } from "@cawco/core/protocol";
import { MINUTE_MS } from "@cawco/core/time";
import { problem } from "elysia";
import type { BrowsersDb, StoredBrowser } from "./db/browsers";
import type { KeptSignInsDb, StoredSignIn } from "./db/kept-sign-ins";
import type { AgentCall, CallAnswer } from "./machine-answers";

/** How long a browser that failed to take or give up a sign-in is left before it is asked again, its machine there all along. Our call: a step that fails on a running browser fails again at once. */
const AGAIN_MS = 10 * MINUTE_MS;

export interface KeptSignInsDeps {
  /** What the browser ask `requestId` said of the site, and who asked; undefined once the hub has no such ask. */
  asked: (
    requestId: string
  ) => { instanceId: string; site: string | undefined } | undefined;
  call: AgentCall;
  /** Whether `machineId` is connected now. */
  connected: (machineId: string) => boolean;
  db: { browsers: BrowsersDb; keptSignIns: KeptSignInsDb };
  instance: (id: string) => InstanceRow | undefined;
  /** Whether `machineId`'s agent makes and carries sign-ins as their keeper says (core `BrowserFrame.keepsSignIns`). */
  keeps: (machineId: string) => boolean;
  machineName: (machineId: string) => string;
  publish: (frame: KeptSignInsFrame) => void;
  /** `machineId`'s browser as its machine just answered it, or gone (null). */
  said: (machineId: string, key: BrowserKey, row: BrowserRow | null) => void;
  /** Session `instanceId`'s name as the person sees it. */
  title: (instance: InstanceRow) => string;
}

/** What a browser must do to hold what the person gave, and no more. */
interface Due {
  drops: string[];
  puts: StoredSignIn[];
}

const why = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** The browser ask whose one sign-in, for every project, browser `key` was made for; undefined for any other browser. */
export const signInAskOf = (key: BrowserKey): string | undefined =>
  key.startsWith("signin:") ? key.slice("signin:".length) : undefined;

export const createKeptSignIns = (deps: KeptSignInsDeps) => {
  const { db } = deps;
  /** Each machine's reconciling, one at a time. */
  const turns = makeKeyedLock();
  /** Each sign-in's carry, one at a time. */
  const carries = makeKeyedLock();
  /** When a browser last failed to take or give one up, by machine and key ({@link AGAIN_MS}). */
  const failed = new Map<string, number>();
  const at = (machineId: string, key: BrowserKey): string =>
    `${machineId} ${key}`;

  /** `machineId`'s answer to a call, or an error in its words. */
  const answer = <T>(machineId: string, read: Bounded<CallAnswer<T>>): T => {
    const machine = deps.machineName(machineId);
    if (read.kind === "unanswered") {
      throw new Error(
        read.reason === "dead"
          ? `${machine} is not connected.`
          : `${machine} did not answer in time.`
      );
    }
    if (!read.value.ok) {
      throw new Error(read.value.error ?? `${machine} gave no reason.`);
    }
    return read.value.result;
  };

  /** The browsers that hold sign-in `id`, as their machines last said. */
  const holders = (id: string): StoredBrowser[] =>
    db.browsers
      .list()
      .filter(
        (row) =>
          !signInAskOf(row.key) && row.signIns.some((one) => one.id === id)
      );

  /** The project whose browser holds sign-in `id`; null for the one the chats with no project share. */
  const projectOf = (id: string): string | null => {
    const key = holders(id).find((one) => one.key.startsWith("project:"))?.key;
    return key ? key.slice("project:".length) : null;
  };

  const list = (): KeptSignIn[] =>
    db.keptSignIns.list().map((row) => {
      const instance = row.instanceId
        ? deps.instance(row.instanceId)
        : undefined;
      const { host } = new URL(row.origin);
      return {
        id: row.id,
        asker: instance
          ? { instanceId: instance.id, title: deps.title(instance) }
          : null,
        ...(row.takenBackAt === null
          ? {}
          : {
              left: [
                ...new Set(holders(row.id).map((one) => one.machineId)),
              ].map((machineId) => ({
                away: !deps.connected(machineId),
                machineName: deps.machineName(machineId),
              })),
            }),
        machineName:
          row.machineId === null ? null : deps.machineName(row.machineId),
        projectId:
          row.share === "project"
            ? projectOf(row.id)
            : (instance?.projectId ?? null),
        share: row.share,
        since: row.since,
        site: row.site ?? host,
        sites: [
          ...row.own,
          ...row.sites.filter((site) => !row.own.includes(site)),
        ],
      };
    });

  let lastTold = "[]";
  /** The person's screens told, when anything they are shown of them changed. */
  const told = (): void => {
    const signIns = list();
    const text = JSON.stringify(signIns);
    if (text !== lastTold) {
      lastTold = text;
      deps.publish({ kind: "kept_sign_ins", signIns });
    }
  };

  /** What `row`'s browser holds that the person took back or replaced, and what they gave since that it does not hold. */
  const dueOn = (row: StoredBrowser, given: readonly StoredSignIn[]): Due => {
    const live = row.state === "live";
    const drops = row.signIns.flatMap(({ id, share }) => {
      const kept = given.find((one) => one.id === id);
      const gone = kept ? kept.takenBackAt !== null : share === "everyone";
      // One replaced waits for its browser to run; one taken back does not.
      return gone && (kept || live) ? [id] : [];
    });
    const puts = live
      ? given.filter(
          (one) =>
            one.share === "everyone" &&
            one.takenBackAt === null &&
            !row.signIns.some(({ id }) => id === one.id)
        )
      : [];
    return { drops, puts };
  };

  /** One browser's part of {@link reconcile}: each it gives up, then each it takes. */
  const settle = async (
    row: StoredBrowser,
    { drops, puts }: Due
  ): Promise<void> => {
    const { key, machineId } = row;
    const change = async (args: Omit<BrowserSignInsArgs, "key">) =>
      deps.said(
        machineId,
        key,
        answer(
          machineId,
          await deps.call(machineId, BROWSER_SIGN_INS, [{ key, ...args }])
        )
      );
    for (const drop of drops) {
      await change({ drop });
    }
    for (const { id, origin, own, share, since, sites } of puts) {
      const carried = db.keptSignIns.carried(id);
      // Sealed under a key this hub no longer has: nothing to give.
      if (carried) {
        await change({
          put: { carried, id, origin, own, share, since, sites },
        });
      }
    }
  };

  /** Whether browser `row` failed to do its part a moment ago ({@link AGAIN_MS}). */
  const failedLately = ({ key, machineId }: StoredBrowser): boolean =>
    Date.now() - (failed.get(at(machineId, key)) ?? 0) < AGAIN_MS;

  /** Browser `row` made to hold what the person gave, and no more; a failure is said, kept for {@link failedLately}, and thrown on. */
  const settleOne = async (row: StoredBrowser): Promise<void> => {
    const place = at(row.machineId, row.key);
    const due = dueOn(row, db.keptSignIns.list());
    if (due.drops.length + due.puts.length === 0) {
      return;
    }
    try {
      await settle(row, due);
      failed.delete(place);
    } catch (error) {
      failed.set(place, Date.now());
      console.warn(
        `[browser] ${row.key} on ${deps.machineName(row.machineId)}: its shared sign-ins are not as the person gave them yet: ${why(error)}`
      );
      throw error;
    }
  };

  /** Whether an agent's door leads to `row`'s browser: not one made for a sign-in, nor an agent's own with none of its own in it (agent sign-in-browsers.ts). */
  const reached = ({ key, signIns }: StoredBrowser): boolean =>
    !signInAskOf(key) &&
    (!key.startsWith("agent:") || signIns.some((one) => one.share === "agent"));

  /** The browsers of `machineId` that may be asked now: not one the person holds, whose hand-back's frame comes here again. */
  const askable = (machineId: string): StoredBrowser[] =>
    db.browsers
      .list()
      .filter(
        (row) => row.machineId === machineId && !row.takeover && reached(row)
      );

  /** Holds each browser of `machineId` against what the person gave, one at a time: what it should not have goes, what it lacks is written. */
  const reconcile = async (machineId: string): Promise<void> => {
    if (!(deps.keeps(machineId) && deps.connected(machineId))) {
      return;
    }
    await turns.run(machineId, async () => {
      for (const row of askable(machineId)) {
        if (!failedLately(row)) {
          // Said as it failed; the next browser has its own turn.
          await settleOne(row).catch(() => undefined);
        }
      }
    });
    swept();
  };

  /** {@link reconcile} for browser `key` of `machineId` alone, whatever failed before; throws why it could not. */
  const reconcileOne = async (
    machineId: string,
    key: BrowserKey
  ): Promise<void> => {
    await turns.run(machineId, async () => {
      const row = askable(machineId).find((one) => one.key === key);
      if (row) {
        await settleOne(row);
      }
    });
    swept();
  };

  /** The rows nothing stands for any more: taken back and given up everywhere. */
  const swept = (): void => {
    for (const row of db.keptSignIns.list()) {
      if (row.takenBackAt !== null && holders(row.id).length === 0) {
        db.keptSignIns.remove(row.id);
      }
    }
    told();
  };

  /** Work let go: a machine's browsers held against what the person gave. */
  const reconcileSoon = (machineId: string): void => {
    reconcile(machineId).catch((error: unknown) =>
      console.warn(
        `[browser] ${deps.machineName(machineId)}'s shared sign-ins were not gone over: ${why(error)}`
      )
    );
  };

  const everywhere = (): void => {
    for (const machineId of new Set(
      db.browsers.list().map((row) => row.machineId)
    )) {
      reconcileSoon(machineId);
    }
  };

  /** The sign-ins `machineId` alone holds, an agent's own and a project's, that the hub has no row of, kept; and the rows of those it holds no more (their browser gone, another in their place). */
  const adopt = (machineId: string): void => {
    const held = db.browsers
      .list()
      .filter((row) => row.machineId === machineId)
      .flatMap((row) =>
        row.signIns.map((one) => ({ ...one, under: row.takeover !== null }))
      )
      .filter((one) => one.share !== "everyone");
    for (const { under, ...one } of held) {
      // Being made now: listed once the person hands it back.
      if (under) {
        continue;
      }
      const ask = deps.asked(one.id);
      db.keptSignIns.put({
        ...one,
        instanceId: ask?.instanceId ?? null,
        machineId,
        own: one.sites.slice(0, 1),
        site: ask?.site ?? null,
      });
    }
    for (const row of db.keptSignIns.list()) {
      if (
        row.share !== "everyone" &&
        row.machineId === machineId &&
        !held.some((one) => one.id === row.id)
      ) {
        db.keptSignIns.remove(row.id);
      }
    }
  };

  return {
    list,

    /** `machineId`'s browsers are as its frame just said ({@link adopt}, {@link reconcile}); `back`: it registered, so what failed before is tried again now. */
    heard(machineId: string, back: boolean): void {
      if (back) {
        for (const key of failed.keys()) {
          if (key.startsWith(`${machineId} `)) {
            failed.delete(key);
          }
        }
      }
      adopt(machineId);
      told();
      reconcileSoon(machineId);
    },

    /** Whether the hub holds sign-in `id` for every project. */
    has: (id: string): boolean => db.keptSignIns.get(id) !== undefined,

    /**
     * The sign-in made for ask `id` in browser `key` of `machineId`, given
     * to every project: read once and kept, any older one it takes the place
     * of let go, written into the asker's browser `asker`, and its own
     * browser removed. Every other browser follows after. One whose ask the
     * hub no longer has is no one's to give: its browser is removed. Throws
     * when it did not reach the asker's browser.
     */
    async carry(
      machineId: string,
      key: BrowserKey,
      id: string,
      asker: BrowserKey | undefined
    ): Promise<void> {
      await carries.run(id, async () => {
        const ask = deps.asked(id);
        if (ask && !db.keptSignIns.get(id)) {
          const { carried, ...made } = answer(
            machineId,
            await deps.call(machineId, BROWSER_SIGN_IN_READ, [{ key }])
          );
          for (const older of db.keptSignIns.list()) {
            if (
              older.share === "everyone" &&
              older.takenBackAt === null &&
              older.own.every((site) => made.own.includes(site))
            ) {
              db.keptSignIns.remove(older.id);
            }
          }
          db.keptSignIns.put(
            {
              ...made,
              instanceId: ask.instanceId,
              machineId: null,
              site: ask.site ?? null,
            },
            carried
          );
          console.info(
            `[browser] a sign-in on ${made.sites.join(", ")} is every project's from here`
          );
          told();
        }
        answer(
          machineId,
          await deps.call(machineId, BROWSER_REMOVE, [{ key }])
        );
        deps.said(machineId, key, null);
        if (ask && asker) {
          await reconcileOne(machineId, asker);
        }
      });
      everywhere();
    },

    /**
     * The person takes sign-in `id` back: its secret gone from the hub, and
     * each browser that holds it gives it up, those of every connected
     * machine before this answers. A machine that is away is left named in
     * the list, and does it as it comes back.
     */
    async takeBack(id: string) {
      if (!db.keptSignIns.get(id)) {
        return problem(404, {
          code: "sign-in-gone",
          detail: "Already signed out.",
        });
      }
      db.keptSignIns.takeBack(id, new Date());
      const machines = new Set(holders(id).map((row) => row.machineId));
      for (const { key, machineId } of holders(id)) {
        failed.delete(at(machineId, key));
      }
      told();
      await Promise.all([...machines].map((machineId) => reconcile(machineId)));
      swept();
    },
  };
};

export type KeptSignIns = ReturnType<typeof createKeptSignIns>;
