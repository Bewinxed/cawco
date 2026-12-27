/**
 * The fleet's browsers, as the hub holds them (Projects spec §5.11): each
 * machine's `browsers` frame kept as rows (one per key per machine), the
 * `browser` artifact in the panel of every session that uses one, and the
 * person's routes. A session uses its project's browser on its own machine,
 * else its machine's (`machine:<id>`), as the machine's gate decides
 * (agent gate.ts `keyOfWorkspace`); or its own (`agent:<door>`), while it
 * holds a sign-in the person gave it alone ({@link Browsers.keyOf}).
 *
 * - `POST /api/browsers/:key/takeover`: the person takes the browser over
 *   privately (agent shield.ts): every agent connection cut, the page the
 *   browser ask was pinned to in front (browser-tools.ts), else the
 *   session's own newest, control the person's; a browser ask it
 *   answers is taken off every screen; the session's
 *   panel opens on its browser artifact. The project's other sessions hear
 *   of it where they use the browser: its gate refuses them in one sentence.
 *   A sign-in's names who keeps it, the person's pick or the agent's
 *   narrower ask ({@link keeperOf}), and is taken over in the browser of
 *   those alone, which the machine answers.
 * - `POST /api/browsers/:key/handback`: control taken back, the page loaded
 *   again, the gate open; the ask's session is told the page's origin once
 *   it can use the browser ({@link usable}).
 * - `POST /api/browsers/:key/start`, `/stop`, `GET /api/browsers`.
 * - `POST /api/browsers/:key/remove`: the browser stopped and its profile
 *   deleted on its machine (its sign-ins forgotten), refused while the
 *   person holds it; answered once its row is gone. Forgetting a project
 *   stops each of its browsers and keeps its profile, which its restore
 *   finds where it was (project-trash.ts).
 *
 * What a machine says of a browser right now and the hub keeps nowhere
 * else (why it failed, how far its image is, the origin of the page it
 * shows) is held in memory from its latest frame and listed with the row:
 * live facts, which a hub restart reads again from the machine's next
 * frame, never served back from a table.
 *
 * Every route is the person's: a session's credential is refused by the
 * hub's gate (hub-auth.ts, "Only the person takes over").
 *
 * The machine holds the truth of a take-over (agent shield.ts); the hub's row
 * follows it and never sends one again. A take-over starts on the hub only
 * with the machine's answer to `browser.shield`, and its row ends in one
 * place, {@link ended}, from every path: the person's Hand back (the machine's
 * answer), the machine's own hand-back (no view for two minutes, or the
 * browser stopped: its `browser_handback` frame), and any end the hub was not
 * there to hear (a machine's frame, or its rows read as it registers, with no
 * take-over where the row had one). The session whose ask it answered is told
 * apart from it, once the machine says its gate is open ({@link usable}): its
 * word wakes the session, whose first call would be refused before that. A
 * browser ask withdrawn before the
 * person took it never started one; one whose session ends while it stands
 * keeps it until the person, or the machine, hands back.
 */

import {
  BROWSER_HANDBACK,
  BROWSER_INJECT_ADVERT,
  BROWSER_PASSKEY_ANSWER,
  BROWSER_PASSKEY_REFUSE,
  BROWSER_REMOVE,
  BROWSER_ROWS,
  BROWSER_SHIELD,
  BROWSER_START,
  BROWSER_STOP,
  type BrowserFrame,
  type BrowserHandedBackFrame,
  type BrowserInjectAdvertArgs,
  type BrowserKey,
  type BrowserListFrame,
  type BrowserPasskeyAdvertArgs,
  type BrowserRow,
  type BrowserSharers,
  type BrowserShieldArgs,
  type BrowserState,
  isBrowserKey,
  type ListedBrowser,
  PASSKEY_ADVERT_MAX_AGE_MS,
  PASSKEY_QR_TTL_MS,
  PASSKEY_REQUEST_OVER,
  type PasskeyAnswer,
  type PasskeyQrFrame,
  type PasskeyRelayCapability,
  passkeyRequestIn,
  type SharedBrowserKey,
  type SignInHandedBack,
  type SignInShare,
  sharersOf,
} from "@cawco/core/browser";
import type { InstanceRow } from "@cawco/core/protocol";
import {
  BrowserHostKindSchema,
  BrowserStateSchema,
} from "@cawco/core/stored-shapes";
import { DAY_MS } from "@cawco/core/time";
import { artifactWords } from "@cawco/core/words/artifacts";
import { signInShareWords } from "@cawco/core/words/asks";
import { passkeyHereWords } from "@cawco/core/words/browser";
import { Elysia, ElysiaStatus, problem, t } from "elysia";
import { answered } from "./browser-answered";
import type { BrowserAsks } from "./browser-tools";
import type { ArtifactsDb, SessionArtifact } from "./db/artifacts";
import type { BrowsersDb, StoredBrowser } from "./db/browsers";
import { type KeptSignIns, signInAskOf } from "./kept-sign-ins";
import type { AgentCall } from "./machine-answers";

/** How a take-over came to end, as the hub's log says it. */
const HANDED_BACK_BY: Record<BrowserHandedBackFrame["why"], string> = {
  person: "by the person",
  unwatched: "by its machine: no view for two minutes",
  stopped: "by its machine: the browser stopped",
};

/** What a browser artifact is called in a panel. */
const BROWSER_ARTIFACT_NAME = "browser";

/** The states in which a browser runs nothing: a forget has nothing of it to stop. */
const RESTING: ReadonlySet<BrowserState> = new Set(["asleep", "failed"]);

/** How long a browser's own stream relay credential lasts (Projects spec item 4). */
const RELAY_TTL_MS = 7 * DAY_MS;

/** The agent door whose own browser `key` is; undefined for any other browser. */
const doorOf = (key: BrowserKey): string | undefined =>
  key.startsWith("agent:") ? key.slice("agent:".length) : undefined;

