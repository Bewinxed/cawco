/**
 * No session credential leaves this machine. A session's tools read its
 * credential from a file of its own (session-credential.ts); should the value
 * reach a tool's output all the same, it would be in every frame about it.
 * Everything the agent sends the hub goes through
 * {@link outbound} (`daemon.ts` `send`, the one socket exit: live frames,
 * control results with history and catalog reads, resume replays,
 * heartbeats), and every value this agent installed or verified that may
 * still grant something is replaced there with {@link REDACTED}. The agent's
 * own log lines go through {@link redactText} too.
 *
 * The values are kept, owner-only, in {@link redactionStoreFile} on disk
 * (hidden from every workspace boundary), so a transcript read after an agent
 * restart or a reboot is still redacted. The harness's own transcript on
 * this machine is left as the harness wrote it.
 *
 * WHAT THE STORE HOLDS: every credential that still grants something, live
 * or not yet confirmed revoked by the hub. A revoked one grants nothing, so
 * a transcript that shows it leaks nothing, and it leaves the store only on
 * the hub's word that it is revoked ({@link forgetRevoked}): the register's
 * ack names those of {@link storedHashes} it no longer honours, and the hub
 * names each it revokes as it does. Never on a guess or a timer alone.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isGone } from "@cawco/core/absent";
import type { MachineSend } from "@cawco/core/envelopes";
import { makeFolderSync } from "@cawco/core/folders";
import {
  encodeJson,
  type JsonPieces,
  jsonSizeEstimate,
  textPieces,
} from "@cawco/core/json-stream";
import {
  isRedactionStoreName,
  redactionStoreDir,
  redactionStoreFile,
} from "@cawco/core/paths/cawco";
import { writeStateFileSync } from "@cawco/core/state-file";
import { WIRE_PART_CHARS } from "@cawco/core/wire";
import { z } from "zod";
import { delegationHubUrl } from "./delegation";
import { gauge } from "./memory";
import { dropLeftCredentials, dropRevokedCredentials } from "./private-files";

const REDACTED = "[cawco credential]";

const storeFile = (): string =>
  redactionStoreFile(new URL(delegationHubUrl()).host);

/**
 * The store as read, by its path: the hub this agent serves names it.
 * `version` counts its changes, so what is built from it knows when to be
 * built again.
 */
let known: { file: string; values: Set<string>; version: number } | undefined;
/** Whether this agent's store was there and did not read: it is written anew from what the agent learns, without what it held ({@link sweepLeftCredentials}). */
let lostStore = false;
/** Each live session's own credential, for the stream carry. */
const bySession = new Map<string, string>();
gauge("redaction.sessions", () => bySession.size);
gauge("redaction.known", () => known?.values.size ?? 0);

const loaded = (): Set<string> => {
  const file = storeFile();
  if (known?.file !== file) {
    let values: Set<string>;
    try {
      values = new Set(JSON.parse(readFileSync(file, "utf8")));
    } catch (error) {
      values = new Set();
      lostStore ||= !isGone(error);
    }
    known = { file, values, version: 0 };
  }
  return known.values;
};

/** The store, as it is now, on disk. */
const saveStore = (values: Set<string>): void => {
  if (known) {
    known.version += 1;
  }
  makeFolderSync(redactionStoreDir(), { mode: 0o700 });
  writeStateFileSync(storeFile(), JSON.stringify([...values]), {
    mode: 0o600,
  });
};

/** A credential's name on the hub, which keeps hashes only (hub session-identity.ts). */
const hashOf = (credential: string): string =>
  createHash("sha256").update(credential).digest("hex");

/** A credential this agent installed or verified for `instanceId`. */
export const rememberCredential = (
  instanceId: string,
  credential: string
): void => {
  bySession.set(instanceId, credential);
  const values = loaded();
  if (values.has(credential)) {
    return;
  }
  values.add(credential);
  saveStore(values);
};

/** Every credential the store holds: each one this agent installed or verified that may still grant. */
export const heldCredentials = (): string[] => [...loaded()];

