/** Files found where a workspace's clone had been, which nobody can account for: moved whole to a folder of their own (agent found-folder.ts). */

export const foundWords = {
  /** What stood there when it was no folder. */
  link: (to: string) => `a link to ${to}`,
  file: "a file",
  /** A folder nobody could list. */
  unlisted: "files that could not be listed",
  /** Why what stands at a put-away workspace's path is left there, each a clause. */
  sessionInIt: "a session works in it",
  programsInIt: (programs: string) => `it is in use by ${programs}`,
  mounted: (at: string) => `a disk is mounted in it (${at})`,
  otherDisk: (carries: string) =>
    `it can't be moved to ${carries} in one step, as that is on another disk`,
  /** The refusal those make: nothing was moved or deleted. */
  stays: (why: string) => `it stays as it is, because ${why}`,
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
      "Take what you need from it, or delete this folder. Nothing else deletes it.",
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
    `Files stood at ${told.from} on ${told.machine}, where workspace ${told.ws} of “${told.title}” had its clone: ${told.holds}. Whose they are isn't known, so they were moved whole to ${told.at}. Take what is needed from there, or delete that folder. Nothing else deletes it.`,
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
