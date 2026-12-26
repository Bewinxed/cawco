/**
 * Why a story's save or a kept tuning changed nothing in a project's file
 * (agent stage-clone.ts `copyBack`), as a person reads it: alone on the
 * design graph's line, or after "Keep failed." in Tune's card. `file` is its
 * path in the project.
 */
export const stageWriteWords = {
  changing: (file: string) =>
    `The file ${file} changed as it was being read. Try again.`,
  gitSilent: (file: string) =>
    `Git didn't say whether it tracks ${file}. Try again.`,
  gone: (file: string) =>
    `There's no ${file} in the project any more. Put it back, then try again.`,
  hardLinked: (file: string) =>
    `The file ${file} is hard-linked to another. Change it by hand.`,
  held: (file: string) => `No session may write ${file}. Change it by hand.`,
  large: (file: string, megabytes: number) =>
    `The file ${file} is over ${megabytes} MB. Change it by hand.`,
  linked: (file: string) =>
    `There's a link on the path to ${file}. Change the file it leads to by hand.`,
  noFile: (file: string) => `There's something at ${file} that is no file.`,
  notTuned: (file: string) =>
    `Tune changes only a component, its styles or its states file. Change ${file} by hand.`,
  untracked: (file: string) =>
    `Git doesn't track ${file}. Add it to git, then try again.`,
} as const;
