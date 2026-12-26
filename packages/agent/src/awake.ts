/**
 * WHILE THIS MACHINE'S AGENT HAS LIVE WORK, THE OS DOES NOT IDLE-SLEEP IT.
 * Live work is what the agent already knows runs, read where each is kept:
 *
 *  - a session's turn, every harness's (session.ts `turnsRunning`);
 *  - a command the hub asked of this machine, a landing's git among
 *    them (hub-command.ts `commandsRunning`);
 *  - a command in a workspace's boundary (boundary/processes.ts
 *    `workspacesWithCommands`, its executors' marks);
 *  - a run a session's processes are working on past its turn (a probe kit
 *    run, a typecheck or a release left running in its shell), as the leak
 *    watch reads the sessions' processes (leak-watch.ts `runsWorking`).
 *  - an update this agent stages and hands to its helper (binary-update.ts
 *    `updateRunning`); the helper holds the machine itself from the swap to
 *    the trial's verdict (cli binary-apply.ts, through awake-hold.ts).
 *
 * Once none is left the hold goes, and the OS's own sleep settings apply
 * again. Only idle sleep is held: the person can still sleep the machine or
 * close the lid, and the display may sleep.
 *
 * The hold is the platform's own primitive, a child of this agent tied to its
 * life, so an agent that ends any way at all (a SIGKILL included) leaves no
 * hold behind:
 *  - macOS: `caffeinate -i -w <agent pid>` (ss64.com/mac/caffeinate.html:
 *    "-i Create an assertion to prevent the system from idle sleeping." and
 *    "-w … Once the process exits, the assertion is also released.");
 *  - Linux: `systemd-inhibit --what=idle` around `tail --pid=<agent pid> -f
 *    /dev/null` (tail(1): "--pid … terminate after process ID, PID dies").
 *    - `idle` alone, which stops logind's IdleAction (logind-core.c
 *      `manager_get_idle_hint`) and nothing the person does. A `sleep` lock of
 *      any mode refuses the suspend key where logind handles it, the person's
 *      own lock included (logind-action.c "Refusing %s operation, %s is
 *      inhibited"; SuspendKeyIgnoreInhibited=no), and polkit denies one to a
 *      user with no session (inhibit-block-sleep, allow_any "no").
 *    - block-weak where logind has it, else block. Our logind is asked, by the
 *      property that came with the mode (org.freedesktop.login1(5):
 *      BlockWeakInhibited "added in version 257"): the installed tool can be
 *      newer than the logind that runs. swayidle, hypridle and Plasma read
 *      `block` alone, so under block-weak their screens still lock and sleep;
 *      before 257 they stay on while there is work, as there is no weaker lock.
 *    - The desktops that suspend an idle computer themselves, as the person,
 *      don't ask logind, so theirs is taken too, for as long as the tail runs:
 *      GNOME's `gnome-session-inhibit --inhibit suspend` (gsd-power-manager.c
 *      `idle_configure` reads the session's InhibitedActions alone; without
 *      `idle` the screen still blanks and locks) and KDE's `kde-inhibit
 *      --power` ("Explicit user interaction, such as pressing the suspend
 *      button or closing the lid are never blocked by us", Kai Uwe Broulik,
 *      kde-core-devel, 2025-09-17). Which of them runs is read off this user's
 *      bus while there is work, and the hold is taken anew when that changes:
 *      an agent starts with the computer, before anyone logs in, and its work
 *      can outlast a session. The new hold stands before the old one goes.
 *    - GNOME before 50 on systemd 257 or later has no hold: its session passes
 *      the inhibitor on to logind as a `block` on sleep (gsm-systemd.c), which
 *      that logind refuses the person's own Suspend on (systemd NEWS 257: it
 *      "now always obeys block inhibitor locks, where previously it ignored
 *      locks taken by the caller"; GNOME/gnome-session#143).
 * It runs as its own process group, ended whole when the work is done. Where
 * the primitive is not there (no `systemd-inhibit`, a Linux without logind,
 * which it refuses on, or that GNOME), nothing is held, said in one line, and
 * tried again at each reading of what runs.
 *
 * Why: on 2026-10-20 the owner's Mac idle-slept at 19:33 with fleet work
 * pending, and a landing waited on its iOS build until
 * someone woke it.
 */

import { detach } from "@cawco/core/detach";
import { shortId } from "@cawco/core/short-id";
import { Effect, Schedule } from "effect";
import {
  type Hold,
  holdCommand,
  NO_SLEEPERS,
  readSleepers,
  takeHold,
} from "./awake-hold";
import { updateRunning } from "./binary-update";
import { workspacesWithCommands } from "./boundary/processes";
import { letGo } from "./daemon-runtime";
import { commandsRunning } from "./hub-command";
import { runsWorking } from "./leak-watch";