/**
 * The credential this agent installed or verified for session `instanceId`
 * that still grants (none once the hub revoked it): what its MCP gate adds
 * to the calls it relays to CawCo's server (mcp-host.ts `gateTarget`).
 */
export const sessionCredentialOf = (instanceId: string): string | undefined =>
  bySession.get(instanceId);

/** The session `credential` is of ({@link sessionCredentialOf}); undefined for one that grants nothing now. */
export const sessionHolding = (credential: string): string | undefined =>
  [...bySession].find(([, held]) => held === credential)?.[0];

/** The hub's name for each credential the store holds, for the register to ask about. */
export const storedHashes = (): string[] => [...loaded()].map(hashOf);

/**
 * The credentials the hub says it has revoked, out of the store: `hashes`
 * are the hub's names for them. What the store holds and the hub did not
 * name stays. How many went.
 */
export const forgetRevoked = (hashes: readonly string[]): number => {
  const revoked = new Set(hashes);
  const values = loaded();
  const gone = [...values].filter((value) => revoked.has(hashOf(value)));
  if (gone.length === 0) {
    return 0;
  }
  for (const value of gone) {
    values.delete(value);
  }
  for (const [instanceId, value] of bySession) {
    if (gone.includes(value)) {
      bySession.delete(instanceId);
    }
  }
  saveStore(values);
  dropRevokedCredentials(new Set(gone));
  console.info(
    `[redaction] ${gone.length} credential(s) the hub revoked left the store; ${values.size} still held`
  );
  return gone.length;
};

/**
 * Takes away the credential files an earlier agent left (private-files.ts
 * `dropLeftCredentials`), once this one has taken back what runs: a store
 * holds every credential that may still grant, from before its session is
 * told of it, so one in no store grants nothing. Every hub's store counts, as
 * agents of several share the files' folder; with one that can't be read, or
 * that this agent found so as it started, nothing goes.
 */
export const sweepLeftCredentials = (): void => {
  let granting: Set<string>;
  try {
    granting = new Set([...loaded(), ...storesNow().flatMap(heldIn)]);
    if (lostStore) {
      throw new Error("this agent's own did not read as it started");
    }
  } catch (error) {
    console.warn(
      `[redaction] what an earlier agent left of its sessions' credentials stays, as a store could not be read: ${error instanceof Error ? error.message : String(error)}`
    );
    return;
  }
  const gone = dropLeftCredentials(granting);
  if (gone > 0) {
    console.info(
      `[redaction] ${gone} credential file(s) of sessions that ended are gone`
    );
  }
};

/** `read`, or `none` where what it reads is not there; any other failure is thrown. */
const unlessGone = <T>(none: T, read: () => T): T => {
  try {
    return read();
  } catch (error) {
    if (isGone(error)) {
      return none;
    }
    throw error;
  }
};

/** Every hub's store on this machine, by path; none when their folder is not there. */
const storesNow = (): string[] =>
  unlessGone<string[]>([], () => readdirSync(redactionStoreDir()))
    .filter(isRedactionStoreName)
    .map((name) => join(redactionStoreDir(), name));

/** The credentials in the store at `path`; none in one that went since it was listed. */
const heldIn = (path: string): string[] =>
  unlessGone<string[]>([], () =>
    StoredCredentials.parse(JSON.parse(readFileSync(path, "utf8")))
  );

/** A store's file: its credentials. */
const StoredCredentials = z.array(z.string());

/**
 * The store as one pattern, and its longest value: rebuilt when the store
 * changes or is read afresh. Looking for each credential in turn cost a
 * 86 MB transcript read 1.0 s on the agent's loop with 200 of them, 10 s
 * with 2,000 (measured). As a trie, one pattern finds them all in one pass,
 * 0.13 s with 200, 0.4 s with 2,000.
 */
let matcher:
  | {
      longest: number;
      pattern: RegExp | null;
      values: Set<string>;
      version: number;
    }
  | undefined;

