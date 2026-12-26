/**
 * What sandboxes left on the computer at the names they close, taken away once
 * none stands on it: each name a boundary made and noted (closed-names.ts), and
 * each mount point that boundaries of builds before 0.1.24 left at a name they
 * closed. Nothing else goes, whatever is in the way of a folder of CawCo's; that
 * is said.
 */
import { lstat, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { cloneDenies } from "@cawco/core/clone-denies";
import {
  cawcoOwn,
  credentialStores,
  harnessHomes,
} from "@cawco/core/paths/host-policy";
import { ownRoots } from "@cawco/core/paths/roots";
import {
  closedNotesDir,
  workspacePolicyFile,
  workspacesDir,
} from "@cawco/core/paths/workspace";
import { readPolicy } from "@cawco/core/workspace-judge";
import { takeBack, takeLeft } from "../closed-names";

/** Every name a workspace of this machine closes or hides, or closed in an earlier build: at the home, and wherever a policy that is still there says. */
const everClosed = async (): Promise<Set<string>> => {
  const { hidden, unwritten } = cawcoOwn();
  const names = [
    ...credentialStores(),
    ...hidden,
    ...unwritten,
    ...harnessHomes(),
    ...cloneDenies(homedir()).map(({ path }) => path),
  ];
  for (const id of await readdir(workspacesDir()).catch(() => [])) {
    try {
      const { clone, denyRead, denyWrite } = readPolicy(
        workspacePolicyFile(id)
      );
      names.push(
        ...denyRead,
        ...denyWrite,
        ...cloneDenies(clone).map(({ path }) => path)
      );
    } catch {
      // A workspace that never had a boundary closed nothing.
    }
  }
  return new Set(names);
};

/** Whether what earlier builds left is still to be looked for: until a look finds none that a sandbox holds. */
let looking = true;

/** Says each folder of CawCo's that something else is in the way of. */
const sayInTheWay = async (): Promise<void> => {
  for (const path of ownRoots()) {
    const found = await lstat(path).catch(() => undefined);
    if (found && !found.isDirectory() && !found.isSymbolicLink()) {
      console.warn(
        `[workspace] ${path} is a file where CawCo keeps a folder, and it isn't one CawCo made, so it stays: move it away for what CawCo keeps there`
      );
    }
  }
};

/** Takes away what sandboxes left at the names they close, as far as none stands on it now; the rest at a later look. */
export const clearLeftNames = async (): Promise<void> => {
  if (process.platform !== "linux") {
    return;
  }
  takeBack(closedNotesDir());
  if (!looking) {
    return;
  }
  const found = [...(await everClosed())].map((path) => ({
    is: takeLeft(path),
    path,
  }));
  const gone = found.flatMap(({ is, path }) => (is === "gone" ? [path] : []));
  if (gone.length > 0) {
    console.info(
      `[workspace] taken away, an empty file a sandbox left at each: ${gone.join(", ")}`
    );
  }
  looking = found.some(({ is }) => is === "held");
  if (!looking) {
    await sayInTheWay();
  }
};
