/**
 * The spill folder of a workspace's first session, placed as the workspace
 * is cut (workspace.ts `createWorkspace`) so its boundary starts once: a
 * harness saves a tool result too large to hand the model in a folder of the
 * session's own, which the boundary reads (boundary/decisions.ts `addSpill`), and one
 * added at the spawn changes the boundary's form and hands it over to a new
 * generation. Every harness's folder is known before its spawn:
 *
 * - Claude Code: `<config dir>/projects/<slug of the clone>/<session id>/tool-results`
 *   ({@link claudeSpillDir}). CawCo picks the session id (`--session-id
 *   <uuid>`, "Use a specific session ID for the conversation (must be a valid
 *   UUID)", Claude Code 2.1.309): a resumed conversation's own, or one minted
 *   at the cut and recorded for that session's first launch alone
 *   ({@link takeFirstSession}).
 * - pi and OpenCode: CawCo's own folder for the session's instance id
 *   (core `workspaceSpillDir`).
 */

import { readFile, realpath, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { descriptorOf } from "@cawco/core/harness/kinds";
import { traitsOf } from "@cawco/core/harness/traits";
import { projectSlug, sessionConfigDir } from "@cawco/core/paths/claude";
import {
  workspaceSpillDir,
  workspaceStateDir,
} from "@cawco/core/paths/workspace";
import type { SpawnPayload } from "@cawco/core/protocol";
import { writeStateFile } from "@cawco/core/state-file";
import type { WorkspaceFirstSession } from "@cawco/core/workspace/controls";
import { z } from "zod";
import { claudeStore } from "./claude-entries";
import { folderShut, standsIn } from "./conversation-store";

/** Where Claude Code session `sessionId`, on `account` (none: the machine's own login) in `cwd`, saves its tool results. */
const claudeSpillDir = async (
  account: string | null | undefined,
  cwd: string,
  sessionId: string
): Promise<string> =>
  join(
    sessionConfigDir({ accountId: account ?? null }),
    "projects",
    projectSlug(await realpath(cwd).catch(() => cwd)),
    sessionId,
    "tool-results"
  );

/**
 * Why spill folder `dir` is not to be made now: it is in the store of
 * conversations of a Claude config dir ({@link claudeSpillDir}), and that does
 * not read, or something stands in its place, so what is made there would
 * stand in the way of its disk. `ran`: the conversation it is of was stored
 * before, so a store that never held one is not the one it was in. Undefined
 * while the store is there, and for a folder of CawCo's own.
 */
export const spillAway = async (
  dir: string,
  ran: boolean
): Promise<string | undefined> => {
  const projects = dirname(dirname(dirname(dir)));
  if (basename(projects) !== "projects") {
    return;
  }
  const shut = await folderShut(projects);
  return shut ?? (await standsIn(claudeStore(dirname(projects)), ran));
};

/** The record of the session id minted for workspace `id`'s first session ({@link FirstSession}). */
const recordOf = (id: string): string =>
  join(workspaceStateDir(id), "first-session.json");

/** A Claude session id minted at a workspace's cut, for its instance's first launch. */
const FirstSessionSchema = z.object({
  instanceId: z.string(),
  sessionId: z.string(),
});
type FirstSession = z.infer<typeof FirstSessionSchema>;

/** A CawCo instance id as one path component, as the workspace's policy reads a spill folder's (core workspace-policy.ts). */
const INSTANCE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/u;

/** A Claude Code session id: a UUID. */
const SESSION_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/**
 * The hub's `first` of a workspace's cut: the session it names when it is
 * one whose spill folder the cut reads, or none for anything else (none
 * named, a harness that spills nothing), so a cut
 * never fails for it. A resume that is no session id is none.
 */
export const firstSessionOf = (
  given: WorkspaceFirstSession | null | undefined
): WorkspaceFirstSession | null => {
  if (!(
    given &&
    descriptorOf(given.harness).spills &&
    INSTANCE_ID.test(given.instanceId)
  )) {
    return null;
  }
  const { harness, instanceId, resume } = given;
  return {
    harness,
    instanceId,
    resume: resume && SESSION_UUID.test(resume) ? resume : null,
  };
};

/**
 * The spill folder of workspace `id`'s first session `first`, cut at `cwd`
 * with `account`; none for no session or a harness that keeps none. A new
 * Claude conversation's id is minted and recorded here ({@link
 * takeFirstSession}); a cut again replaces what an earlier cut recorded.
 */
export const firstSpill = async (
  id: string,
  cwd: string,
  account: string | null,
  first: WorkspaceFirstSession | null
): Promise<string | undefined> => {
  await rm(recordOf(id), { force: true });
  if (!first) {
    return;
  }
  if (!traitsOf(first.harness).accountDir) {
    return workspaceSpillDir(id, first.instanceId);
  }
  if (first.resume) {
    return claudeSpillDir(account, cwd, first.resume);
  }
  const minted: FirstSession = {
    instanceId: first.instanceId,
    sessionId: crypto.randomUUID(),
  };
  await writeStateFile(recordOf(id), `${JSON.stringify(minted)}\n`, {
    mode: 0o600,
  });
  return claudeSpillDir(account, cwd, minted.sessionId);
};

/**
 * The session id minted at workspace `id`'s cut for instance `instanceId`'s
 * first launch, taken: the record goes as it is read, so no later launch,
 * this instance's or another's, ever uses it again. None for another
 * instance, whose launch mints its own.
 */
const takeFirstSession = async (
  id: string,
  instanceId: string
): Promise<string | undefined> => {
  const text = await readFile(recordOf(id), "utf8").catch(() => undefined);
  if (text === undefined) {
    return;
  }
  let record: Partial<FirstSession> = {};
  try {
    record = FirstSessionSchema.partial().parse(JSON.parse(text));
  } catch {
    // A record that does not parse, or names no session, names none: it goes.
  }
  if (record.instanceId !== instanceId) {
    return;
  }
  await rm(recordOf(id), { force: true });
  return record.sessionId;
};

/**
 * The spill folder of Claude launch `spec` in workspace `workspace`, run on
 * `account` (none: the machine's own login) in `cwd`, and the spec as it is
 * launched to keep its results there. A resume goes on under its own session
 * id; a new conversation or a fork takes the id minted for it as its
 * workspace was cut ({@link takeFirstSession}), whose folder the boundary
 * started with, else one of its own, passed as the SDK's `sessionId` ("Use a
 * specific session ID", sdk.d.ts 0.3.301); a fork's own conversation is
 * written under it before its CLI starts (harnesses/claude-fork.ts).
 * The one rule for every Claude launch, the binary tests' stand-in included,
 * so a launch's folder is the one the cut placed and the boundary's form
 * stays as it started.
 */
export const claudeLaunchSpill = async (
  spec: SpawnPayload,
  cwd: string,
  workspace: string,
  account: string | undefined
): Promise<{ dir: string; spec: SpawnPayload }> => {
  const goesOn = spec.resume && !spec.resume.fork ? spec.resume : undefined;
  const sessionId = goesOn
    ? goesOn.sessionKey
    : ((await takeFirstSession(workspace, spec.instanceId)) ??
      crypto.randomUUID());
  return {
    dir: await claudeSpillDir(account, cwd, sessionId),
    spec: goesOn
      ? spec
      : { ...spec, options: { ...(spec.options ?? {}), sessionId } },
  };
};

/** Instance `instanceId` stopped: the id minted for its first launch in workspace `id`, if it never launched, goes with it. */
export const forgetFirstSession = async (
  id: string,
  instanceId: string
): Promise<void> => {
  await takeFirstSession(id, instanceId);
};
