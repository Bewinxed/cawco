/**
 * Every request the hub sent this machine under an id (a `control`, `spawn`
 * or `fs` envelope's `requestId`), and its answer once it has one: what
 * makes the hub's word "sent again under the same id" safe. A link that
 * drops mid-request no longer fails it: the hub holds it and sends it again
 * on this machine's next register (hub machine-calls.ts `resendHeld`). Here an id
 * seen before is never run again: one with its answer kept is answered with
 * it, one still running answers when it ends (through whatever socket is up
 * then), and one this agent's last process was running when it ended is
 * answered that it was not run again. But for a session's start, which the
 * hub sends again only where no process of it is ({@link arriveStart}). Workspace creates and archives, inputs
 * written and a landing's commands so run once however often the
 * request comes.
 *
 * Kept on disk (`requests.jsonl` in CawCo's data dir), so a restart of this
 * agent still knows what it ran: each change appended as one line within
 * {@link WRITE_AFTER_MS}, the last line of an id its state, and flushed to
 * the disk within {@link FLUSH_AFTER_MS}, for a machine that goes down. The file is
 * written whole only once {@link COMPACT_AFTER} lines are appended, as the
 * entries kept then: the whole record, rewritten at every request, was
 * up to 4,096 ids and their answers written and flushed each time one
 * arrived and each time one was answered. Bounded: the newest
 * {@link REQUESTS_KEPT} ids, and answers up to {@link ANSWER_CHARS_KEPT}
 * characters of JSON in all, in memory; on disk, the ids and the answers
 * of up to {@link ANSWER_CHARS_ON_DISK} each.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { appendFile, open, rm } from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";
import { AGENT_RESTARTED_MID_REQUEST } from "@cawco/core/binary-updates";
import { makeFolder, makeFolderSync } from "@cawco/core/folders";
import type {
  ControlRefusal,
  ControlResultFrame as ControlResult,
} from "@cawco/core/frames";
import { jsonSizeEstimate } from "@cawco/core/json-stream";
import { makeLock } from "@cawco/core/keyed-lock";
import { machineLabel } from "@cawco/core/machine-names";
import { cawcoDataDir } from "@cawco/core/paths/roots";
import { writeStateFile } from "@cawco/core/state-file";
import { spawnWords } from "@cawco/core/words/spawn";
import { endAskedAt } from "./end-asked";

/**
 * Ids remembered. Our choice: far more than the requests a hub has in flight
 * to one machine at once (a conductor's lanes, their landings, the reads
 * of every open page), so an id is never forgotten while it can still come
 * again; a request is held no longer than its own deadline, an hour at most.
 */
const REQUESTS_KEPT = 4096;
/** Characters of answers kept in memory in all. Our choice: a few transcripts' worth. */
const ANSWER_CHARS_KEPT = 64 * 1024 * 1024;
/** The longest answer kept on disk. Our choice: every mutation's answer, no read's bulk. */
const ANSWER_CHARS_ON_DISK = 64 * 1024;
/** How soon a change reaches the disk. Our choice: well inside a reconnect's few seconds. */
const WRITE_AFTER_MS = 50;
/**
 * How soon a line written is flushed to the disk. A restart of this agent
 * reads what it wrote, flushed or not; only the machine itself going down
 * loses what is not. Each flush costs a btrfs disk 63 KB whatever its line
 * holds (buildpc, 2026-12-25), and one ran for every request and every
 * answer. Our choice.
 */
const FLUSH_AFTER_MS = 1000;
/** Lines appended before the file is written whole as the entries kept. Our choice: each id's two lines, twice over. */
const COMPACT_AFTER = 4 * REQUESTS_KEPT;

/** A start as it runs: whose, whether it has asked for its process, and how many of this agent's processes ended by themselves while on it. */
interface StartRun {
  ends: number;
  instanceId: string;
  launching?: true;
}

type Entry =
  /** Since `at`, epoch ms. */
  | { at: number; start?: StartRun; state: "running" }
  /** `answer` absent: answered, and the answer was too large to keep. */
  | { answer?: ControlResult; chars: number; state: "answered" }
  /** Running in this agent's last process when it ended, by `itself` or as somebody asked it to (end-asked.ts): for a start, its {@link StartRun}, that end counted. */
  | { itself: boolean; start?: StartRun; state: "interrupted" };

