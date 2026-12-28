/**
 * An Antigravity conversation moved between the stores CawCo keeps on this
 * machine: into the home of the account its session is to run on, and out
 * of an account's home before that goes.
 *
 * agy opens a conversation by its own files alone ({@link
 * conversationFiles}): moved into another account's home, the conversation
 * resumes there with every turn, tool call and result of it, and agy writes
 * its row in that home's shared index itself (agy 1.5.29, run on two API
 * key accounts, 2026-12-23). Which account it may go to is core
 * harness/agy-account.ts `agyMoveBar`.
 *
 * The files go as one: a rename that fails puts back what went before it.
 * The `brain/` dir goes last, and a store holds the conversation once it
 * has that dir, so a move cut short is taken up from the store it left.
 * The caller makes sure no agy runs the conversation meanwhile.
 */
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { makeFolder } from "@cawco/core/folders";
import { AGY_PROVIDER, agyMoveBar } from "@cawco/core/harness/agy-account";
import { agyAccountRecord } from "@cawco/core/paths/harnesses";
import { accountsWords } from "@cawco/core/words/accounts";
import { agyWords } from "@cawco/core/words/agy";
import { onePlanWords } from "@cawco/core/words/one-plan";
import { forgetStoresIn } from "../conversation-store";
import { runPromise } from "../daemon-runtime";
import { fromPromise } from "../rejected";
import { relocate } from "../relocate";
import { scrubAgyStore } from "./agy-scrub";
import { findAgyConversation } from "./agy-store";
import {
  type AgyStore,
  accountStore,
  agyStoreMethod,
  agyStoresHeld,
  conversationFiles,
  conversationIds,
  keepAgyDeleted,
  keptStore,
  noteKeptMethod,
  sessionDirOf,
  unkeepAgyDeleted,
} from "./agy-store-files";

/** `work` with the stores' files held for it ({@link agyStoresHeld}). */
const held = <A>(work: () => Promise<A>): Promise<A> =>
  runPromise(agyStoresHeld.withPermit(fromPromise(work)));

/** Conversation `id` moved from store `from` to `to`: every file of it, or none. How many went. */
const moveConversation = async (
  from: AgyStore,
  to: AgyStore,
  id: string
): Promise<number> => {
  const targets = conversationFiles(to, id);
  const moves = conversationFiles(from, id).flatMap((source, at) => {
    const target = targets[at];
    return target && existsSync(source) ? [{ source, target }] : [];
  });
  const gone: typeof moves = [];
  try {
    for (const move of moves) {
      await makeFolder(dirname(move.target), { mode: 0o700 });
      await relocate(move.source, move.target);
      gone.push(move);
    }
  } catch (error) {
    for (const { source, target } of gone.toReversed()) {
      await relocate(target, source);
    }
    throw error;
  }
  await rm(join(from.dir, "presence", `${id}.lock`), { force: true });
  console.info(
    `[agy] conversation ${id}: ${moves.length} entries moved from ${from.home} to ${to.home}`
  );
  return moves.length;
};

/** Store `store`, which holds a conversation, as the one `accountId`'s sessions run on. */
const isHome = (store: AgyStore, accountId: string): boolean =>
  !store.kept && store.accountId === accountId;

/** Why the conversation store `from` holds can't go into `accountId`'s home, in a clause; undefined when it can. */
const barOf = (from: AgyStore, accountId: string): string | undefined => {
  if (from.accountId === accountId) {
    return undefined;
  }
  if (from.accountId === undefined) {
    return agyWords.ownSignIn;
  }
  const method = agyStoreMethod(from);
  switch (agyMoveBar(method, agyStoreMethod(accountStore(accountId)))) {
    case "plan":
      return onePlanWords(AGY_PROVIDER).terms;
    case "method":
      return agyWords.otherMethod(
        accountsWords.agyMethods[method ?? "oauth-personal"]
      );
    case undefined:
      return undefined;
  }
};

/**
 * Why conversation `id` can't be moved to `accountId`'s home, before
 * anything of it is touched; undefined when it can.
 */
export const agyMoveRefusal = async (
  id: string,
  accountId: string | null
): Promise<string | undefined> => {
  if (!(accountId && existsSync(agyAccountRecord(accountId)))) {
    return agyWords.notSignedIn;
  }
  const at = await findAgyConversation(id);
  return at ? barOf(at, accountId) : undefined;
};

/**
 * Conversation `id` in the home of `accountId`, moved there when another
 * store holds it; how many entries went. None for one no store holds yet
 * (agy writes a conversation at its first turn). A move the accounts don't
 * allow is refused in words, the conversation left where it is.
 */
export const bringAgyConversation = (
  id: string,
  accountId: string
): Promise<number> =>
  held(async () => {
    const from = await findAgyConversation(id);
    if (!from || isHome(from, accountId)) {
      return 0;
    }
    const why = barOf(from, accountId);
    if (why) {
      throw new Error(why);
    }
    const to = accountStore(accountId);
    // Read before the move, which the note's own store decides.
    const dir = from.kept ? undefined : await sessionDirOf(from, id);
    const entries = await moveConversation(from, to, id);
    await unkeepAgyDeleted(to, id);
    if (from.kept) {
      if ((await conversationIds(from)).length === 0) {
        await rm(from.home, { recursive: true, force: true });
        await forgetStoresIn(from.home);
      }
      return entries;
    }
    // The account it left lists it no more.
    await keepAgyDeleted(from, id);
    if (dir) {
      await rm(dir, { recursive: true, force: true });
    }
    return entries;
  });

/**
 * Account `accountId`'s conversations kept aside before its home on this
 * machine goes (signed out here, or removed): each moved whole into its
 * kept store, with the method the account signed in by, which says where
 * each may go on, and nothing of its sign-in. A credential a tool call
 * printed into one is scrubbed there as in any store. One that can't be
 * moved throws, and the home stays.
 */
export const keepAgyConversations = async (
  accountId: string
): Promise<void> => {
  const from = accountStore(accountId);
  const ids = await conversationIds(from);
  if (ids.length === 0) {
    return;
  }
  const to = keptStore(accountId);
  try {
    await held(async () => {
      await noteKeptMethod(to, agyStoreMethod(from));
      for (const id of ids) {
        await moveConversation(from, to, id);
      }
    });
    await runPromise(scrubAgyStore(to));
  } catch (error) {
    throw new Error(
      agyWords.notKept(error instanceof Error ? error.message : String(error)),
      { cause: error }
    );
  }
  console.info(
    `[agy] account ${accountId}: ${ids.length} conversation(s) kept in ${to.home} before its home goes`
  );
};
