/**
 * The files the fleet's and each project's rules are written in for the
 * machine's sessions (fleet-harness-set.ts, fleet-place-set.ts,
 * fleet-mcp-set.ts), written and read so that a damaged one never reads as no
 * rules:
 *
 * - Each process holds what it last read whole, or wrote. A file found
 *   damaged or gone is read from there, and the machine's agent
 *   ({@link restoreRules}) writes it again at once.
 * - A process that holds none refuses ({@link FleetRulesUnread}). The agent
 *   reads each once as it starts and writes a damaged one again from the
 *   fleet's rows it keeps (fleet-converger.ts `#rulesAtStart`), or waits for
 *   the hub to send them; what a session is started with or answers by waits
 *   for that ({@link rulesWhole}).
 *
 * A set that holds nothing is a set: it stays empty. A file that never was is
 * none.
 */
import { rm } from "node:fs/promises";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import {
  isDamagedRecord,
  readRecord,
  writeStateFile,
} from "@cawco/core/state-file";
import { Schema } from "effect";
import type { z } from "zod";
import type { FleetPart } from "./fleet-parts";
import { errorText } from "./session-log";

/** A rules file this process can't read and holds nothing of. */
export class FleetRulesUnread extends Schema.TaggedError<FleetRulesUnread>()(
  "FleetRulesUnread",
  { file: Schema.String, message: Schema.String, reason: Schema.String }
) {
  constructor(file: string, reason: string) {
    super({
      file,
      message: `the fleet's rules can't be read here, so nothing they decide goes ahead until they are: ${file} (${reason})`,
      reason,
    });
  }
}

/** Each file as this process last read it whole, or wrote it. */
const held = new Map<string, unknown>();

/** Each file's writes, one after another: one written again never lands over a newer. */
const writing = makeKeyedLock<string>();

/** What the machine's agent does of a file it found damaged and has written again. */
let restored: ((file: string, reason: string) => void) | undefined;

/** This process writes a damaged file again ({@link readRules}), and `tell` hears of each: the machine's agent alone. */
export const restoreRules = (
  tell: (file: string, reason: string) => void
): void => {
  restored = tell;
};

let whole: Promise<void> = Promise.resolve();

/** What is read of the rules waits for `ready` ({@link rulesWhole}). */
export const holdRules = (ready: Promise<void>): void => {
  whole = ready;
};

/** Once every rules file reads whole here: at once in every process but an agent that found one it can't read. */
export const rulesWhole = (): Promise<void> => whole;

let written: ((parts: ReadonlySet<FleetPart>) => Promise<void>) | undefined;

/** Who hears that a fleet sync has written what `parts` of it hold, every file whole ({@link rulesWritten}). */
export const onRulesWritten = (
  hear: (parts: ReadonlySet<FleetPart>) => Promise<void>
): void => {
  written = hear;
};

/** A fleet sync has written the last of its rules files (fleet.ts `converge`), with other harnesses' own files yet to come. */
export const rulesWritten = async (
  parts: ReadonlySet<FleetPart>
): Promise<void> => {
  await written?.(parts);
};

const text = (value: unknown): string => JSON.stringify(value, null, 2);

/** `value`, written whole as `file`. */
export const writeRules = (file: string, value: unknown): Promise<void> =>
  writing.run(file, async () => {
    await writeStateFile(file, text(value));
    held.set(file, value);
  });

/** `file` taken away: what it held is no rule any more. */
export const dropRules = (file: string): Promise<void> =>
  writing.run(file, async () => {
    held.delete(file);
    await rm(file, { force: true });
  });

/**
 * What `file` holds: none for one that never was. `gone` says what a missing
 * one is to a process that doesn't write them, when it read it before: taken
 * away with its place, or lost.
 */
export const readRules = async <S extends z.ZodType>(
  file: string,
  schema: S,
  gone: "lost" | "taken-away"
): Promise<z.output<S> | undefined> => {
  let reason = "it is gone";
  try {
    const stored = await readRecord(file, schema);
    if (stored !== undefined) {
      held.set(file, stored);
      return stored;
    }
    if (!held.has(file)) {
      return;
    }
    if (!restored && gone === "taken-away") {
      held.delete(file);
      return;
    }
  } catch (error) {
    reason = isDamagedRecord(error) ? error.reason : errorText(error);
  }
  if (!held.has(file)) {
    throw new FleetRulesUnread(file, reason);
  }
  // What `schema` read of it before, or what was written of that shape.
  const kept = held.get(file) as z.output<S>;
  if (restored) {
    const tell = restored;
    await writing.run(file, async () => {
      // Written since by another: nothing to do. One taken away stays so.
      const now = await readRecord(file, schema).catch(() => undefined);
      if (now === undefined && held.has(file)) {
        await writeStateFile(file, text(held.get(file)));
        tell(file, reason);
      }
    });
  }
  return kept;
};
