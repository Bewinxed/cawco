/**
 * Where a session's git writes its trace2 files, which the agent reads its
 * commits from (session-commits.ts), and the environment that sends them
 * there (core git-trace.ts `gitTraceEnv`), which each harness starts the
 * session's commands with.
 */

import { lstatSync, realpathSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { makeFolderSync } from "@cawco/core/folders";
import { gitTraceEnv } from "@cawco/core/git-trace";
import {
  sessionScratchDir,
  workspaceScratchDir,
} from "@cawco/core/paths/workspace";

/** The folder a session's trace files go in, under the scratch dir it writes: its workspace's, else its own. */
const TRACE_DIR = ".git-trace";

/**
 * Where session `instanceId`'s git writes its trace: in its workspace's
 * scratch dir, the one place outside the clone its boundary lets it write,
 * one folder a session; else in its own scratch dir (core
 * `sessionScratchDir`), which goes as the hub forgets it.
 */
export const sessionTraceDir = (
  instanceId: string,
  workspace: string | undefined
): string =>
  workspace
    ? join(workspaceScratchDir(workspace), TRACE_DIR, instanceId)
    : join(sessionScratchDir(instanceId), TRACE_DIR);

/**
 * Session `instanceId`'s trace folder ({@link sessionTraceDir}), made when
 * it is not there: only a folder of its own, where it is named. A bounded
 * session writes its workspace's scratch dir, so its command can leave a
 * link at the folder's place; read and let go of through it, the files of
 * wherever the link points would go. Throws when anything but a folder
 * stands in the way.
 */
export const ownTraceFolder = (
  instanceId: string,
  workspace: string | undefined
): string => {
  const root = workspace
    ? workspaceScratchDir(workspace)
    : sessionScratchDir(instanceId);
  const dir = sessionTraceDir(instanceId, workspace);
  let at = root;
  for (const part of relative(root, dir).split(sep)) {
    at = join(at, part);
    const found = lstatSync(at, { throwIfNoEntry: false });
    if (found && !found.isDirectory()) {
      throw new Error(`${at} is not a folder`);
    }
  }
  makeFolderSync(dir, { mode: 0o700 });
  const real = realpathSync(dir);
  if (real !== join(realpathSync(root), relative(root, dir))) {
    throw new Error(`${dir} leads to ${real}`);
  }
  return dir;
};

/** The trace2 environment session `instanceId`'s commands run with (core `gitTraceEnv`), over `base`. */
export const sessionTraceEnv = (
  session: { readonly instanceId: string; readonly workspace?: string },
  base: Readonly<Record<string, string | undefined>> = process.env
): Record<string, string> =>
  gitTraceEnv(sessionTraceDir(session.instanceId, session.workspace), base);