/** Who keeps a sign-in when its ask is taken with no pick, as a client from before there was one takes it: the asking agent, when that is what it asked for, since that is less than its project; else the project. */
const keeperOf = (
  asked: { share: SignInShare } | undefined,
  picked: SignInShare | undefined
): SignInShare | undefined =>
  asked && (picked ?? (asked.share === "agent" ? "agent" : "project"));

/** What a machine says of a browser now, kept from its latest frame (core `BrowserRow`). */
export type LiveBrowserFacts = Pick<
  BrowserRow,
  "why" | "next" | "progress" | "origin" | "handBackGaveUp" | "noPasskeys"
>;

export interface BrowsersDeps {
  /** The browser asks that wait on the person or on their hand-back (browser-tools.ts), made after this. */
  asks: () => BrowserAsks;
  call: AgentCall;
  db: { artifacts: ArtifactsDb; browsers: BrowsersDb };
  instance: (id: string) => InstanceRow | undefined;
  /** Whether the session's work item ended: its browser artifact went with it (server.ts `endBrowserOf`), and listing makes none again while it stays ended. */
  itemEnded: (instance: InstanceRow) => boolean;
  /** The sign-ins the person gave one agent or every project (kept-sign-ins.ts), made after this. */
  keptSignIns: () => KeptSignIns;
  machineName: (machineId: string) => string;
  /** A credential of the fleet's stream relay, or null while it has none. */
  mint: (
    userId: string,
    ttlMs: number
  ) => import("@cawco/core/browser").BrowserRelay | null;
  /** An artifact shows another browser from here: the panel that shows it follows, and no other opens. */
  moved: (artifact: SessionArtifact) => void;
  /** Brings an artifact to the front of its session's panel (artifact-pages.ts `openPreview`). */
  open: (artifact: SessionArtifact) => Promise<{ ok: boolean; error?: string }>;
  /** Sends every dashboard the fleet's browsers, whole (core `BrowserListFrame`). */
  publish: (frame: BrowserListFrame) => void;
  /** The sessions of `machineId` whose browser door is `door`. */
  sessionsOf: (machineId: string, door: string) => InstanceRow[];
  /** The gate id a session's browser door is (agent door.ts): its workspace's, else its own id. */
  workspaceOf: (instance: InstanceRow) => string | undefined;
}

/** The browser `instance` shares: its project's, else its machine's. */
const sharedKeyOf = (
  instance: Pick<InstanceRow, "machineId" | "projectId">
): SharedBrowserKey =>
  instance.projectId
    ? `project:${instance.projectId}`
    : `machine:${instance.machineId}`;

/**
 * A machine's browser as the hub keeps it, or undefined when its state or
 * its host is none this build knows (a newer agent's word): such a row is
 * not kept, as `browsers.state` and `browsers.host` hold only what this hub
 * reads, and it says so.
 */
const rowFrom = (
  machineId: string,
  row: BrowserRow
): Omit<StoredBrowser, "machineId"> | undefined => {
  const state = BrowserStateSchema.safeParse(row.state);
  const host = BrowserHostKindSchema.safeParse(row.host);
  if (!(state.success && host.success)) {
    console.warn(
      `[browser] ${row.key} on ${machineId}: its state ${JSON.stringify(row.state)} or host ${JSON.stringify(row.host)} is none this hub knows, so its row is not kept`
    );
    return undefined;
  }
  return {
    key: row.key,
    name: row.name,
    host: host.data,
    state: state.data,
    lastUsedAt: row.lastUsedAt,
    projectId: row.key.startsWith("project:")
      ? row.key.slice("project:".length)
      : null,
    signIns: row.signIns ?? [],
    takeover: row.takeover
      ? {
          by: row.takeover.by ?? "",
          requestId: row.takeover.requestId ?? null,
          since: row.takeover.since,
        }
      : null,
  };
};

