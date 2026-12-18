/**
 * THE WALL BETWEEN CawCo AND A CATASTROPHIC SIGNAL, as CawCo imports it:
 * every signal CawCo sends goes through it, and only to a {@link Pid}. What
 * sends, and the rule it holds every pid to, is signal-wall.ts, which
 * imports nothing (the srt host signals through it alone); this module adds
 * the makers and senders that read the process table first.
 */
import { markerIsLive, processGroup, processStart } from "./process-identity";
import { type Delivery, type Pid, signalOwnGroup, wall } from "./signal-wall";

export {
  type Delivery,
  isAlive,
  isSignalRefused,
  listedPid,
  type Pid,
  signal,
  spawnedPid,
} from "./signal-wall";

/**
 * The pid a record names, when its process is still the one that wrote it:
 * its start as the system reports it now matches `procStart`, and, when the
 * record carries one, the machine has not rebooted since (`bootId`).
 * Undefined when the record names no pid or no start, or when its process
 * is gone or is another's now.
 */
export const identifiedPid = async (record: {
  bootId?: string;
  pid?: number;
  procStart?: string;
}): Promise<Pid | undefined> => {
  if (record.pid === undefined || record.procStart === undefined) {
    return;
  }
  const pid = wall(record.pid, "a recorded pid");
  const same =
    record.bootId === undefined
      ? (await processStart(pid)) === record.procStart
      : await markerIsLive({ ...record, pid });
  return same ? pid : undefined;
};

/**
 * Sends `sig` to the process group `leader` leads: only for a child CawCo
 * spawned as its own group's leader (`detached`, which is `setsid()`). The
 * leader's group is read first ({@link signalOwnGroup}).
 */
export const signalGroup = (leader: Pid, sig: NodeJS.Signals | 0): Delivery =>
  signalOwnGroup(leader, processGroup(leader), sig);

/**
 * Whether any process of the group `leader` leads still runs (signal 0 to
 * the group, {@link signalGroup}): its leader, a zombie not yet reaped, or
 * any member left once the leader went. One that is not this user's to
 * signal runs all the same.
 */
export const groupLives = (leader: Pid): boolean =>
  signalGroup(leader, 0) !== "gone";
