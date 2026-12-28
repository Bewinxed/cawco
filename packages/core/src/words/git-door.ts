/**
 * What a workspace's git door says to git's stderr when it does not run
 * git against a remote (agent hub-git.ts). The app draws none of it.
 */
export const gitDoorWords = {
  /** The part naming the silent helper, which a probe reads. */
  helperSilent: (host: string, seconds: number) =>
    `this machine's git credential helper for ${host} gave no answer in ${seconds} s`,
  /**
   * The host's credential helper for `host` gave `url` no login within
   * `seconds` (agent hub-git.ts `withHostLogin`): stopped, and git refused.
   */
  credentialSilent: (url: string, host: string, seconds: number) =>
    `cawco: git did not run against ${url}: ${gitDoorWords.helperSilent(host, seconds)}, so it was stopped. It was waiting on a prompt nobody answered, such as a keychain's. Unlock the keychain or sign in at this machine, or store a login for ${host} in a helper there, then run the command again.`,
  /** A push or a landing from the history CawCo's repository had before its rewrite (core rewritten-history.ts). */
  oldHistory:
    "this clone stands on CawCo's history from before its rewrite on 27 December 2026, which must not go back on origin. Nothing was pushed, and the work here is safe. The clone has to be moved to the new history first: tell the session that started yours",
  /** A call to GitHub's API that would put such a commit on a branch (agent github-judge.ts). */
  oldHistoryCall: (call: string) =>
    `cawco: ${call} was not sent to GitHub: the commit it puts on a branch stands on CawCo's history from before its rewrite on 27 December 2026, which must not go back on origin. Its work has to be moved to the new history first: tell the session that started yours`,
  /** A push that would bring back a file the rewrite took out. */
  takenOut:
    "it would bring back a file that was taken out of CawCo's history on 27 December 2026. Nothing was pushed. The commits were made before the rewrite: tell the session that started yours",
  /** A call to GitHub's API that would. */
  takenOutCall: (call: string) =>
    `cawco: ${call} was not sent to GitHub: it would bring back a file that was taken out of CawCo's history on 27 December 2026. Leave that file out, in the call or in a new commit, then try again`,
};
