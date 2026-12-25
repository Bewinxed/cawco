/**
 * WHAT A SESSION'S HARNESS PROCESS STARTED DOES NOT OUTLIVE ITS DEATH,
 * but for the commands CawCo took out of it before it ended it itself
 * (kept-jobs.ts). A Claude Code, pi or OpenCode process killed from outside
 * (an OOM kill, a stray `kill`) leaves the command its turn was running behind: adopted by
 * init, with nobody to end it, on the host and in a workspace alike
 * (2026-10-24: the probe kit's kill of a Claude CLI left two `sleep`s
 * running under PID 1). Its keeper's own sweep ends only what its last
 * reading of the tree held, every half minute (sessiond server.ts
 * `SURVEY_INTERVAL_MS`), so a command started inside that interval is missed.
 *
 * So the agent records each session's tree while its commands run: from its
 * model's shell call until no shell call of its is running, the harness
 * process's descendants and the process groups they lead, each by its
 * start, read every {@link RECORD_EVERY_MS}, one reading of the table for
 * every session (a harness may spawn the command
 * well after the call: OpenCode's waits on its own permission step). Each
 * reading keeps what still runs of the last, so a background command the
 * turn left is still held after its call returned. When its harness
 * process is found dead, everything recorded that is still the same
 * process, what it started since and the members of the groups it leads, is
 * told to end (SIGTERM) and killed after {@link LEFT_GRACE_MS}; each one is
 * named in the agent's log. Nothing is ended while the harness process
 * lives: an OpenCode server that runs on for other sessions keeps its work.
 * Read by lineage, on Linux and macOS alike (core `processLineage`).
 */

import {
  commandLine,
  commandLines,
  type ProcessLineage,
  processLineage,
  processTable,
} from "@cawco/core/process-identity";
import { listedPid, signal as signalPid } from "@cawco/core/signal";
import { cutShort } from "@cawco/core/words/helpers";
import { workWords } from "@cawco/core/words/work";

/** How long what a dead harness left is given to end on SIGTERM before SIGKILL. Ours: the sweep's own (sessiond `SWEEP_GRACE_MS`). */
const LEFT_GRACE_MS = 2000;
/** When, after a shell call, its command's tree is first read: as it spawns. */
const RECORD_FIRST_MS = 300;
/** How often it is read again while a shell call of the session runs. Ours: the agent's pulse's own beat. */
const RECORD_EVERY_MS = 2000;

/** A process as one reading knew it: its start says it is still the same one; its command line, as it was then. */
interface Known {
  command: string;
  started: string;
}

interface Recorded {
  /** The harness process: its pid and its start. */
  root: { pid: number; started: string };
  /** Each process found under it, by pid. */
  tree: Map<number, Known>;
}

const byParent = (rows: readonly ProcessLineage[]) => {
  const map = new Map<number, ProcessLineage[]>();
  for (const row of rows) {
    const siblings = map.get(row.ppid);
    if (siblings) {
      siblings.push(row);
    } else {
      map.set(row.ppid, [row]);
    }
  }
  return map;
};

/**
 * The processes under `seeds` in `rows`: each seed, its descendants by
 * parentage, and the members of every process group one of them leads.
 */
const treeOf = (
  rows: readonly ProcessLineage[],
  seeds: ReadonlySet<number>
): ProcessLineage[] => {
  const children = byParent(rows);
  const taken = new Map<number, ProcessLineage>();
  const take = (row: ProcessLineage): void => {
    if (taken.has(row.pid)) {
      return;
    }
    taken.set(row.pid, row);
    for (const child of children.get(row.pid) ?? []) {
      take(child);
    }
  };
  for (const row of rows) {
    if (seeds.has(row.pid)) {
      take(row);
    }
  }
  for (let grew = true; grew;) {
    grew = false;
    for (const row of rows) {
      if (!taken.has(row.pid) && taken.has(row.pgid)) {
        take(row);
        grew = true;
      }
    }
  }
  return [...taken.values()];
};

