/**
 * What no row of the fleet names any more, taken away. No row is left to
 * fail for one that can't be, so it is said on the log and stays, and what
 * the sync still has to write goes on.
 */
import { rm } from "node:fs/promises";
import { errorText } from "./session-log";

const removed = (path: string): Promise<void> =>
  rm(path, { recursive: true, force: true });

/** `path` taken away by `remove` (whole, when none is given), or said why not. */
export const removeOrSay = async (
  path: string,
  remove: (path: string) => Promise<void> = removed
): Promise<void> => {
  try {
    await remove(path);
  } catch (error) {
    console.warn(`[fleet] ${path} was not removed: ${errorText(error)}`);
  }
};