/** One line of the file: an id and its state as kept on disk. */
type Line = [
  string,
  {
    answer?: ControlResult;
    at?: number;
    itself?: boolean;
    start?: StartRun;
    state: string;
  },
];

const path = (): string => join(cawcoDataDir(), "requests.jsonl");
/** The whole record earlier agents kept, rewritten at every change: read once, by the first start that keeps lines, and removed once it writes its file whole. */
const formerPath = (): string => join(cawcoDataDir(), "requests.json");

const entries = new Map<string, Entry>();
/** When somebody last asked this agent to end: what its last process began before then was cut by that, not by an end of its own. */
const askedToEnd = endAskedAt();
let answerChars = 0;
/** Lines in the file since it was last written whole. */
let appended = 0;

/** An entry as the file keeps it. */
const lineOf = (id: string, entry: Entry): Line => [
  id,
  entry.state === "answered"
    ? {
        state: "answered",
        ...(entry.answer && entry.chars <= ANSWER_CHARS_ON_DISK
          ? { answer: entry.answer }
          : {}),
      }
    : entry,
];

/** A line the last process wrote, taken in: what it ran stays ran. */
const take = ([id, entry]: Line): void => {
  const was = entries.get(id);
  if (was?.state === "answered") {
    answerChars -= was.chars;
  }
  if (entry?.state === "answered") {
    const chars = entry.answer ? jsonSizeEstimate(entry.answer) : 0;
    entries.set(id, { state: "answered", answer: entry.answer, chars });
    answerChars += chars;
  } else {
    // One the last process was on carries when it began (none from an agent
    // before it was kept: that end is nobody's word); one interrupted before,
    // how it was. A line says all of it, so one written twice counts once.
    const cutNow = entry?.state === "running";
    const itself = cutNow
      ? (entry.at ?? 0) > askedToEnd
      : entry?.itself === true;
    const start = entry?.start;
    entries.set(id, {
      state: "interrupted",
      itself,
      ...(start
        ? {
            start: { ...start, ends: start.ends + Number(cutNow && itself) },
          }
        : {}),
    });
  }
};

/** What the last process wrote, read once as this one starts. A line cut short by a crash mid-write is left out. */
const load = (): void => {
  const former: Line[] | null = parsed(readText(formerPath()));
  if (Array.isArray(former)) {
    for (const line of former) {
      take(line);
    }
    appended = COMPACT_AFTER;
  }
  const text = readText(path());
  for (const one of text.split("\n")) {
    const line: Line | null = parsed(one);
    if (Array.isArray(line)) {
      take(line);
      appended += 1;
    }
  }
  // A line cut short would swallow the next one appended: the file is
  // written whole first.
  if (text && !text.endsWith("\n")) {
    appended = COMPACT_AFTER;
  }
};

/** A file's text; none when it is not there. */
const readText = (file: string): string => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

/** `text` as JSON, as its writer here wrote it; none when it is empty or cut short (a crash mid-write). */
const parsed = (text: string) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};
load();
trim();

/** The lines not yet written. */
const pending: Line[] = [];
let writing: ReturnType<typeof setTimeout> | undefined;
/** The writes of the file, one after another. */
const written = makeLock();

/** The next flush of the file, while lines written wait for one. */
let flushing: ReturnType<typeof setTimeout> | undefined;

/** Appends `lines`, flushed {@link FLUSH_AFTER_MS} on; or, past {@link COMPACT_AFTER}, writes the file whole as the entries kept. */
const write = async (lines: Line[]): Promise<void> => {
  if (appended + lines.length > COMPACT_AFTER) {
    const whole = [...entries].map(([id, entry]) => lineOf(id, entry));
    await writeStateFile(
      path(),
      `${whole.map((line) => JSON.stringify(line)).join("\n")}\n`
    );
    appended = whole.length;
    await rm(formerPath(), { force: true });
    return;
  }
  await makeFolder(cawcoDataDir());
  await appendFile(
    path(),
    `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`,
    { mode: 0o600 }
  );
  appended += lines.length;
  flushing ??= setTimeout(() => {
    flushing = undefined;
    written.run(flush).catch(unwritten);
  }, FLUSH_AFTER_MS);
  flushing.unref();
};

