/**
 * What the session's own pane holds (shaping, tsk-710): everything a
 * session has besides its conversation, each kind as the pane draws it.
 * The product reads each from its store (the preview's, Files', the plan's,
 * the delegates', the forge's); the shaping frames hand it in whole.
 */
import type { ArtifactSummary } from "@cawco/core/protocol";
import { planWords } from "@cawco/core/words/plan";
import type { PlanNode } from "../plan";
import type { MarkStatus } from "../TreeMark.svelte";

const SIDE_KINDS = [
  "preview",
  "changes",
  "plan",
  "delegates",
  "pulls",
  "artifacts",
] as const;
export type SideKind = (typeof SIDE_KINDS)[number];

/** What the preview shows: the artifact or page open in it. */
interface SidePreview {
  /** Its address, as the page's bar says it. */
  address: string;
  title: string;
}

/** A file the session changed, with its text before and after. */
export interface ChangedFile {
  added: number;
  after: string;
  before: string;
  path: string;
  removed: number;
}

interface SideCheck {
  name: string;
  state: "passed" | "failed" | "running";
}

interface SidePull {
  base: string;
  branch: string;
  checks: SideCheck[];
  number: number;
  repo: string;
  state: "open" | "draft" | "merged" | "closed";
  title: string;
}

interface SideDelegate {
  /** Its harness, as its mark draws it. */
  agent: string;
  id: string;
  /** Where it stands, in the words its row says after its title. */
  said: string;
  status: MarkStatus;
  title: string;
}

export interface SessionSideData {
  artifacts: ArtifactSummary[];
  changes: ChangedFile[];
  delegates: SideDelegate[];
  plan: PlanNode[];
  preview: SidePreview | null;
  pulls: SidePull[];
}

/**
 * What fills the pane in place of its kinds: the preview, one file's diff,
 * or (the stack's) one kind whole.
 */
export type SideOpened =
  | { kind: "preview" }
  | { kind: "diff"; path: string }
  | { kind: "kind"; of: SideKind }
  | null;

/** A plan's steps done, and all of them, at every depth. */
function planCount(nodes: PlanNode[]): { done: number; all: number } {
  let done = 0;
  let all = 0;
  const walk = (list: PlanNode[]) => {
    for (const node of list) {
      all += 1;
      if (node.status === "completed") {
        done += 1;
      }
      walk(node.children);
    }
  };
  walk(nodes);
  return { done, all };
}

/** How many things of a kind the pane holds; the preview counts as one. */
function countOf(data: SessionSideData, kind: SideKind): number {
  switch (kind) {
    case "preview":
      return data.preview ? 1 : 0;
    case "changes":
      return data.changes.length;
    case "plan":
      return planCount(data.plan).all;
    case "delegates":
      return data.delegates.length;
    case "pulls":
      return data.pulls.length;
    case "artifacts":
      return data.artifacts.length;
    default:
      return 0;
  }
}

/** A file's name, the last part of its path. */
export const fileName = (path: string): string =>
  path.slice(path.lastIndexOf("/") + 1);

/** The folder a file stands in, from the repository's root. */
export const folderOf = (path: string): string =>
  path.slice(0, Math.max(0, path.lastIndexOf("/")));

/**
 * What a kind's tab, card head or strip glyph says after its name: how
 * many it holds, the plan its steps done of all, the preview nothing (it is
 * one page). Null where there is nothing to count.
 */
export function figureOf(data: SessionSideData, kind: SideKind): string | null {
  if (kind === "preview") {
    return null;
  }
  if (kind === "plan") {
    const { done, all } = planCount(data.plan);
    return all > 0 ? planWords.figure(done, all) : null;
  }
  const count = countOf(data, kind);
  return count > 0 ? String(count) : null;
}

/** The kinds the session has anything of, in the pane's order. */
export const kindsHeld = (data: SessionSideData): SideKind[] =>
  SIDE_KINDS.filter((kind) => countOf(data, kind) > 0);
