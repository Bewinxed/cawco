/**
 * The marker lines cawco opens every message it puts into a session with,
 * on someone else's behalf — another session's hand-off, a delegate's report
 * or ask. (A rule's marker lives beside the rest
 * of rules, in `rules.ts`.)
 *
 * A message's `origin` says who sent it while it streams, but storage strips
 * it: a transcript read back off disk returns every one of these as a plain
 * user turn. The marker is the part that survives, so the hub builds it here
 * and the dashboard parses it here, and a stored copy renders exactly as the
 * live one did — never as the reader's own words.
 *
 * Every marker is two parts: one machine tag, `[cawco:<kind> key=value …]`
 * on the message's first line ({@link markerTag}), each value
 * URI-encoded, and then the line its reader (a model, a person) reads, as it
 * always was. Only the tag is ever parsed ({@link readMarkerTag}); the line a
 * reader reads is built from the tag's fields again and passed over, never
 * read. Messages stored before the tag were given it once, by the hub's
 * migration over its stored sends (hub db/tag-markers.ts).
 */

import { andList } from "@cawco/providers/names";
import {
  ARTIFACT_KINDS,
  type ArtifactDoes,
  type ArtifactKind,
} from "./artifact-kinds";
import { AWAY_NOTE_TOOL } from "./away-note";
import { NO_REPLY_TOOL, type ReplyOwed } from "./no-reply";
import type { DeviceForm } from "./notifications";
import { isOneOf } from "./one-of";
import type { SentMessage } from "./session-messages";
import { shortId, shortSha } from "./short-id";
import { unhandled } from "./unhandled";
import { carryWords } from "./words/carry";
import { folderConflictWords } from "./words/folder-conflict";
import { folderViewWords } from "./words/folder-view";
import { type SecretLeft, secretWords } from "./words/secret-files";
import { workWords } from "./words/work";
import {
  type CarryLeft,
  type CarryRestored,
  INPUTS_DIR,
  type WorkspaceConflict,
} from "./workspace/controls";

/** The kinds of the artifact notices' tags ({@link ARTIFACT_NOTICES}), each a {@link MarkerKind}. */
export const ARTIFACT_MARKER_KINDS = [
  "artifact-responses",
  "artifact-comments",
  "artifact-errors",
  "artifact-saves",
  "artifact-handed",
] as const;

/**
 * EVERY KIND OF MARKER: the one list of the kinds a stored send's tag says
 * ({@link markerTag} takes no other), each read back by the transcript
 * (transcript-rules.ts `sentRow`) and checked on every stored row by hub
 * migrations:check (`MARKER_READERS`, a record over this list). The
 * workflow ones have no writer since CawCo's workflow engine went
 * (71a7fe2155, 2026-10-23); the sends it stored keep their tags, and are
 * read as the notes they were ({@link parseWorkflowNotice},
 * {@link parseWorkflowStep}).
 */
export const MARKER_KINDS = [
  ...ARTIFACT_MARKER_KINDS,
  "handoff",
  "undelivered",
  "fleet-watch",
  "fork",
  "delegate-wait",
  "report",
  "delegate-ask",
  "rule",
  "ask-answered",
  "workflow-notice",
  "workflow-step",
] as const;
export type MarkerKind = (typeof MARKER_KINDS)[number];

/** One marker's tag, read: its kind, its fields, and the text after the tag's line. */
export interface MarkerTag {
  fields: Readonly<Partial<Record<string, string>>>;
  kind: string;
  rest: string;
}

/**
 * The tag a marker opens with: `[cawco:<kind> key=value …]` and a line
 * break, each value URI-encoded (so it holds no space, `=` or `]`); a field
 * that is undefined is left out.
 */
export const markerTag = (
  kind: MarkerKind,
  fields: Readonly<Record<string, string | number | undefined>>
): string =>
  `[cawco:${kind}${Object.entries(fields)
    .flatMap(([key, value]) =>
      value === undefined
        ? []
        : [` ${key}=${encodeURIComponent(String(value))}`]
    )
    .join("")}]\n`;

/**
 * A tag's line: its kind, its fields, and the one whitespace after it (a
 * line break as written, a space where a harness catalog folded a first
 * prompt onto one line).
 */
const TAG = /^\[cawco:([a-z-]+)((?: [a-z]+=[^\s\]]*)*)\]\s/u;
const FIELD = / ([a-z]+)=([^\s\]]*)/gu;

/** The tag `text` opens with, read; null when it opens with none, or one that does not decode. */
export function readMarkerTag(text: string): MarkerTag | null {
  const tag = TAG.exec(text);
  if (!tag) {
    return null;
  }
  const fields: Record<string, string> = {};
  try {
    for (const [, key, value] of tag[2].matchAll(FIELD)) {
      fields[key] = decodeURIComponent(value);
    }
  } catch {
    return null;
  }
  return { kind: tag[1], fields, rest: text.slice(tag[0].length) };
}

/** `text` without the "…" a harness catalog ends a first prompt it cut short with; undefined for one it did not. */
const cutShort = (text: string): string | undefined => {
  const end = text.trimEnd();
  return end.endsWith("…") ? end.slice(0, -1).trimEnd() : undefined;
};

/**
 * The text after the line a reader reads (`line`, built again from the tag's
 * fields), trimmed: that line is passed over, never parsed. A line whose
 * break a harness catalog folded to spaces is passed over all the same, and
 * so is one it cut short, with nothing after it.
 */
const afterLine = (rest: string, line: string): string => {
  const head = line.trimEnd();
  const cut = cutShort(rest);
  if (cut !== undefined && head.startsWith(cut)) {
    return "";
  }
  return (rest.startsWith(head) ? rest.slice(head.length) : rest).trim();
};

/** Whether `text` opens with a tag its catalog cut short, so nothing after it is there. */
export const isCutTag = (text: string): boolean =>
  text.startsWith("[cawco:") &&
  cutShort(text) !== undefined &&
  readMarkerTag(text) === null;

/**
 * The two lines a send to a project's conversation opens with (hub caw.ts
 * `eventContext`): the project by its link and what happened, then the skill
 * for its kind.
 */
export const contextLines = (
  project: string,
  trigger: string,
  kind: string,
  skill: string
): string =>
  `[CawCo] ${project}: ${trigger}.\nFor how to handle a ${kind}, use the ${skill} skill.`;

/**
 * CawCo's own word to a session as the session reads it, saying it is
 * CawCo's: `[CawCo]` before `text`, unless a marker's tag or that opening is
 * there already, or it is a harness's command (`/compact`), which must stand
 * first.
 */
export const fromCawCo = (text: string): string =>
  text.startsWith("[CawCo]") || text.startsWith("/") || readMarkerTag(text)
    ? text
    : `[CawCo] ${text}`;

/** {@link contextLines} at the start of a send, with the blank line after them. */
const CONTEXT = /^\[CawCo\] [^\n]+\nFor how to handle an? [^\n]+ skill\.\s*/u;

/** `text` past the {@link contextLines} it opens with: how its agent handles it, which no row draws. */
const pastContext = (text: string): string => text.replace(CONTEXT, "");

/** The line a report opens with where its reader has no {@link contextLines}: its delegate, by its link. */
export const reportFrom = (delegate: string): string => `From ${delegate}.`;

/** {@link reportFrom} at the start of a report's body: a session's link, its label escaped as markdown writes it, and the blank line after it. */
const REPORT_FROM =
  /^From \[(?:\\.|[^\\\]\n])*\]\(cawco:session\/([^()\s]+)\)\.(?:\s+|$)/u;

/** The tag `text` opens with when it is of `kind`, else null. */
const tagOf = (text: string, kind: MarkerKind): MarkerTag | null => {
  const tag = readMarkerTag(text);
  return tag?.kind === kind ? tag : null;
};

/**
 * The words a hand-off opens with, for the session that reads it; one
 * stored before a hand-off named its sender's id has no `#<short>`.
 */
const handoffLine = (from: string, short: string): string =>
  `[Hand-off from the ${from}${short ? `#${short}` : ""} session — another agent, not the user]\n\n`;

/**
 * A hand-off from another session, named `<name>#<first 8 of its id>` as a
 * report names its delegate, so a reader can link, mark and relate the sender.
 */
export const handoffMarker = (from: string, id: string): string =>
  `${markerTag("handoff", { from, short: shortId(id) })}${handoffLine(from, shortId(id))}`;

