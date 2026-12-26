/**
 * Whether a build before this one may still come back to what this one
 * started: what decides whether a session starts on THE OLD WAY
 * (session-credential.ts), and goes with it. Asked by the agent ({@link onTrial}) and, at each
 * command, by a workspace's executor ({@link settledTest}), by the same signs.
 *
 * Both signs are the update helper's (cli binary-apply.ts). An update's trial
 * is open while its marker stands, from before the swap until it is decided.
 * That the marker is gone says it was decided, not how: a rollback moves the
 * `current` link back as its first act and removes the marker as its last. So
 * this build stays once the marker is gone and `current` names it. A trial
 * that ends undecided leaves the link where it stands, which is the build the
 * machine goes on with. A marker or link that can't be looked at says nothing
 * for this build.
 *
 * A build that runs from anywhere but its own folder of the binary install (a
 * checkout, a binary run by hand) is no update's, and the marker alone counts.
 */
import { statSync } from "node:fs";
import {
  binaryRoot,
  currentDirectory,
  trialPath,
  versionDirectory,
  versionExecutable,
} from "@cawco/core/binary-installation";
import { runtimeVersion } from "@cawco/core/runtime";
import { shellQuote } from "@cawco/core/shell-quote";

/** Whether `one` and `other` are there and the same file or folder, links followed. */
const same = (one: string, other: string): boolean => {
  const [a, b] = [one, other].map((path) =>
    statSync(path, { throwIfNoEntry: false })
  );
  return (
    a !== undefined && b !== undefined && a.ino === b.ino && a.dev === b.dev
  );
};

/**
 * Whether this process runs from its build's folder in the binary install:
 * asked once, as it starts, since the path it knows itself by may lead through
 * the `current` link.
 */
const INSTALLED = ((): boolean => {
  try {
    return same(process.execPath, versionExecutable(runtimeVersion));
  } catch {
    return false;
  }
})();

/** Whether a build before this one may still come back. */
export const onTrial = (): boolean => {
  try {
    return (
      statSync(trialPath(), { throwIfNoEntry: false }) !== undefined ||
      (INSTALLED && !same(currentDirectory(), versionDirectory(runtimeVersion)))
    );
  } catch {
    return true;
  }
};

/**
 * {@link onTrial}'s opposite as a bash test, for a text this build writes and
 * another may find still standing. `named`: whether it names this build;
 * not for a text that is only hashed (boundary/plan.ts), which stays the same
 * from build to build.
 */
export const settledTest = (named: boolean): string => {
  const root = shellQuote(binaryRoot());
  const build =
    named && INSTALLED
      ? ` && [ ${shellQuote(currentDirectory())} -ef ${shellQuote(versionDirectory(runtimeVersion))} ]`
      : "";
  return `! [ -e ${shellQuote(trialPath())} ] && { ! [ -d ${root} ] || [ -x ${root} ]; }${build}`;
};
