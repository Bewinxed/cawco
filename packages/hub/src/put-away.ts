import type { CommandResult } from "@cawco/core/commands/controls";
import { shellQuote } from "@cawco/core/shell-quote";
import { holdingWords } from "@cawco/core/words/workspace-holding";
import type { WorkspaceHolding } from "@cawco/core/workspace/controls";
import type { WorkspaceRow } from "./db/project-work";
import type { PutAway } from "./db/stored-types";

/** What a workspace is known to hold, since `at`: `carry`, where it all is as well. */
export interface KnownHeld extends Pick<PutAway, "at" | "carry"> {
  holding: WorkspaceHolding;
}

/** A whole carry of a workspace on its machine. */
export interface WholeCarry {
  /** How long ago it was written. */
  ago: number;
  /** The branch it was on, and the commit its HEAD was on: empty for a folder's. */
  branch: string;
  commit: string;
  folder: string;
  /** What it holds, as its README says it. */
  holds: string;
}

/** What a workspace's machine has of it. */
export interface PutAwayLook {
  /** Its whole carries, newest first. */
  carries: WholeCarry[];
  /** A close of it removed its copy, or began to, and nothing was made again since: its machine kept that answer (agent workspace.ts `answerFile`). */
  closedBefore: boolean;
  /** Its copy is there to be read. */
  stands: boolean;
}

/** Past the clocks' rounding: a carry is written after what it holds was read. */
const LEEWAY_MS = 5000;

/** A carry's moment as its folder is named (agent carry.ts `carryFolder`): `<id>-2026-12-25T140211.123Z`. */
const STAMP = /(\d{4}-\d\d-\d\dT\d\d)(\d\d)(\d\d(?:\.\d+)?)Z$/u;
const momentOf = (name: string): number => {
  const [, hour, minute, second] = STAMP.exec(name) ?? [];
  return Date.parse(`${hour}:${minute}:${second}Z`);
};

/**
 * The shell that reads a {@link PutAwayLook} on `workspace`'s machine, on
 * its host. A carry is whole once its README is there, which its machine
 * writes last (agent workspace.ts `carryAway`); one of its outputs alone
 * (agent host-scratch.ts `carryOutputs`) has none of its work. A clone stands while its
 * `.git` does; a folder's view or copy, while its record does, and for a view
 * the upper of the folder that names first (agent layer.ts `copyStands`). A deleted
 * session's folder has its last answer under its own name (agent
 * own-folder-records.ts `keepCleared`).
 */
export const lookCommand = (
  { id, path }: Pick<WorkspaceRow, "id" | "path">,
  { folder, session }: { folder: boolean; session: boolean }
): string =>
  [
    `id=${shellQuote(id)} at=${shellQuote(path)} c="$HOME/.cawco/carries"`,
    folder
      ? 'l="$HOME/.cawco/workspaces/$id/layer.json"; [ -d "$at" ] && [ -e "$l" ] && { up=$(sed -n \'s/^ *"upper": "\\(.*\\)",*$/\\1/p\' "$l" | head -n 1); [ -z "$up" ] || [ -d "$up" ]; } && echo stands'
      : '[ -e "$at/.git" ] && echo stands',
    `[ -e "$c/${session ? '$(basename "$at")' : "$id"}.json" ] && echo closed`,
    'echo "now $(date -u +%Y-%m-%dT%H%M%S)Z"',
    'for d in "$c/$id"-[0-9]*Z; do [ -e "$d/README.md" ] && [ ! -d "$d/outputs" ] || continue; echo "carry $d"; echo "branch $(cat "$d/branch" 2> /dev/null)"; echo "commit $(cat "$d/head" 2> /dev/null)"; echo "holds $(grep -m1 " held .* when " "$d/README.md")"; done',
    "exit 0",
  ].join("\n");

export const readLook = ({
  exitCode,
  stderr,
  stdout,
}: Pick<CommandResult, "exitCode" | "stderr" | "stdout">): PutAwayLook => {
  if (exitCode !== 0) {
    throw new Error(
      `what is left of it could not be looked for: ${stderr.trim() || `exit ${exitCode}`}`
    );
  }
  const [first = "", ...found] = stdout.split("\ncarry ");
  const said = (text: string, key: string): string =>
    text
      .split("\n")
      .find((line) => line.startsWith(`${key} `))
      ?.slice(key.length + 1) ?? "";
  const lines = first.split("\n");
  const now = momentOf(said(first, "now"));
  return {
    closedBefore: lines.includes("closed"),
    stands: lines.includes("stands"),
    carries: found
      .map((text) => {
        const [folder = ""] = text.split("\n", 1);
        return {
          ago: now - momentOf(folder),
          branch: said(text, "branch"),
          commit: said(text, "commit"),
          folder,
          holds: HELD.exec(said(text, "holds"))?.[1] ?? "",
        };
      })
      .toSorted((a, b) => a.ago - b.ago),
  };
};

/** What a carry's README says it held (agent carry.ts `carryReadme`, core words/carry.ts `folderReadme`). */
const HELD = / held (\d.*?) when (?:it|a person) /u;

/**
 * The carries of `look` that may hold `known`: each written since that was
 * read, by a close the hub never heard of. One `workspace` names already is
 * of what it held before.
 */
export const carriesSince = (
  { carry, headCarry }: Pick<WorkspaceRow, "carry" | "headCarry">,
  { carries }: PutAwayLook,
  known: Pick<KnownHeld, "at">
): WholeCarry[] =>
  carries.filter(
    ({ ago, folder }) =>
      folder !== carry &&
      folder !== headCarry &&
      ago <= Date.now() - Date.parse(known.at) + LEEWAY_MS
  );

/** Each thing a workspace is said to hold a number of, as core words/workspace-holding.ts `holdingWords` counts it. */
const COUNTED =
  /(\d+) (commit|changed file|stash|excluded file|excluded folder|ignored file|ignored folder|entr)/gu;
const countedIn = (holds: string): Map<string, number> =>
  new Map(
    [...holds.matchAll(COUNTED)].map(([, count, what = ""]) => [
      what,
      Number(count),
    ])
  );

/**
 * Whether what `holds` says is less than `known`: of the copy that a close
 * had begun to delete, a later one saves what was left of it, a carry whole
 * in itself. `landed`: its commits may be fewer, landed since.
 */
export const holdsLess = (
  holds: string,
  { holding }: KnownHeld,
  landed: boolean
): boolean => {
  const there = countedIn(holds);
  return [...countedIn(holdingWords(holding))].some(
    ([what, count]) =>
      !(landed && what === "commit") && (there.get(what) ?? 0) < count
  );
};

/** `holding` as {@link PutAway} keeps it: its files by name are for a session about to change one of them. */
export const countsOf = ({
  work: _files,
  ...counts
}: WorkspaceHolding): WorkspaceHolding => counts;
