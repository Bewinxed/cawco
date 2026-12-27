import { ARTIFACT_SESSION_REFUSED } from "@cawco/core/artifact-session";
import {
  type ArtifactChoices,
  type ChoiceEntry,
  changedEntry,
  choiceEntryProblem,
  ownWordsEntry,
} from "@cawco/core/choices";
import {
  type ActivityLine,
  activityOf,
  type CommentTarget,
  commentOn,
  deleteHeldReply,
  deletePin,
  goneOf,
  honourDeletions,
  indexEntries,
  lostWrites,
  type Pin,
  type RefusedWrites,
  readPins,
  replyToPin,
  resolvePin,
  type Said,
  type SendBody,
  seeChanges,
  seenOf,
  seePin,
  sendHeld,
  writePin,
} from "@cawco/core/comments/model";
import {
  ARTIFACT_GONE,
  deviceDocName,
  RESYNC_MS,
  reopenStalled,
  tendDeviceDocs,
  watchSilence,
} from "@cawco/core/doc-link";
import type { ArtifactChanges, DocMeta } from "@cawco/core/doc-meta";
import { docMeta, getMeta } from "@cawco/core/doc-meta";
import {
  carryOver,
  docSwap,
  heldDoc,
  MESSAGE_REPLACED,
  type Retired,
  retiredFrom,
} from "@cawco/core/doc-swap";
import { type HeldSends, pageWaits, type SentTo } from "@cawco/core/held-sends";
import type { StageState } from "@cawco/core/stage";
import {
  keepTuned,
  TUNED_MAP,
  type TunedRecord,
  tunedRecords,
} from "@cawco/core/tuned";
import { sendDraft, type UnsentDraft } from "@cawco/core/unsent-words";
import { commentWords } from "@cawco/core/words/comments";
import { goesOnce } from "@cawco/core/words/held-sends";
import { previewWords } from "@cawco/core/words/preview";
import { IndexeddbPersistence } from "y-indexeddb";
import { readAuthMessage } from "y-protocols/auth";
import { messageAuth, WebsocketProvider } from "y-websocket";
import { applyUpdate, Doc, encodeStateAsUpdate } from "yjs";
import { hub } from "#lib/platform/hub.js";
import { hubDone, hubRefusal } from "#lib/platform/hub-read.js";
import { socketProtocols } from "#lib/platform/page-key.js";
import { openPageWrites } from "./open-pages";

/**
 * The pane's hold on an artifact's live document (Projects spec §5.10): the
 * pins and their threads, which the pane's rail and cards read and the
 * person writes (a comment, a reply, resolve, reopen, delete), here and
 * never through the page, whose script could write as they do (core
 * page-writes.ts); the hub delivers them to the session once quiet
 * (artifacts/marks.ts). The page in the pane joins the same doc itself
 * (the overlay), on its own preview origin, which writes its picks and
 * places its pins; the pane joins it on the dashboard's origin, through the
 * hub's `/ws/artifact/<session>/<artifact>`. Each keeps the doc on its
 * device as well (y-indexeddb), so what the person writes while a link is
 * down stays through a reload and goes to the hub as it syncs again.
 */

/**
 * How long a link may go on dropping before the pane says so, ms: the
 * pane's own before its first sync and after it, and the page's
 * (page-link.svelte.ts). y-websocket reopens a dropped socket within
 * 2.5 s, so a drop a reconnect fixes (a proxy's or tunnel's, a hub or
 * dashboard restarting) is over well inside it. A link found silent (core
 * doc-link.ts `watchSilence`) is said at once: its silence was the grace.
 * Our call.
 */
export const LINK_DOWN_MS = 15_000;

/** A socket to the hub with the page's key as it stands at each open (page-key.ts): y-websocket opens every one it reopens with the protocols it was made with, so a key replaced since was refused each time. The browser's own is taken as each opens: the hub a states file stands the page on (hub/hub-fixture.ts) puts one in its place after this module is read. */
const KeyedSocket = new Proxy(WebSocket, {
  construct: (_browsers, [url]: [string | URL]) =>
    new WebSocket(url, socketProtocols()),
});

