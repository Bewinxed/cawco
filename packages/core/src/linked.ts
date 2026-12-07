/**
 * What finished work made, as its report hands it back (`finish_item`'s
 * `artifacts` and `links`, hub work-items.ts): what lives in CawCo is drawn
 * in place (an artifact: a page, a design graph, a preview, a canvas; a
 * file in the project's folder; a landed commit's diff), and what lives
 * elsewhere is a linked result, drawn as its reference's chip
 * (references.ts): its kind's mark, its title, its live state, a press that
 * opens it where it lives, and its kind's acts in its menu. A chip adds to
 * what is drawn in place and never stands for it: a commit comes back as
 * its diff and its chip.
 *
 * A commit and a pull or merge request a landing made are the hub's to name
 * (the item's `landed` and `prUrl`); a report names the rest by the address
 * where each lives ({@link NamedLink}).
 */
import type { ChecksState, ForgeId } from "@cawco/providers/provider";

/** Every kind of linked result, each a reference kind its chip draws. */
const LINKED_KINDS = [
  "commit",
  "change-request",
  "issue",
  "message",
  "release",
] as const;
export type LinkedKind = (typeof LINKED_KINDS)[number];

/** The kinds a report names by their address; a commit is its landing's. */
export const NAMED_KINDS = [
  "change-request",
  "issue",
  "message",
  "release",
] as const;
export type NamedKind = (typeof NAMED_KINDS)[number];

/**
 * Each kind's states, in the order a thing moves through them. A commit:
 * only on the machine it was made on, pushed, on its base branch, in a
 * release. A pull or merge request: a draft, open, approved, merged, closed.
 * An issue: open or closed (its tool's own word beside it). A message: a
 * draft or sent. A release or deploy: building, live, failed.
 */
export const LINKED_STATES = {
  commit: ["local", "pushed", "base", "shipped"],
  "change-request": ["draft", "open", "reviewed", "merged", "closed"],
  issue: ["open", "closed"],
  message: ["draft", "sent"],
  release: ["building", "live", "failed"],
} as const satisfies Record<LinkedKind, readonly string[]>;
export type LinkedState<K extends LinkedKind = LinkedKind> =
  (typeof LINKED_STATES)[K][number];

/** Whether `state` is one of kind `kind`'s states. */
export const isLinkedState = <K extends LinkedKind>(
  kind: K,
  state: unknown
): state is LinkedState<K> =>
  (LINKED_STATES[kind] as readonly unknown[]).includes(state);

/** What a report says of one thing it made outside CawCo. */
export interface NamedLink {
  kind: NamedKind;
  /** A message's or a release's state as the work left it; a pull request's and an issue's are read from where they live. */
  state?: string;
  /** What it is called; a pull request's and an issue's are read from where they live. */
  title?: string;
  /** A message whose service lets it be taken back. */
  undo?: boolean;
  /** Where it lives. */
  url: string;
}

/** What a work item made, as its report named it: artifact ids, and the links it made outside CawCo. */
export interface Made {
  artifacts: string[];
  links: NamedLink[];
}

/**
 * A linked result's acts. Pressed, the chip opens it (`open`); its menu
 * holds the rest its kind and state allow: a commit's hash copied, its pull
 * request opened, a revert, a check-out in a workspace; a pull request's
 * merge and its review asking for changes; a message's undo; a release's
 * roll back.
 */
const LINKED_ACTS = [
  "open",
  "copy",
  "pull",
  "revert",
  "checkout",
  "merge",
  "changes",
  "undo",
  "rollback",
] as const;
export type LinkedAct = (typeof LINKED_ACTS)[number];

/** The acts that undo, send or start work: each asks the person first, then goes to the session that made the thing. */
const ASKED_ACTS = [
  "revert",
  "checkout",
  "merge",
  "undo",
  "rollback",
] as const satisfies readonly LinkedAct[];
export type AskedAct = (typeof ASKED_ACTS)[number];

/** Whether an act asks the person first ({@link AskedAct}). */
export const asksFirst = (act: LinkedAct): act is AskedAct =>
  (ASKED_ACTS as readonly string[]).includes(act);

