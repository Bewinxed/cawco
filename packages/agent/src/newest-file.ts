import { statSync } from "node:fs";

/**
 * The newest of `files` that is there; none when none is: how a private file
 * is found among its places (private-files.ts), by the agent and by
 * OpenCode's plugin in its server (harnesses/opencode-plugin-module.ts).
 */
export const newestOf = (files: readonly string[]): string | undefined => {
  let newest: { file: string; at: number } | undefined;
  for (const file of files) {
    const at = statSync(file, { throwIfNoEntry: false })?.mtimeMs;
    if (at !== undefined && !(newest && newest.at >= at)) {
      newest = { file, at };
    }
  }
  return newest?.file;
};