/**
 * How often live work is looked at. Our call: the shortest idle sleep macOS
 * and KDE offer is a minute, and a hold taken within 10 s of work starting
 * comes well inside it.
 */
const LOOK_MS = 10_000;

/**
 * How often what the hold depends on is read again while there is work. Our
 * call: the desktops' idle suspend counts from the last input, so one a
 * person has just logged in to is held long before it would suspend.
 */
const READ_MS = 60_000;

/** Words for a list, at most `shown` of it named. */
const named = (items: readonly string[], shown = 3): string =>
  items.length > shown
    ? `${items.slice(0, shown).join(", ")} and ${items.length - shown} more`
    : items.join(", ");

/**
 * Starts looking at this agent's live work every {@link LOOK_MS} and holds
 * idle sleep off while there is any. `turns` answers the sessions mid-turn
 * (session.ts `turnsRunning`). Once per agent.
 */
export const keepAwakeWhileWorking = (
  turns: () => Promise<readonly string[]>
): void => {
  /** The hold that stands, since when, and the reading it was taken on. */
  let held: { hold: Hold; on: string; since: number } | undefined;
  /** What the hold depends on, as last read; `at` 0 has it read at the next look. */
  let sleepers = NO_SLEEPERS;
  let readAt = 0;
  /** Whether that reading was tried and refused: nothing is tried again before the next one. */
  let tried = false;
  /** The last refusal, said once until it changes or a hold stands. */
  let refused: string | undefined;
  /** The last look's failure, said once until it changes. */
  let failed: string | undefined;

  const work = async (): Promise<string[]> => {
    const [running, workspaces] = await Promise.all([
      turns(),
      workspacesWithCommands(),
    ]);
    const commands = commandsRunning();
    const runs = runsWorking();
    return [
      ...(running.length > 0
        ? [
            // OpenCode's own words (`opencode:pending-operations`) stay whole; a session's id goes short.
            `a turn in session ${named(running.map((id) => (id.includes(":") ? id : shortId(id))))}`,
          ]
        : []),
      ...commands,
      ...(workspaces.length > 0
        ? [
            `a command in workspace ${named(workspaces.map((id) => shortId(id)))}`,
          ]
        : []),
      ...runs.map((run) => `the run ${run}`),
      ...updateRunning(),
    ];
  };

  /** Lets the standing hold go; its end is then no news. */
  const letHoldGo = (): void => {
    const { hold } = held ?? {};
    held = undefined;
    hold?.end();
  };

  /** Takes the hold for what `on` read, the standing one let go only once it stands or can't be had. */
  const take = async (why: string, on: string): Promise<void> => {
    const argv = holdCommand(why, process.pid, sleepers);
    const hold = Array.isArray(argv)
      ? await takeHold(argv)
      : { refused: argv.none };
    if ("refused" in hold) {
      tried = true;
      if (!Array.isArray(argv)) {
        letHoldGo();
      }
      if (hold.refused !== refused) {
        ({ refused } = hold);
        console.warn(
          `[awake] this computer is not kept awake while it works: ${refused}`
        );
      }
      return;
    }
    refused = undefined;
    const since = held?.since ?? Date.now();
    letHoldGo();
    const mine = { hold, on, since };
    held = mine;
    console.info(`[awake] keeping this computer awake: ${why}`);
    detach(
      hold.ended.then((how) => {
        if (held === mine) {
          held = undefined;
          // What it stood on may have gone with it.
          readAt = 0;
          console.warn(`[awake] the hold ${how}; the next look takes it again`);
        }
      }),
      "awake"
    );
  };

  /** Holds for `why`, on what the hold depends on now. */
  const holdFor = async (why: string): Promise<void> => {
    if (Date.now() - readAt >= READ_MS) {
      sleepers = await readSleepers(sleepers);
      readAt = Date.now();
      tried = false;
    }
    const on = JSON.stringify(sleepers);
    if (held?.on !== on && !tried) {
      await take(why, on);
    }
  };

  const release = (): void => {
    if (!held) {
      return;
    }
    const { since } = held;
    letHoldGo();
    console.info(
      `[awake] no live work is left after ${Math.round((Date.now() - since) / 60_000)} min, so this computer's own sleep settings apply again`
    );
  };

  const look = async (): Promise<void> => {
    try {
      const now = await work();
      failed = undefined;
      if (now.length > 0) {
        await holdFor(now.join("; "));
      } else {
        release();
      }
    } catch (error) {
      const words = error instanceof Error ? error.message : String(error);
      if (words !== failed) {
        failed = words;
        console.warn(
          `[awake] this agent's live work could not be read, so the hold stays as it is: ${words}`
        );
      }
    }
  };

  // Now, and every LOOK_MS after the last look ended (look never rejects).
  const looked = Effect.promise(look);
  letGo(
    "awake",
    looked.pipe(Effect.andThen(Effect.repeat(looked, Schedule.spaced(LOOK_MS))))
  );
};