/**
 * Where a hand-off's marker ends, its tag and its line and the whitespace
 * after them; 0 for text that opens with none.
 */
const handoffEnd = (text: string): number => {
  const tag = tagOf(text, "handoff");
  if (!tag) {
    return 0;
  }
  const { from = "", short = "" } = tag.fields;
  const line = handoffLine(from, short).trimEnd();
  const lineAt = text.length - tag.rest.length;
  const end = tag.rest.startsWith(line) ? lineAt + line.length : lineAt;
  return end + (LEADING_SPACE.exec(text.slice(end))?.[0].length ?? 0);
};

/** The whitespace a text opens with. */
const LEADING_SPACE = /^\s*/u;

/** `text` with `line` right after any hand-off marker it opens with. */
const afterMarker = (text: string, line: string): string => {
  const at = handoffEnd(text);
  return `${text.slice(0, at)}${line}\n\n${text.slice(at)}`;
};

/** Every {@link LandsMode}, in the order a setting offers them. */
export const LANDS_MODES = ["main", "branch", "pr", "none"] as const;
/**
 * Where a work item's work goes once it finishes (hub/src/landing.ts):
 * `main` onto the repository's default branch, `branch` to a branch of its
 * own on origin, `pr` to that branch with a pull request, `none` nowhere (the
 * work is not commits; its outputs are the deliverable).
 */
export type LandsMode = (typeof LANDS_MODES)[number];

/** How a work item lands, and the files it hands in besides commits. */
export interface WorkspaceLanding {
  /**
   * Where in its project's folder the item's outputs land (hub work-items.ts
   * `outputsFolder`, like `assets/tsk-12`): what it leaves in
   * `$TMPDIR/outputs/` goes there too. None for an item of no project,
   * which hands in nothing but its report.
   */
  assets?: string;
  lands: LandsMode;
  /** Paths in the workspace the hub copies into the project's folder. */
  outputs?: string[];
}

/** What a session is told of its outputs, when it has any. */
const outputsLine = (outputs: string[] | undefined): string =>
  outputs?.length
    ? ` The hub then copies your outputs (${outputs.join(", ")}) into the project's folder; a missing one comes back to you.`
    : "";

/**
 * What a session is told of `$TMPDIR/outputs/` (hub landing-run.ts
 * `outputsNow`): copied into its project's folder at `assets` when it
 * finishes and again before its workspace goes, or, with no project, not
 * collected at all.
 */
const scratchOutputsLine = (assets: string | undefined): string =>
  ` ${assets ? workWords.scratchOutputsCopied(assets) : workWords.scratchOutputsNoProject}`;

/**
 * How a work item's workspace lands: the hub rebases and pushes after
 * `finish_item` (hub/src/landing.ts), so the session commits and never
 * pushes. The session runs its project's checks itself, and its report,
 * quoting what it ran, is the proof.
 */
const hubLandLine = (
  base: string,
  { lands, outputs, assets }: WorkspaceLanding
): string => {
  const outputsSaid = `${outputsLine(outputs)}${scratchOutputsLine(assets)}`;
  const compare = ` Your finish_item summary is the proof of the work: quote the real output of each command that proves it. Compare against ${base} with \`git show origin/${base}:<path>\`.`;
  const opening = `The repository's default branch is ${base}.`;
  switch (lands) {
    case "branch":
      return `${opening} Commit your work and do not push: after finish_item, the hub pushes your branch to origin; nothing goes onto ${base}.${outputsSaid}${compare}`;
    case "pr":
      return `${opening} Commit your work and do not push: after finish_item, the hub pushes your branch to origin and opens a pull request against ${base}.${outputsSaid}${compare}`;
    case "none":
      return outputs?.length
        ? `${opening} Nothing is pushed: after finish_item, your outputs (${outputs.join(", ")}) are collected into the project's folder, and a missing one comes back to you. They need not be committed.${scratchOutputsLine(assets)}${compare}`
        : `${opening} Nothing is pushed: finish_item hands your report to your parent.${scratchOutputsLine(assets)}${compare}`;
    case "main":
      return `${opening} Commit your work and do not push: after finish_item, the hub rebases your commits onto origin/${base} and pushes to ${base}; a conflict comes back to you with its files.${outputsSaid}${compare}`;
  }
};

/**
 * `text` with how its work item lands right after any hand-off marker: a
 * follow-up in a session that already read its workspace line, landing
 * otherwise than the brief before it.
 */
export const withLandingLine = (
  text: string,
  base: string,
  landing: WorkspaceLanding
): string => afterMarker(text, hubLandLine(base, landing));

/** What a session's own folder was cut from (agent own-folders.ts), until its opening says it. */
export interface FolderCut {
  /** The folder it had was gone, so it was cut again. */
  again?: true;
  /** The commit it was cut at, and that commit's date (ISO). Absent on one cut before this was kept. */
  at?: { commit: string; date: string };
  /** It retired while its session slept and is cut again where it stood: what of it differs. */
  back?: FolderBack;
  /** The remote's default branch, which it was cut from unless `forkOf`; absent when none is known. */
  base?: string;
  /** Where each thing written at its path while it was away is now, from every try to put it back. */
  beside?: string[];
  /** Where what it held as it was cleared is saved: an older CawCo cut it again without that. */
  carry?: string;
  /** The folder the session was started in. */
  cwd: string;
  /** For a fork, the folder its origin runs in, whose commit it was cut at. */
  forkOf?: string;
  /** What it held that could not be put back in it, from every try. */
  left?: FolderLeft[];
  /** The deleted session whose folder this was, by name: a new session has it now, with what that one left there. */
  leftBy?: string;
  /** Where the commits only the folder that is gone named were saved. */
  saved?: string;
  /** The remote's default branch could not be fetched: `at` is what was here already. */
  stale?: true;
  /** `cwd` is a checkout just copied here: it was cut at that one's commit, with its uncommitted changes laid on top. */
  unsaved?: true;
  /** The secret files of the checkout that were not copied into it. */
  without?: SecretLeft[];
}

/** What the system would not let CawCo move back into a session's own folder: each by its path there, and the folder all of it is in now. */
export interface FolderLeft {
  at: string;
  names: string[];
}

/** What differs in a session's own folder cut again where it stood (agent own-folders.ts), of which at least one is there. */
export interface FolderBack {
  /** The branch it was on, which is elsewhere now, so it is on none. */
  branch?: string;
  /** `branch` is gone from the repository, and was not made again. */
  branchDeleted?: true;
  /** The checkout's secret files copied in again, other than its session left them. */
  changed?: string[];
  /** Where the commits only its reflog named are, when they could not be put back in the repository. */
  commits?: string;
  /** The checkout's secret files that were in it and are in the checkout no more. */
  gone?: string[];
  /** What the carry it was cleared to holds that did not come back. */
  left?: CarryLeft[];
  /** The folders a tool makes again that it held and the new one lacks. */
  missing?: string[];
  /** What is back without all it had besides its content: its permissions, an attribute (a Finder tag), its access list, its lock. */
  unmarked?: string[];
  /** The secret files of the checkout that were not copied in again. */
  without?: SecretLeft[];
}

/** Where a session's own folder starts, in its opening's words: the branch and commit. */
const cutFromWords = ({
  at,
  base,
  cwd,
  forkOf,
  stale,
  unsaved,
}: FolderCut): string => {
  const commit = at ? ` at ${shortSha(at.commit)}` : "";
  if (unsaved) {
    return `${cwd}${commit}, with its uncommitted changes laid on top`;
  }
  if (forkOf) {
    return `where the session you were forked from stood${commit}`;
  }
  const from = `${base ? `origin/${base}` : "the repository's own HEAD"}${commit}`;
  return stale && at
    ? `${from}, of ${at.date.slice(0, 10)}, because origin could not be fetched`
    : from;
};

/**
 * What a session is told as it opens in a folder of its own: that it is its
 * own, what it was cut from, what is not in it, and to take the remote's
 * newest before a new piece of work and before a push. CawCo never does
 * that under a running session, whose files it has read. One cut again where
 * it stood says only what differs ({@link folderBackLine}).
 */