export const createBrowsers = (deps: BrowsersDeps) => {
  const passkeyQrs = new Map<BrowserKey, PasskeyQrFrame>();
  /** Each hand-back whose browser its agents can't use yet, by machine and key: the origin and the ask its machine named, and what came of a sign-in. */
  const returning = new Map<
    string,
    {
      origin: string | null;
      requestId?: string;
      signIn?: SignInHandedBack;
      /** It ended with its browser stopped in the person's hands. */
      stopped: boolean;
      /** Its machine ended it: nobody had viewed it for two minutes. */
      unwatched: boolean;
    }
  >();
  /** The take-over of each browser that ended last, by when it began: its machine's frames go on naming it until its release is done, and it is the person's no more ({@link rowOf}). */
  const endedSince = new Map<string, number>();
  /** Each ask the person was told a sign-in's page opens elsewhere for, and the keeper it was told for: asked again, they go on with it. */
  const movedAsks = new Map<string, SignInShare>();
  /** The asks whose sign-in is being given to every project now. */
  const carrying = new Set<string>();
  /** The machines whose agent makes a sign-in where its keeper alone reaches it, from their latest browser frame. */
  const keepsSignIns = new Set<string>();
  /** Each machine's passkey relay capability, from its latest browser frame. */
  const passkeyRelayOf = new Map<string, PasskeyRelayCapability>();
  const { db } = deps;
  /** Each browser's live facts, by machine and key, from its machine's latest frame or answer. */
  const live = new Map<string, LiveBrowserFacts>();
  const liveKey = (machineId: string, key: BrowserKey): string =>
    `${machineId}\u0000${key}`;
  const noteLive = (machineId: string, row: BrowserRow): void => {
    const facts: LiveBrowserFacts = {
      ...(row.why ? { why: row.why } : {}),
      ...(row.next ? { next: row.next } : {}),
      ...(row.progress ? { progress: row.progress } : {}),
      ...(row.origin ? { origin: row.origin } : {}),
      ...(row.noPasskeys ? { noPasskeys: row.noPasskeys } : {}),
      ...(row.handBackGaveUp ? { handBackGaveUp: true as const } : {}),
    };
    live.set(liveKey(machineId, row.key), facts);
  };

  /** `row` as its machine says it, a take-over it is still releasing left out ({@link endedSince}). */
  const rowOf = (machineId: string, row: BrowserRow) => {
    const kept = rowFrom(machineId, row);
    const at = liveKey(machineId, row.key);
    if (kept?.takeover && kept.takeover.since === endedSince.get(at)) {
      return { ...kept, takeover: null };
    }
    endedSince.delete(at);
    return kept;
  };

  /** `instance`'s browser artifact, made. */
  const madeFor = (instance: InstanceRow, key: BrowserKey) => {
    const now = new Date();
    return db.artifacts.create({
      id: crypto.randomUUID(),
      instanceId: instance.id,
      madeBy: null,
      heldFor: null,
      projectId: instance.projectId ?? null,
      kind: "browser",
      name: BROWSER_ARTIFACT_NAME,
      // The person takes the browser over; each browser_ask carries its own reason, so the row keeps no line of its own.
      does: "try",
      pick: null,
      ask: "",
      title: artifactWords.kindWord.browser,
      machineId: instance.machineId,
      source: { page: key },
      revision: 1,
      seq: 0,
      deliveredSeq: 0,
      readSeq: 0,
      openedRevision: null,
      createdAt: now,
      updatedAt: now,
      shownAt: null,
    });
  };

  /** `instance`'s browser artifact, made the first time it is listed or asked about: the session's own, found and made under its id, and showing the browser `key` from here. */
  const artifactFor = (
    instance: InstanceRow,
    key: BrowserKey
  ): SessionArtifact => {
    const kept = db.artifacts.byName(
      instance.id,
      "browser",
      BROWSER_ARTIFACT_NAME
    );
    if (!kept) {
      return { ...madeFor(instance, key), instanceId: instance.id };
    }
    if ("page" in kept.source && kept.source.page === key) {
      return { ...kept, instanceId: instance.id };
    }
    const moved = db.artifacts.resource(kept.id, {
      machineId: instance.machineId,
      source: { page: key },
    });
    return { ...(moved?.row ?? kept), instanceId: instance.id };
  };

  /**
   * The browser `instance` uses now: its own, while its machine says one
   * holds a sign-in the person gave it alone, else the one it shares
   * ({@link sharedKeyOf}); as its machine's gate leads its door (agent
   * gate.ts `keyOfWorkspace`).
   */
  const keyOf = (instance: InstanceRow): BrowserKey => {
    const own: BrowserKey = `agent:${deps.workspaceOf(instance) ?? instance.id}`;
    const row = db.browsers.get(instance.machineId, own);
    return row?.signIns.some((one) => one.share === "agent")
      ? own
      : sharedKeyOf(instance);
  };

  /**
   * The browser `instance`'s panel shows: the one the person holds for its
   * ask, from their take-over until they hand it back, else the one it uses
   * ({@link keyOf}). A sign-in is made in the browser of those who keep it,
   * which is often not the one its agent uses.
   */
  const shownKeyOf = (instance: InstanceRow): BrowserKey =>
    db.browsers
      .list()
      .find(
        ({ machineId, takeover }) =>
          machineId === instance.machineId &&
          takeover?.requestId &&
          deps.asks().get(takeover.requestId)?.instanceId === instance.id
      )?.key ?? keyOf(instance);

  /** Session `instance`'s browser artifact shows the browser its panel is to show now ({@link shownKeyOf}), wherever it is listed or shown. */
  const follow = (instance: InstanceRow): void => {
    const before = db.artifacts.byName(
      instance.id,
      "browser",
      BROWSER_ARTIFACT_NAME
    );
    const key = shownKeyOf(instance);
    if (before && !("page" in before.source && before.source.page === key)) {
      deps.moved(artifactFor(instance, key));
    }
  };

  /** The machine a route means: the one named, else the only one with `key`. */
  const machineOf = (key: BrowserKey, named: string | undefined) => {
    if (named) {
      return named;
    }
    const rows = db.browsers.list().filter((row) => row.key === key);
    const [only] = rows;
    if (rows.length === 1 && only) {
      return only.machineId;
    }
    return rows.length === 0
      ? problem(404, {
          code: "browser-unreported",
          detail: `No machine has reported the browser ${key}: name its machine.`,
        })
      : problem(409, {
          code: "browser-machine-unnamed",
          detail: `The browser ${key} runs on ${rows.length} machines: name one.`,
        });
  };

  /** What the person holds a browser for: the ask its take-over answers (core `ListedBrowser` `asked`). */
  const askedOf = (
    takeover: StoredBrowser["takeover"]
  ): Pick<ListedBrowser, "asked"> => {
    const ask = takeover?.requestId
      ? deps.asks().get(takeover.requestId)
      : undefined;
    return ask
      ? {
          asked: {
            origin: ask.origin,
            ...(ask.keeper ? { share: ask.keeper } : {}),
            ...(ask.site ? { site: ask.site } : {}),
          },
        }
      : {};
  };

  /** Every dashboard told the fleet's browsers as they stand now: after each change of any. */
  const told = (): void =>
    deps.publish({ kind: "browser_list", browsers: browsers.list() });

  const keep = (machineId: string, row: BrowserRow): void => {
    const kept = rowOf(machineId, row);
    if (kept) {
      db.browsers.put(machineId, kept);
    }
    noteLive(machineId, row);
    told();
  };

  /** How ask `requestId`, a sign-in `share` keeps, is taken over: going on with a page that opens elsewhere once the person was told. */
  const signInArgs = (
    requestId: string | undefined,
    share: SignInShare | undefined
  ): Pick<BrowserShieldArgs, "signIn"> =>
    share
      ? {
          signIn: {
            share,
            ...(requestId && movedAsks.get(requestId) === share
              ? { moved: true }
              : {}),
          },
        }
      : {};

  /** The refusal of a sign-in `share` keeps on a machine whose agent would leave it with everyone who shares its browser; undefined where it is kept as picked. */
  const olderAgent = (
    machineId: string,
    share: SignInShare | undefined,
    sharers: BrowserSharers
  ) =>
    !share || share === "project" || keepsSignIns.has(machineId)
      ? undefined
      : problem(409, {
          code: "sign-in-agent-older",
          detail: signInShareWords.olderMachine(
            deps.machineName(machineId),
            sharers
          ),
        });

  const shield = async (
    machineId: string,
    args: BrowserShieldArgs,
    sharers: BrowserSharers
  ) => {
    const read = await deps.call(machineId, BROWSER_SHIELD, [args]);
    const refused =
      read.kind === "answered" && !read.value.ok
        ? read.value.refusal
        : undefined;
    if (refused?.kind === "page-moved" && args.requestId && args.signIn) {
      movedAsks.set(args.requestId, args.signIn.share);
      return problem(409, {
        code: "sign-in-page-moved",
        detail: signInShareWords.pageMoved(
          args.origin ?? "",
          refused.landed,
          args.signIn.share,
          sharers
        ),
      });
    }
    const row = answered(
      read,
      machineId,
      deps.machineName(machineId),
      "be taken over"
    );
    if (row instanceof ElysiaStatus) {
      return row;
    }
    keep(machineId, row);
    return row;
  };

  /** The open browser ask `requestId` names, when one does; refused when it is gone or about another browser. */
  const askOf = (key: BrowserKey, requestId: string | undefined) => {
    if (!requestId) {
      return;
    }
    const ask = deps.asks().get(requestId);
    if (!ask) {
      return problem(404, {
        code: "browser-ask-closed",
        detail: "That browser ask is no longer open.",
      });
    }
    if (ask.key !== key) {
      return problem(400, {
        code: "browser-ask-other",
        detail: `That browser ask is about ${ask.key}, not ${key}.`,
      });
    }
    return ask;
  };

  /** The session's panel brought onto its browser artifact; the artifact's id. */
  const openPanel = async (
    session: InstanceRow,
    key: BrowserKey
  ): Promise<string> => {
    const artifact = artifactFor(session, key);
    const opened = await deps.open(artifact);
    if (!opened.ok) {
      console.warn(
        `[browser] ${session.id}'s panel did not open on its browser: ${opened.error ?? "no reason given"}`
      );
    }
    return artifact.id;
  };

  /**
   * The one place a hand-back reaches the session whose ask had the browser
   * taken over: its agents can use it now, or, `stopped`, their next
   * connection starts it. With the page's origin, or none when the machine
   * could not say.
   */
  const usable = (
    machineId: string,
    key: BrowserKey,
    back: { requestId?: string; stopped: boolean }
  ): void => {
    const at = liveKey(machineId, key);
    const kept = returning.get(at);
    returning.delete(at);
    // A browser made for one sign-in names its ask itself, whichever word of
    // it comes first: its machine's frames go on naming it until it is gone.
    const requestId = back.requestId ?? kept?.requestId ?? signInAskOf(key);
    const signIn = kept?.signIn;
    const said = {
      origin: kept?.origin ?? null,
      ...(requestId ? { requestId } : {}),
      ...(signIn ? { signIn } : {}),
      stopped: kept?.stopped ?? back.stopped,
      unwatched: kept?.unwatched ?? false,
    };
    const ask = requestId ? deps.asks().get(requestId) : undefined;
    const session = ask && deps.instance(ask.instanceId);
    if (session) {
      follow(session);
    }
    if (!(requestId && signInAskOf(key))) {
      deps.asks().handedBack(machineId, key, said);
      return;
    }
    // A sign-in for every project: carried, then its session told. Each frame
    // of its machine names it until then, and says no more than the first.
    if (carrying.has(requestId)) {
      return;
    }
    carrying.add(requestId);
    carried(machineId, key, requestId, session, signIn)
      .then(
        (made) => ({ ...said, stopped: !made }),
        (error: unknown) => ({
          ...said,
          notCarried: error instanceof Error ? error.message : String(error),
        })
      )
      .then((outcome) => deps.asks().handedBack(machineId, key, outcome))
      .catch((error: unknown) =>
        console.warn(
          `[browser] ${key}'s session was not told of its hand-back: ${error instanceof Error ? error.message : String(error)}`
        )
      )
      .finally(() => carrying.delete(requestId));
  };

  /**
   * The sign-in made in `key` of `machineId` for ask `requestId` given to
   * every project (kept-sign-ins.ts `carry`), `session` the one that asked
   * and `signIn` what its machine said of it, when it did. False when its
   * browser stopped in the person's hands, with nothing to give.
   */
  const carried = async (
    machineId: string,
    key: BrowserKey,
    requestId: string,
    session: InstanceRow | undefined,
    signIn: SignInHandedBack | undefined
  ): Promise<boolean> => {
    // Nothing signed in: its machine removes the browser itself.
    if (signIn?.sites.length === 0) {
      return true;
    }
    const row = db.browsers.get(machineId, key);
    if (signIn || (row && row.signIns.length > 0)) {
      await deps
        .keptSignIns()
        .carry(machineId, key, requestId, session && keyOf(session));
    }
    return deps.keptSignIns().has(requestId);
  };

  /**
   * The browsers of `machineId` whose hand-back, once their agents can use
   * them, is some session's to hear, each with the ask its row names: one
   * taken over for an ask, one its row holds, or one of `keys` whose
   * hand-back was heard of ({@link returning}).
   */
  const handedBackOn = (
    machineId: string,
    keys: Iterable<BrowserKey>
  ): Map<BrowserKey, string | undefined> => {
    const heardOf = [...keys].filter((key) =>
      returning.has(liveKey(machineId, key))
    );
    const back = new Map<BrowserKey, string | undefined>(
      [...deps.asks().takenOn(machineId), ...heardOf].map((key) => [
        key,
        undefined,
      ])
    );
    for (const {
      key,
      machineId: at,
      signIns,
      takeover,
    } of db.browsers.list()) {
      if (at === machineId && takeover) {
        back.set(key, takeover.requestId ?? undefined);
      } else if (at === machineId && signInAskOf(key) && signIns.length > 0) {
        // Handed back, and not carried yet: a hub that restarted since.
        back.set(key, signInAskOf(key));
      }
    }
    return back;
  };

  /** Each hand-back of `machineId`'s told whose browser, as its rows `now` say, nobody holds and whose gate is open. */
  const tellUsable = (
    machineId: string,
    now: ReadonlyMap<BrowserKey, BrowserRow>,
    before: ReadonlyMap<BrowserKey, string | undefined>
  ): void => {
    for (const [key, requestId] of new Map([
      ...before,
      ...handedBackOn(machineId, now.keys()),
    ])) {
      const row = now.get(key);
      if (!(row?.takeover || row?.closed)) {
        usable(machineId, key, {
          ...(requestId ? { requestId } : {}),
          stopped: !row || RESTING.has(row.state),
        });
      }
    }
  };

  /**
   * The one place a take-over ends on the hub: its row holds none. The panel
   * of the session that asked shows the browser it uses from here, before
   * the other goes: one made for a sign-in is removed once that is carried,
   * and a view left on it would lose it under the person who just handed it
   * back.
   */
  const ended = (machineId: string, key: BrowserKey): void => {
    const row = db.browsers.get(machineId, key);
    if (row?.takeover) {
      const ask = deps.asks().get(row.takeover.requestId ?? "");
      const session = ask && deps.instance(ask.instanceId);
      endedSince.set(liveKey(machineId, key), row.takeover.since);
      db.browsers.put(machineId, { ...row, takeover: null });
      if (session) {
        follow(session);
      }
      told();
    }
  };

  /** Where a take-over of `key` happens: the ask it answers, its session and its machine; refused as {@link askOf} and {@link machineOf} refuse. */
  const takeoverAt = (
    key: BrowserKey,
    asked: { instanceId?: string; machineId?: string; requestId?: string }
  ) => {
    const ask = askOf(key, asked.requestId);
    if (ask instanceof ElysiaStatus) {
      return ask;
    }
    const session = deps.instance(ask?.instanceId ?? asked.instanceId ?? "");
    const machineId =
      ask?.machineId ?? machineOf(key, asked.machineId ?? session?.machineId);
    if (machineId instanceof ElysiaStatus) {
      return machineId;
    }
    return { ask, machineId, session };
  };

  /** Browser `row` of a project being forgotten handed back when held and stopped; the forget's refusal when it isn't. */
  const stopKept = async (key: BrowserKey, row: StoredBrowser) => {
    const unstopped = (status: number, why: string) =>
      problem(status, {
        code: "browser-not-stopped",
        detail: `Its browser on ${deps.machineName(row.machineId)} wasn't stopped: ${why} The project is kept; Forget tries again.`,
      });
    try {
      const back = row.takeover
        ? await browsers.handback(key, row.machineId)
        : undefined;
      const stopped =
        back instanceof ElysiaStatus
          ? back
          : await browsers.stop(key, row.machineId);
      if (stopped instanceof ElysiaStatus) {
        return unstopped(stopped.status, stopped.response.detail);
      }
    } catch (error) {
      return unstopped(
        503,
        error instanceof Error ? error.message : String(error)
      );
    }
  };

  const browsers = {
    keyOf,

    /** Whether `machineId`'s agent makes a sign-in where its keeper alone reaches it, as its latest frame said. */
    keepsSignIns: (machineId: string): boolean => keepsSignIns.has(machineId),

    /** Browser `key` of `machineId` as its machine just answered it, or gone (null). */
    said(machineId: string, key: BrowserKey, row: BrowserRow | null): void {
      if (row) {
        keep(machineId, row);
        return;
      }
      db.browsers.remove(machineId, key);
      live.delete(liveKey(machineId, key));
      told();
    },

    /**
     * A machine's browsers, whole, as it holds them: the rows follow it. A
     * browser the person took over that nobody holds now, its gate open, is
     * its agents' again ({@link usable}), wherever the hand-back happened:
     * heard of just before, or while the hub was away.
     */
    heard(machineId: string, frame: BrowserFrame, back = false): void {
      const now = new Map(frame.browsers.map((row) => [row.key, row]));
      const moved = db.browsers
        .list()
        .filter((row) => row.machineId === machineId)
        .flatMap(({ key }) => doorOf(key) ?? [])
        .filter((door) => !now.get(`agent:${door}`)?.signIns?.length);
      const before = handedBackOn(machineId, now.keys());
      db.browsers.replace(
        machineId,
        frame.browsers.flatMap((row) => rowOf(machineId, row) ?? [])
      );
      if (frame.keepsSignIns) {
        keepsSignIns.add(machineId);
      } else {
        keepsSignIns.delete(machineId);
      }
      tellUsable(machineId, now, before);
      for (const at of live.keys()) {
        if (at.startsWith(`${machineId}\u0000`)) {
          live.delete(at);
        }
      }
      for (const row of frame.browsers) {
        noteLive(machineId, row);
      }
      if (frame.passkeyRelay) {
        passkeyRelayOf.set(machineId, frame.passkeyRelay);
      } else {
        passkeyRelayOf.delete(machineId);
      }
      told();
      deps.keptSignIns().heard(machineId, back);
      // An agent's own browser gone: its sessions' panels show the shared one.
      for (const session of moved.flatMap((door) =>
        deps.sessionsOf(machineId, door)
      )) {
        follow(session);
      }
    },

    /** A passkey QR made for a browser's WebAuthn ceremony: kept per browser key, so a dashboard that connects later gets the latest. */
    heardPasskeyQr(frame: PasskeyQrFrame): void {
      passkeyQrs.set(frame.key, frame);
    },

    /** `key`'s ceremony is over: its QR is spent. */
    passkeyEnded(key: BrowserKey): void {
      passkeyQrs.delete(key);
    },

    /** The latest unexpired passkey QR of each browser that has one; an expired one is let go. */
    passkeyQrs(): PasskeyQrFrame[] {
      const now = Date.now();
      for (const [key, frame] of passkeyQrs) {
        if (frame.raisedAt + PASSKEY_QR_TTL_MS <= now) {
          passkeyQrs.delete(key);
        }
      }
      return [...passkeyQrs.values()];
    },

    /**
     * A take-over its machine is ending, whichever way: told before the
     * record's frame, with the page's origin. The row holds none from here;
     * the ask's session is told once the record's frame says its agents can
     * use the browser ({@link heard}).
     */
    heardHandback(frame: BrowserHandedBackFrame): void {
      passkeyQrs.delete(frame.key);
      console.info(
        `[browser] ${frame.key} on ${deps.machineName(frame.machineId)} handed back (${HANDED_BACK_BY[frame.why]})`
      );
      const at = liveKey(frame.machineId, frame.key);
      returning.set(at, {
        origin: frame.origin ?? returning.get(at)?.origin ?? null,
        ...(frame.requestId ? { requestId: frame.requestId } : {}),
        ...(frame.signIn ? { signIn: frame.signIn } : {}),
        stopped: frame.why === "stopped",
        unwatched: frame.why === "unwatched",
      });
      ended(frame.machineId, frame.key);
    },

    /**
     * The browser a session shares, the one it uses now (its own, while it
     * has one) and its artifact in the session's panel, for a browser ask:
     * its machine starts the browser on the first need.
     */
    browserFor(instance: InstanceRow): {
      artifactId: string;
      key: SharedBrowserKey;
      machineId: string;
      uses: BrowserKey;
    } {
      const uses = keyOf(instance);
      return {
        key: sharedKeyOf(instance),
        machineId: instance.machineId,
        artifactId: artifactFor(instance, uses).id,
        uses,
      };
    },

    /**
     * Every session lists its browser once its machine runs one for it: the
     * artifact made the first time. A session whose work item ended has
     * none: its browser artifact ended with the item.
     */
    listed(instance: InstanceRow): void {
      const key = keyOf(instance);
      if (
        db.browsers.get(instance.machineId, key) &&
        !deps.itemEnded(instance)
      ) {
        artifactFor(instance, shownKeyOf(instance));
      }
    },

    /**
     * A machine registered: its browsers are read from it whole, so every
     * row (and every take-over) is what the machine holds now, not what the
     * hub kept while it was away.
     */
    async connected(machineId: string) {
      const frame = answered(
        await deps.call(machineId, BROWSER_ROWS, []),
        machineId,
        deps.machineName(machineId),
        "say what it runs"
      );
      if (frame instanceof ElysiaStatus) {
        return frame;
      }
      browsers.heard(machineId, frame, true);
    },

    /**
     * The person takes `key` over: for the browser ask `requestId` when
     * given (its session's page in front), else from
     * session `instanceId`'s panel. A sign-in's `share` is the person's pick
     * of who keeps it; the browser they then hold is the machine's answer.
     */
    async takeover(
      key: BrowserKey,
      asked: {
        instanceId?: string;
        machineId?: string;
        requestId?: string;
        share?: SignInShare;
      }
    ) {
      const at = takeoverAt(key, asked);
      if (at instanceof ElysiaStatus) {
        return at;
      }
      const { ask, machineId, session } = at;
      const workspaceId = session ? deps.workspaceOf(session) : undefined;
      const share = keeperOf(ask?.share, asked.share);
      const sharers = ask ? sharersOf(ask.key) : "project";
      const older = olderAgent(machineId, share, sharers);
      if (older) {
        return older;
      }
      const row = await shield(
        machineId,
        {
          key: ask?.pinned ?? key,
          ...(workspaceId ? { workspaceId } : {}),
          ...(ask
            ? {
                origin: ask.origin,
                requestId: asked.requestId,
                targetId: ask.targetId,
                ...signInArgs(asked.requestId, share),
              }
            : {}),
        },
        sharers
      );
      if (row instanceof ElysiaStatus) {
        return row;
      }
      if (asked.requestId) {
        movedAsks.delete(asked.requestId);
        deps.asks().taken(asked.requestId, { key: row.key, share });
        // Its row says who keeps the sign-in from here ({@link askedOf}).
        told();
      }
      const artifactId =
        session && session.machineId === machineId
          ? await openPanel(session, row.key)
          : null;
      return { artifactId, row };
    },

    /**
     * The person hands `key` back: answered once their part is over. Its
     * agents can use it, and the ask's session is told, as its machine's
     * frame says its gate is open ({@link heard}).
     */
    async handback(key: BrowserKey, named: string | undefined) {
      const machineId = machineOf(key, named);
      if (machineId instanceof ElysiaStatus) {
        return machineId;
      }
      const back = answered(
        await deps.call(machineId, BROWSER_HANDBACK, [{ key }]),
        machineId,
        deps.machineName(machineId),
        "be handed back"
      );
      if (back instanceof ElysiaStatus) {
        return back;
      }
      ended(machineId, key);
      return back;
    },

    async start(key: BrowserKey, named: string | undefined) {
      const machineId = machineOf(key, named);
      if (machineId instanceof ElysiaStatus) {
        return machineId;
      }
      const relay = deps.mint(`browser:${key}`, RELAY_TTL_MS);
      const row = answered(
        await deps.call(machineId, BROWSER_START, [
          { key, ...(relay ? { relay } : {}) },
        ]),
        machineId,
        deps.machineName(machineId),
        "start"
      );
      if (row instanceof ElysiaStatus) {
        return row;
      }
      keep(machineId, row);
      return row;
    },

    /** Stops `key`, handed back first when the person holds it. */
    async stop(key: BrowserKey, named: string | undefined) {
      const machineId = machineOf(key, named);
      if (machineId instanceof ElysiaStatus) {
        return machineId;
      }
      if (db.browsers.get(machineId, key)?.takeover) {
        const back = await browsers.handback(key, machineId);
        if (back instanceof ElysiaStatus) {
          return back;
        }
      }
      const row = answered(
        await deps.call(machineId, BROWSER_STOP, [{ key }]),
        machineId,
        deps.machineName(machineId),
        "stop"
      );
      if (row instanceof ElysiaStatus) {
        return row;
      }
      if (row) {
        keep(machineId, row);
      }
      return row;
    },

    /**
     * Removes `key` on its machine: stopped, its profile (its sign-ins)
     * deleted, its row gone. Refused while the person holds it.
     */
    async remove(key: BrowserKey, named: string | undefined) {
      const machineId = machineOf(key, named);
      if (machineId instanceof ElysiaStatus) {
        return machineId;
      }
      if (db.browsers.get(machineId, key)?.takeover) {
        return problem(409, {
          code: "browser-held",
          detail:
            "You have control of this browser now. Hand it back first, then forget its sign-ins.",
        });
      }
      const removed = answered(
        await deps.call(machineId, BROWSER_REMOVE, [{ key }]),
        machineId,
        deps.machineName(machineId),
        "be removed"
      );
      if (removed instanceof ElysiaStatus) {
        return removed;
      }
      db.browsers.remove(machineId, key);
      live.delete(liveKey(machineId, key));
      told();
    },

    /**
     * A project being forgotten: each of its browsers, on every machine,
     * handed back when the person holds it and stopped when it runs, its
     * profile (its sign-ins) kept on its machine for the project's restore
     * (project-trash.ts keeps which). One asleep or failed has nothing to
     * stop. The first that can't be stopped is the forget's refusal, the
     * project kept.
     */
    async forgetProject(projectId: string) {
      const key: BrowserKey = `project:${projectId}`;
      for (const row of db.browsers.list()) {
        if (row.key !== key || RESTING.has(row.state)) {
          continue;
        }
        const stopped = await stopKept(key, row);
        if (stopped) {
          return stopped;
        }
      }
    },

    /**
     * Relays the 20-byte caBLE advert the person's phone made from a passkey
     * QR to the machine whose browser showed it, where its browser takes it
     * in as a local BLE device (`browser.injectAdvert`).
     */
    async relayAdvert(
      key: BrowserKey,
      named: string | undefined,
      advert: string
    ) {
      const machineId = machineOf(key, named);
      if (machineId instanceof ElysiaStatus) {
        return machineId;
      }
      const sent = answered(
        await deps.call(machineId, BROWSER_INJECT_ADVERT, [
          {
            key,
            serviceData: advert,
            rssi: 0,
            capturedAt: Date.now(),
            sourceMachineId: machineId,
          } satisfies BrowserInjectAdvertArgs,
        ]),
        machineId,
        deps.machineName(machineId),
        "receive the passkey advert"
      );
      if (sent instanceof ElysiaStatus) {
        return sent;
      }
    },

    /**
     * The person's own computer answered passkey request `ceremony` of
     * `key`'s page: handed to the machine that asks, which holds it to the
     * request, only while that request stands and the person holds the
     * browser. It is passed on and kept nowhere.
     */
    async answerPasskey(
      key: BrowserKey,
      ceremony: string,
      answer: PasskeyAnswer
    ) {
      const over = () =>
        problem(409, {
          code: PASSKEY_REQUEST_OVER,
          detail: passkeyHereWords.failed.over,
        });
      const standing = browsers
        .passkeyQrs()
        .find(
          (qr) => qr.key === key && passkeyRequestIn(qr)?.ceremony === ceremony
        );
      if (!(standing && db.browsers.get(standing.machineId, key)?.takeover)) {
        return over();
      }
      const { machineId } = standing;
      const read = await deps.call(machineId, BROWSER_PASSKEY_ANSWER, [
        { answer, ceremony, key },
      ]);
      // Its machine holds the answer to the request, and says in its log what it lacked.
      if (read.kind === "answered" && !read.value.ok) {
        return over();
      }
      const taken = answered(
        read,
        machineId,
        deps.machineName(machineId),
        "take your passkey"
      );
      if (taken instanceof ElysiaStatus) {
        return taken;
      }
    },

    /** The person closed `key`'s passkey card: its machine refuses the page's request, and says it ended. */
    async refusePasskey(key: BrowserKey, named: string | undefined) {
      const machineId = machineOf(key, named);
      if (machineId instanceof ElysiaStatus) {
        return machineId;
      }
      const refused = answered(
        await deps.call(machineId, BROWSER_PASSKEY_REFUSE, [{ key }]),
        machineId,
        deps.machineName(machineId),
        "end the passkey request"
      );
      if (refused instanceof ElysiaStatus) {
        return refused;
      }
    },

    /** Every browser of the fleet, for Settings, the project page and every browser view. */
    list(): ListedBrowser[] {
      return db.browsers.list().map(({ signIns: _signIns, ...row }) => {
        const relay = passkeyRelayOf.get(row.machineId);
        return {
          ...row,
          machineName: deps.machineName(row.machineId),
          ...live.get(liveKey(row.machineId, row.key)),
          ...askedOf(row.takeover),
          ...(relay ? { passkeyRelay: relay } : {}),
        };
      });
    },

    /**
     * A FIDO caBLE BLE advertisement captured on `sourceMachineId`: relayed
     * to every browser whose take-over is active, the source machine's own
     * included, as `browser.injectAdvert`. Validates the service data and
     * its age first. The browser whose QR it answers says so itself
     * (`passkey_status`).
     */
    async relayPasskeyAdvert(
      sourceMachineId: string,
      args: BrowserPasskeyAdvertArgs
    ): Promise<void> {
      const from = deps.machineName(sourceMachineId);
      // The base64 of the service data must decode to exactly 20 bytes.
      const size = Buffer.from(args.serviceData, "base64").length;
      if (size !== 20) {
        console.warn(
          `[browser] passkey advert from ${from}: service data is ${size} bytes, expected 20`
        );
        return;
      }
      const age = Date.now() - args.capturedAt;
      if (age > PASSKEY_ADVERT_MAX_AGE_MS) {
        console.warn(
          `[browser] passkey advert from ${from}: ${age} ms old, dropped (max ${PASSKEY_ADVERT_MAX_AGE_MS} ms)`
        );
        return;
      }
      const targets = db.browsers.list().filter((row) => row.takeover);
      if (targets.length === 0) {
        return;
      }
      console.info(
        `[browser] relaying passkey advert from ${from} to ${targets.length} browser(s)`
      );
      await Promise.all(
        targets.map(async ({ machineId, key }) => {
          try {
            await deps.call(machineId, BROWSER_INJECT_ADVERT, [
              {
                key,
                serviceData: args.serviceData,
                rssi: args.rssi,
                capturedAt: args.capturedAt,
                sourceMachineId,
              } satisfies BrowserInjectAdvertArgs,
            ]);
          } catch (error) {
            console.warn(
              `[browser] passkey inject to ${deps.machineName(machineId)} (${key}) failed: ${error instanceof Error ? error.message : String(error)}`
            );
          }
        })
      );
    },

    /** What `machineId` reported it can do for passkey relay; absent when neither is available. */
    relayCapability(machineId: string): PasskeyRelayCapability | undefined {
      return passkeyRelayOf.get(machineId);
    },
  };
  return browsers;
};