/** The lines written so far, on the disk. */
const flush = async (): Promise<void> => {
  const file = await open(path(), "r+");
  try {
    await file.datasync();
  } finally {
    await file.close();
  }
};

const unwritten = (error: unknown): void =>
  console.warn(
    `[requests] ${path()} could not be written: ${error instanceof Error ? error.message : String(error)}`
  );

/** `id`'s entry as it stands now, on disk within {@link WRITE_AFTER_MS}. */
const persist = (id: string): void => {
  const entry = entries.get(id);
  if (entry) {
    pending.push(lineOf(id, entry));
  }
  if (writing !== undefined) {
    return;
  }
  writing = setTimeout(() => {
    writing = undefined;
    const lines = pending.splice(0);
    written.run(() => write(lines)).catch(unwritten);
  }, WRITE_AFTER_MS);
};

/** The oldest ids, and their answers, past the bounds go. */
function trim(): void {
  for (const [id, entry] of entries) {
    if (entries.size <= REQUESTS_KEPT && answerChars <= ANSWER_CHARS_KEPT) {
      return;
    }
    if (entries.size > REQUESTS_KEPT) {
      entries.delete(id);
      if (entry.state === "answered") {
        answerChars -= entry.chars;
      }
    } else if (entry.state === "answered" && entry.answer) {
      entries.set(id, { state: "answered", chars: 0 });
      answerChars -= entry.chars;
    }
  }
}

const refused = (
  requestId: string,
  error: string,
  refusal?: ControlRefusal
): ControlResult => ({
  kind: "control_result",
  requestId,
  ok: false,
  error,
  ...(refusal ? { refusal } : {}),
});

/**
 * A request as it arrives. `run`: never seen, now running; the caller runs
 * it. `running`: running already; its answer goes when it ends. Otherwise
 * the answer to send for it, without running it again.
 */
export const arrive = (
  requestId: string
): "run" | "running" | ControlResult => {
  const entry = entries.get(requestId);
  if (entry === undefined) {
    entries.set(requestId, { state: "running", at: Date.now() });
    trim();
    persist(requestId);
    return "run";
  }
  if (entry.state === "running") {
    return "running";
  }
  if (entry.state === "interrupted") {
    return refused(requestId, AGENT_RESTARTED_MID_REQUEST, {
      kind: "unknown",
      message: AGENT_RESTARTED_MID_REQUEST,
      agentEnded: entry.itself ? "itself" : "asked",
    });
  }
  return (
    entry.answer ??
    refused(
      requestId,
      "This machine ran this request once already, and its answer was too large to keep for the time it came again; ask again for a fresh answer."
    )
  );
};

/** How many ends of this agent by itself, each while on the same start, end that start: once may be anything. */
const START_ENDS = 2;

/**
 * A session's start as it arrives, answered as {@link arrive} answers any
 * request, but for one this agent's last process was on when it ended: that
 * runs again. The hub sends it again where the machine's keepers have no
 * process of it (hub launches.ts), so nothing of it runs twice. A start that
 * takes its agent down with it would do so at each return, and the machine
 * never come up: once {@link START_ENDS} of its processes ended while on it
 * with nobody asking them to (end-asked.ts), it is answered that it is not
 * run again. Said on disk before it is run, for a process it ends at once.
 */
export const arriveStart = (
  requestId: string,
  instanceId: string
): "run" | "running" | ControlResult => {
  const entry = entries.get(requestId);
  if (entry && entry.state !== "interrupted") {
    return arrive(requestId);
  }
  const ends = entry?.start?.ends ?? 0;
  if (ends >= START_ENDS) {
    return refused(
      requestId,
      spawnWords.endedItsAgent(machineLabel(hostname()))
    );
  }
  keepStart(requestId, {
    state: "running",
    at: Date.now(),
    start: { ends, instanceId },
  });
  trim();
  return "run";
};

/** The start under `requestId` asks for its process now: what a keeper holds of it is not made until the start is answered ({@link cutStarts}). */
export const startLaunches = (requestId: string | undefined): void => {
  const entry = requestId ? entries.get(requestId) : undefined;
  if (requestId && entry?.state === "running" && entry.start) {
    keepStart(requestId, {
      ...entry,
      start: { ...entry.start, launching: true },
    });
  }
};

