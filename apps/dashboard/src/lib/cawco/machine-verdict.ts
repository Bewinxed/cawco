/**
 * What a machine's row says is wrong with it, read off the parts of its row
 * the first paint does not carry (its fleet report, each fleet item's
 * converge, its harnesses): its sync, its rules file, its harness CLIs refused there, its
 * sign-ins, and the fleet rows it could not apply. The home's machine
 * exceptions (home-state.svelte.ts `exceptionOf`, the bar's Machines) are
 * made of it. The same function makes it on the server for the board the
 * first paint draws (first-paint.ts) and in the page from the machine's own
 * row once the socket has brought it.
 */
import { CREDENTIAL_STORE_HARNESSES } from "@cawco/core/harness/traits";
import type { AgentRow } from "@cawco/core/protocol";
import { fleetRulesWords } from "@cawco/core/words/fleet-rules";
import { machineSyncOver, syncNotice } from "./convergence";
import { machineFaults } from "./fleet-faults";
import { harnessWords, machineBlocksOf } from "./harness-block.svelte";
import { signInWarning } from "./machine";
import type { MachineVerdict } from "./served-board";
import { span } from "./span";

/**
 * What `machine`'s sync says at any time (the one part of its verdict read
 * off the time); null when all is well. Its fleet items are read once
 * (convergence `machineSyncOver`).
 */
export function syncWordsOver(
  machine: Omit<AgentRow, "lastSeenAt">
): (now: number) => string | null {
  const reading = machineSyncOver(machine);
  return (now) => syncNotice(reading(now), span);
}

/**
 * {@link MachineVerdict} of `machine`, its sync's words as said at `now`,
 * or as `sync` hands them in (the page reads them on their own due time,
 * home-state `exceptionOf`).
 */
export function machineVerdict(
  machine: Omit<AgentRow, "lastSeenAt">,
  now: number,
  sync: string | null = syncWordsOver(machine)(now)
): MachineVerdict {
  const blocks = machineBlocksOf(machine);
  // The sign-ins of the harnesses whose machine sign-in is a store of
  // credentials (pi's, OpenCode's): Claude Code's is the machine's own
  // (`auth`), and a harness each account signs in itself says only its
  // version refused, which `blocks` says.
  const signIn = CREDENTIAL_STORE_HARNESSES.map((harness) =>
    signInWarning(machine, harness)
  )
    .filter(Boolean)
    .join(" ");
  // A server waiting on a sign-in is no fault of the machine's: the
  // sign-in is the fleet's, said once in the machines card with its Sign in
  // (fleet-faults.ts `signInsWaiting`), never on each machine's row
  // (build-box read "sync failed" for ElevenLabs' needs-auth alone,
  // 2026-10-23).
  const broken = machineFaults(machine.machineId, machine.fleet).filter(
    (fault) => fault.cause !== "needs-auth"
  );
  let faults: MachineVerdict["faults"] = null;
  if (broken.length > 0) {
    // Something that did not answer in time is slow, not broken: said so
    // only while that is all there is.
    faults = broken.every((fault) => fault.cause === "timed-out")
      ? "sync slow"
      : "sync failed";
  }
  return {
    sync,
    blocked: blocks.length > 0 ? blocks.map(harnessWords.row).join(". ") : null,
    rules: machine.rulesDamaged
      ? fleetRulesWords.onMachine[machine.rulesDamaged]
      : null,
    signIn: signIn || null,
    faults,
  };
}
