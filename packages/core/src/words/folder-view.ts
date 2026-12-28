import { namedAndMore } from "@cawco/providers/names";
import { pathWords } from "../path-words";

/** What a delegate reads of how current its workspace's folder is (core injected.ts), and what `cawco refresh` answers it there (agent tool-door.ts). */
export const folderViewWords = {
  /** Its opening's line on a private view of the folder (agent layer.ts, `overlay`). */
  view: "A file you haven't written is the folder's own, and the folder is read again each time you are sent a message. While you work, a file that is made, deleted or saved there may still show as you last looked it up: run `cawco refresh` in your shell to read the folder as it is now.",
  /** Its opening's line on a copy of the folder. */
  copy: "What changes in the folder after that is not in your copy.",
  refreshed:
    "The folder is read again: each file you haven't written now shows as it is there. A file or folder a running program holds open stays as that program has it.",
  /** In a workspace that has no view of a folder: a clone, or a copy. */
  nothing:
    "Nothing to refresh: your files are your own copy, and nothing changes them but you.",
  /** A start that waits for the workspace's view, which can't be mounted for something that passes: what happens, then why. */
  startWaits: (why: string) =>
    `This session starts once its folder can be opened again, and starts by itself then. Why it can't be yet: ${why}`,
  /** No view of the folder `at`, for whoever started work there: `mounts`, what is mounted inside it, each with the kind of its filesystem. */
  mountedInside: (
    at: string,
    mounts: readonly { at: string; type: string }[]
  ): string => {
    const isOne = mounts.length === 1;
    const named = namedAndMore(
      mounts.map((mount) => `${pathWords(mount.at)} (${mount.type})`)
    );
    return `${pathWords(at)} has ${isOne ? "another filesystem" : "other filesystems"} mounted in it, at ${named}, and Linux gives a user who isn't root no private view of such a folder. Start the work in a folder with nothing mounted in it, or unmount ${isOne ? "that one" : "those"} first.`;
  },
  /** No view of the folder `at`, which lies on a disk of the kind `type`, as the system calls it: Linux lays none over one that takes `a` and `A` for one name. */
  noViewOn: (at: string, type: string): string =>
    `${pathWords(at)} is on a disk formatted as ${type}, and Linux gives no private view of a folder on one, so no work can start there. Move the folder to a disk with a Linux filesystem, such as ext4 or btrfs, and start it there.`,
  failed: (why: string) =>
    `The folder could not be read again, so a file that changed there may still show as you last looked it up: ${why}`,
} as const;
