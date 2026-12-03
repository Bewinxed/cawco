/**
 * The daemon's calculated copy of a workbook (tsk-587 D12): what the file
 * viewer serves for a workbook (tsk-589), since no call tells a workbook's
 * stored results current from stale and a viewer must never show a number
 * left over from before an edit. The source is never touched.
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
 *   (command.ts), so a large workbook's seconds and hundreds of MB are
 *   never the daemon's (the D12 checks: a 300,000-formula workbook took
 *   5.2 s and 572 MB).
 *
 * Copies live in the data dir, which no workspace reads: one project's
 * workbook is never another's to read.
 */
import { createHash } from "node:crypto";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { cawcoDataDir } from "@cawco/core/paths/roots";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { Clock, Duration, Effect, Schema } from "effect";
import { z } from "zod";
import { cawcoCommand } from "../cawco-command";
import { fromPromise } from "../rejected";
import { toolEnv } from "../tools";
import { jsonOf, runProgram } from "./run";

// @limit measured: the D12 checks' largest workbook, 300,000 formulas, calculated in 5.2 s with opening (project folder assets/4bf0781e/calc-checks/report.md); five minutes is sixty times that
const CALCULATION_TIMEOUT = Duration.minutes(5);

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

/**
 * A workbook's calculated copy: where it is, and what the engine could not do.
 * @public What {@link calculatedCopy} answers, for its caller ahead (tsk-589).
 */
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

/**
 * The workbook could not be read or calculated: the words say why.
 * @public How {@link calculatedCopy} fails, for its caller ahead (tsk-589).
 */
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

const failed = (message: string) => (error: { message: string }) =>
  new CopyFailed({ message: `${message}: ${error.message}` });

/** Every kept copy not of `day` let go. */
const letGoBefore = (dir: string, day: string) =>
  fromPromise(async () => {
    for (const name of await readdir(dir)) {
      if (!name.startsWith(`${day}-`)) {
        await rm(join(dir, name), { force: true });
      }
    }
  }).pipe(Effect.ignore);

/**
 * The calculated copy of the workbook at `path`, as it is now: the one
 * kept for its bytes today, else calculated and kept.
 * @public The file viewer's read of a workbook, ahead of its caller: the
 * viewer slice (tsk-589) serves this copy when it serves a workbook.
 */
export const calculatedCopy = Effect.fn("calculatedCopy")(function* (
  path: string
): Effect.fn.Return<CalculatedCopy, CopyFailed> {
  const source = yield* fromPromise(() => Bun.file(path).bytes()).pipe(
    Effect.mapError(failed(`${path} could not be read`))
  );
  const day = localDay(yield* Clock.currentTimeMillis);
  const name = `${day}-${createHash("sha256").update(source).digest("hex")}`;
  const dir = copiesDir();
  const copy = join(dir, `${name}.xlsx`);
  const notesPath = join(dir, `${name}.json`);
  return yield* turns.withLock(
    name,
    Effect.gen(function* () {
      const kept = yield* fromPromise(() =>
        readRecord(notesPath, CopyNotes)
      ).pipe(Effect.orElseSucceed(() => undefined));
      if (kept) {
        return { path: copy, ...kept };
      }
      yield* letGoBefore(dir, day);
      // The child reads the very bytes hashed, whatever the source becomes meanwhile.
      const input = join(dir, `${name}.source.xlsx`);
      yield* fromPromise(() => writeStateFile(input, source)).pipe(
        Effect.mapError(failed("the workbook could not be kept to calculate"))
      );
      const ran = yield* runProgram(
        [...cawcoCommand("office"), "calculate", input, "--to", copy],
        toolEnv(),
        CALCULATION_TIMEOUT
      ).pipe(
        Effect.ensuring(
          fromPromise(() => rm(input, { force: true })).pipe(Effect.ignore)
        ),
        Effect.mapError(failed("cawco office calculate could not be run"))
      );
      const notes =
        ran.code === 0 ? CopyNotes.safeParse(jsonOf(ran.stdout)) : undefined;
      if (!notes?.success) {
        return yield* new CopyFailed({
          message: `the workbook could not be calculated: ${(ran.stderr || ran.stdout).trim()}`,
        });
      }
      yield* fromPromise(() =>
        writeStateFile(notesPath, JSON.stringify(notes.data))
      ).pipe(Effect.mapError(failed("the copy's notes could not be kept")));
      return { path: copy, ...notes.data };
    })
  );
});
