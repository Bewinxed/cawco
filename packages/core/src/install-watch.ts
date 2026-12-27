/**
 * A file of the binary install heard as another process moves it: the update
 * helper writes the update state and ends an update's trial (cli
 * binary-apply.ts), and the agent and the hub each act on that then, not at a
 * look of their own that comes seconds or a minute later.
 */
import { watch } from "node:fs";
import { basename } from "node:path";
import { binaryRoot } from "./binary-installation";

/**
 * Runs `moved` each time `file`, one in the binary root, is written, replaced
 * or removed, until the answer is called. The folder is watched, not the
 * file: each of these files is replaced by a rename. A machine that has no
 * watch left to give (its user's inotify limit) says so, and what reads the
 * file on its own time still does.
 */
export const onInstallMoved = (
  file: string,
  moved: () => void
): (() => void) => {
  const name = basename(file);
  const unheard = (error: unknown): void =>
    console.warn(
      `[update] ${file} is not watched, and is read on a timer alone: ${error instanceof Error ? error.message : String(error)}`
    );
  try {
    const watcher = watch(binaryRoot(), (_event, changed) => {
      if (changed === name) {
        moved();
      }
    });
    watcher.on("error", unheard);
    watcher.unref();
    return () => watcher.close();
  } catch (error) {
    unheard(error);
    return () => undefined;
  }
};
