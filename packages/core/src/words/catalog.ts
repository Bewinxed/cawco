/**
 * What the person reads when a machine's listing of its stored sessions left
 * a harness out, for the dashboard and the native app alike.
 *
 * The hub's find says it in its answer (find.ts `leftOut`), which Jump
 * draws; `bun run words` writes it into the app as `Words.Catalog`
 * (CawCoCore/Words.generated.swift), and `words:check` fails the typecheck
 * chain when that file is stale. So a word is changed here or nowhere.
 */
export const catalogWords = {
  /** One harness on `machine` didn't list in time: its sessions are the ones it listed last. */
  harnessDidntAnswer: (harness: string, machine: string, seconds: number) =>
    `${harness} sessions on ${machine} may be out of date: ${harness} didn't answer within ${seconds} s.`,
  /** One harness on `machine` couldn't list (its listing threw), in harnessDidntAnswer's voice; `error` a clause, its full stop put here. */
  harnessCouldntList: (harness: string, machine: string, error: string) =>
    `${harness} sessions on ${machine} may be out of date: ${error}.`,
  /** One harness on `machine` didn't list in time and never has since the hub started: nothing of it is shown. */
  harnessDidntAnswerYet: (harness: string, machine: string, seconds: number) =>
    `${harness} sessions on ${machine} aren't shown: ${harness} didn't answer within ${seconds} s.`,
  /** One harness on `machine` couldn't list, and never has since the hub started, in harnessDidntAnswerYet's voice. */
  harnessCouldntListYet: (harness: string, machine: string, error: string) =>
    `${harness} sessions on ${machine} aren't shown: ${error}.`,
};
