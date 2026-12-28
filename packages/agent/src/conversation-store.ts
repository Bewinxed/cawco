/**
 * What a harness's store of conversations says of one it does not hold: the
 * one rule every harness's delete and start goes by. That a conversation is
 * not there is proven only by a look that could have found it: the store
 * read whole, with at least one conversation in it. A folder that does not
 * read, a link that leads nowhere, and an empty folder, as the one a disk
 * stands in is while that disk is away, say nothing of it.
 */
import type { Dirent } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { errnoCode, isGone } from "@cawco/core/absent";
import { type HarnessKind, harnessName } from "@cawco/core/harness/kinds";
import { conversationGone, KindedError } from "@cawco/core/relaunch";
import { controlWords } from "@cawco/core/words/controls";
import { harnessWords } from "@cawco/core/words/harness";

/** Why a store can't say a conversation is not in it; nothing when it can. */
export type Unread = string | undefined;

/** `store` holds no conversation at all, as said of it. */
export const holdsNone = (store: string): string =>
  `nothing is stored in ${store}, as when its disk is away`;

/** A conversation whose store can't be read now, so it can be neither found nor said to be gone (core `saysStoreUnread`). */
export class StoreUnread extends Error {
  constructor(harness: HarnessKind, why: string) {
    super(controlWords.storeUnread(harnessName(harness), why));
    this.name = "StoreUnread";
  }
}

/** A delete found none of the conversation: done when the store could have shown it, else thrown ({@link StoreUnread}), as it may be back with its disk. */
export const provenAbsent = (harness: HarnessKind, unread: Unread): void => {
  if (unread !== undefined) {
    throw new StoreUnread(harness, unread);
  }
};

/**
 * What a session is told that starts on a conversation its harness has none
 * of: that it is gone, when the store could have shown it; else that the
 * store can't be read, which is no word on the conversation, and keeps all
 * the session was sent for its next start (core relaunch.ts `not-written`).
 */
export const conversationMissing = (
  harness: HarnessKind,
  unread: Unread
): KindedError =>
  unread === undefined
    ? conversationGone()
    : new KindedError(
        "not-written",
        harnessWords.storeUnreadAtStart(harnessName(harness), unread)
      );

const wordsOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** A harness's folder of conversations: each is a file `isOne` says, up to `depth` folders down `root`. */
export interface StoreFolder {
  depth: number;
  isOne: (name: string) => boolean;
  root: string;
}

/** What a look through a store's folder met: whether it holds a conversation, and why some of it did not read. */
const lookThrough = async ({
  root,
  depth,
  isOne,
}: StoreFolder): Promise<{ fault: Unread; holds: boolean }> => {
  let holds = false;
  let fault: Unread;
  const look = async (dir: string, left: number): Promise<void> => {
    let entries: Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      // A link to a file is no folder of conversations.
      if (errnoCode(error) !== "ENOTDIR") {
        fault ??= wordsOf(error);
      }
      return;
    }
    for (const entry of entries) {
      if (left > 0 && (entry.isDirectory() || entry.isSymbolicLink())) {
        await look(join(dir, entry.name), left - 1);
      } else if (isOne(entry.name)) {
        holds = true;
      }
    }
  };
  await look(root, depth);
  return { fault, holds };
};

/** Why `store` can't say a conversation is not in it. */
export const folderUnread = async (store: StoreFolder): Promise<Unread> => {
  const { fault, holds } = await lookThrough(store);
  return fault ?? (holds ? undefined : holdsNone(store.root));
};

/** Why some of `store` does not read; nothing for one that reads and is empty, as a harness never used here leaves it. */
export const folderFault = async (store: StoreFolder): Promise<Unread> =>
  (await lookThrough(store)).fault;

/** Whether `entry` of folder `dir` is a folder, a link that leads to one too. */
export const isFolder = async (
  dir: string,
  entry: Dirent
): Promise<boolean> => {
  if (!entry.isSymbolicLink()) {
    return entry.isDirectory();
  }
  return await readdir(join(dir, entry.name)).then(
    () => true,
    (error: unknown) => {
      if (isGone(error) || errnoCode(error) === "ENOTDIR") {
        return false;
      }
      throw error;
    }
  );
};
