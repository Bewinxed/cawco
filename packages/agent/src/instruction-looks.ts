/**
 * Whether a workspace's harness may read its instruction files now, asked of
 * a thread of its own (instruction-looks-worker.ts), so no launch and no
 * message holds the agent's loop while a clone is looked through.
 *
 * One look runs at a time. Asks for the same one that come before it begins
 * share it; one that comes later gets the next, so each is judged by what
 * stood there once it had come.
 */
import { makeLock } from "@cawco/core/keyed-lock";
import { standalone } from "@cawco/core/runtime";
import type { InstructionsAt, Verdict } from "@cawco/core/workspace-judge";
import { Deferred, Effect } from "effect";
import { runPromise } from "./daemon-runtime";

/** What the thread is asked: the policy's file, and what `judgeInstructions` judges by it. */
export interface LookAsk extends Omit<InstructionsAt, "reading"> {
  readonly policy: string;
}

/** One ask as the thread takes it, and its verdict as it answers: the number of a look goes with both, so an answer that comes late is no other look's. */
export interface Numbered<What> {
  readonly look: number;
  readonly what: What;
}

/** Where the thread is: the binary's own entry when compiled, the source beside this file otherwise. */
const WORKER_URL = new URL(
  standalone
    ? "./scripts/binary/instruction-looks-worker.js"
    : "./instruction-looks-worker.ts",
  import.meta.url
);

let thread: Worker | undefined;
/** The look that runs now, and its verdict once there is one. */
let running: Numbered<Deferred.Deferred<Verdict>> | undefined;
let looks = 0;

const answer = ({ look, what }: Numbered<Verdict>): void => {
  if (running?.look === look) {
    Deferred.doneUnsafe(running.what, Effect.succeed(what));
    running = undefined;
  }
};

/** A look that came to no answer, which refuses what was asked. */
const unjudged = (why: string): Verdict => ({
  ok: false,
  reason: `cawco: the instruction files of this session's workspace could not be judged: ${why}`,
});

/** The thread, started when there is none. One that ends refuses what it was judging, and the next look starts another. */
const started = (): Worker => {
  if (thread) {
    return thread;
  }
  const made = new Worker(WORKER_URL, { ref: false, smol: true });
  const lost = (why: string): void => {
    if (thread === made) {
      thread = undefined;
      made.terminate();
      if (running) {
        answer({ look: running.look, what: unjudged(why) });
      }
    }
  };
  made.onmessage = ({ data }: MessageEvent<Numbered<Verdict>>) => answer(data);
  made.addEventListener("error", (event) => lost(event.message));
  made.addEventListener("close", () =>
    lost("the thread that reads them ended")
  );
  thread = made;
  return made;
};

const lookNow = (ask: LookAsk): Effect.Effect<Verdict> =>
  Effect.suspend(() => {
    looks += 1;
    running = { look: looks, what: Deferred.makeUnsafe<Verdict>() };
    started().postMessage({
      look: looks,
      what: ask,
    } satisfies Numbered<LookAsk>);
    return Deferred.await(running.what);
  }).pipe(
    Effect.catchDefect((defect) => Effect.succeed(unjudged(String(defect))))
  );

const turns = makeLock();
/** The looks asked for that have not begun, by what each asks. */
const coming = new Map<string, Promise<Verdict>>();

/** The verdict on `ask` by a look that begins after this call. It never rejects: a look that fails refuses. */
export const lookAtInstructions = (ask: LookAsk): Promise<Verdict> => {
  const key = JSON.stringify([ask.policy, ask.harness, ask.cwd, ask.refusing]);
  const shared = coming.get(key);
  if (shared) {
    return shared;
  }
  let begun = false;
  const asked = runPromise(
    turns.withLock(
      Effect.suspend(() => {
        begun = true;
        coming.delete(key);
        return lookNow(ask);
      })
    )
  );
  if (!begun) {
    coming.set(key, asked);
  }
  return asked;
};
