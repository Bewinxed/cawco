/**
 * A machine the owner paused until a time: nothing CawCo starts runs on it
 * until then, and at that time it resumes by itself. The owner, on battery:
 * "can we pause mac work for the next 3 hours". Stopping the Mac's agent by
 * hand did not hold: a delegate there woke and ran the iOS build through its
 * workspace runner, which never needed the agent.
 *
 * Its agent stays connected the whole time (heartbeats only). What the pause
 * holds is decided at the hub's own doors, each of which asks {@link
 * MachinePause.until}:
 * - a session's start (start-holds.ts `startHold`) and every send into a session
 *   (`deliverToSession`): kept at the hub as owed, and handed over in the
 *   order taken once the pause ends (`releaseOwed`, `flushOwedStarts`);
 * - a keep-alive's ping: not sent;
 * - a command the hub runs there, a landing's git among them
 *   (`runOnMachine`): it waits for the pause's end, its item's status
 *   naming the pause and the time. One already running as the pause begins
 *   is cancelled on the machine (core `CONTROL_CANCEL_COMMAND`) and waits
 *   the same way, then runs again from the start: never a failed attempt. The machine's row says how many were stopped;
 * - a new delegate for the machine (work-items.ts `notPaused`): queued
 *   in its parent's tray, and started once the pause ends;
 * - a preview's listener: not started, the pane saying why.
 * Turns already running there are interrupted as the pause begins, and each
 * session is sent word, held until the end, to carry on where it stopped:
 * a word that finishes its cut turn (hub-words.ts), so it runs at the end
 * whatever its cache, a session that fell asleep meanwhile woken by it (the
 * owner's pick on cold-wakes, 2026-11-23).
 *
 * The pause is the machine's row (`agents.paused_until`), so it survives the
 * hub's restart and its agent's; the timer is armed again as the hub starts.
 */

import { DAY_MS } from "@cawco/core/time";
import type { WaitWords } from "@cawco/core/words/delegate-waits";
import { cutShort } from "@cawco/core/words/helpers";
import { pauseClock, stoppedWords } from "@cawco/core/words/machine-pause";
import { Deferred, Effect, Schema } from "effect";
import type { DbShape } from "./db";
import type { HubLifetimeShape, HubTimer } from "./lifetime";
import { machineName } from "./machine-name";

/** The origin name of the word a pause sends the sessions it cut, to carry on. */
export const PAUSE_ORIGIN = "machine-pause";

/** How a caller has the hub run a command on a machine (machine-commands.ts `runOnMachine`). */
export interface CommandOptions {
  /**
   * The branch of the workspace's origin the command lands work on, a
   * landing's push to its base (core `CommandRun.landsOn`): the machine
   * fills its host's bun store from what the branch holds once it has run.
   */
  readonly landsOn?: string;
  /**
   * The command moves the workspace's worktree to this commit, a landing's
   * reset to its rebased commit or a checkout of it (core `CommandRun.moves`): the machine runs it on
   * its host, the workspace's sandbox down, when it writes a path the
   * boundary keeps from every command, and fails it when it leaves one other
   * than HEAD has it.
   */
  readonly moves?: string;
  /**
   * The run never waits: on a paused machine it does not start, and one that
   * begins to wait for a shared slot (any but its boundary's start), or that
   * a pause cancels, is cancelled there; each throws {@link WouldWait}. A
   * landing turn's git runs so (landing.ts): an item there steps out to
   * rebase again rather than hold the queue.
   */
  readonly noWait?: boolean;
  /**
   * Each change of what the run waits for, as its status says it ("queued
   * for the Mac's build slot behind …", "waiting: studio-mac is
   * paused until 00:57") and its chip ("waiting for the build slot"); null
   * once it waits no more.
   */
  readonly onWait?: (words: WaitWords | null) => void;
  /**
   * Its owner ended (a work item stopped while it landed): a run not started
   * never starts, one waiting out a pause stops waiting, and one running is
   * cancelled on its machine through the runner that started it
   * (`CONTROL_CANCEL_COMMAND`, which ends its process group). Each throws
   * {@link CommandStopped}.
   */
  readonly stop?: AbortSignal;
}

/**
 * A `noWait` run ({@link CommandOptions}) that would have waited: `message`
 * is what for, as a status says it ("queued for the Mac's build slot behind …",
 * "studio-mac is paused until 00:57").
 */
export class WouldWait extends Schema.TaggedError<WouldWait>()("WouldWait", {
  message: Schema.String,
}) {}

/**
 * A run whose owner ended it ({@link CommandOptions.stop}): it was cancelled
 * on its machine, or never started.
 */
export class CommandStopped extends Schema.TaggedError<CommandStopped>()(
  "CommandStopped",
  { message: Schema.String }
) {}

/** Throws {@link CommandStopped} for `cmd` once its owner ended it (`how.stop`). */
export const throwIfStopped = (how: CommandOptions, cmd: string): void => {
  if (how.stop?.aborted) {
    throw new CommandStopped({
      message: `the command was stopped with its owner: \`${cutShort(cmd, 120)}\``,
    });
  }
};

/** Done once `stop` is aborted; never when there is none. */
export const whenStopped = (
  stop: AbortSignal | undefined
): Effect.Effect<void> =>
  stop
    ? Effect.callback<void>((resume) => {
        const go = () => resume(Effect.void);
        if (stop.aborted) {
          go();
          return;
        }
        stop.addEventListener("abort", go, { once: true });
        return Effect.sync(() => stop.removeEventListener("abort", go));
      })
    : Effect.never;

