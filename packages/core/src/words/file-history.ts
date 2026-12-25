/**
 * What a file's older copies say (hub file-history.ts): the commit that
 * brings one back, and why a read or a restore could not run.
 */
export const fileHistoryWords = {
  /** The subject of the commit that brings `path` back as it was in `sha`. */
  restoreSubject: (path: string, sha: string) =>
    `Bring back ${path} as it was in ${sha}`,
  /** The subject of the commit that keeps `path` as it stood, before an older copy takes its place. */
  keepSubject: (path: string) => `Keep ${path} as it stood`,
  /** A path that is not one inside the project. */
  badPath: (path: string) => `${path} is not a path inside the project`,
  /** No machine with a checkout of the project is online. */
  noCheckout: "No machine with a checkout of this project is online",
  /** The branch could not be read in the checkout. */
  noBranch: (machine: string, said: string) =>
    `${machine} could not find the project's landed branch: ${said}`,
  /** The copy named is not one of the file's. */
  noCopy: (path: string, sha: string) => `${path} has no copy in ${sha}`,
  /** Origin could not be fetched before a restore. */
  unfetched: (machine: string, said: string) =>
    `${machine} could not fetch the project's branch: ${said}`,
  /** The push kept losing to newer commits on the branch. */
  raced: "The branch kept moving while the copy was brought back; try again",
  /** The push was refused for another reason. */
  unpushed: (machine: string, said: string) =>
    `${machine} could not push the copy: ${said}`,
  /** The subject of the commit that puts the other kept copy in a file's place. */
  replaceSubject: (path: string, from: string) =>
    `Replace ${path} with ${from}`,
  /** A copy past what one read off its machine carries. */
  tooLarge: (path: string) =>
    `${path} is too large to read off its machine; open it there`,
  /** The read failed on the machine. */
  unread: (machine: string, said: string) =>
    `${machine} could not read the file's copies: ${said}`,
};
