/**
 * What a New Session start would meet at the press, read without starting
 * anything: the hub runs the press's own checks and says what they found
 * (hub server.ts `startChecks`, `POST /api/starts/check`), so the form holds
 * and says exactly what the press would.
 */

import type { ClientSpawn } from "./envelopes";
import type { PermissionMode } from "./harness/modes";
import type { MoveEstimate } from "./move";
import type { StartFix } from "./start-fix";

/** A start as New Session would send it to each of its machines, and a move it makes first. */
export interface StartAsk {
  machineIds: string[];
  /** Moves the project's checkout `from` (a place id) to the first machine, to `path` there. */
  move?: { from?: string; path?: string; project: string };
  start: Omit<ClientSpawn, "instanceId" | "cwd"> & { cwd?: string };
}

/** The first thing the press would refuse a start for, and what it is about. */
export interface StartRefusal {
  /**
   * The folder named (no path, no git URL, none on the machine), what the
   * machine says of it, the machine away, the mode, a clean start, or the
   * start itself (its model, account, harness or project).
   */
  about: "where" | "folder" | "machine" | "mode" | "clean" | "start";
  /** What puts it right: Configure's Accounts, the harness's CLI there, or signing the harness in on the machine. */
  fix?: StartFix;
  /** For the mode: none was chosen, or the machine refuses the one asked. */
  mode?: "unchosen" | "refused";
  /** Its harness is signed in there and has yet to list a model: the start goes once it has, with nothing to put right (core words/spawn.ts `StartRefused`). */
  unlisted?: true;
  /** The same for a screen that offers no model to pick: what stands in the way, and that an account puts it right. */
  unpicked?: string;
  words: string;
}

/** What one machine's press would do. */
export interface MachineCheck {
  machineId: string;
  /** Nothing stands at the folder: the start makes it. */
  makesFolder?: boolean;
  /** The mode it would start in: an Auto its harness lacks runs as Bypass. */
  mode?: PermissionMode | null;
  /** Why the machine won't take each mode of the harness it refuses. */
  modeRefusals: Partial<Record<PermissionMode, string>>;
  /** The account Auto places it on, and why; none while it is refused. */
  placement?: { accountId?: string; model: string; why?: string };
  refusal?: StartRefusal;
}

export interface StartCheck {
  machines: MachineCheck[];
  /** The move a start that moves the project first would make, or why it can't be read. */
  move?: MoveEstimate | { error: string };
}
