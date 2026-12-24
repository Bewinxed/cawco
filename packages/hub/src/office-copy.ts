/**
 * A workbook's calculated copy (tsk-587 D12): what the hub answers the file
 * viewer's read of a workbook with (viewed-file.ts), wherever the workbook
 * is kept, since no call tells a workbook's stored
 * results current from stale and a viewer must never show a number left
 * over from before an edit. The source is never touched.
 *
 * - **Kept by content.** A copy is named by the SHA-256 of the bytes it was
 *   calculated from, and the local day it was calculated on: TODAY() and
 *   NOW() move with the clock, so a copy from another day is calculated
 *   again (and the days before are let go as a new one is kept). A workbook
 *   viewed again unchanged the same day is served at once.
 * - **One calculation per content at a time**: a per-key lock (core
 *   keyed-lock.ts, a one-permit semaphore per key in an `RcMap`), so two
 *   views of one workbook wait on one calculation, and other workbooks
 *   calculate beside it.
 * - **In a process of its own**: this build's `cawco office calculate --to`
 *   (agent office/command.ts), so a large workbook's seconds and hundreds
 *   of MB are never the hub's (the D12 checks: a 300,000-formula workbook
 *   took 5.2 s and 572 MB).
 *
 * - **A view never waits on a slow one**: past {@link CALCULATION_TIMEOUT}
 *   the run is stopped with everything it started, and the workbook is shown
 *   as saved.
 *
 * Copies live in the data dir, which no workspace reads: one project's
 * workbook is never another's to read.
 */
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { cawcoCommand } from "@cawco/core/cawco-command";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { cawcoDataDir } from "@cawco/core/paths/roots";
import { runLive } from "@cawco/core/run-captured";
import { hostEnvironment } from "@cawco/core/session-env";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { Clock, Duration, Effect, Schema } from "effect";
import { z } from "zod";

// @limit measured: the D12 checks' largest workbook, 300,000 formulas, calculated in 5.2 s with opening (project folder assets/4bf0781e/calc-checks/report.md); a person waits on this one, so half a minute, six times that, and then the values as saved
const CALCULATION_TIMEOUT = Duration.seconds(30);

/** Where the calculated copies are kept. */
const copiesDir = (): string => join(cawcoDataDir(), "office-calculated");

/** What a copy's calculation could not do, kept beside it. */
const CopyNotes = z.object({
  changed: z.boolean(),
  unevaluated: z.array(
    z.object({ address: z.string(), functions: z.array(z.string()) })
  ),
  budgetExhausted: z.boolean(),
  warnings: z.array(z.object({ part: z.string(), message: z.string() })),
});

/** A workbook's calculated copy: where it is, and what the engine could not do. */
export interface CalculatedCopy {
  /** The engine ran out of its budget: the cells it did not reach show their stored values. */
  readonly budgetExhausted: boolean;
  /** Whether calculating changed anything: when not, the copy is the workbook's own bytes. */
  readonly changed: boolean;
  /** The copy, an `.xlsx` in the daemon's data dir. */
  readonly path: string;
  /**
   * Formula cells the engine could not compute: each shows the value the
   * file stored, or none (the viewer marks a cell with none, so nothing
   * shown is made up).
   */
  readonly unevaluated: readonly {
    readonly address: string;
    readonly functions: readonly string[];
  }[];
}

/** The workbook could not be read or calculated: the words say why. */
export class CopyFailed extends Schema.TaggedError<CopyFailed>()("CopyFailed", {
  message: Schema.String,
}) {}

/** One calculation per copy's name at a time. */
const turns = makeKeyedLock<string>();

/** The local day of `ms`, `YYYY-MM-DD`. */
const localDay = (ms: number): string => {
  const at = new Date(ms);
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
};

/** `run`'s promise as an Effect, its rejection a {@link CopyFailed} that says `message` and why. */
const attempt = <A>(
  message: string,
  run: (signal: AbortSignal) => Promise<A>
): Effect.Effect<A, CopyFailed> =>
  Effect.tryPromise({
    try: run,
    catch: (error) =>
      new CopyFailed({
        message: `${message}: ${error instanceof Error ? error.message : String(error)}`,
      }),
  });

/** `text` as JSON, read as `unknown` for the notes' schema to narrow; undefined when it is none. */
const jsonOf = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** Every kept copy not of `day` let go. */
const letGoBefore = (dir: string, day: string) =>
  attempt("the copies of other days could not be let go", async () => {
    for (const name of await readdir(dir)) {
      if (!name.startsWith(`${day}-`)) {
        await rm(join(dir, name), { force: true });
      }
    }
  }).pipe(Effect.ignore);

/** How a calculation stopped for never ending reads. */
const UNENDED = {
  code: -1,
  stdout: "",
  stderr: `cawco office calculate did not end within ${Duration.format(CALCULATION_TIMEOUT)}`,
};

/**
 * The calculated copy of the workbook `source`, whose SHA-256 is `sha256`:
 * the one kept for its bytes today, else calculated and kept.
 */
export const calculatedCopy = Effect.fn("calculatedCopy")(function* (
  source: Blob,
  sha256: string
): Effect.fn.Return<CalculatedCopy, CopyFailed> {
  const day = localDay(yield* Clock.currentTimeMillis);
  const name = `${day}-${sha256}`;
  const dir = copiesDir();
  const copy = join(dir, `${name}.xlsx`);
  const notesPath = join(dir, `${name}.json`);
  return yield* turns.withLock(
    name,
    Effect.gen(function* () {
      const kept = yield* attempt("the copy's notes could not be read", () =>
        readRecord(notesPath, CopyNotes)
      ).pipe(Effect.orElseSucceed(() => undefined));
      if (kept) {
        return { path: copy, ...kept };
      }
      yield* letGoBefore(dir, day);
      // The child reads the very bytes hashed, whatever the source becomes meanwhile.
      const input = join(dir, `${name}.source.xlsx`);
      yield* attempt("the workbook could not be kept to calculate", async () =>
        writeStateFile(input, await source.bytes())
      );
      const ran = yield* attempt(
        "cawco office calculate could not be run",
        async (signal) => {
          const ended = await runLive(
            [...cawcoCommand("office"), "calculate", input, "--to", copy],
            { env: hostEnvironment(), signal }
          );
          switch (ended.kind) {
            case "answered":
              return ended.value;
            case "unanswered":
              return UNENDED;
            default:
              return ended satisfies never;
          }
        }
      ).pipe(
        Effect.timeoutOrElse({
          duration: CALCULATION_TIMEOUT,
          orElse: () => Effect.succeed(UNENDED),
        }),
        Effect.ensuring(
          attempt("the kept workbook could not be let go", () =>
            rm(input, { force: true })
          ).pipe(Effect.ignore)
        )
      );
      const notes =
        ran.code === 0 ? CopyNotes.safeParse(jsonOf(ran.stdout)) : undefined;
      if (!notes?.success) {
        return yield* new CopyFailed({
          message: `the workbook could not be calculated: ${(ran.stderr || ran.stdout).trim()}`,
        });
      }
      yield* attempt("the copy's notes could not be kept", () =>
        writeStateFile(notesPath, JSON.stringify(notes.data))
      );
      return { path: copy, ...notes.data };
    })
  );
});
