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
  /** Why what they did, or their credentials, could not be kept. */
  notTaken: {
    credentials: (version: string, why: string) =>
      `the credentials sessions were given during the update to ${version} were not kept, so each started again in it stops, and goes on at its next message: ${why}`,
    work: (version: string, why: string) =>
      `what sessions did during the update to ${version} was not kept: ${why}`,
  },
  lost: (file: string, ids: readonly string[]) =>
    `${sessions(ids.length)} started during it couldn't be read at all, and may run on: ${ids.join(", ")}. Their rows are in ${file}`,
  failed: (why: string) =>
    `the sessions started during the update that was undone were not brought back, and are tried again as the hub next starts: ${why}`,
} as const;
