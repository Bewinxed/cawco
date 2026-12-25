/**
 * A routine opened in place under its row (Component Story Format 3, live
 * components): the unused skills and servers routine after Monday's run,
 * its result in Recent runs where every routine's result stands; and a
 * routine with a condition a task waits on, not met yet and timed out; and a
 * routine gated by a check on two machines, one quiet and one failing; and a
 * routine that files what its command prints as tasks.
 */
import {
  CHECK_GATED,
  CONDITION_NOT_YET,
  CONDITION_TIMED_OUT,
  FILES_TASKS,
  TRIM_RAN,
} from "../views/routines-fixture";
import RoutineDetail from "./RoutineDetail.svelte";

export default {
  title: "Routines/Routine opened",
  component: RoutineDetail,
  args: { routine: TRIM_RAN },
  parameters: { viewport: 1440 },
};

/** I opened the routine after Monday's run proposed a trim. */
export const TrimRan = {};

/** I opened the check tsk-409 waits on: not met yet, its last reason and its runs' verdicts. */
export const ConditionNotYet = { args: { routine: CONDITION_NOT_YET } };

/** I opened it after its day passed unmet. */
export const ConditionTimedOut = { args: { routine: CONDITION_TIMED_OUT } };

/** I opened the CVE scan: its check on each machine, one quiet this morning, one that failed. */
export const CheckGated = { args: { routine: CHECK_GATED } };

/** I opened the scan that files tasks: three filed this morning, a line it could not read, and 27 from its first run. */
export const FilesTasks = { args: { routine: FILES_TASKS } };
