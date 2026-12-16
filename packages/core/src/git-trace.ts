/**
 * How a session's git tells its machine what it ran: git's own trace2
 * (https://git-scm.com/docs/api-trace2), its normal-format target pointed
 * at a folder of the session's, where every git process the session runs,
 * whatever starts it, writes one file of its own: the command, the worktree
 * it ran in, and how it exited (agent session-commits.ts reads them).
 *
 * The normal target, not the event target, so a tool of the person's that
 * reads git's event stream (`trace2.eventTarget` in their config, as Git AI
 * sets it) keeps it. Brief, so each line is the event alone.
 *
 * git 2.22 and later write it; older git reads neither variable. A folder
 * that is not there is written nothing, without a word: the trailing `/`
 * keeps git from making a file at its path instead (open(2) of a path that
 * ends in `/` fails, and git then traces nothing, warning only under
 * `GIT_TRACE2_DST_DEBUG`). A session whose environment already names a
 * target keeps its own, and is read nothing.
 */

/** The variable git reads its normal-format trace2 target from. */
const GIT_TRACE_TARGET = "GIT_TRACE2";

/** The trace2 environment of a session whose folder is `dir`, over `base`, the environment it starts from. */
export const gitTraceEnv = (
  dir: string,
  base: Readonly<Record<string, string | undefined>>
): Record<string, string> =>
  base[GIT_TRACE_TARGET]
    ? {}
    : {
        [GIT_TRACE_TARGET]: dir.endsWith("/") ? dir : `${dir}/`,
        GIT_TRACE2_BRIEF: "1",
      };