/** One linked result as the hub reads it now (hub linked.ts). */
export interface LinkedView {
  /** Its acts, the press's first. */
  acts: LinkedAct[];
  /** When it was made or last changed, ms epoch: a commit's time, an item's last change on its forge; null when not known. */
  at: number | null;
  /** Who made it: a commit's author, an item's opener, by name or login; null when not known. */
  author: string | null;
  /** A commit's base branch: what "on main" names. */
  base: string | null;
  /** A pull or merge request's checks on its head; null when not known. */
  checks: ChecksState | null;
  /** A commit's change, file by file: its lines added and removed, null each for a binary file. */
  files: { added: number | null; path: string; removed: number | null }[];
  /** The forge it is on, when CawCo knows which. */
  forge: ForgeId | null;
  /** Its `cawco:` reference (references.ts). */
  href: string;
  kind: LinkedKind;
  /** Where it lives, whose mark its chip wears ({@link placeOf}); null: its kind's own. */
  place: LinkedPlace | null;
  /** Why its state could not be read now, in words; null when it was. */
  problem: string | null;
  /** The pull or merge request a commit came in by. */
  pullUrl: string | null;
  /** How its forge numbers it: `#12`, `!7`; null for what has no number. */
  ref: string | null;
  /** A pull or merge request's reviewers, by login. */
  reviewers: string[];
  /** Where changes are asked for on a pull request: its review of the files. */
  reviewUrl: string | null;
  /** A commit's full id. */
  sha: string | null;
  /** Its state; null while it is not known. */
  state: LinkedState | null;
  /** Its tool's own word for its state, where it has one ("In review"); null otherwise. */
  stateName: string | null;
  /** The release a shipped commit is in. */
  tag: string | null;
  title: string;
  /** Where it lives; null when nowhere CawCo can open. */
  url: string | null;
}

/** What a work item made, as the dashboard reads it (`GET /api/work-items/:id/made`). */
export interface MadeView {
  /** The artifacts it made, by id, drawn in place. */
  artifacts: string[];
  /** Whether it landed a commit, whose diff is drawn in place. */
  diff: boolean;
  links: LinkedView[];
}

/** A forge's page of a commit, from its repository's pages ({@link ForgeId}). */
export const commitPage = (
  forge: ForgeId,
  origin: string,
  path: string,
  sha: string
): string =>
  forge === "gitlab"
    ? `${origin}/${path}/-/commit/${sha}`
    : `${origin}/${path}/commit/${sha}`;

const QUERY = /[?#].*$/u;
const TRAILING_SLASHES = /\/+$/u;

/** A pull or merge request's review of its files, from its own address. */
export const reviewPage = (forge: ForgeId, url: string): string => {
  const bare = url.replace(QUERY, "").replace(TRAILING_SLASHES, "");
  return forge === "gitlab" ? `${bare}/diffs` : `${bare}/files`;
};

/** The places a linked result's chip wears the mark of: a forge, or a service it was sent to. */
const LINKED_PLACES = [
  "github",
  "gitlab",
  "gitea",
  "linear",
  "slack",
  "gmail",
  "x",
  "bluesky",
  "vercel",
  "netlify",
] as const satisfies readonly string[];
export type LinkedPlace = (typeof LINKED_PLACES)[number];

/** A service's place by its hosts: the host itself or any under it. */
const PLACE_HOSTS: readonly [string, LinkedPlace][] = [
  ["x.com", "x"],
  ["twitter.com", "x"],
  ["bsky.app", "bluesky"],
  ["vercel.com", "vercel"],
  ["vercel.app", "vercel"],
  ["netlify.com", "netlify"],
  ["netlify.app", "netlify"],
  ["slack.com", "slack"],
  ["linear.app", "linear"],
  ["mail.google.com", "gmail"],
];

/** Where a linked result lives, by its forge, else by its address's host; null for a host none names. */
export const placeOf = (
  url: string | null,
  forge: ForgeId | null
): LinkedPlace | null => {
  if (forge) {
    return forge;
  }
  let host = "";
  try {
    host = url ? new URL(url).hostname.toLowerCase() : "";
  } catch {
    return null;
  }
  return (
    PLACE_HOSTS.find(
      ([name]) => host === name || host.endsWith(`.${name}`)
    )?.[1] ?? null
  );
};