/** The doc as the pane reads it. */
export interface ArtifactView extends ArtifactChoices {
  /** Each pin's lines of what changed for it, by pin id (the doc's `activity`, the hub's). */
  activity: Readonly<Record<string, ActivityLine[]>>;
  /** What changed since the person looked, as the hub read it (`meta.changes`); null before any revision did. */
  changes: ArtifactChanges | null;
  /** The key of a folder preview's files, as the hub stamps it at each write of them (`meta.folderKey`). */
  folderKey: string | null;
  /** The comments deleted, by id (core `goneOf`). */
  gone: ReadonlySet<string>;
  /** The build a design graph is drawn from, and when an edit last moved it (core doc-meta.ts `graph`); null for one its stage alone draws. */
  graph: DocMeta["graph"] | null;
  /** Why no session has his answers: the hub's own Send of them reached none (`meta.notSent`), or his Send is held on the project (core held-sends.ts); null once a session has them. */
  notSent: string | null;
  /** {@link notSent} is a Send his project holds, which a decision page's own foot says; false for one that reached no session, which no page says. */
  notSentHeld: boolean;
  /** A decision page, carrying its own Send at its foot (`meta.ownSend`): the panel's head stands none for it. */
  ownSend: boolean;
  /** The pins, by number. */
  pins: Pin[];
  /** When the session last changed it, a revision or a new ask (`meta.revisedAt`): a Send after it is unanswered. */
  revisedAt: string | null;
  /** The anchors of the latest changes the person has looked at (the doc's `seen`, core `seenOf`). */
  seen: ReadonlySet<string>;
  /** The session that heard the last Send (`meta.sentTo`, core held-sends.ts); null when the hub kept no word of it. */
  sentTo: SentTo | null;
  /** A sheet's stage, as the hub keeps it (live components): its status and the errors in the modules the sheet imports. */
  stage: StageState | null;
  /** A component's tuned timing, every move's records (the doc's `tuned` map, core tuned.ts). */
  tuned: TunedRecord[];
  /** Why its code doesn't build as its agent left it, while its last build stands (core doc-meta.ts `unbuildable`); null while it does. */
  unbuildable: string | null;
  /** What the person sent of it that its project holds, and why (`meta.waits`, core held-sends.ts); null when it holds none. */
  waits: HeldSends | null;
}

/**
 * Whether the pane holds the hub's doc yet: `reading` until its first sync
 * lands, `synced` from then on, `failed` before it ever synced when the hub
 * refused the link, or when the link has dropped for {@link LINK_DOWN_MS}
 * with y-websocket reopening it or its socket fell silent, with why as a
 * sentence of its own; `lost` when either happens after it, the last good view kept (as the
 * board does). A sync after either clears it.
 */
export type DocSync =
  | { state: "reading" }
  | { state: "synced" }
  | { state: "failed"; why: string }
  | { state: "lost"; why: string };

/**
 * What the Comments list stands on: `quiet` while the first sync is inside
 * `--duration-loop` (nothing said), `reading` past it, `ready` once held,
 * or why it couldn't be read.
 */
export type ListHold = "quiet" | "reading" | "ready" | { failed: string };