export const ownFolderLine = (cut: FolderCut): string => {
  const {
    again,
    at,
    back,
    base,
    beside = [],
    carry,
    cwd,
    forkOf,
    left = [],
    leftBy,
    saved,
    unsaved,
    without = [],
  } = cut;
  const came = [
    ...(leftBy
      ? [
          `Your current directory is the folder the deleted session “${leftBy}” worked in, a git worktree with what it left there: its commits, and its uncommitted and untracked files. That work is yours to go on with.`,
        ]
      : []),
    ...(back && !leftBy
      ? [
          "While you slept your folder was put away and cut again at the commit you left it on, with what you wrote in it.",
        ]
      : []),
    ...(back ? [folderBackLine(back)].filter(Boolean) : []),
    ...(carry
      ? [
          `Your folder was put away with work in it, and an older CawCo cut it again without that work. It is saved in ${carry}, whose README says how to take each part of it back.`,
        ]
      : []),
    ...left.map(
      ({ at: where, names }) =>
        `The system would not let ${andList(names)} be moved back into your folder: ${names.length === 1 ? "it is" : "they are"} safe in ${where}. Tell the person.`
    ),
    ...(beside.length > 0
      ? [
          `What was written at your folder's path while it was away is in ${andList(beside)}.`,
        ]
      : []),
    ...without.map(secretWords.left),
  ];
  // Its cut was said already: only what differs since is.
  if (came.length > 0 && !at) {
    return came.join(" ");
  }
  const fresh = base
    ? ` ${unsaved ? "Commit them before" : "Before"} you start a new piece of work, and before you push, run \`git fetch origin && git rebase origin/${base}\`.`
    : "";
  const lacks = unsaved
    ? ""
    : ` Uncommitted changes in ${forkOf ?? cwd} are not in it.`;
  return [
    `Your current directory is a folder of your own, a git worktree on no branch, ${again ? "cut again because it was gone, " : "cut "}from ${cutFromWords(cut)}.${lacks}${fresh}`,
    ...(saved
      ? [`The commits only the folder that is gone named are in ${saved}.`]
      : []),
    ...came,
  ].join(" ");
};

/** Folders by name, every one of them: those of one name in several places once ("node_modules in 12 places"). */
const foldersNamed = (folders: readonly string[]): string =>
  andList(
    [...Map.groupBy(folders, leafOf)].map(([leaf, places]) =>
      places.length === 1
        ? (places[0] ?? leaf)
        : `${leaf} in ${places.length} places`
    )
  );

/** The last segment of a path in a repository. */
const leafOf = (path: string): string =>
  path.slice(path.lastIndexOf("/") + 1) || path;

/** What a session is told of its folder cut again where it stood: only what differs from before. */
const folderBackLine = ({
  branch,
  branchDeleted,
  changed = [],
  commits,
  gone = [],
  left = [],
  missing = [],
  unmarked = [],
  without = [],
}: FolderBack): string =>
  [
    ...(branch
      ? [
          branchDeleted
            ? `Its branch ${branch} was deleted since, so you are on no branch, at the commit you left.`
            : `Its branch ${branch} has moved or is checked out elsewhere since, so you are on no branch.`,
        ]
      : []),
    ...(changed.length > 0
      ? [
          `${andList(changed)} ${changed.length === 1 ? "is" : "are"} the checkout's as ${changed.length === 1 ? "it is" : "they are"} now, not as you left ${changed.length === 1 ? "it" : "them"}.`,
        ]
      : []),
    ...(gone.length > 0
      ? [
          `${andList(gone)} did not come back: the checkout no longer has ${gone.length === 1 ? "it" : "them"}.`,
        ]
      : []),
    ...(missing.length > 0
      ? [
          `These folders did not come back, and the tool that made each makes it again: ${foldersNamed(missing)}. ${INSTALL_AGAIN}`,
        ]
      : []),
    ...(unmarked.length > 0
      ? [
          `${andList(unmarked)} came back without all the permissions, tags or locks ${unmarked.length === 1 ? "it" : "they"} had. Tell the person.`,
        ]
      : []),
    ...(commits
      ? [
          `The commits only your reflog named could not be put back in the repository; they are in ${commits}.`,
        ]
      : []),
    ...without.map(secretWords.left),
    ...(left.length > 0 ? [carryWords.notPutBack(left).trim()] : []),
  ].join(" ");

/** Where a work item's workspace keeps the folder it was made from (agent workspace.ts `kindAt`), as its session's opening says it. */
export interface WorkspacePlace {
  /**
   * The folder its delegation was asked from, when it is a folder inside the
   * repository a clone was cut of: the clone holds it at the same path under
   * its own root.
   */
  asked?: string;
  /** A repository's (a clone of its own), or any other folder's (its layer). */
  kind: "repo" | "folder";
  /** Where the session works: the folder itself (a Linux view of it), or its copy or clone. */
  path: string;
  /** The folder the workspace was made from: a repository's top level, or the folder itself. */
  repoRoot: string;
}

/** What a session's commands may reach inside its workspace's boundary, its own folder named `copy`. */
const boundaryWords = (copy: "clone" | "copy"): string =>
  `Your shell commands run inside this workspace's boundary: they can write only this ${copy}, $TMPDIR (the workspace's own scratch dir: temp files go there, not /tmp) and the workspaces' own package cache (bun, npm, uv and XDG_CACHE_HOME point there; the host's caches are read-only); a write anywhere else, under ~ or /tmp included, fails as a read-only file system; they read nothing in the home dir outside this ${copy}, the toolchains and the user's git config, and none of the credentials CawCo, the harnesses and the machine's tools keep; they see and signal only this workspace's processes; they cannot reach the service manager; any public host is reachable, none of the owner's machines is, and \`cawco tools\` and \`cawco tool\` reach the hub's tools. Nothing in here makes namespaces (podman, a probe whose scratch fleet delegates): such a probe runs only as a check your parent marked \`host\`, outside the boundary on a fresh checkout of your last commit, and you cannot add one.`;

/** Where a repository's clone is, in its opening's words: the folder its delegation was asked from named in it. */
const cloneWords = ({ asked, path, repoRoot }: WorkspacePlace): string =>
  `You work in your own clone of ${repoRoot} (your current directory, ${path}), on its own branch; its stash is its own. Paths under ${repoRoot} in this brief mean the same path in your clone.${asked ? ` You were asked from ${asked}, a folder of that repository: it is ${path}${asked.slice(repoRoot.length)} in your clone.` : ""}`;

/** Where a folder's copy is, in its opening's words. */
const copyWords = ({ path, repoRoot }: WorkspacePlace): string =>
  path === repoRoot
    ? `You work in your own private view of ${repoRoot} (your current directory, at its real path): everything you write stays yours until it lands, and nothing you do writes the folder itself. ${folderViewWords.view}`
    : `You work in your own copy of ${repoRoot} (your current directory, ${path}): the folder as it was when you started, with what it held untracked (its .env, its installed dependencies). ${folderViewWords.copy} Paths under ${repoRoot} in this brief mean the same path in your copy.`;

/**
 * How a folder workspace lands: its change set goes into the folder after
 * `finish_item`, once a conflict scan passes (hub landing-run.ts
 * `landFolder`); the services it touched are its report's to name, and its
 * parent's to restart.
 */
const folderLandLine = (
  folder: string,
  { lands, outputs }: WorkspaceLanding
): string =>
  lands === "none"
    ? `Nothing of yours is written into ${folder}: finish_item hands your report to your parent.${outputsLine(outputs)}`
    : `After finish_item, the files you changed are read against ${folder} as it is then: a file changed there too since you started comes back to you with both versions; otherwise the agent on this machine writes them into ${folder}. A service that must restart to take them (nginx, a systemd unit) is not yours to restart: name each in your finish_item summary, and your parent restarts it.${outputsLine(outputs)} Your finish_item summary is the proof of the work: quote the real output of each command that proves it.`;

/**
 * The opening of a work item's session in its workspace's private copy of
 * the folder it was made from and inside its boundary, with the line that
 * says so right after any hand-off marker: a repository's clone on its own
 * branch cut from `base`, landing as `landing` says; any other folder's
 * layer (agent layer.ts), landing by its change set.
 */
export const withWorkspaceLine = (
  text: string,
  place: WorkspacePlace,
  base: string,
  landing: WorkspaceLanding = { lands: "main" }
): string =>
  afterMarker(
    text,
    place.kind === "repo"
      ? `${cloneWords(place)} ${hubLandLine(base, landing)} ${boundaryWords("clone")}`
      : `${copyWords(place)} ${folderLandLine(place.repoRoot, landing)} ${boundaryWords("copy")}`
  );

