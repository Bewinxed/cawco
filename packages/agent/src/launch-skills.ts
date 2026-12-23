/**
 * THE SKILLS A SESSION WAS LAUNCHED WITH, KEPT ON ITS MACHINE UNTIL IT READS
 * THEM. Claude Code, OpenCode and Codex are given them with the session's
 * first message (each adapter's own way), so until then only the agent holds
 * them: the launch alone names them (core protocol.ts `SpawnPayload.skills`),
 * never the spawn that takes the session back or starts it again. An agent
 * that restarted before the first message sent it without them. pi's host
 * loads them as it starts.
 *
 * One file per session, removed once the message they went with is read
 * (session.ts `#noteRead`), or the session is stopped. A record that is
 * damaged is reported and skipped: the session runs on without them.
 */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { sessionLaunchSkillsDir } from "@cawco/core/paths/cawco";
import {
  isDamagedRecord,
  readRecordSync,
  writeStateFileSync,
} from "@cawco/core/state-file";
import { z } from "zod";
import { reportDamaged } from "./damaged-records";

const OwedSchema = z.object({
  skills: z.array(z.string()),
  /** The send they went to the harness with, by its uuid; none before one did. */
  with: z.string().optional(),
});
type Owed = z.infer<typeof OwedSchema>;

const fileOf = (instanceId: string): string =>
  join(sessionLaunchSkillsDir(), instanceId);

/** Each session's record as this agent last read or wrote it. */
const known = new Map<string, Owed | undefined>();

const owedTo = (instanceId: string): Owed | undefined => {
  if (!known.has(instanceId)) {
    try {
      known.set(instanceId, readRecordSync(fileOf(instanceId), OwedSchema));
    } catch (error) {
      if (!isDamagedRecord(error)) {
        throw error;
      }
      known.set(instanceId, undefined);
      reportDamaged(error).catch(() => undefined);
    }
  }
  return known.get(instanceId);
};

const keep = (instanceId: string, owed: Owed): void => {
  writeStateFileSync(fileOf(instanceId), JSON.stringify(owed));
  known.set(instanceId, owed);
};

/**
 * The skills `instanceId` has still to be given, by an agent that takes it
 * back: none once its harness was `handed` the send they went with.
 */
export const owedSkills = (
  instanceId: string,
  handed?: ReadonlySet<string>
): readonly string[] => {
  const owed = owedTo(instanceId);
  return owed && !(owed.with && handed?.has(owed.with)) ? owed.skills : [];
};

/**
 * The skills a process started now for `instanceId` gives it: the ones its
 * launch names, kept before this returns; else those an earlier launch of it
 * named and it never read.
 */
export const launchedWith = (
  instanceId: string,
  named: readonly string[] | undefined
): readonly string[] => {
  if (named?.length) {
    keep(instanceId, { skills: [...named] });
    return named;
  }
  return owedSkills(instanceId);
};

/** `instanceId`'s launch skills go to its harness with `send`: kept, on disk, before this returns. */
export const skillsGoWith = (instanceId: string, send: string): void => {
  const owed = owedTo(instanceId);
  if (owed) {
    keep(instanceId, { ...owed, with: send });
  }
};

/** `instanceId` holds its launch skills, or was stopped: none are owed it. */
export const forgetLaunchSkills = (instanceId: string): void => {
  if (owedTo(instanceId)) {
    rmSync(fileOf(instanceId), { force: true });
  }
  known.delete(instanceId);
};

/** `instanceId` has read these sends: its launch skills with them, when they went with one. */
export const skillsRead = (
  instanceId: string,
  sends: readonly string[]
): void => {
  const went = owedTo(instanceId)?.with;
  if (went && sends.includes(went)) {
    forgetLaunchSkills(instanceId);
  }
};
