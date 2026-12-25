/** The hub's words on what went on during an update's trial that was rolled back (hub db/undone-trial.ts). */

const sessions = (count: number): string =>
  count === 1 ? "1 session" : `${count} sessions`;

export const trialWords = {
  /** Why one was stopped, after "Stopped:" in its transcript. */
  ended: {
    unread:
      "it was started during an update that was undone, and the version before can't read its settings",
    work: "it was started during an update that was undone, and the session it went on from has its work back",
  },
  broughtOver: (
    version: string,
    { ended, kept }: { ended: number; kept: number }
  ) =>
    `the update to ${version} was undone: ${sessions(kept)} started during it kept, ${sessions(ended)} stopped`,
  /** What the sessions that were there before it did in it, in rows. */
  workTaken: (
    version: string,
    {
      added,
      changed,
      gone,
      left,
    }: { added: number; changed: number; gone: number; left: number }
  ) =>
    `what sessions did during the update to ${version} was kept: ${added} rows added, ${changed} changed, ${gone} taken away${left > 0 ? `, and ${left} this version can't read left as they were` : ""}`,
  /** What the hub itself did in it, in rows, with the tables this build couldn't read whole. */
  doneTaken: (
    version: string,
    {
      added,
      changed,
      gone,
      short,
    }: {
      added: number;
      changed: number;
      gone: number;
      short: ReadonlySet<string>;
    }
  ) =>
    `what the hub did during the update to ${version} was kept: ${added} rows added, ${changed} changed, ${gone} taken away${short.size > 0 ? `, and not all of ${[...short].join(", ")}, which this version can't read` : ""}`,
  /** On an approved action: whether it ran isn't known. */
  actionUnknown: (service: string) =>
    `An update to CawCo was undone, and whether this ran during it isn't known, so it wasn't run again. Check ${service}.`,
  /** To a session, on a tool call it sent before. */
  callUnknown:
    "CawCo was put back to the version before an update while this tool call was on its way, so it was not run again and whether it ran is not known; look at what it did before calling it again.",
  /** Why what they did, or their credentials, could not be kept. */
  notTaken: {
    calls: (version: string, why: string) =>
      `the tool calls the hub took during the update to ${version} were not kept, so one sent again is not run again: ${why}`,
    credentials: (version: string, why: string) =>
      `the credentials sessions were given during the update to ${version} were not kept, so each started again in it stops, and goes on at its next message: ${why}`,
    done: (version: string, why: string) =>
      `what the hub did during the update to ${version} was not kept, so approved actions wait for a look and routines go on from their next slot: ${why}`,
    work: (version: string, why: string) =>
      `what sessions did during the update to ${version} was not kept: ${why}`,
  },
  lost: (file: string, ids: readonly string[]) =>
    `${sessions(ids.length)} started during it couldn't be read at all, and may run on: ${ids.join(", ")}. Their rows are in ${file}`,
  failed: (why: string) =>
    `the sessions started during the update that was undone were not brought back, and are tried again as the hub next starts: ${why}`,
} as const;