/**
 * The sessions whose start this agent's last process was cut in after it
 * asked for its process: one a keeper holds of them is half made (it may
 * lack its credential or its mode) and was handed no message, as what is
 * sent to a session waits behind its start.
 */
export const cutStarts = (): ReadonlySet<string> =>
  new Set(
    [...entries.values()].flatMap((entry) =>
      entry.state === "interrupted" && entry.start?.launching
        ? [entry.start.instanceId]
        : []
    )
  );

/** What the cut start of `instanceId` left is ended, or a start since has taken its place: a process held under it from here is whole. */
export const cutStartOver = (instanceId: string): void => {
  for (const [requestId, entry] of [...entries]) {
    if (
      entry.state === "interrupted" &&
      entry.start?.launching &&
      entry.start.instanceId === instanceId
    ) {
      const { launching: _over, ...start } = entry.start;
      keepStart(requestId, { ...entry, start });
    }
  }
};

/**
 * A start's entry, on disk before this returns: what comes next may end this
 * process, or be a message only an answered start's session is handed. On a
 * disk that takes no write the start goes on: the record is the next agent's.
 */
const keepStart = (requestId: string, entry: Entry): void => {
  entries.set(requestId, entry);
  try {
    makeFolderSync(cawcoDataDir());
    appendFileSync(path(), `${JSON.stringify(lineOf(requestId, entry))}\n`, {
      mode: 0o600,
    });
  } catch (error) {
    unwritten(error);
  }
  // Again behind the lines on their way, where the file is written whole meanwhile.
  persist(requestId);
};

/**
 * WORK THE HUB WAITS ON THAT THIS RECORD NEVER ANSWERS: a stop, by its
 * request id, and a send, by its message's uuid, each named on every beat
 * while this machine holds it ({@link runningIds}). Kept in memory alone and
 * never in {@link entries}, so neither is answered from here when it comes
 * again: a stop the hub delivers again under its id after this agent
 * restarted runs again (a stop is the same decision however often it
 * comes, session-lifecycle.ts `reconcile`), and a send is its own once-only
 * by its uuid (session.ts `#handedBefore`). How many arrivals of each id
 * are held now.
 */
const holding = new Map<string, number>();
/** Who else names ids this machine holds: the supervisor's sends handed to a process and not yet read. */
const holders: (() => Iterable<string>)[] = [];

/**
 * `id` (a stop's request id, a send's uuid) is held from now until the
 * returned release: named on every beat between, so the hub waits on it
 * while it is here. Its release is called once, as its turn ends.
 */
export const holdNamed = (id: string): (() => void) => {
  holding.set(id, (holding.get(id) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    const left = (holding.get(id) ?? 1) - 1;
    if (left > 0) {
      holding.set(id, left);
    } else {
      holding.delete(id);
    }
  };
};

/** `held` names ids this machine holds on every beat too, read as each beat is sent. */
export const nameHeld = (held: () => Iterable<string>): void => {
  holders.push(held);
};

/**
 * The ids of the requests this machine runs now, arrived and not yet
 * answered, and of the stops and sends it holds ({@link holdNamed},
 * {@link nameHeld}): what every beat names, so the hub waits on each while
 * it is here (core protocol.ts `HeartbeatPayload.working`).
 */
export const runningIds = (): string[] => [
  ...new Set([
    ...[...entries].flatMap(([id, entry]) =>
      entry.state === "running" ? [id] : []
    ),
    ...holding.keys(),
    ...holders.flatMap((held) => [...held()]),
  ]),
];

/** A request's answer, as it goes out: kept for the time it comes again. */
export const keepAnswer = (frame: ControlResult): void => {
  const { requestId } = frame;
  const entry = requestId ? entries.get(requestId) : undefined;
  if (!(requestId && entry?.state === "running")) {
    return;
  }
  const chars = jsonSizeEstimate(frame);
  const answered = { state: "answered", answer: frame, chars } as const;
  answerChars += chars;
  if (entry.start) {
    keepStart(requestId, answered);
  } else {
    entries.set(requestId, answered);
    persist(requestId);
  }
  trim();
};
