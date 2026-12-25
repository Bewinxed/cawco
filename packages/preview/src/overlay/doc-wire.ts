/**
 * What the overlay's page code and its doc worker (doc-worker.ts) say to
 * each other: plain data, Yjs updates as bytes. The artifact's Yjs doc
 * lives in the worker, a realm of its own, so the page's realm holds no
 * Yjs of CawCo's: a previewed app's page has only its own Yjs, or none. The
 * page keeps a mirror of the doc's maps (mirror.ts); the worker runs Yjs,
 * the doc's socket with y-websocket's protocol, the person's Send, and the
 * copy kept on the device (y-indexeddb).
 *
 * The worker hears the page's realm on the witness's port alone
 * (witness.ts): what the overlay says, wrapped `{ say }` ({@link ToWorker}),
 * each press the witness saw, `{ press }` (credit.ts `Press`, as JSON), each
 * that rubs ink out, `{ rubs }`, the page's write key as its key script
 * hands it, `{ key }`, and the dashboard's port, `{ keeper }` (core
 * typed-words.ts), with the witness's own word for it.
 * Its first message, on its own global, is the witness's {@link Trust}.
 */

import type { ChoiceChange } from "@cawco/core/choices";

/** One write to a mirrored map: a key set to a plain value, or deleted. */
export type WriteOp =
  | { deleted: true; key: string; map: string }
  | { key: string; map: string; value: unknown };

/**
 * Who made a transaction the worker reports: the page's own writes
 * (`page`), the worker's own sweep of deleted pins (`local`), the hub
 * through the socket (`remote`), the device's copy (`kept`), the hub's copy
 * embedded in the page (`seed`), or the page's replica (`replica`, a
 * canvas's host page, which runs a Yjs doc of its own).
 */
export type ChangeOrigin =
  "kept" | "local" | "page" | "remote" | "replica" | "seed";

/** The device's copy of a joined doc: its database's name, or none where the page keeps no IndexedDB. */
export type DeviceCopy = string | null;

/**
 * The witness's first word to the worker, with its port: whether the Apple
 * app hosts the page in the page's own realm (`app`), whose word on the
 * person's comments is believed as it comes (core page-writes.ts); whether the
 * page's write key is coming (core page-writes.ts), which the witness hands
 * on the port as `{ key }` once its key script runs (null where none came),
 * and where the worker may take it, the page's own origin and the artifact
 * the key is for. The worker takes no other first word, and no second.
 */
export interface Trust {
  app: boolean;
  artifact: string | null;
  host: string;
  keyed: boolean;
  protocol: string;
  type: "trust";
}

/**
 * How long the person's Send is held for the hub, ms (doc-worker.ts `send`):
 * the link down (a restart, a tunnel's blip) and back, then the hub's
 * answer. Our call: a nightly's restart stood the hub down 6 s on the
 * owner's machine (2026-11-05), a scratch fleet's hub takes about 15 s to
 * start.
 */
export const SEND_HOLD_MS = 60_000;

/**
 * How a Send the worker posted went: sent; refused with the hub's answer;
 * held past its hold; or never posted, because no press of the person's on
 * a Send let it (`unpressed`) or the worker holds no write key for it
 * (`unkeyed`).
 */
export type SendOutcome =
  | { kind: "sent" }
  | { body: string; kind: "answered"; status: number }
  | { kind: "held" }
  | { kind: "refused"; why: "unkeyed" | "unpressed" };

export type ToWorker =
  /** The hub's copy embedded in the page's overlay tag. */
  | { type: "seed"; update: Uint8Array }
  /** Join the artifact's doc: its socket at `url`/`room`, its device copy. */
  | {
      device: DeviceCopy;
      params: Record<string, string>;
      room: string;
      type: "join";
      url: string;
    }
  /** A fresh doc in place of the one held, numbered `generation`. */
  | { generation: number; type: "replace" }
  /** A batch of the page's writes, in one transaction, numbered `seq`. */
  | { ops: WriteOp[]; seq: number; type: "write" }
  /** A field as it is typed in, not written until typing rests: kept on the device meanwhile (core typed-words.ts). */
  | { change: ChoiceChange; type: "typing" }
  /** Whether the person is writing in a field of the page's (writing.ts): the hub holds the page's own Send meanwhile. */
  | { type: "writing"; writing: boolean }
  /** The fields the page has now, each by its key: what it is called there. */
  | { fields: Record<string, string>; type: "fields" }
  /** The socket closed and opened again now (the host's Try again). */
  | { type: "reconnect" }
  /** What the doc holds that the hub isn't known to, sealed, for the host's Send to carry; answered as `writes` with the same `id`. */
  | { id: number; type: "writes" }
  /** The person's Send (`cawco.send`): posted by the worker, answered as `sent` with the same `id`. */
  | { control: string | null; id: number; text: string; type: "send" }
  /** Whether the page is shown: the silence watch rests while it is hidden. */
  | { type: "shown"; visible: boolean }
  /** The page's replica wants the doc: its whole state now, then every change. */
  | { type: "replicate" }
  /** A change the page's replica made, to doc `generation`. */
  | { generation: number; type: "replica-update"; update: Uint8Array };

export type FromWorker =
  /**
   * One transaction's changes to the mirrored maps of doc `generation`, its
   * values as they stand after it, and the page's last write batch the
   * worker had applied by then (`seq`).
   */
  | {
      deleted: Record<string, string[]>;
      generation: number;
      origin: ChangeOrigin;
      seq: number;
      set: Record<string, Record<string, unknown>>;
      type: "changes";
    }
  /** The socket began connecting. */
  | { type: "connecting" }
  /** The doc holds the hub's state. */
  | { type: "synced" }
  /** The link is lost, and why; `silent` when the hub's beat stopped. */
  | { error: string; silent: boolean; type: "lost" }
  /** What the device kept of the doc is merged in, or there is none to wait for. */
  | { type: "stored" }
  /**
   * The hub would not keep what the page wrote: the doc started again as
   * `generation`, and the hub's reason.
   */
  | { generation: number; reason: string; type: "refused" }
  /**
   * The hub replaced the doc (core doc-swap.ts): the one that took its place
   * is `generation`, whole: the hub's, with what the person wrote on the old
   * one that the hub never took. `set` is its mirrored maps, and `seq` as in
   * `changes`.
   */
  | {
      generation: number;
      seq: number;
      set: Record<string, Record<string, unknown>>;
      type: "replaced";
    }
  /** The worker would not keep a write no act of the person's let, and why: the page's mirror stands as the doc does again. `keys`: those of `state`, an answer each. */
  | { keys: string[]; reason: string; type: "unkept" }
  /**
   * Doc `generation`'s whole state, or one change to it, for the page's
   * replica. `taken`, where it took a replaced doc's place: the record (core
   * doc-swap.ts `retire`) of all the worker held of that one, which it holds
   * now; what the page wrote there past it is the page's to carry.
   */
  | {
      generation: number;
      taken?: Uint8Array;
      type: "replica";
      update: Uint8Array;
    }
  /**
   * What the doc holds that the hub isn't known to (the page's writes, the
   * device's), and its deletions, as one update in base64, sealed with the
   * page's write key where the worker holds one (core `sealedWrites`): the
   * answer to ask `id`.
   */
  | { id: number; type: "writes"; writes: string }
  /** How the Send asked as `id` went. */
  | { id: number; outcome: SendOutcome; type: "sent" };