/**
 * The opening of a host-scope work item's session (hub work-items.ts
 * `startHost`): on `machine` itself in `cwd`, no clone and no boundary (one
 * the hub started for itself is cut a worktree of its own from `cwd` where
 * that is a repository, which its machine says beside this), so
 * its commands have what a session the person starts there has, every
 * process in reach of its signals, so it stops only the ones it started (a
 * sweep by name and age ended three workspaces' view holders on 2026-12-08),
 * and what it leaves running ends with its item (agent boundary/work.ts
 * `endSessionWork`, `finished`). Nothing it does is landed; its report reaches its parent, and with it, in a project,
 * the files it leaves in `$TMPDIR/outputs/`, copied to `assets` (core
 * protocol.ts `SpawnPayload.hostScratch`).
 */
export const withHostLine = (
  text: string,
  cwd: string,
  machine: string,
  assets: string | undefined,
  hubStarted: boolean
): string =>
  afterMarker(
    text,
    `You run on ${machine} itself, ${hubStarted ? "in your current directory, with host scope: no boundary" : `in ${cwd}, with host scope: no clone and no boundary`}. ${hubStarted ? `When that is a worktree of your own, ${cwd} is the person's: read it, and change nothing in it. ` : ""}Your shell commands have what a session started on this machine has: its network and listening sockets, every process, the agent user's groups (docker and the like) and its files. Every process is yours to read, and only those you started are yours to stop: stop each by the pid you recorded as you started it (or a process group you started, a container you named); what your commands left running ends with your item once it is over. Nothing you do is committed, pushed or landed: finish_item hands your report to your parent, so quote in it the real output of each command that proves the work. ${assets ? workWords.hostOutputsCopied(assets) : workWords.scratchOutputsNoProject}`
  );

/**
 * What was handed, as a message lists it: a file named alone once each, a
 * folder once, by its top-level name (`src/`), with how many files it holds
 * and where it was read, so a folder of thousands costs one entry. Files
 * land under one top-level name when they came from one folder (agent
 * inputs.ts `admitFolder`) or one held source (an item's `assets/`); one
 * file that stands alone under it keeps its whole name.
 */
export const inputsOnce = (
  inputs: readonly { from: string; name: string }[]
): { files: number; from?: string; name: string }[] => {
  const groups = new Map<
    string,
    { files: number; first: { from: string; name: string }; root?: string }
  >();
  for (const one of inputs) {
    const slash = one.name.indexOf("/");
    const rest = one.name.slice(slash + 1);
    const root =
      slash > 0 && one.from.endsWith(`/${rest}`)
        ? one.from.slice(0, -(rest.length + 1))
        : undefined;
    const key = slash > 0 ? `${one.name.slice(0, slash)}\0${root}` : one.name;
    const group = groups.get(key);
    if (group) {
      group.files += 1;
    } else {
      groups.set(key, { files: 1, first: one, ...(root ? { root } : {}) });
    }
  }
  return [...groups.values()].map(({ files, first, root }) =>
    files === 1
      ? { files, from: first.from, name: first.name }
      : {
          files,
          name: `${first.name.slice(0, first.name.indexOf("/"))}/`,
          ...(root ? { from: root } : {}),
        }
  );
};

/**
 * `text` with the line that names the files handed with it right after any
 * hand-off marker: the folder they landed in, as the receiver names it
 * (`$TMPDIR/inputs/` in a work item's, an absolute path in a session's own,
 * core harness.ts `InputsPlace`), and where each was read on its sender's
 * machine, a folder named once ({@link inputsOnce}). `text` as it is
 * without any.
 */
export const withInputsLine = (
  text: string,
  inputs: readonly { from: string; name: string }[],
  folder = `$TMPDIR/${INPUTS_DIR}/`
): string =>
  inputs.length === 0
    ? text
    : afterMarker(
        text,
        `${workWords.inputsIn(folder)}${inputsOnce(inputs).map(workWords.inputNamed).join(", ")}.`
      );

/**
 * Where a delegate's browser opens the live dashboard (hub dashboard-url.ts
 * `delegateDashboard`): its browser runs in a container whose loopback is
 * its own, and opens the dashboard signed in as its agent through its
 * machine's dashboard door (agent browser/dashboard-door.ts), acting as its
 * agent and never doing the person's own acts, so it is told an address on the hub's own
 * names, which nothing stands in front of.
 * - `own`: at `url`, the hub's tailnet or LAN address;
 * - `elsewhere`: the hub knows only `url`, an address the person opens (a
 *   proxy, a tunnel), which may stop the browser at a sign-in;
 * - `none`: the hub knows no address of its dashboard.
 */
export type DashboardReach =
  | { kind: "own"; url: string }
  | { kind: "elsewhere"; url: string }
  | { kind: "none" };

/**
 * `text` with the line that says where its delegate's browser tools open the
 * live dashboard right after any hand-off marker, so a brief never has it
 * guess `127.0.0.1`.
 */
export const withDashboardLine = (
  text: string,
  reach: DashboardReach
): string => {
  switch (reach.kind) {
    case "own":
      return afterMarker(
        text,
        `Your browser tools open the live dashboard at ${reach.url}, signed in as your agent: you act there as yourself, and what is the person's alone (a permission prompt, their asks and picks, pairing, sign-ins, passkeys) is refused. 127.0.0.1 and localhost in your browser are the browser's own, never the hub.`
      );
    case "elsewhere":
      return afterMarker(
        text,
        `The hub knows its live dashboard only at ${reach.url}, an address the person opens that may stop your browser at a sign-in; past it, your browser is signed in as your agent, and what is the person's alone is refused. 127.0.0.1 and localhost in your browser are the browser's own, never the hub.`
      );
    case "none":
      return afterMarker(
        text,
        "The hub knows no address of its dashboard that your browser reaches, so your browser tools can't open the live dashboard."
      );
    default:
      unhandled("reach", reach);
  }
};

/**
 * How CawCo moved a workspace's checkout under the session that goes on in
 * it, untold until the next message handed to that session:
 * - `recut`: the workspace retired while its session slept and was cut again
 *   for it at `commit` on `branch` (hub workspaces.ts `recut`), a new clone
 *   without what a tool makes again of the files git ignores, or, from an agent
 *   of before those were kept (no `ignoredBack`), without any of them; with `carry`, its commits, and
 *   its unlanded work when it held some, came from that carry; `left`, what
 *   of it could not be put back;
 * - `remade`: the same of a folder workspace, a new view or copy of `folder`
 *   as it is now, with the files it had changed when there is a `carry`, and
 *   `conflicts`, those of them the folder has otherwise since;
 * - `landing`: the hub rebased the workspace's commits onto origin's `branch`
 *   as it landed them (hub landing.ts `onBase`), HEAD going `from` → `to`,
 *   so the tree holds every file main gained in between, its lockfile and
 *   package manifests among them. Only a move that changed the tree is one
 *   (hub landing-run.ts `movedByLanding`): the stamp alone rewrites messages.
 */
export type CheckoutMove =
  | {
      branch: string;
      carry?: string;
      commit: string;
      /** What git ignored of the clone, and no tool makes again, is back too. */
      ignoredBack?: true;
      kind: "recut";
      left?: CarryLeft[];
      restored?: CarryRestored;
    }
  | {
      carry?: string;
      conflicts?: WorkspaceConflict[];
      folder: string;
      kind: "remade";
      left?: CarryLeft[];
    }
  | { branch: string; from: string; kind: "landing"; to: string };

/** What a cut again made of its carry's uncommitted diff, in the moved line's words. */
const restoredWords = (restored: CarryRestored | undefined): string => {
  if (!restored) {
    return "";
  }
  return "applied" in restored
    ? `; your uncommitted changes from ${restored.applied} are applied on top (${restored.staged ? "staged as they were" : "unstaged, new files untracked"})`
    : `; your uncommitted changes in ${restored.refused} did not apply (${restored.why}), so they stay there`;
};

/** The run that brings a moved checkout's installed dependencies to its lockfile, in the line's words. */
const INSTALL_AGAIN = "Run the repo's install before you build or test.";

/**
 * The hub's line to a session whose checkout CawCo moved ({@link
 * CheckoutMove}). CawCo installs nothing (the owner, 2026-10-18: "the
 * delegate or whatever will handle this as they need in each workspace"),
 * so an install the session made before the move no longer matches the
 * checkout: on 2026-10-21 a leaf's build failed on a dependency main had
 * gained since its install (`Could not resolve: "tldts"`) until it ran
 * `bun install` again. The line names the move and that run.
 */
const movedLine = (move: CheckoutMove): string => {
  switch (move.kind) {
    case "recut":
      return `[CawCo] Your workspace retired while this session slept, so this folder is a new clone, cut again at ${shortSha(move.commit)} on ${move.branch}${move.carry ? `, with what the carry ${move.carry} kept of it, HEAD where you left it` : ""}${restoredWords(move.restored)}.${carryWords.notPutBackThere(move.left ?? [])} ${move.ignoredBack ? "Files git ignores are back as you left them, but what a tool makes again is gone (installed dependencies, build outputs, caches), and so is what was in your $TMPDIR." : "Files a .gitignore covers are gone (installed dependencies, build outputs, your changes to a .env), and so is what was in your $TMPDIR."} ${INSTALL_AGAIN}`;
    case "remade":
      return `[CawCo] Your workspace retired while this session slept, so you work on ${move.folder} as it is now${move.carry ? `, with the files you had changed put back from the carry ${move.carry}` : ""}.${carryWords.notPutBackThere(move.left ?? [])} What was in your $TMPDIR is gone.${folderConflictWords.putBack(move.conflicts, move.folder)}`;
    case "landing":
      return `[CawCo] Your checkout moved from ${shortSha(move.from)} to ${shortSha(move.to)}: the hub rebased your commits onto origin/${move.branch} as it landed them, so files main gained since are here and your installed dependencies may predate them. ${INSTALL_AGAIN}`;
    default:
      return unhandled("move", move);
  }
};

/**
 * `text` with {@link movedLine} right after any hand-off marker: the first
 * message a session reads after CawCo moved its checkout.
 */
export const withMovedLine = (text: string, move: CheckoutMove): string =>
  afterMarker(text, movedLine(move));

/** A write CawCo made into a session's workspace for someone else: the file, and who it was made for ("the person", or a session's link). */
export interface WrittenFile {
  by: string;
  file: string;
}

/**
 * The hub's line to a session whose files CawCo wrote into for someone
 * else, its workspace's or the folder it works in (hub
 * artifacts/kinds/component.ts `writeSheet`: the person's Save on a design
 * graph another session holds, another session's `artifact_update`), so it
 * reads each file again before it edits it.
 */
const writtenLine = (written: readonly WrittenFile[]): string =>
  `[CawCo] CawCo wrote into the files you work in for someone else: ${written.map(({ file, by }) => `${file} for ${by}`).join("; ")}. Read each again before you edit it.`;

/**
 * `text` with {@link writtenLine} right after any hand-off marker: the
 * first message a session reads after CawCo wrote where it works.
 */
export const withWrittenLine = (
  text: string,
  written: readonly WrittenFile[]
): string => afterMarker(text, writtenLine(written));

/**
 * Where the person is, as a session is told at the start of each turn (hub
 * sends.ts `presenced`, from notifications.ts `person`):
 * - `on`: on this chat now, or this is their own message: talk normally;
 * - `elsewhere`: here, on another chat or another app: a turn that delivers
 *   work they asked for ends on its report, which pushes (push.ts
 *   `turnEnded`); every other turn is silent, reaching them only with a
 *   question or a choice;
 * - `away`: away since `since` (HH:MM on the hub's clock; null when no
 *   device has ever said): what is theirs to decide waits, the rest goes on
 *   ({@link AWAY_WORKS}), and turns end silent as elsewhere. What they must
 *   read on their return reaches them in the note the session keeps over its
 *   composer ({@link AWAY_NOTE_TOOL}, hub away-notes.ts), its own words and
 *   nothing the hub adds.
 *
 * On a chat or here, `room` is where they read, from the device they were
 * last active on ({@link RoomSaid}); none when that device measures none.
 */
export type PresenceSaid = {
  /** Who has a message to this session with no reply after it (hub db `personUnanswered`, `peerUnanswered`): this turn answers them. */
  unanswered?: ReplyOwed | null;
} & (
  | { kind: "on"; room?: RoomSaid }
  | { kind: "elsewhere"; room?: RoomSaid }
  | { kind: "away"; since: string | null }
);

/**
 * The room a session's reply is read in (core notifications.ts
 * `ReadingRoom`): the device, and this chat's widths there (a reply's
 * column, the turn's whole width a `full` block takes, the composer), or
 * the chat's in front there when this one is not drawn.
 */
export interface RoomSaid {
  /** Absent while the chat draws no composer. */
  readonly composerPx?: number;
  readonly form: DeviceForm;
  readonly fullPx: number;
  readonly measurePx: number;
}

const FORM_WORDS: Record<DeviceForm, string> = {
  phone: "a phone",
  tablet: "a tablet",
  desk: "a desk computer",
};

/** The room in plain words: "They read on a desk computer: a reply's column is 720px wide, a full-width block 3010px, the composer 720px." */
const roomLine = (room: RoomSaid): string =>
  `They read on ${FORM_WORDS[room.form]}: a reply's column is ${room.measurePx}px wide, a full-width block ${room.fullPx}px${room.composerPx === undefined ? "" : `, the composer ${room.composerPx}px`}.`;

/** The room's sentence after a line, when one is named. */
const withRoom = (line: string, room: RoomSaid | undefined): string =>
  room ? `${line} ${roomLine(room)}` : line;

/**
 * The away rule. What only they hold (ask's own description says what that
 * is) blocks the work that depends on it, for as long as they are gone, and
 * that work alone: a turn ends once
 * nothing unblocked is left. Then how it ends, and the note on their return.
 */
const AWAY_WORKS = `What only they hold waits for their answer, however long they are away: put it to them now, by ask or a decision card, naming the work it blocks, and hold that work. Unblocked work goes on: a turn ends once every step left of what they asked for is blocked on their answer or waits on something running. Work silent: end each turn on ${NO_REPLY_TOOL} as its last call. What they must read when they come back (what landed, what waits on them, what changed for them) goes in the one note ${AWAY_NOTE_TOOL} keeps over this chat's composer, rewritten whole as it changes; a turn that changed none of that leaves the note as it is.`;

/**
 * How a session acts while the person is on its chat: each kind of message
 * and what it gets. What is theirs to answer is said once, in ask's own
 * description (packages/hub asks.ts `ASK_DESCRIPTION`).
 */
const ON_CHAT_ACTS =
  "Meet what they said in kind. A question gets its answer, and a complaint about how you or other sessions work gets its cause: read what you need, reply, and leave the work as it stands. A request, a defect they report, or an answer to a question of yours gets the work: carry it to its end, fix the defects you find on the way, and say what you did and what you chose. What only they hold goes through ask. Their words are thinking out loud: read them for what they want, not as a spec.";

/** A message with no reply yet outranks how {@link whereTheyAre} says a turn ends. */
const UNANSWERED: Readonly<Record<ReplyOwed, string>> = {
  person: `Their last message to you has no reply yet: this turn's closing words answer it, whatever woke this turn, and it does not end on ${NO_REPLY_TOOL}.`,
  controller: `The session that directs you has a message to you with no reply yet: this turn's closing words answer it and go to that session, and it does not end on ${NO_REPLY_TOOL}.`,
};

/** What a session reads of the person, at the head of its turn ({@link PresenceSaid}). */
export const presenceLine = (said: PresenceSaid): string =>
  said.unanswered
    ? `${whereTheyAre(said)} ${UNANSWERED[said.unanswered]}`
    : whereTheyAre(said);

/** Where the person is, and how a turn ends for it. */
const whereTheyAre = (said: PresenceSaid): string => {
  switch (said.kind) {
    case "on":
      return withRoom(
        `[CawCo presence] The person is on this chat now: talk to them normally. ${ON_CHAT_ACTS}`,
        said.room
      );
    case "elsewhere":
      return withRoom(
        `[CawCo presence] The person is at their desk but not on this chat. A turn that delivers work they asked for ends on its report, which reaches them; every other turn ends on ${NO_REPLY_TOOL} as its last call, and a question or a choice reaches them by ask or a decision card.`,
        said.room
      );
    case "away":
      return `[CawCo presence] The person is away${said.since ? ` since ${said.since}` : ""}. ${AWAY_WORKS}`;
  }
};

/** A slash command's name, which ends at the first white space, and what follows it. */
const COMMAND = /^\/(\S+)(?:\s([\s\S]*))?$/u;

const REMINDER_OPEN = "<system-reminder>";
const REMINDER_CLOSE = "</system-reminder>";

/**
 * `text` with CawCo's `lines` to the agent after it, in one
 * `<system-reminder>` block, each a paragraph: the session reads them, and a
 * transcript's text and Find leave them out (jsonl-parser text.ts drops
 * every such block). `text` alone when there are none.
 */
const withReminder = (text: string, lines: readonly string[]): string =>
  lines.length === 0
    ? text
    : `${text}${text ? "\n\n" : ""}${REMINDER_OPEN}\n${lines.join("\n\n")}\n${REMINDER_CLOSE}`;

/** CawCo's `words` to the agent as a reminder block alone, for a turn already running. */
export const reminderOf = (words: string): string => withReminder("", [words]);

/**
 * `text` as its sender wrote it: every reminder block its session read in it
 * ({@link withReminder}) taken off, and one a harness's listing cut short,
 * which runs to that listing's "…". A tag with neither end is the sender's.
 */
export const withoutReminders = (text: string): string => {
  const kept: string[] = [];
  let at = 0;
  for (;;) {
    const open = text.indexOf(REMINDER_OPEN, at);
    const close = open < 0 ? -1 : text.indexOf(REMINDER_CLOSE, open);
    if (close < 0) {
      const cut = cutShort(text)?.slice(at);
      // The block, or its tag alone, is where the listing stopped.
      const from = open < 0 ? (cut?.lastIndexOf("<") ?? -1) : open - at;
      const cutIn =
        cut !== undefined &&
        from >= 0 &&
        (open >= 0 || REMINDER_OPEN.startsWith(cut.slice(from)));
      if (at === 0 && !cutIn) {
        return text;
      }
      kept.push(cutIn ? text.slice(at, at + from) : text.slice(at));
      return kept.join("").trimEnd();
    }
    kept.push(text.slice(at, open).trimEnd());
    at = close + REMINDER_CLOSE.length;
  }
};

/**
 * The command a send's `text` opens with: its `name`, and its `args` as the
 * sender wrote them. What CawCo adds after a sender's words
 * ({@link withReminder}) is no part of a command, so every adapter that
 * takes one from a send, or hands one to a harness that runs it itself, asks
 * here. `rest` is all that stands after the name, CawCo's words too: what a
 * model reads.
 */
export const commandIn = (
  text: string
): { args: string; name: string; rest: string } | undefined => {
  const [, name, rest = ""] = COMMAND.exec(text) ?? [];
  return name === undefined
    ? undefined
    : { args: withoutReminders(rest).trim(), name, rest };
};

/** A message's content with `lines` in one reminder block after its last text ({@link withReminder}). */
export const remindedContent = (
  content: SentMessage["message"]["content"],
  lines: readonly string[]
): SentMessage["message"]["content"] => {
  if (typeof content === "string") {
    return withReminder(content, lines);
  }
  const at = content.findLastIndex((part) => part.type === "text");
  const last = content[at];
  return last?.type === "text"
    ? content.with(at, { ...last, text: withReminder(last.text, lines) })
    : [...content, { type: "text", text: withReminder("", lines) }];
};

/**
 * A hand-off read back into who sent it and what it says. `from` names the
 * sending session; `short` is its 8-character short id, which consumers pair
 * with its full id by prefix (none on a hand-off stored before it was named).
 */
export function parseHandoffMarker(
  text: string
): { from: string; short?: string; body: string } | null {
  const tag = tagOf(text, "handoff");
  if (!tag) {
    return null;
  }
  const { from = "", short = "" } = tag.fields;
  return {
    from,
    ...(short ? { short } : {}),
    body: afterLine(tag.rest, handoffLine(from, short)),
  };
}

/** The words an undelivered notice opens with, before its reason. */
const undeliveredLine = (to: string): string =>
  `[CawCo] Your message to ${to} was not delivered: `;

/**
 * The hub telling a session a message it sent another never reached it:
 * the turn the sender reads, and the line its transcript draws (a note
 * titled by who it was for, the reason under it).
 */
export const undeliveredNotice = (to: string, reason: string): string =>
  `${markerTag("undelivered", { to })}${undeliveredLine(to)}${reason}`;

/** An undelivered notice read back into who it was for and why. */
export function parseUndelivered(
  text: string
): { to: string; reason: string } | null {
  const tag = tagOf(text, "undelivered");
  if (!tag) {
    return null;
  }
  const { to = "" } = tag.fields;
  return { to, reason: afterLine(tag.rest, undeliveredLine(to)) };
}

/**
 * The person sent their picks on one of the session's artifacts (hub
 * artifacts/service.ts `send`, the page's `cawco.send`): the session reads
 * them itself, with `artifact_read` from `since`. Picks never travel as the
 * person's words; what they wrote beside them does (`said`). Sent under the system origin
 * {@link import("./harness/kinds").ARTIFACT_ORIGIN}; a transcript draws it as one
 * quiet line ({@link import("./harness").ARTIFACT_RESPONSES}).
 */
export interface ArtifactResponses extends ArtifactComments {
  /** What they wrote on its questions, word for word, a section each (hub artifacts/notes-said.ts); none for picks alone. */
  said?: string;
  /** The `seq` to read from: the last one the session was told of. */
  since: number;
}

export const artifactResponsesNotice = ({
  id,
  kind,
  name,
  title,
  since,
  said = "",
}: ArtifactResponses): string =>
  `${markerTag("artifact-responses", { id, kind, name, title, since })}[CawCo] The ${kind} "${name}" has new responses since ${since}. Read them with artifact_read({ id: "${id}", since: ${since} }).${said && ` What they wrote on it:\n\n${said}`}`;

/** An artifact's responses notice read back into what it names. */
export function parseArtifactResponses(text: string): ArtifactResponses | null {
  const tag = tagOf(text, "artifact-responses");
  if (!tag) {
    return null;
  }
  const { since = "" } = tag.fields;
  const named = namedOf(tag);
  return named && { ...named, since: Number(since) };
}

/**
 * The person's pins, replies and resolves on one of the session's
 * artifacts, delivered on their Send with their note first (hub
 * artifacts/service.ts `deliverMarks`): the sections say each pin (its
 * number, id, anchor, source and words, and the ink it stands on), so the
 * session acts on them without reading first. Sent under the system origin
 * {@link import("./harness/kinds").ARTIFACT_ORIGIN}, like the picks' notice; a
 * transcript draws it as the same quiet line, "Comments on <title>".
 */
export interface ArtifactComments {
  id: string;
  kind: ArtifactKind;
  /** Its slug, which the agent's sentence names it by. */
  name: string;
  /** What its row in the transcript names it by to the person; empty on a notice sent before titles were kept. */
  title: string;
}

/** The words a comments notice opens with, before its sections. */
const commentsLine = ({ id, kind, name }: ArtifactComments): string =>
  `[CawCo] The person commented on the ${kind} "${name}" (artifact ${id}). Each pin's answer goes in its thread with comment_reply({ pin, text }): they read it there, so the thread is the whole answer. comment_resolve once a change settles it; comment_read has the history. To name a pin to the person, write its Link.\n\n`;

export const artifactCommentsNotice = (
  artifact: ArtifactComments,
  sections: string[]
): string =>
  `${markerTag("artifact-comments", { id: artifact.id, kind: artifact.kind, name: artifact.name, title: artifact.title })}${commentsLine(artifact)}${sections.join("\n\n")}`;

/** A reason's closing full stop, dropped where it is quoted inside a sentence. */
const CLOSING_STOP = /\.$/u;

/**
 * A sheet's compile errors from its stage (live components, core
 * `stage.ts`), delivered by themselves once quiet on the person's marks'
 * channel, under the stage's own origin (hub hub-words.ts
 * `ARTIFACT_ERRORS_ORIGIN`): never the person's act, to the session that
 * made the sheet, whose workspace serves its stage; told to its holder
 * when that maker takes no input (`of`). Riding a Send with the person's
 * marks, they are sections of the comments notice, under theirs.
 */
export const artifactErrorsNotice = (
  { id, kind, name, title }: ArtifactComments,
  sections: string[],
  {
    of,
    previewed = false,
  }: {
    /** Another session's sheet, told to its holder because its maker takes no input: that maker, and why. */
    of?: { maker: string; why: string } | undefined;
    /** Each was thrown as the panel or a Preview drew its build: the sheet compiles. */
    previewed?: boolean;
  } = {}
): string =>
  `${markerTag("artifact-errors", { id, kind, name, title })}[CawCo] ${
    previewed
      ? `A story of the ${kind} "${name}" (artifact ${id}) threw as its build was drawn for the person.`
      : `The ${kind} "${name}" (artifact ${id}) can't be drawn as its code stands; the panel shows the last version that could be, or the error where there is none.`
  } ${of ? `It is the sheet ${of.maker} made in its workspace, and ${of.maker} takes no input now (${of.why.replace(CLOSING_STOP, "")}): it is yours to fix, in a follow-up of that work. ` : ""}${
    previewed
      ? "Fix each in what the story mounts; artifact_read lists those of the build standing, and none once a new build stands."
      : "Fix each at its file:line:column; artifact_read lists the errors standing, and none once it draws."
  }\n\n${sections.join("\n\n")}`;

/**
 * What the person saved from a sheet's inspector (live components spec §5),
 * or kept with Tune on its stage or a served preview (core stage-tune.ts):
 * CawCo wrote it into the files in the session's workspace, so the session
 * hears it on the marks' channel before it next edits them.
 */
export const artifactSavesNotice = (
  { id, kind, name, title }: ArtifactComments,
  sections: string[]
): string =>
  `${markerTag("artifact-saves", { id, kind, name, title })}[CawCo] The person changed the ${kind} "${name}" (artifact ${id}) from its inspector or with Tune, and CawCo wrote it into the files below. Read each file again before you edit it.\n\n${sections.join("\n\n")}`;

/**
 * A session's artifact went to the session it reports to (hub
 * artifacts/service.ts `ownerFor`), readied and not opened: that session
 * holds it now, and its own artifact_show is what puts it before the
 * person. Told once per hand-off: when it starts waiting on it, or arrives
 * from another maker; that maker's updates while it waits are not told.
 * With `next`, the maker changed an artifact the holder had opened: the
 * change waits as that next version, which decision pages, artifact_read
 * and artifact_browse have at once, and the panel keeps the version opened
 * until the holder's artifact_show opens it; told once per held version.
 * Sent under the hub's own origin (hub hub-words.ts
 * `ARTIFACT_HANDED_ORIGIN`), never the person's act: a delegate's hand-up
 * wakes no one the person stopped, and waits as a note while the holder's
 * cache is cold. A transcript draws it as one quiet note, by its marker.
 */
export interface ArtifactHanded extends ArtifactComments {
  /** The maker's name, as the rail shows it. */
  from: string;
  /** The held next version's id, when the maker changed one the holder had opened. */
  next?: string | undefined;
}

/** What a handed artifact asks of the person, in the holder's notice: its `does` and its ask line. */
const handedAsks = (does: ArtifactDoes, ask: string): string =>
  does === "draw"
    ? "It is a working canvas: it asks the person nothing."
    : `It asks the person to ${does === "pick" ? "pick" : `${does} it`}: "${ask}".`;

export const artifactHandedNotice = ({
  from,
  id,
  kind,
  name,
  title,
  next,
  does,
  ask,
}: ArtifactHanded & { ask: string; does: ArtifactDoes }): string =>
  next === undefined
    ? `${markerTag("artifact-handed", { from, id, kind, name, title })}[CawCo] ${from} handed you the ${kind} "${name}" (artifact ${id}), not opened. ${handedAsks(does, ask)} The person sees it only when you call artifact_show: show what needs them, and leave the rest in your panel.`
    : `${markerTag("artifact-handed", { from, id, kind, name, title, next })}[CawCo] ${from} changed the ${kind} "${name}" (artifact ${id}): your panel keeps the version you opened until artifact_show opens the new one, artifact ${next}, which decision pages, artifact_read and artifact_browse have now. ${handedAsks(does, ask)}`;

/** A handed-up artifact's notice read back into who handed what, and the next version a change waits as. */
function parseArtifactHanded(text: string): ArtifactHanded | null {
  const tag = tagOf(text, "artifact-handed");
  if (!tag) {
    return null;
  }
  const { from = "", next } = tag.fields;
  const named = namedOf(tag);
  return named && { ...named, from, next };
}

/** An artifact's comments notice read back into what it names, and its sections as one text. */
export function parseArtifactComments(
  text: string
): (ArtifactComments & { sections: string }) | null {
  const tag = tagOf(text, "artifact-comments");
  if (!tag) {
    return null;
  }
  const named = namedOf(tag);
  return (
    named && { ...named, sections: afterLine(tag.rest, commentsLine(named)) }
  );
}

/** What a notice's tag names: its artifact's id, kind, name and title; null when its kind is no artifact's. */
const namedOf = ({ fields }: MarkerTag): ArtifactComments | null => {
  const { kind } = fields;
  return isOneOf(ARTIFACT_KINDS, kind)
    ? {
        id: fields.id ?? "",
        kind,
        name: fields.name ?? "",
        title: fields.title ?? "",
      }
    : null;
};

/** What a notice of `kind` names, read off its tag. */
const namedBy =
  (kind: MarkerKind) =>
  (text: string): ArtifactComments | null => {
    const tag = tagOf(text, kind);
    return tag ? namedOf(tag) : null;
  };

/** Every notice CawCo sends a session on the artifact origin, by kind. */
type ArtifactNoticeKind =
  "responses" | "comments" | "errors" | "saves" | "handed";

/** One artifact notice read back: what it is, the artifact it names, and the words its row says before that name. */
export interface ArtifactNotice extends ArtifactComments {
  /** The row's words before the artifact's name: "Comments on", "Fix tray handed you". */
  lead: string;
  notice: ArtifactNoticeKind;
}

/**
 * THE ARTIFACT NOTICES: every message CawCo sends a session under the system
 * origin {@link import("./harness/kinds").ARTIFACT_ORIGIN} (and a hand-up,
 * {@link ArtifactHanded}, and a sheet's compile errors alone, each under
 * the hub's own origin for it), each with how it is read
 * back and the words its row leads with. A transcript draws each as the one
 * quiet line ({@link import("./harness").ARTIFACT_RESPONSES}), never as the
 * person's words; a notice on that origin none of these reads is a broken law
 * (`artifact-notice-drawn`, transcript-rules.ts `sendRow`). A new builder on
 * that origin adds its kind here.
 */
const ARTIFACT_NOTICES: readonly {
  lead: (
    named: ArtifactComments & { from?: string; next?: string | undefined }
  ) => string;
  notice: ArtifactNoticeKind;
  read: (
    text: string
  ) => (ArtifactComments & { from?: string; next?: string | undefined }) | null;
}[] = [
  {
    notice: "responses",
    read: parseArtifactResponses,
    lead: () => "Responses on",
  },
  {
    notice: "comments",
    read: parseArtifactComments,
    lead: () => "Comments on",
  },
  {
    notice: "errors",
    read: namedBy("artifact-errors"),
    lead: () => "Compile errors on",
  },
  {
    notice: "saves",
    read: namedBy("artifact-saves"),
    lead: () => "Changes saved to",
  },
  {
    notice: "handed",
    read: parseArtifactHanded,
    lead: ({ from, next }) =>
      next === undefined ? `${from} handed you` : `${from} changed`,
  },
];

/** An artifact notice read back by the kind that claims it ({@link ARTIFACT_NOTICES}); null when none does. */
export function parseArtifactNotice(text: string): ArtifactNotice | null {
  for (const { notice, read, lead } of ARTIFACT_NOTICES) {
    const named = read(text);
    if (named) {
      return {
        notice,
        id: named.id,
        kind: named.kind,
        name: named.name,
        title: named.title,
        lead: lead(named),
      };
    }
  }
  return null;
}

/** The words a fleet-watch nudge opens with. */
const fleetWatchLine = (line: string): string => `[Fleet watch] ${line}\n\n`;

/**
 * Fleet watch's word to a session (packages/hub `fleet-watch.ts`): to a
 * stuck session itself, or to its steward. The line, then what the session
 * reads. A transcript draws it as a fleet-watch note.
 */
export const fleetWatchNudge = (line: string, body: string): string =>
  `${markerTag("fleet-watch", { line })}${fleetWatchLine(line)}${body}`;

/** A fleet-watch nudge read back into its line and what it says. */
export function parseFleetWatchNudge(
  text: string
): { line: string; body: string } | null {
  const tag = tagOf(text, "fleet-watch");
  if (!tag) {
    return null;
  }
  const { line = "" } = tag.fields;
  return { line, body: afterLine(tag.rest, fleetWatchLine(line)) };
}

/** The words a workflow's notice opened with, before its body. */
const workflowNoticeLine = (workflow: string, event: string): string =>
  `[Workflow ${workflow} — ${event}]\n\n`;

/**
 * A notice CawCo's workflow engine sent a run's supervising session (a
 * step's receipt, a question, the run's end), read back into its workflow,
 * its event and its body. None is sent any more: the engine went with
 * 71a7fe2155; the sends it stored are drawn as the hub's notes.
 */
export function parseWorkflowNotice(
  text: string
): { body: string; event: string; workflow: string } | null {
  const tag = tagOf(text, "workflow-notice");
  if (!tag) {
    return null;
  }
  const { workflow = "", event = "" } = tag.fields;
  return {
    workflow,
    event,
    body: afterLine(tag.rest, workflowNoticeLine(workflow, event)),
  };
}

/** The words a workflow step's brief opened with, before the brief. */
const workflowStepLine = (workflow: string, step: string): string =>
  `[Hand-off from the ${workflow} workflow — step ${step}, not the user]\n\n`;

/**
 * The brief CawCo's workflow engine handed the session that ran one of a
 * run's steps, read back into its workflow, its step and the brief. None is
 * sent any more ({@link parseWorkflowNotice}).
 */
export function parseWorkflowStep(
  text: string
): { body: string; step: string; workflow: string } | null {
  const tag = tagOf(text, "workflow-step");
  if (!tag) {
    return null;
  }
  const { workflow = "", step = "" } = tag.fields;
  return {
    workflow,
    step,
    body: afterLine(tag.rest, workflowStepLine(workflow, step)),
  };
}

/** The words a fork's notice opens with. */
const forkLine = (line: string): string => `[Fork] ${line}\n\n`;

/**
 * The hub's word to a fork, ahead of its first turn (packages/hub
 * `forkNotice`): whose the delegates in the conversation it copied are. A
 * transcript draws it as a note, never as the person's words.
 */
export const forkNotice = (line: string, body: string): string =>
  `${markerTag("fork", { line })}${forkLine(line)}${body}`;

/** A fork's notice read back into its line and what it says. */
export function parseForkNotice(
  text: string
): { line: string; body: string } | null {
  const tag = tagOf(text, "fork");
  if (!tag) {
    return null;
  }
  const { line = "" } = tag.fields;
  return { line, body: afterLine(tag.rest, forkLine(line)) };
}

/** The words a delegate-wait notice opens with. */
const delegateWaitLine = (line: string): string => `[Delegate] ${line}\n\n`;

/** What a delegate-wait notice is about: the ask, its delegate, what it asks. */
export interface DelegateWaitAbout {
  delegate: string;
  request: string;
  what: string;
}

/**
 * The hub's word to a parent while its delegate waits on the person
 * (packages/hub `delegate-waits.ts`): the ask the person holds, or how it
 * ended. Its tag names the ask, its delegate and what it asks, so a hub
 * that starts again finds what a parent was told of an ask that ended with
 * the last. A transcript draws it as a note titled by its line.
 */
export const delegateWaitNotice = (
  line: string,
  body: string,
  about: DelegateWaitAbout
): string =>
  `${markerTag("delegate-wait", { line, ...about })}${delegateWaitLine(line)}${body}`;

/** A delegate-wait notice read back into its line, what it is about and what it says. */
export function parseDelegateWaitNotice(
  text: string
): ({ line: string; body: string } & Partial<DelegateWaitAbout>) | null {
  const tag = tagOf(text, "delegate-wait");
  if (!tag) {
    return null;
  }
  const { line = "", delegate, request, what } = tag.fields;
  return {
    line,
    body: afterLine(pastContext(tag.rest), delegateWaitLine(line)),
    ...(delegate ? { delegate } : {}),
    ...(request ? { request } : {}),
    ...(what ? { what } : {}),
  };
}

/** How a report's turn ended. */
type ReportOutcome = "complete" | "failed" | "notice";

/** The words a report opens with, and its headline line under them. */
const reportLine = (
  label: string,
  /** A {@link ReportOutcome}, or what a read-back report's tag says. */
  outcome: string,
  headline: string | undefined
): string =>
  `[Report from delegate ${label} — ${outcome === "notice" ? "notice" : `turn ${outcome}`}]\n${headline ? `Headline: ${headline}\n` : ""}\n`;

/**
 * The header of a delegate's report to its parent, written when the
 * delegate's turn ends, or the hub issues a notice without ending the item.
 * `label` is `<name>#<first 8 of its id>`. A report from `finish_item`
 * carries the delegate's `headline` on the line under it, folded to one
 * line; the full report is the body after the blank line.
 */
