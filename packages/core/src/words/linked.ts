/**
 * What a linked result's chip says (core linked.ts; the dashboard's
 * ThingReference): its state after its title, its peek, its acts in its
 * menu, the question an act that undoes, sends or starts work asks first,
 * and the words that act sends to the session that made the thing. And
 * what the hub says to a report that names nothing it made.
 */
import type { ForgeId } from "@cawco/providers/provider";
import type { LinkedState } from "../linked";
import { changeRequestWords } from "./forge";

/** A forge by its name. */
const FORGE_NAMES: Record<ForgeId, string> = {
  github: "GitHub",
  gitlab: "GitLab",
  gitea: "Gitea",
};

export const linkedWords = {
  /** Each kind's states, as its chip says them after its title. */
  state: {
    commit: {
      local: "Not pushed",
      pushed: "Pushed",
      /** On its base branch, named. */
      base: (base: string) => `On ${base}`,
      shipped: "Shipped",
    },
    "change-request": {
      draft: "Draft",
      open: "Open",
      reviewed: "Approved",
      merged: "Merged",
      closed: "Closed",
    },
    issue: { open: "Open", closed: "Closed" },
    message: { draft: "Draft", sent: "Sent" },
    release: { building: "Building", live: "Live", failed: "Failed" },
  },
  /** The peek's line under a commit's state: what that state means. */
  commitPeek: {
    local: "Only on the machine it was made on",
    pushed: "Pushed to its remote, not on its base branch yet",
    base: (base: string) => `Landed on ${base}`,
    shipped: (tag: string) => `In the release ${tag}`,
  } satisfies Record<LinkedState<"commit">, unknown>,
  /** A state that could not be read now, and why. */
  unread: (why: string) => `State not read: ${why}`,
  /** A forge by its name. */
  forge: (forge: ForgeId) => FORGE_NAMES[forge],
  /** The acts in the chip's menu. */
  act: {
    /** Opens it where it lives: its forge by name, else plainly. */
    open: (where: string | null) => (where ? `Open on ${where}` : "Open"),
    copy: "Copy hash",
    copied: "Hash copied",
    pull: (forge: ForgeId | null) =>
      `Open ${changeRequestWords(forge ?? "github")}`,
    revert: "Revert",
    checkout: "Check out in a workspace",
    merge: "Merge",
    changes: "Ask for changes",
    undo: "Undo",
    rollback: "Roll back",
  },
  /** The menu's trigger, read out: whose acts it holds. */
  menu: (title: string) => `More for ${title}`,
  /** An act that undoes, sends or starts work, asked first: its question, then what it does, naming who does it. */
  ask: {
    revert: (session: string) =>
      `${session} reverts this commit and lands the revert. The commit stays in history.`,
    checkout: (session: string) =>
      `${session} checks out this commit in a workspace of its own and says where it is.`,
    merge: (session: string) =>
      `${session} merges this into its base branch. A merge is not undone by closing it.`,
    undo: (session: string) =>
      `${session} takes this back where it was sent. It cannot be sent again as it was.`,
    rollback: (session: string) =>
      `${session} rolls this back to the release before it.`,
    question: (act: string, title: string) => `${act} “${title}”?`,
    cancel: "Cancel",
    /** The act's button while it goes to the session. */
    sending: "Sending…",
  },
  /** Said beside the chip once an act went: who has it. */
  sent: (session: string) => `Sent to ${session}`,
  /** Said beside the chip when an act did not go: why. */
  notSent: (why: string) => `Not sent: ${why}`,
  /** An act's maker is gone: nobody to send it to. */
  noMaker: "the session that made it is gone",
  /**
   * What an act sends the session that made the thing, as the person's
   * words: the thing by its link, what to do with it.
   */
  told: {
    revert: (thing: string) => `Revert ${thing} and land the revert.`,
    checkout: (thing: string) =>
      `Check out ${thing} in a workspace of its own and tell me where it is.`,
    merge: (thing: string) => `Merge ${thing} into its base branch.`,
    undo: (thing: string) => `Take back ${thing} where it was sent.`,
    rollback: (thing: string) => `Roll back ${thing} to the release before it.`,
  },
  /** Its card, the chip's peek: what it says beyond the chip. */
  card: {
    /** When it was made or changed, from the board's age (`2m`, `3h`, `now`). */
    when: (age: string) => (age === "now" ? "just now" : `${age} ago`),
    /** Who made it. */
    by: (who: string) => `by ${who}`,
    /** A pull request's checks on its head. */
    checks: {
      passing: "Checks passing",
      failing: "Checks failing",
      running: "Checks running",
    },
    /** A pull request's reviewers, as a sentence; none asked yet. */
    reviewers: (logins: readonly string[]) =>
      logins.length === 0
        ? "No reviewers yet"
        : `Review from ${logins.length === 1 ? logins[0] : `${logins.slice(0, -1).join(", ")} and ${logins.at(-1)}`}`,
    /** A commit's change: its head, the files it changed. */
    files: (count: number) =>
      count === 1 ? "1 file changed" : `${count} files changed`,
    /** A file's lines added and removed, read out. */
    lines: (added: number | null, removed: number | null) =>
      added === null || removed === null
        ? "binary"
        : `${added} added, ${removed} removed`,
  },
  /** The changed files of a landed commit, drawn in place: its head, read out. */
  changes: (files: number) => (files === 1 ? "1 file" : `${files} files`),
  /** A landed commit's diff that could not be read, and why. */
  diffUnread: (why: string) => `The diff was not read: ${why}`,
};