export type Browsers = ReturnType<typeof createBrowsers>;

const keyOf = (raw: string) => {
  const key = decodeURIComponent(raw);
  return isBrowserKey(key)
    ? key
    : problem(400, {
        code: "browser-key-unfit",
        detail: `${key} is no browser key.`,
      });
};

const machineBody = t.Object({
  machineId: t.Optional(t.String({ minLength: 1 })),
});

/** The person's browser routes, and what they do with a sign-in they shared from one (kept-sign-ins.ts). */
export const browserRoutes = (browsers: Browsers, signIns: KeptSignIns) =>
  new Elysia()
    .get("/api/browsers", () => browsers.list())
    .post("/api/browser-sign-ins/:id/take-back", async ({ params }) => {
      const taken: { ok: true } = { ok: true };
      return (await signIns.takeBack(params.id)) ?? taken;
    })
    .post(
      "/api/browsers/:key/takeover",
      {
        body: t.Object({
          machineId: t.Optional(t.String({ minLength: 1 })),
          requestId: t.Optional(t.String({ minLength: 1 })),
          instanceId: t.Optional(t.String({ minLength: 1 })),
          share: t.Optional(
            t.UnionEnum(["agent", "project", "everyone"] as const)
          ),
        }),
      },
      async ({ params, body }) => {
        const key = keyOf(params.key);
        return key instanceof ElysiaStatus
          ? key
          : await browsers.takeover(key, body);
      }
    )
    .post(
      "/api/browsers/:key/handback",
      { body: machineBody },
      async ({ params, body }) => {
        const key = keyOf(params.key);
        return key instanceof ElysiaStatus
          ? key
          : await browsers.handback(key, body.machineId);
      }
    )
    .post(
      "/api/browsers/:key/start",
      { body: machineBody },
      async ({ params, body }) => {
        const key = keyOf(params.key);
        return key instanceof ElysiaStatus
          ? key
          : await browsers.start(key, body.machineId);
      }
    )
    .post(
      "/api/browsers/:key/stop",
      { body: machineBody },
      async ({ params, body }) => {
        const key = keyOf(params.key);
        return key instanceof ElysiaStatus
          ? key
          : await browsers.stop(key, body.machineId);
      }
    )
    .post(
      "/api/browsers/:key/remove",
      { body: machineBody },
      async ({ params, body }) => {
        const key = keyOf(params.key);
        if (key instanceof ElysiaStatus) {
          return key;
        }
        const removed: { ok: true } = { ok: true };
        return (await browsers.remove(key, body.machineId)) ?? removed;
      }
    )
    .post(
      "/api/browsers/:key/passkey-answer",
      {
        body: t.Object({
          answer: t.Union([
            t.Object({
              authenticatorAttachment: t.Optional(t.String()),
              id: t.String({ minLength: 1 }),
              response: t.Object({
                authenticatorData: t.String({ minLength: 1 }),
                clientDataJSON: t.String({ minLength: 1 }),
                signature: t.String({ minLength: 1 }),
                userHandle: t.Optional(t.String()),
              }),
            }),
            t.Object({
              authenticatorAttachment: t.Optional(t.String()),
              credProps: t.Optional(t.Object({ rk: t.Optional(t.Boolean()) })),
              id: t.String({ minLength: 1 }),
              response: t.Object({
                attestationObject: t.String({ minLength: 1 }),
                clientDataJSON: t.String({ minLength: 1 }),
                transports: t.Array(t.String()),
              }),
            }),
            t.Object({ excluded: t.Literal(true) }),
          ]),
          ceremony: t.String({ minLength: 1 }),
        }),
      },
      async ({ params, body }) => {
        const key = keyOf(params.key);
        if (key instanceof ElysiaStatus) {
          return key;
        }
        const taken: { ok: true } = { ok: true };
        return (
          (await browsers.answerPasskey(key, body.ceremony, body.answer)) ??
          taken
        );
      }
    )
    .post(
      "/api/browsers/:key/passkey-refusal",
      { body: machineBody },
      async ({ params, body }) => {
        const key = keyOf(params.key);
        if (key instanceof ElysiaStatus) {
          return key;
        }
        const refused: { ok: true } = { ok: true };
        return (await browsers.refusePasskey(key, body.machineId)) ?? refused;
      }
    )
    .post(
      "/api/browsers/:key/passkey-advert",
      {
        body: t.Object({
          advert: t.String({ minLength: 1 }),
          machineId: t.Optional(t.String({ minLength: 1 })),
        }),
      },
      async ({ params, body }) => {
        const key = keyOf(params.key);
        if (key instanceof ElysiaStatus) {
          return key;
        }
        const relayed: { ok: true } = { ok: true };
        return (
          (await browsers.relayAdvert(key, body.machineId, body.advert)) ??
          relayed
        );
      }
    );