export const reportMarker = (
  label: string,
  failed: boolean,
  notice = false,
  headline?: string
): string => {
  const said = headline?.replace(/\s+/gu, " ").trim() || undefined;
  let outcome: ReportOutcome = failed ? "failed" : "complete";
  if (notice) {
    outcome = "notice";
  }
  const at = label.lastIndexOf("#");
  return `${markerTag("report", {
    name: at < 0 ? label : label.slice(0, at),
    short: at < 0 ? "" : label.slice(at + 1),
    outcome,
    headline: said,
  })}${reportLine(label, outcome, said)}`;
};

/**
 * A report read back, its body past the line that names its delegate, which
 * its row names. That line's link holds the delegate's full id (`session`);
 * a report without it keeps the tag's 8-character short id alone, so
 * consumers pair either with the delegate's id by prefix. `headline` is absent on a
 * report without one (a turn's own words, a hub notice).
 */
export function parseReportMarker(text: string): {
  name: string;
  short: string;
  failed: boolean;
  /** The hub's own word about the delegate's workspace, not a report of the delegate's. */
  notice: boolean;
  headline?: string;
  body: string;
  session?: string;
} | null {
  const tag = tagOf(text, "report");
  if (!tag) {
    return null;
  }
  const { name = "", short = "", outcome = "", headline } = tag.fields;
  const said = pastContext(
    afterLine(tag.rest, reportLine(`${name}#${short}`, outcome, headline))
  );
  const session = REPORT_FROM.exec(said)?.[1];
  return {
    name,
    short,
    failed: outcome === "failed",
    notice: outcome === "notice",
    ...(headline ? { headline } : {}),
    body: said.replace(REPORT_FROM, ""),
    ...(session ? { session } : {}),
  };
}

