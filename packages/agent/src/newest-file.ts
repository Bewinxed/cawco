import { statSync } from "node:fs";

/** When `file` was last written; none when it isn't there, or a folder of its path is a file (which `throwIfNoEntry` throws for). */
const writtenAt = (file: string): number | undefined => {
  try {
    return statSync(file, { throwIfNoEntry: false })?.mtimeMs;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOTDIR") {
      return undefined;
    }
    throw error;
  }
};

/**
 * The newest of `files` that is there; none when none is: how a private file
 * is found among its places (private-files.ts), by the agent and by
 * OpenCode's plugin in its server (harnesses/opencode-plugin-module.ts).
 */
export const newestOf = (files: readonly string[]): string | undefined => {
  let newest: { file: string; at: number } | undefined;
  for (const file of files) {
    const at = writtenAt(file);
    if (at !== undefined && !(newest && newest.at >= at)) {
      newest = { file, at };
    }
  }
  return newest?.file;
};