const matcherOf = (values: Set<string>) => {
  const version = known?.version ?? 0;
  if (matcher?.values !== values || matcher.version !== version) {
    const held = [...values].filter(Boolean);
    matcher = {
      values,
      version,
      longest: held.reduce((most, value) => Math.max(most, value.length), 0),
      pattern:
        held.length > 0
          ? // biome-ignore lint/style/useUnicodeRegex: the trie branches on code units (trieSource), and its escapes (`\-`) are not valid in u mode.
            new RegExp(trieSource(held), "g")
          : null,
    };
  }
  return matcher;
};

const escaped = (text: string): string =>
  text.replace(/[\\^$.*+?()[\]{}|/-]/gu, "\\$&");

/**
 * A pattern's source that matches each of `values` (none empty), as a trie:
 * the values that begin alike share that beginning, so at each place in a
 * text the pattern tries one branch per next character, not every value.
 * Code units, not code points: the pattern has no `u` flag, so a pair cut
 * between two branches still matches as the text holds it.
 */
const trieSource = (values: string[]): string => {
  const [only] = values;
  if (values.length === 1 && only !== undefined) {
    return escaped(only);
  }
  let ends = false;
  const byFirst = new Map<string, string[]>();
  for (const value of values) {
    if (!value) {
      ends = true;
      continue;
    }
    const first = value.charAt(0);
    const rest = byFirst.get(first);
    if (rest) {
      rest.push(value.slice(1));
    } else {
      byFirst.set(first, [value.slice(1)]);
    }
  }
  const branches = [...byFirst].map(
    ([first, rest]) => `${escaped(first)}${trieSource(rest)}`
  );
  const [single] = branches;
  const body =
    branches.length === 1 && single !== undefined
      ? single
      : `(?:${branches.join("|")})`;
  // A value that ends here, where longer ones go on: the longer is tried first.
  return ends ? `(?:${body})?` : body;
};

/** `text` with every credential this agent has held replaced. */
export const redactText = (text: string): string => {
  const { pattern } = matcherOf(loaded());
  return pattern ? text.replace(pattern, REDACTED) : text;
};

type DeltaField = "text" | "thinking" | "partial_json";

/**
 * A streamed content-block delta frame as the harness sent it; any other key
 * it carries is kept. Claude Code numbers its blocks (`index`); the frames
 * the agent makes of Codex, OpenCode, pi and agy carry no number.
 */
const DeltaPayload = z.looseObject({
  kind: z.literal("frame"),
  message: z.looseObject({
    type: z.literal("stream_event"),
    event: z.looseObject({
      type: z.literal("content_block_delta"),
      index: z.unknown().optional(),
      delta: z.record(z.string(), z.unknown()),
    }),
  }),
});
type DeltaPayload = z.infer<typeof DeltaPayload>;

interface Delta {
  delta: Record<string, unknown>;
  field: DeltaField;
  payload: DeltaPayload;
}

/** A streamed piece of one content block, if `envelope` is one. */
const deltaOf = (envelope: MachineSend): Delta | undefined => {
  if (envelope.verb !== "frames") {
    return undefined;
  }
  const parsed = DeltaPayload.safeParse(envelope.payload);
  if (!parsed.success) {
    return undefined;
  }
  const payload = parsed.data;
  const { event } = payload.message;
  for (const field of ["text", "thinking", "partial_json"] as const) {
    if (typeof event.delta[field] === "string") {
      return { delta: event.delta, field, payload };
    }
  }
  return undefined;
};

/**
 * Whether two deltas are pieces of one block: the same loop's (a subagent's
 * Task call, or the main one), of the same message where the harness names
 * it, the same number where it numbers them, and the same kind of words.
 */
const sameBlock = (a: Delta, b: Delta): boolean => {
  const [one, other] = [a.payload.message, b.payload.message];
  return (
    a.field === b.field &&
    one.event.index === other.event.index &&
    (one.parent_tool_use_id ?? null) === (other.parent_tool_use_id ?? null) &&
    one.message_id === other.message_id
  );
};