export const createLeftRunning = () => {
  /**
   * Each session's records, one per harness process it ran commands under:
   * a session moved to another process (OpenCode's next server) keeps the
   * record of the one before until that one is found dead.
   */
  const recorded = new Map<string, Recorded[]>();
  /** Per session, the processes that go on without its harness process (kept-jobs.ts), by pid with their start: neither they nor what they start is left running. */
  const goingOn = new Map<string, Map<number, string>>();
  /**
   * The sessions a shell call of which runs, each with the harness process
   * it runs under: every one of them is recorded off one reading of the
   * process table a beat ({@link beatAt}), however many there are. Each read
   * its own every {@link RECORD_EVERY_MS} before, so a machine with ten
   * sessions in a command read its whole table five times a second.
   */
  const reading = new Map<string, number>();
  /** The next beat's timer, and when it fires (ms epoch); none while nothing is read. */
  let beat: { at: number; timer: ReturnType<typeof setTimeout> } | undefined;
  /** The beat's reading under way. */
  let looking: Promise<void> | undefined;

  /** One reading of `instanceId`'s tree under harness process `pid`, off the process table `rows`: what still runs of the last, and what runs now. */
  const record = async (
    instanceId: string,
    pid: number,
    rows: readonly ProcessLineage[]
  ): Promise<void> => {
    const root = rows.find((row) => row.pid === pid);
    if (!root) {
      return;
    }
    const records = recorded.get(instanceId) ?? [];
    let held = records.find(
      (one) => one.root.pid === pid && one.root.started === root.started
    );
    if (!held) {
      held = { root: { pid, started: root.started }, tree: new Map() };
      records.push(held);
      recorded.set(instanceId, records);
    }
    const now = new Map(rows.map((row) => [row.pid, row.started]));
    for (const [at, one] of held.tree) {
      if (now.get(at) !== one.started) {
        held.tree.delete(at);
      }
    }
    for (const row of treeOf(rows, new Set([pid]))) {
      if (row.pid !== pid && !held.tree.has(row.pid)) {
        held.tree.set(row.pid, {
          started: row.started,
          command: (await commandLine(row.pid)) ?? "?",
        });
      }
    }
  };

  /** A beat: the process table read once, and every session in {@link reading} recorded off it. */
  const look = async (): Promise<void> => {
    const rows = await processLineage();
    for (const [instanceId, pid] of reading) {
      await record(instanceId, pid, rows);
    }
  };

  /**
   * The next beat within `after` ms: a beat already due sooner stands. One
   * that comes while the last still reads waits for it, and the beat after
   * a reading is {@link RECORD_EVERY_MS} on while any session is read.
   */
  const beatAt = (after: number): void => {
    const at = Date.now() + after;
    if (beat && beat.at <= at) {
      return;
    }
    clearTimeout(beat?.timer);
    beat = {
      at,
      timer: setTimeout(() => {
        beat = undefined;
        if (looking) {
          beatAt(RECORD_FIRST_MS);
          return;
        }
        looking = look()
          .catch((error: unknown) =>
            console.warn(
              `[agent] the processes of the sessions' commands could not be read: ${error instanceof Error ? error.message : String(error)}`
            )
          )
          .finally(() => {
            looking = undefined;
            if (reading.size > 0) {
              beatAt(RECORD_EVERY_MS);
            }
          });
      }, after),
    };
  };

  const stop = (instanceId: string): void => {
    reading.delete(instanceId);
    if (reading.size === 0 && beat) {
      clearTimeout(beat.timer);
      beat = undefined;
    }
  };

  /** What runs now of `records`' trees: each recorded process still the same one, what it started since, the groups it leads. */
  const leftOf = (
    on: ReadonlyMap<number, string> | undefined,
    rows: readonly ProcessLineage[],
    records: readonly Recorded[]
  ): ProcessLineage[] => {
    const apart = new Set(
      treeOf(
        rows,
        new Set(
          rows
            .filter((row) => on?.get(row.pid) === row.started)
            .map((row) => row.pid)
        )
      ).map((row) => row.pid)
    );
    const still = new Set(
      rows
        .filter(
          (row) =>
            !apart.has(row.pid) &&
            records.some(
              (held) => held.tree.get(row.pid)?.started === row.started
            )
        )
        .map((row) => row.pid)
    );
    return treeOf(rows, still).filter(
      (row) => row.pid !== process.pid && !apart.has(row.pid)
    );
  };

  /**
   * Ends `left` (SIGTERM, then SIGKILL after {@link LEFT_GRACE_MS}), and
   * names each in the log, with what `gone` recorded that had ended before
   * (its keeper's own sweep can be first: sessiond `#sweep`).
   */
  const end = async (
    instanceId: string,
    left: readonly ProcessLineage[],
    gone: readonly Known[]
  ): Promise<void> => {
    const named = new Map(
      (await commandLines()).map((one) => [one.pid, one.command])
    );
    for (const row of left) {
      signalPid(listedPid(row.pid), "SIGTERM");
    }
    await Bun.sleep(LEFT_GRACE_MS);
    const now = new Map(
      (await processLineage()).map((row) => [row.pid, row.started])
    );
    for (const row of left) {
      if (now.get(row.pid) === row.started) {
        signalPid(listedPid(row.pid), "SIGKILL");
      }
    }
    console.info(
      `[agent] ${instanceId}: ${workWords.leftRunningEnded}: ${[
        ...left.map(
          (row) =>
            `pid ${row.pid} (${cutShort(named.get(row.pid) ?? "?", 120)})`
        ),
        ...gone.map(
          (one) =>
            `${cutShort(one.command, 120)} (${workWords.leftRunningGoneFirst})`
        ),
      ].join(", ")}`
    );
  };

  return {
    /**
     * Session `instanceId`'s model called a shell in its harness process
     * `pid`: its tree is read from now while its shell calls run.
     */
    commandStarted(instanceId: string, pid: number): void {
      reading.set(instanceId, pid);
      beatAt(RECORD_FIRST_MS);
    },

    /** `ones` of session `instanceId`'s processes go on without its harness process (kept-jobs.ts): its death ends none of them. */
    goesOn(
      instanceId: string,
      ones: readonly { pid: number; started: string }[]
    ): void {
      const on = goingOn.get(instanceId) ?? new Map<number, string>();
      goingOn.set(instanceId, on);
      for (const { pid, started } of ones) {
        on.set(pid, started);
      }
    },

    /** No shell call of session `instanceId` runs any more: its readings stop, and what they hold stays. */
    commandsEnded(instanceId: string): void {
      stop(instanceId);
    },

    /**
     * A harness process of session `instanceId` has gone: what each dead one
     * left running of its recorded tree ends, each named in the log. A
     * harness process that still runs (and is no zombie its parent has yet
     * to reap) keeps its record.
     */
    async processGone(instanceId: string): Promise<void> {
      stop(instanceId);
      const records = recorded.get(instanceId);
      if (!records) {
        return;
      }
      const table = await processTable();
      const alive = (held: Recorded): boolean =>
        table.some(
          (row) =>
            row.pid === held.root.pid &&
            row.started === held.root.started &&
            !row.state.startsWith("Z")
        );
      const dead = records.filter((held) => !alive(held));
      if (dead.length === 0) {
        return;
      }
      const living = records.filter(alive);
      const on = goingOn.get(instanceId);
      if (living.length > 0) {
        recorded.set(instanceId, living);
      } else {
        recorded.delete(instanceId);
        goingOn.delete(instanceId);
      }
      const rows = await processLineage();
      const left = leftOf(on, rows, dead);
      const running = new Map(rows.map((row) => [row.pid, row.started]));
      const gone = dead.flatMap((held) =>
        [...held.tree].flatMap(([at, one]) =>
          running.get(at) === one.started ? [] : [one]
        )
      );
      if (left.length > 0 || gone.length > 0) {
        await end(instanceId, left, gone);
      }
    },
  };
};