/** The longest a single timer is armed for; a later end is armed again from there. */
const TIMER_MAX_MS = DAY_MS;

/**
 * The session whose own tool call asked for a pause, and that call by its
 * harness's id (Claude Code's tool_use id, pi's toolCallId, OpenCode's call
 * id). Its turn is cut once its harness has the call's answer, not under it:
 * Claude Code writes a call an interrupt cuts mid-run as "The user doesn't
 * want to proceed with this tool use. The tool use was rejected", and the
 * pause it ran read as refused (23 Oct, a machine_pause in Full Send that
 * nobody was asked about).
 */
export interface PauseCaller {
  readonly call?: string;
  readonly instanceId: string;
}

export interface MachinePauseDeps {
  readonly db: Pick<
    DbShape,
    "machineFacts" | "namedMachines" | "setMachinePause"
  >;
  readonly lifetime: HubLifetimeShape;
  /**
   * The pause took effect (or moved): what runs there now stops. Answers how
   * many commands the machine says it stopped, which the machine's row keeps.
   */
  readonly paused: (
    machineId: string,
    until: Date,
    caller?: PauseCaller
  ) => Promise<number>;
  /** The pause is over, by its time or the owner's word: what waited goes. */
  readonly resumed: (machineId: string) => void;
}

export interface MachinePause {
  /** Done once `machineId` is not paused; at once when it is not now. */
  readonly free: (machineId: string) => Effect.Effect<void>;
  /**
   * Pauses `machineId` until `until`, once what ran there has stopped;
   * false when the hub knows no such machine. `caller`: the session whose
   * tool call asked for it, when one did.
   */
  readonly pause: (
    machineId: string,
    until: Date,
    caller?: PauseCaller
  ) => Promise<boolean>;
  /** Ends the machine's pause now; nothing when it was not paused. */
  readonly resume: (machineId: string) => void;
  /** Arms every stored pause, and ends those whose time came while the hub was down. */
  readonly start: () => void;
  /** When the machine's pause ends, in ms; undefined when it is not paused. */
  readonly until: (machineId: string) => number | undefined;
  /** "studio-mac is paused until 00:57"; undefined when it is not paused. */
  readonly words: (machineId: string) => string | undefined;
}

export const createMachinePause = (deps: MachinePauseDeps): MachinePause => {
  const { db, lifetime } = deps;
  /** Each paused machine's end, in ms: the rows', read once and kept in step. */
  const ends = new Map<string, number>();
  const timers = new Map<string, HubTimer>();
  /** Each paused machine's end as a wait: done as its pause ends ({@link MachinePause.free}). */
  const freed = new Map<string, Deferred.Deferred<void>>();

  const disarm = (machineId: string): void => {
    lifetime.cancel(timers.get(machineId));
    timers.delete(machineId);
  };

  const end = (machineId: string): void => {
    disarm(machineId);
    if (!ends.delete(machineId)) {
      return;
    }
    db.setMachinePause(machineId, null, null);
    console.log(`[pause] ${machineId}: resumed`);
    const free = freed.get(machineId);
    freed.delete(machineId);
    if (free) {
      Deferred.doneUnsafe(free, Effect.void);
    }
    deps.resumed(machineId);
  };

  const arm = (machineId: string): void => {
    disarm(machineId);
    const at = ends.get(machineId);
    if (at === undefined) {
      return;
    }
    const left = at - Date.now();
    if (left <= 0) {
      end(machineId);
      return;
    }
    timers.set(
      machineId,
      lifetime.after("machine pause armed", Math.min(left, TIMER_MAX_MS), () =>
        arm(machineId)
      )
    );
  };

  return {
    start: () => {
      for (const row of db.machineFacts()) {
        if (row.pausedUntil !== null && row.pausedUntil !== undefined) {
          ends.set(row.machineId, row.pausedUntil);
        }
      }
      for (const machineId of [...ends.keys()]) {
        arm(machineId);
      }
    },
    pause: async (machineId, until, caller) => {
      if (!db.setMachinePause(machineId, until, null)) {
        return false;
      }
      ends.set(machineId, until.getTime());
      console.log(`[pause] ${machineId}: paused until ${until.toISOString()}`);
      arm(machineId);
      const stopped = await deps.paused(machineId, until, caller);
      // Kept only on the pause it belongs to: not one resumed or moved meanwhile.
      if (stopped > 0 && ends.get(machineId) === until.getTime()) {
        db.setMachinePause(machineId, until, stopped);
        console.log(
          `[pause] ${machineId}: ${stoppedWords(stopped) ?? "stopped nothing"}`
        );
      }
      return true;
    },
    resume: end,
    until: (machineId) => ends.get(machineId),
    words: (machineId) => {
      const at = ends.get(machineId);
      if (at === undefined) {
        return;
      }
      const name = machineName(db, machineId);
      return `${name} is paused until ${pauseClock(at)}`;
    },
    free: (machineId) =>
      Effect.suspend(() => {
        if (!ends.has(machineId)) {
          return Effect.void;
        }
        let free = freed.get(machineId);
        if (!free) {
          free = Deferred.makeUnsafe<void>();
          freed.set(machineId, free);
        }
        return Deferred.await(free);
      }),
  };
};
