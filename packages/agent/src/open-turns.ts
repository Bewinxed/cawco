/**
 * THE TURN EACH SESSION IS IN, KEPT ON ITS MACHINE: what tells the hub of a
 * turn that was cut before it heard of it.
 *
 * The hub hands a cut turn back when it knows the turn was open (cut-turns.ts
 * `resumeCutTurn`), and it knows only what reached it: with the link lost as
 * a turn began, and the agent and the keeper killed inside it, a message was
 * marked read, its turn never went on, and nobody was told. So the turn is
 * written down here as it opens, before the hub can hear of it, and taken
 * away as it ends. What an agent finds as it starts was cut with the one
 * before it, unless a keeper still holds its process: its register names each
 * ({@link turnsLeftOpen}), with the conversation it was in, which the hub may
 * not have heard of either.
 */
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { isGone } from "@cawco/core/absent";
import { sessionOpenTurnDir } from "@cawco/core/paths/cawco";
import type { TurnLeftOpen } from "@cawco/core/protocol";
import {
  isDamagedRecord,
  isStrayTemporary,
  readRecordSync,
  writeStateFileSync,
} from "@cawco/core/state-file";
import { z } from "zod";

const OpenTurnSchema = z.object({
  processGeneration: z.string(),
  sessionId: z.string().optional(),
});
type OpenTurn = z.infer<typeof OpenTurnSchema>;

const fileOf = (instanceId: string): string =>
  join(sessionOpenTurnDir(), instanceId);

/** Each session's turn as this agent last wrote it: the turn it is in, or none. One it has not written is what an earlier agent left. */
const written = new Map<string, OpenTurn | undefined>();

/** A turn of `instanceId` is under way in this process and conversation: kept, on disk, before this returns. */
export const noteTurnOpen = (instanceId: string, turn: OpenTurn): void => {
  const kept = written.get(instanceId);
  if (
    kept?.processGeneration === turn.processGeneration &&
    kept.sessionId === turn.sessionId
  ) {
    return;
  }
  writeStateFileSync(fileOf(instanceId), JSON.stringify(turn));
  written.set(instanceId, turn);
};

/** `instanceId` is in no turn: its turn ended, a new process of it starts, or it was stopped. */
export const noteTurnOver = (instanceId: string): void => {
  if (written.has(instanceId) && written.get(instanceId) === undefined) {
    return;
  }
  rmSync(fileOf(instanceId), { force: true });
  written.set(instanceId, undefined);
};

const leftOpen = (instanceId: string): TurnLeftOpen[] => {
  try {
    const turn = readRecordSync(fileOf(instanceId), OpenTurnSchema);
    return turn ? [{ instanceId, ...turn }] : [];
  } catch (error) {
    if (!isDamagedRecord(error)) {
      throw error;
    }
    // Nothing it says can be handed back: it goes, said in the log.
    console.warn(
      `[session] ${instanceId}: the turn it was in could not be read back: ${error.message}`
    );
    noteTurnOver(instanceId);
    return [];
  }
};

/** The turns an earlier agent of this machine left open, each until its session starts again here. */
export const turnsLeftOpen = (): TurnLeftOpen[] => {
  let names: string[];
  try {
    names = readdirSync(sessionOpenTurnDir());
  } catch (error) {
    if (isGone(error)) {
      return [];
    }
    throw error;
  }
  return names
    .filter((name) => !(isStrayTemporary(name) || written.has(name)))
    .flatMap(leftOpen);
};