export interface ArtifactDoc {
  /**
   * The person answers question `key` in his own words, with no pick (core
   * `ownWordsEntry`): a card's id, or a design graph's `picked`; a sentence
   * when it was not kept.
   */
  answerInWords: (key: string, words: string) => string | null;
  /**
   * The person's pick or note on choice `key` of a page, as the page's own
   * option and note write it (core `changedEntry`: a pick replaces the
   * options and keeps the note, a note keeps the options); a sentence when it
   * was not kept.
   */
  choose: (
    key: string,
    change: { options: string[] } | { note: string }
  ) => string | null;
  /** The person's comment on `target`, where the page says it stands: its pin, or a sentence when it was not kept. */
  comment: (target: CommentTarget, said: Said) => Pin | string;
  /** A comment of theirs the hub refused, written again whole. */
  commentAgain: (pin: Pin) => void;
  /** The person deletes pin `pin`, and the ink it alone stands on; a sentence when it was not. */
  delete: (pin: string) => string | null;
  /** The person deletes a reply they hold in pin `pin`'s thread (core `deleteHeldReply`); a sentence when it was sent meanwhile. */
  deleteReply: (pin: string, entry: string) => string | null;
  destroy: () => void;
  /**
   * A value kept under `key` on a page, as its own `cawco.set` keeps one
   * (a setup's stages, drawn as the board in the project's page): the hub
   * takes it within the bridge's bounds (core `choiceEntryProblem`); a
   * sentence when it was not kept.
   */
  keep: (key: string, value: unknown) => string | null;
  /**
   * A component's tuned timing kept, every move's records (core tuned.ts
   * `keepTuned`: the doc's `tuned` map, a move each, within its own bounds,
   * never a choice entry's); a sentence when it was not kept.
   */
  keepTuned: (records: readonly TunedRecord[]) => string | null;
  /** The person's words, and what they attached, in pin `pin`'s thread; a sentence when they were not kept. */
  reply: (pin: string, said: Said) => string | null;
  /** The person resolves pin `pin`, or reopens it; a sentence when it was not. */
  resolve: (pin: string, resolved: boolean) => string | null;
  /** Try again on a link that failed or stands lost: a new socket now (reading again before the first sync). */
  retry: () => void;
  /** The person looked at pin `pin`'s thread: what the agent answered there is seen. */
  see: (pin: string) => void;
  /** The person looked at these of revision `revision`'s changes: each is seen. */
  seeChanges: (revision: number, anchors: string[]) => void;
  /** The person sends a comment or replies kept unsent from before an update (core unsent-words.ts `sendDraft`): the pin as it stands, or a sentence when it was not. */
  sendDraft: (draft: UnsentDraft) => Pin | string;
  /** The person's Send all: every comment and reply they held let go with their note (core `sendHeld`); a sentence when nothing went. */
  sendHeld: (note: Said) => string | null;
}

/** A sentence's last mark. */
const ENDS_SENTENCE = /[.!?]$/u;

/** Why the hub refused the link for good (y-websocket's `closed`), as its own sentence: its reason when it gave one. */
const refusedWhy = ({ code, reason }: { code: number; reason: string }) => {
  const said = reason.trim();
  if (said) {
    return ENDS_SENTENCE.test(said) ? said : `${said}.`;
  }
  return previewWords.linkRefused(code);
};

/** Why the link is down after {@link LINK_DOWN_MS} of reconnects: the last close's code, or attempts that never opened. */
const downWhy = (code: number | null): string =>
  code === null ? previewWords.linkNeverOpened : previewWords.linkDropped(code);

/** Why the link is down when its open socket heard nothing for core `SILENT_MS`. */
const SILENT_WHY = previewWords.linkSilent;

const viewOf = (doc: Doc): ArtifactView => {
  const meta = docMeta(doc);
  const gone = goneOf(doc);
  // One its tombstone names is deleted, though a merge wrote it a moment ago.
  const pins = [...readPins(doc).values()].filter((pin) => !gone.has(pin.id));
  const changes = meta.get("changes") ?? null;
  const waits = meta.get("waits");
  const held = pageWaits({
    revisedAt: meta.get("revisedAt"),
    sentAt: meta.get("sentAt"),
    sentWaited: meta.get("sentWaited"),
    waits,
  });
  return {
    activity: activityOf(doc).toJSON(),
    changes,
    seen: new Set(
      changes ? (seenOf(doc).get(String(changes.revision)) ?? []) : []
    ),
    choices: doc.getMap("state").toJSON(),
    folderKey: meta.get("folderKey") ?? null,
    gone: new Set(gone.keys()),
    pageHash: meta.get("pageHash") ?? null,
    sentAt: meta.get("sentAt") ?? null,
    sentTo: meta.get("sentTo") ?? null,
    notSent: meta.get("notSent")?.why ?? (held ? goesOnce(held) : null),
    notSentHeld: held !== null && meta.get("notSent") === undefined,
    ownSend: meta.get("ownSend") === true,
    pins: pins.sort((a, b) => a.number - b.number),
    revisedAt: meta.get("revisedAt") ?? null,
    graph: meta.get("graph") ?? null,
    stage: meta.get("stage") ?? null,
    unbuildable: meta.get("unbuildable") ?? null,
    tuned: tunedRecords(doc.getMap(TUNED_MAP).toJSON()),
    waits: waits ?? null,
  };
};

