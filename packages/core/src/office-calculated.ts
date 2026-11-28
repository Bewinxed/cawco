/**
 * A workbook's calculated copy (tsk-587 D12): what every server of a file
 * answers the one file view's ask for a workbook with (file-view-wire.ts
 * `CALCULATED_HEADER`), since no call tells a workbook's stored results
 * current from stale and a view must never show a number left over from
 * before an edit. The source is never touched. The daemon serves it for a
 * machine's preview (agent preview.ts), the hub for its project folders,
 * attachments, task outputs and folder previews: one calculation path,
 * this build's `cawco office calculate --to` (agent office/command.ts).
 *
 * - **Kept by content.** A copy is named by the SHA-256 of the bytes it was
 *   calculated from, and the local day it was calculated on: TODAY() and
 *   NOW() move with the clock, so a copy from another day is calculated
 *   again (and the days before are let go as a new one is kept). A workbook
 *   viewed again unchanged the same day is served at once.
 * - **One calculation per content at a time**: a per-key lock (keyed-lock.ts,
 *   a one-permit semaphore per key in an `RcMap`), so two views of one
 *   workbook wait on one calculation, and other workbooks calculate beside
 *   it.
 * - **In a process of its own**: `cawco office calculate --to`, so a large
 *   workbook's seconds and hundreds of MB are never the server's (the D12
 *   checks: a 300,000-formula workbook took 5.2 s and 572 MB).
 *
 * Copies live in the data dir, which no workspace reads: one project's
 * workbook is never another's to read.
 */
import { createHash } from "node:crypto";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { Clock, Duration, Effect, Schema } from "effect";
import { z } from "zod";
import { cawcoCommand } from "./cawco-command";
import { fileKindOf } from "./file-kinds";
import {
  CALCULATED,
  CALCULATED_HEADER,
  UNCALCULATED_HEADER,
  UNCALCULATED_MOST,
} from "./file-view-wire";
import { makeKeyedLock } from "./keyed-lock";
import { cawcoDataDir } from "./paths/roots";
import { hostEnvironment } from "./session-env";
import { readRecord, writeStateFile } from "./state-file";
import { spawnRead, untether } from "./tether";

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

/** A workbook's calculated copy: where it is, and what the engine could not do. */
export interface CalculatedCopy {
  /** The engine ran out of its budget: the cells it did not reach show their stored values. */
  readonly budgetExhausted: boolean;
  /** Whether calculating changed anything: when not, the copy is the workbook's own bytes. */
  readonly changed: boolean;
  /** The copy, an `.xlsx` in the data dir. */
  readonly path: string;
  /**
   * Formula cells the engine could not compute: each shows the value the
   * file stored, or none (the view marks the cell, so nothing shown is
   * made up).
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

/** `run`'s promise, its rejection a {@link CopyFailed} that starts with `what`. */
const attempt = <A>(what: string, run: (signal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (error) =>
      new CopyFailed({
        message: `${what}: ${error instanceof Error ? error.message : String(error)}`,
      }),
  });

/** Every kept copy not of `day` let go. */
const letGoBefore = (dir: string, day: string) =>
  attempt("the copies of other days could not be let go", async () => {
    for (const name of await readdir(dir)) {
      if (!name.startsWith(`${day}-`)) {
        await rm(join(dir, name), { force: true });
      }
    }
  }).pipe(Effect.ignore);

/** `cawco office calculate <input> --to <copy>` run to its end: its code and what it said; code -1 once it ran past its time. */
const calculateInChild = (input: string, copy: string) =>
  attempt("cawco office calculate could not be run", async (signal) => {
    const child = spawnRead(
      [...cawcoCommand("office"), "calculate", input, "--to", copy],
      { env: hostEnvironment(), signal, stderr: "pipe" }
    );
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]).finally(() => untether(child.stdin));
    return { code, stdout, stderr };
  }).pipe(
    Effect.timeoutOrElse({
      duration: CALCULATION_TIMEOUT,
      orElse: () =>
        Effect.succeed({
          code: -1,
          stdout: "",
          stderr: `cawco office calculate did not end within ${Duration.format(CALCULATION_TIMEOUT)}`,
        }),
    })
  );

/** `text` as JSON, read as `unknown` for a schema to narrow; undefined when it is none. */
const jsonOf = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    // Not JSON: the schema reads nothing.
  }
};

/**
 * The calculated copy of a workbook whose bytes are `source`: the one kept
 * for those bytes today, else calculated and kept.
 */
const calculatedCopy = Effect.fn("calculatedCopy")(function* (
  source: Uint8Array
): Effect.fn.Return<CalculatedCopy, CopyFailed> {
  const day = localDay(yield* Clock.currentTimeMillis);
  const name = `${day}-${createHash("sha256").update(source).digest("hex")}`;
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
      yield* attempt("the workbook could not be kept to calculate", () =>
        writeStateFile(input, source)
      );
      const ran = yield* calculateInChild(input, copy).pipe(
        Effect.ensuring(
          attempt("", () => rm(input, { force: true })).pipe(Effect.ignore)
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

/**
 * Whether `request` is the one file view's ask for a workbook's calculated
 * copy: of `name`, when the server knows the file's name, a workbook (one
 * that serves bytes by their hash alone takes the view's word for it, and
 * a file that is no workbook is answered as it is, its calculation
 * refused).
 */
export const asksCalculated = (request: Request, name?: string): boolean =>
  request.headers.get(CALCULATED_HEADER) === CALCULATED &&
  (name === undefined || fileKindOf(name) === "sheet");

/** What every answer of a file a workbook's view may ask for carries, so no cache hands one ask's answer to the other. */
export const CALCULATED_VARY = CALCULATED_HEADER;

/**
 * What the view's ask for a workbook whose bytes are `source` is answered
 * with: its calculated copy, the cells it could not work out named in
 * `UNCALCULATED_HEADER`, never kept by a cache for another ask. A workbook
 * the calculation refuses is answered as it is: its view draws what it
 * saved, or says why its reader refused it.
 */
export const calculatedFile = (
  source: Uint8Array,
  type: string
): Promise<{ body: Blob; headers: Record<string, string> }> =>
  Effect.runPromise(
    calculatedCopy(source).pipe(
      Effect.map((copy) => ({
        body: Bun.file(copy.path),
        headers: {
          "content-type": type,
          "cache-control": "no-store",
          vary: CALCULATED_VARY,
          [UNCALCULATED_HEADER]: JSON.stringify(
            copy.unevaluated
              .slice(0, UNCALCULATED_MOST)
              .map((cell) => cell.address)
          ),
        },
      })),
      Effect.catchTag("CopyFailed", (failed) =>
        Effect.sync(() => {
          console.warn(
            `A workbook's calculated copy failed: ${failed.message}`
          );
          return {
            body: new Blob([source.slice()]),
            headers: {
              "content-type": type,
              "cache-control": "no-store",
              vary: CALCULATED_VARY,
            },
          };
        })
      )
    )
  );
