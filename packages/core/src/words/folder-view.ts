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
  failed: (why: string) =>
    `The folder could not be read again, so a file that changed there may still show as you last looked it up: ${why}`,
} as const;