/** Where the page itself joins the doc: the path on its own preview origin, which the hello names. */
export const artifactSyncPath = (artifactId: string): string =>
  `/__cawco/artifact/${artifactId}`;

/** The hub's send on the dashboard's own origin, the one a page's `cawco.send` reaches on its preview origin. */
async function postSend(
  instanceId: string,
  artifactId: string,
  body: Pick<SendBody, "again" | "control" | "pins" | "writes">,
  again: string
): Promise<void> {
  await hubDone(
    hub.api
      .instances({ id: instanceId })
      .artifacts({ artifact: artifactId })
      .send.post(body),
    (refused) => hubRefusal(refused, again)
  );
}

/**
 * The person's Send (the head's, a Needs you row's, named by `control`):
 * the page's picks go to the session, carrying what a frame open on it in
 * this tab shows that the hub isn't known to hold (open-pages.ts); with
 * none open, the hub's doc is what goes. Their comments go by themselves.
 */
export const sendArtifact = async (
  instanceId: string,
  artifactId: string,
  control: "needs-you" | "panel-head" | "panel-more"
): Promise<void> => {
  const writes = await openPageWrites(artifactId);
  await postSend(
    instanceId,
    artifactId,
    { control, ...(writes ? { writes } : {}) },
    commentWords.notSentThen
  );
};

/**
 * What the frames open on artifact `artifactId` in this tab show that the
 * hub isn't known to hold (open-pages.ts), kept in its doc over the
 * dashboard's own link: for a page whose own link can't come back, where
 * its address serves it no more. Nothing goes to the session.
 */
export const keepOpenWrites = async (artifactId: string): Promise<void> => {
  const writes = await openPageWrites(artifactId);
  if (writes) {
    await hubDone(
      hub.api.artifacts({ artifact: artifactId }).writes.post({ writes }),
      hubRefusal
    );
  }
};

/** A comment's Try again, after a delivery no one took: it goes to the session now. */
export const retryComment = (
  instanceId: string,
  artifactId: string,
  pin: string
): Promise<void> =>
  postSend(instanceId, artifactId, { pins: [pin] }, commentWords.notGoneThen);

/** A comment's Ask again: an update changed what it stands on with no answer, so it goes to the session again, whole. */
export const askAgain = (
  instanceId: string,
  artifactId: string,
  pin: string
): Promise<void> =>
  postSend(
    instanceId,
    artifactId,
    { again: [pin] },
    "so the comment wasn't asked again. Ask again."
  );

/**
 * Joins the artifact's doc: `changed` hears every view of it, each sync's
 * too (an empty doc's first), and `synced` hears whether it is held yet
 * ({@link DocSync}), starting at `reading`. The socket is kept as core
 * doc-link.ts says: y-websocket's resync is its keepalive, a drop is
 * reopened by y-websocket itself and resyncs, an attempt that never opens
 * is tried again, and an open socket silent for core `SILENT_MS` is said
 * down at once and opened again. A write of the pane's the hub would not
 * keep is said on the socket, which stays (hub artifacts/sync.ts
 * `refusal`): `refused` hears the hub's reason and what of the person's
 * the hub didn't keep (core `lostWrites`: replies, resolves, deletes, Send
 * all and its note), so each is kept aside where it was made; then the pane
 * goes on in a fresh doc, a new Yjs client, on a socket of its own, as the
 * page's overlay does (Yjs takes one client's updates in clock order only,
 * so the old one's would all wait on the refused write). When the hub has
 * replaced the doc (its `MESSAGE_REPLACED`), the pane goes on in the one it
 * holds, on the device too, until the new one is whole (core doc-swap.ts
 * `docSwap`), and what the hub never took is carried onto it.
 */