/** The words a delegate's ask opens with. */
const askLine = (label: string): string => `[Delegate ask from ${label}]\n\n`;

/**
 * A delegate's permission ask, routed to its parent: its tag, an opening
 * line naming the delegate, the ask itself, then the line carrying the ids
 * the parent's `answer_delegate` call copies, then how to answer.
 */
export const delegateAskText = (ask: {
  label: string;
  body: string;
  instance: string;
  request: string;
  instruction: string;
}): string =>
  `${markerTag("delegate-ask", { label: ask.label, instance: ask.instance, request: ask.request })}${askLine(ask.label)}${ask.body}${askIds(ask.instance, ask.request)}${ask.instruction}`;

/** The line an ask's parent copies its ids from, as its `answer_delegate` call names them. */
const askIds = (instance: string, request: string): string =>
  `\n\n[delegate-ask instance=${instance} request=${request}]\n\n`;

/** An ask read back: who asked, its ids, and the ask alone (no ids, no instruction). */
export function parseDelegateAsk(text: string): {
  label: string;
  instance: string;
  request: string;
  body: string;
} | null {
  const tag = tagOf(text, "delegate-ask");
  if (!tag) {
    return null;
  }
  const { label = "", instance = "", request = "" } = tag.fields;
  const asked = afterLine(pastContext(tag.rest), askLine(label));
  const ids = askIds(instance, request).trim();
  const at = asked.indexOf(ids);
  return {
    label,
    instance,
    request,
    body: (at < 0 ? asked : asked.slice(0, at)).trim(),
  };
}
