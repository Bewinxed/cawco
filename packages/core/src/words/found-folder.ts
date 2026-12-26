/** Files found where a workspace's clone had been, which nobody can account for: moved whole to a folder of their own (agent found-folder.ts). */

import { shortId } from "../short-id";

/** Whose a folder is that stands where a workspace's clone goes, by its machine's records (agent whose-folder.ts). */
export type FolderOwner =
  | { id: string; isAtWork: boolean; kind: "workspace" }
  | { kind: "place" | "session" };

/** Another workspace's clone, and whether it is at work there. By its whole id: two that share a path share the start of theirs. */
const cloneOf = (id: string, isAtWork: boolean): string =>
  `the clone of workspace ${id}${isAtWork ? ", and work goes on in it" : ""}`;

export const foundWords = {
  /**
   * Why a workspace is not made at `path`, where something stands already:
   * whose it is, when that is known, and the way out. Never to delete it:
   * nobody here can say that nothing is lost with it.
   */
  inTheWay: (path: string, owner: FolderOwner | undefined, holds: string) => {
    switch (owner?.kind) {
      case "workspace":
        return `its folder goes at ${path}, which is ${cloneOf(owner.id, owner.isAtWork)}. Both have that one path, so this one can't be made while the other is there.`;
      case "session":
        return `its folder goes at ${path}, which is the folder another session works in, so it can't be made while that one is there.`;
      case "place":
        return `its folder goes at ${path}, which is a folder sessions were started in. Move that away, then try again.`;
      case undefined:
        return `its folder goes at ${path}, where something stands already: ${holds}. Whose that is isn't known, so it was left alone. Move it away, then try again.`;
    }
  },
  /** The same for what an earlier try of the workspace's own made there, which holds more than that by now: `why`. */
  ownInTheWay: (path: string, why: string) =>
    `its folder goes at ${path}, where an earlier try of it stands: ${why}. That may be nowhere else, so it was left alone. Move it away, then try again.`,
  /** Neither made there nor cleared: a record that would say whose the folder is doesn't read. */
  ownerUnread: (path: string, why: string) =>
    `whose the folder at ${path} is can't be read, so it was left alone: ${why}`,
  /** Why it stays: it is another's. */
  otherSession: "it is the folder another session works in",
  /** A clone's path ends in its workspace's short id, so that is also the short id of the workspace it stands in the way of. */
  otherClone: (id: string) =>
    `it is the clone of another workspace with the same short id, ${shortId(id)}`,
  /** What stood there when it was no folder. */
  link: (to: string) => `a link to ${to}`,
  file: "a file",
  empty: "an empty folder",
  /** A folder nobody could list. */
  unlisted: "files that could not be listed",
  /** Why what stands at a put-away workspace's path is left there, each a clause. */
  sessionInIt: "a session works in it",
  programsInIt: (programs: string) => `it is in use by ${programs}`,
  mounted: (at: string) => `a disk is mounted in it (${at})`,
  otherDisk: (carries: string) =>
    `it can't be moved to ${carries} in one step from another disk`,
  /** The refusal those make: nothing was moved or deleted. */
  stays: (why: string) => `${why}, so it was left as it is`,
  /** The README beside it. */
  readme: ({
    from,
    holds,
    id,
    pool,
    time,
  }: {
    from: string;
    holds: string;
    id: string;
    pool: string | undefined;
    time: string;
  }): string =>
    [
      `# Found at ${from}`,
      "",
      `\`folder\` stood at ${from}, where workspace ${id} had its clone: ${holds}. Whose that is isn't known, so it was moved here whole on ${time}.`,
      "",
      "Nothing deletes it here.",
      ...(pool
        ? [
            "",
            `It is a git clone that reads part of its history from ${pool}. Before you move it anywhere else, run this in it: \`git repack -a -d && rm .git/objects/info/alternates\``,
          ]
        : []),
      "",
    ].join("\n"),
  /** The notice to the session that started the workspace's work, `title` its latest item's; `at` the folder with the README. */
  notice: (told: Told) =>
    `Files stood at ${told.from} on ${told.machine}, where workspace ${told.ws} of “${told.title}” had its clone: ${told.holds}. Whose they are isn't known, so they were moved whole to ${told.at}. Nothing deletes them there.`,
  /** The same for the person, in Needs you: it stands until they have opened that session or written to it, or the folder is gone. */
  yours: (told: Told) =>
    `The files are in ${told.at} on ${told.machine} now: ${told.holds}. They stood at ${told.from}, where “${told.title}” had worked. Nothing deletes them there.`,
  /** After why a new workspace came to nothing: what stood at its path. */
  setAside: ({ at, holds, machine }: Pick<Told, "at" | "holds" | "machine">) =>
    `What stood there (${holds}) is in ${at} on ${machine} now.`,
  headline: (ws: string) => `Files found where workspace ${ws} had been`,
} as const;

/** What both notices say. */
interface Told {
  at: string;
  from: string;
  holds: string;
  machine: string;
  title: string;
  ws: string;
}