export function joinArtifact(
  instanceId: string,
  artifactId: string,
  changed: (view: ArtifactView) => void,
  synced: (sync: DocSync) => void,
  refused: (why: string, lost: RefusedWrites) => void
): ArtifactDoc {
  // The hub's `/ws/artifact/<session>/<artifact>`, through the dashboard's
  // own `/ws` relay: never the preview's origin, which is the page's.
  const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/artifact/${encodeURIComponent(instanceId)}`;
  let held = false;
  /** The pane let it go: a rejoin still queued doesn't start. */
  let gone = false;
  /** A refusal's reason and a copy of the refused doc, until the fresh doc has the hub's (core `lostWrites`). */
  let refusing: { refused: Doc; why: string } | null = null;
  /** The doc that takes the held one's place once it holds the hub's. */
  const swap = docSwap();
  /** The pane is closing its own socket (Try again, a rejoin, its end): not a drop. */
  let closingOurs = false;
  /** Running from a drop until a sync: says the link down at its end. */
  let downTimer: ReturnType<typeof setTimeout> | undefined;
  /** The last drop's close code; null when the attempts never opened. */
  let lastDrop: number | null = null;
  /** The link was said lost after the first sync: the next sync says it back. */
  let lost = false;

  const watchStalls = (joined: WebsocketProvider) =>
    reopenStalled(joined, () => dropped(null));

  /** An open socket that heard nothing for core `SILENT_MS`: said at once, the silence its grace; the watch reopens it. */
  const watchQuiet = (joined: WebsocketProvider) =>
    watchSilence(
      joined,
      () => {
        clearDown();
        sayDown(SILENT_WHY);
      },
      document
    );

  const ours = (close: () => void) => {
    closingOurs = true;
    try {
      close();
    } finally {
      closingOurs = false;
    }
  };

  const clearDown = () => {
    clearTimeout(downTimer);
    downTimer = undefined;
  };

  /**
   * The link dropped: y-websocket reopens it, and only a link still down
   * after LINK_DOWN_MS is said, `failed` before the first sync and `lost`
   * after it.
   */
  function dropped(code: number | null) {
    lastDrop = code;
    if (downTimer !== undefined) {
      return;
    }
    downTimer = setTimeout(() => {
      downTimer = undefined;
      if (!gone) {
        sayDown(downWhy(lastDrop));
      }
    }, LINK_DOWN_MS);
  }

  /** The link said down now, `why`: `failed` before the first sync, `lost` after it. */
  function sayDown(why: string) {
    if (held) {
      lost = true;
      synced({ state: "lost", why });
    } else {
      synced({ state: "failed", why });
    }
  }

  /**
   * `into` kept on the device, and the device's copies of artifacts no one
   * has opened lately let go (core `tendDeviceDocs`); none where the browser
   * keeps no IndexedDB.
   */
  function keepOnDevice(into: Doc): IndexeddbPersistence | null {
    try {
      if (!globalThis.indexedDB) {
        return null;
      }
    } catch {
      return null;
    }
    tendDeviceDocs(artifactId);
    return new IndexeddbPersistence(deviceDocName(artifactId), into);
  }

  let doc = heldDoc();
  let kept = keepOnDevice(doc);
  let provider = join(doc);
  let stalls = watchStalls(provider);
  let quiet = watchQuiet(provider);

  function join(into: Doc): WebsocketProvider {
    // A pin deleted anywhere stays deleted here (core `honourDeletions`).
    honourDeletions(into, indexEntries(into));
    into.on("update", () => {
      // One on its way is shown once it is whole ({@link takeNext}).
      if (into === doc) {
        changed(viewOf(into));
      }
    });
    const joined = new WebsocketProvider(url, artifactId, into, {
      disableBc: true,
      resyncInterval: RESYNC_MS,
      WebSocketPolyfill: KeyedSocket,
      // The hub closes a held pane's socket so that it opens again as what it
      // is now (hub-auth.ts `closeSockets`: its page's key replaced, pairing
      // turned on). Any other close of its choosing, or a first open it
      // refused, stands.
      shouldReconnect: ({ code }) =>
        code < 4400 ||
        code > 4499 ||
        (held && code === ARTIFACT_SESSION_REFUSED.unpaired),
    });
    joined.on("sync", (now: boolean) => {
      if (!now) {
        return;
      }
      clearDown();
      if (joined === provider) {
        takeNext(joined);
      }
      // Replaced once more meanwhile: the newer one is on its way.
      if (into !== doc) {
        return;
      }
      changed(viewOf(into));
      // The hub's doc is in after a refusal: what of the person's it holds
      // not is theirs to keep aside.
      if (refusing && into === doc) {
        const { refused: was, why } = refusing;
        refusing = null;
        refused(why, lostWrites(was, into));
        was.destroy();
      }
      if (!held || lost) {
        held = true;
        lost = false;
        synced({ state: "synced" });
      }
    });
    // The hub's word that it would not keep a write of the pane's (hub
    // artifacts/sync.ts `refusal`, y-protocols' permission denied).
    joined.messageHandlers[messageAuth] = (_encoder, decoder) =>
      readAuthMessage(decoder, into, (_doc, reason) => {
        if (joined === provider) {
          refusedBy(reason, into);
        }
      });
    // The hub's word that the doc this holds was replaced (core doc-swap.ts).
    joined.messageHandlers[MESSAGE_REPLACED] = (_encoder, decoder) => {
      const retired = retiredFrom(decoder);
      if (joined === provider) {
        // Out of y-websocket's own message handling first.
        queueMicrotask(() => replacedBy(retired, joined));
      }
    };
    joined.on("connection-close", (event: CloseEvent | null) => {
      // The artifact was removed: nothing of it is kept on the device, and it is no drop to say.
      if (event?.code === ARTIFACT_GONE) {
        kept?.clearData().catch(() => undefined);
        kept = null;
        return;
      }
      // y-websocket's own null close is its no-message check on an open
      // socket: a drop like any other. A stalled attempt's and a silent
      // socket's are said by their watches.
      if (!(closingOurs || stalls.reopening() || quiet.reopening())) {
        dropped(event?.code ?? null);
      }
    });
    // A close it won't reopen (`shouldReconnect`): the hub refused the link, said at once.
    joined.on("closed", (close) => {
      if (!held) {
        clearDown();
        synced({ state: "failed", why: refusedWhy(close) });
      }
    });
    return joined;
  }

  /**
   * The hub would not keep a write of the pane's: the reason and what of
   * the person's `from` held that the hub's doc doesn't go to `refused`,
   * which keeps the person's refused writes aside, and the pane goes on in a fresh doc ({@link again}).
   */
  function refusedBy(reason: string, from: Doc) {
    const said = reason.trim() || previewWords.hubDidntKeep;
    // The refused doc as it stood, kept until the hub's is in: what of the
    // person's it held that the hub's doesn't is theirs to keep aside.
    const copy = new Doc();
    applyUpdate(copy, encodeStateAsUpdate(from));
    refusing?.refused.destroy();
    refusing = {
      why: ENDS_SENTENCE.test(said) ? said : `${said}.`,
      refused: copy,
    };
    // Out of y-websocket's own message handling first.
    queueMicrotask(again);
  }

  /** The pane's socket let go, and what watched it. */
  function letLink() {
    stalls.stop();
    quiet.stop();
    ours(() => provider.destroy());
  }

  /** A socket of its own for `into`, and its watches. */
  function link(into: Doc) {
    provider = join(into);
    stalls = watchStalls(provider);
    quiet = watchQuiet(provider);
  }

  /** The hub replaced the doc on the socket `from`: the one that takes its place is filled from the hub, and the pane goes on in the one it holds until then. */
  function replacedBy(retired: Retired, from: WebsocketProvider) {
    if (gone || from !== provider) {
      return;
    }
    letLink();
    link(swap.begin(retired));
  }

  /**
   * The doc that takes the replaced one's place holds the hub's: what the
   * person wrote that the hub never took goes onto it, and the pane stands on
   * it. The device lets its copy of the old one go before it keeps the new
   * one, so the old one never comes back into it.
   */
  function takeNext(from: WebsocketProvider) {
    const taken = swap.whole(doc, (message) =>
      from.ws?.send(message as Uint8Array<ArrayBuffer>)
    );
    if (!taken) {
      return;
    }
    const { doc: fresh, retired } = taken;
    const stale = doc;
    const cleared = kept?.clearData() ?? Promise.resolve();
    kept = null;
    carryOver(stale, fresh, retired, "carried");
    doc = fresh;
    stale.destroy();
    cleared
      .catch(() => undefined)
      .then(() => {
        if (!gone && doc === fresh) {
          kept = keepOnDevice(fresh);
        }
      });
  }

  /**
   * After a refused write: a fresh doc of the hub's, a new Yjs client on a
   * socket of its own, the device's copy of the old one cleared first so
   * the refused write never comes back into it.
   */
  function again() {
    if (gone) {
      return;
    }
    letLink();
    const refusedCopy = kept;
    kept = null;
    swap.drop();
    doc.destroy();
    doc = heldDoc();
    const fresh = doc;
    (refusedCopy?.clearData() ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => {
        if (!gone && doc === fresh) {
          kept = keepOnDevice(fresh);
          link(fresh);
        }
      });
  }

  /** A question answered without a pick, `made` on the page the person sees now, kept under `key`; a sentence when it was not. */
  function keepPickless(
    key: string,
    made: (pageHash: string, at: string) => ChoiceEntry
  ): string | null {
    const pageHash = getMeta(doc, "pageHash");
    if (typeof pageHash !== "string") {
      return previewWords.notKeptYet;
    }
    const entry = made(pageHash, new Date().toISOString());
    const problem = choiceEntryProblem(key, entry);
    if (problem) {
      return problem;
    }
    doc.getMap<ChoiceEntry>("state").set(key, entry);
    return null;
  }

  return {
    // Numbered after the hub's own: none is written before they are held.
    comment: (target, said) =>
      held ? commentOn(doc, target, said) : previewWords.notKeptYet,
    commentAgain: (pin) => writePin(doc, pin),
    sendDraft: (draft) => sendDraft(doc, draft),
    reply: (pin, said) => replyToPin(doc, pin, said),
    resolve: (pin, resolved) => resolvePin(doc, pin, resolved),
    sendHeld: (note) => {
      const sent = sendHeld(doc, note);
      return typeof sent === "string" ? sent : null;
    },
    see: (pin) => seePin(doc, pin, new Date().toISOString()),
    seeChanges: (revision, anchors) => seeChanges(doc, revision, anchors),
    delete: (pin) => deletePin(doc, pin),
    deleteReply: (pin, entry) => deleteHeldReply(doc, pin, entry),
    keep: (key, value) => {
      const pageHash = getMeta(doc, "pageHash");
      if (typeof pageHash !== "string") {
        return previewWords.notKeptYet;
      }
      const entry: ChoiceEntry = {
        options: [],
        note: null,
        value,
        pageHash,
        at: new Date().toISOString(),
      };
      const problem = choiceEntryProblem(key, entry);
      if (problem) {
        return problem;
      }
      doc.getMap("state").set(key, entry);
      return null;
    },
    choose: (key, change) => {
      const pageHash = getMeta(doc, "pageHash");
      if (typeof pageHash !== "string") {
        return previewWords.notKeptYet;
      }
      const state = doc.getMap<ChoiceEntry>("state");
      const entry = changedEntry(
        state.get(key),
        { choice: key, pageHash, ...change },
        new Date().toISOString()
      );
      const problem = choiceEntryProblem(key, entry);
      if (problem) {
        return problem;
      }
      state.set(key, entry);
      return null;
    },
    answerInWords: (key, words) =>
      keepPickless(key, (pageHash, at) => ownWordsEntry(words, pageHash, at)),
    keepTuned: (records) => {
      const pageHash = getMeta(doc, "pageHash");
      if (typeof pageHash !== "string") {
        return previewWords.notKeptYet;
      }
      keepTuned(doc, records, pageHash, new Date().toISOString());
      return null;
    },
    retry: () => {
      clearDown();
      if (!held) {
        synced({ state: "reading" });
      }
      ours(() => provider.disconnect());
      provider.connect();
    },
    destroy: () => {
      gone = true;
      refusing?.refused.destroy();
      refusing = null;
      clearDown();
      letLink();
      swap.drop();
      doc.destroy();
    },
  };
}
