/**
 * What a machine's `register` does once its key is proven, as one ordered
 * list of named steps: the order is the contract (each step's comment says
 * what it waits behind, a thing fixed by incident more than once).
 */

import type { RegisterReads } from "@cawco/core/agent-reads";
import type { MachineEnvelope } from "@cawco/core/envelopes";

import { doing } from "@cawco/core/loop-watch";
import type { SessionCustody } from "@cawco/core/protocol";
import type { DbShape } from "../db";
import type { AuthSocket } from "../hub-shapes";
import type { MachineSocket } from "../wire-socket";
import { machineWork } from "./machine-work";

type Settled = ReturnType<DbShape["settleInstances"]>;
type Row = ReturnType<DbShape["ownedByIds"]>[number];

export interface MachineReturn {
  /** The register, read once (core agent-frame.ts): `message`'s payload. */
  agentFrame: RegisterReads;
  custody: SessionCustody;
  cutoff: number;
  /** The sessions whose turn is on its way back to them already ({@link machineReturnStepsOf} `sessionsSettled`). */
  handedBack: Set<string>;
  heldIds: Set<string>;
  heldOpencode: boolean;
  heldRows: Set<string>;
  message: MachineEnvelope<"register">;
  outlived: (row: Settled[number]) => boolean;
  returningRemoved: Set<string>;
  revivable: (Row | Settled[number])[];
  settled: Settled;
  toEnd: Row[];
  ws: AuthSocket<MachineSocket> & { remoteAddress: string };
}

export type MachineReturnStep = (ret: MachineReturn) => void | Promise<void>;

/**
 * Runs a machine's return through `steps` in their order. A step that does
 * not wait is not awaited, so nothing else runs between it and the next.
 * After one that does, the loop comes back to the register from other work,
 * and is named so again.
 */
export const runMachineReturn = async (
  steps: readonly MachineReturnStep[],
  ret: MachineReturn
): Promise<void> => {
  for (const step of steps) {
    const waits = step(ret);
    if (waits) {
      await waits;
      doing(machineWork(ret.message));
    }
  }
};