/** The same delta envelope, carrying `text` instead: what is written to the socket. */
const withText = (envelope: MachineSend, delta: Delta, text: string) => {
  const { payload } = delta;
  return {
    ...envelope,
    payload: {
      ...payload,
      message: {
        ...payload.message,
        event: {
          ...payload.message.event,
          delta: { ...delta.delta, [delta.field]: text },
        },
      },
    },
  };
};

/** How much of `text`'s end could be the start of `credential`. */
const heldTail = (text: string, credential: string | undefined): number => {
  if (!credential) {
    return 0;
  }
  for (
    let size = Math.min(credential.length - 1, text.length);
    size > 0;
    size -= 1
  ) {
    if (credential.startsWith(text.slice(-size))) {
      return size;
    }
  }
  return 0;
};

/** Streamed text a delta held back, by session, until the next piece. */
const carries = new Map<
  string,
  { envelope: MachineSend; delta: Delta; text: string }
>();
gauge("redaction.carries", () => carries.size);

/** One message for the socket: its JSON as it is written, and about how long. */
export interface OutboundMessage {
  chars: number;
  pieces: JsonPieces;
}

const whole = (text: string): OutboundMessage => ({
  pieces: textPieces(text),
  chars: text.length,
});

/**
 * `source` with every credential replaced, a piece at a time. Each piece is
 * redacted joined to the end of the one before, and that end is held back
 * from the output: as long as the longest credential, less one character, so
 * a credential that starts in text already given lies wholly inside it.
 */
const redactPieces = (source: JsonPieces): JsonPieces => {
  const { longest } = matcherOf(loaded());
  const hold = Math.max(0, longest - 1);
  let carry = "";
  let ended = false;
  return {
    next: () => {
      if (ended) {
        return;
      }
      const piece = source.next();
      if (piece === undefined) {
        ended = true;
        const rest = redactText(carry);
        carry = "";
        if (!rest) {
          return;
        }
        return rest;
      }
      const text = redactText(carry + piece);
      if (text.length <= hold) {
        carry = text;
        return "";
      }
      carry = text.slice(text.length - hold);
      return text.slice(0, text.length - hold);
    },
  };
};

/**
 * What goes on the socket for `envelope`, redacted: usually one message,
 * written as it is sent ({@link encodeJson}), so a transcript of tens of MB
 * is never encoded or redacted in one call. A credential streamed across two
 * deltas is never sent whole in pieces: a delta ending in the start of its
 * session's credential holds that tail back and sends it with the next
 * piece, or ahead of the next frame about that session.
 */
export const outbound = (envelope: MachineSend): OutboundMessage[] => {
  const out: OutboundMessage[] = [];
  const key = envelope.instanceId;
  const delta = deltaOf(envelope);
  const carried = key ? carries.get(key) : undefined;
  if (key && carried && !(delta && sameBlock(delta, carried.delta))) {
    carries.delete(key);
    out.push(
      whole(
        redactText(
          JSON.stringify(
            withText(carried.envelope, carried.delta, carried.text)
          )
        )
      )
    );
  }
  if (!(key && delta)) {
    out.push({
      pieces: redactPieces(encodeJson(envelope)),
      // Counted against the outbox's bound up to a part's worth (wire.ts).
      chars: jsonSizeEstimate(envelope, WIRE_PART_CHARS),
    });
    return out;
  }
  const joined = redactText(
    `${carries.get(key)?.text ?? ""}${String(delta.delta[delta.field])}`
  );
  carries.delete(key);
  const hold = heldTail(joined, bySession.get(key));
  const sent = joined.slice(0, joined.length - hold);
  if (sent) {
    out.push(whole(JSON.stringify(withText(envelope, delta, sent))));
  }
  if (hold) {
    carries.set(key, { envelope, delta, text: joined.slice(-hold) });
  }
  return out;
};

/** Every argument a log line prints, redacted. */
export const redactConsole = (): void => {
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    const write = console[method].bind(console);
    console[method] = (...args: unknown[]) =>
      write(
        ...args.map((arg) => {
          if (typeof arg === "string") {
            return redactText(arg);
          }
          if (arg instanceof Error) {
            return redactText(arg.stack ?? String(arg));
          }
          return arg;
        })
      );
  }
};
