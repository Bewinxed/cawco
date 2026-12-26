/** Why a design's build that its project's toolchain made is not kept (agent stage-build.ts), as whoever asked for the design reads it. `file`: by its path among the files the build wrote. */
export const stageBuildWords = {
  gone: "The build's files went as it was made. Try again.",
  /** A stage that can't put its own files there. `folder`: from the project's root. */
  hostLinked: (folder: string) =>
    `The stage keeps its own files in ${folder}, and there's a link, or a file, on the way there. Take it away, then try again.`,
  large: (file: string, megabytes: number) =>
    `The build wrote ${file} with over ${megabytes} MB. Make it smaller, or take it out of what the design loads.`,
  none: (file: string) => `The build names ${file} and didn't write it.`,
  outside: (file: string) =>
    `The build names ${file}, which is outside its own folder.`,
  unread: (file: string, why: string) =>
    `The build wrote ${file}, which can't be read as a file of its own: ${why}.`,
} as const;
