import type { MarkHue } from "../../mark";
/**
 * What Home is fed while it is being shaped (tsk-652): the fleet as Home
 * reads it, in the words a glance needs. Home takes it as props, so its
 * states file feeds it any situation; the build reads the same facts off
 * the stores (home-state, the board, the asks, the parked picks).
 *
 * The unit is the work, never the session or the machine (his pin,
 * 2026-12-06: "the whole point of this app is to make work the central
 * element and machines, sessions, harnesse, are just details"): what was
 * asked, what came of it, what it needs from him. Facts with no store yet,
 * which the build derives: a work's `said`, its one plain sentence (the
 * ask's summary, the failure's reason, the tool it is in, its last reply's
 * line); its `outcome` (files changed, checks, what it made); a review's
 * change (the task's diff over its base); a failure's last line (its
 * session's last tool output).
 */

import type { ParkedCard, ParkedPick } from "@cawco/core/parked";
import type { PendingPermission } from "../../stores/sessions.svelte";

/**
 * Where a piece of work stands once nothing waits on him: moving (an agent
 * at it now), held (its machine went away), done (it came back with an
 * outcome). Work that failed is its project's Caw's to handle: moving while
 * Caw is at it, and a need only as the question Caw puts to him.
 */
export type WorkState = "moving" | "held" | "done";

/** A project, as Home names it: its name and its mark's hue, opening its page. */
export interface ShapeProject {
  /** Its mark's hue, as the rest of the product draws the project. */
  hue: MarkHue;
  id: string;
  name: string;
}

/** A project's page, where its name opens. */
export const projectHref = (project: ShapeProject): string =>
  `/project/${project.id}`;

/** A piece of work, the unit Home shows: what was asked, and what came of it. */
export interface ShapeWork {
  /** Since it last moved or since it came back, said short ("3m"). */
  age: string;
  /** What was asked: the work's own name. */
  asked: string;
  id: string;
  /** What came of it, as facts the outcome carries ("2 files changed"); none while moving. */
  outcome: string[];
  /** Its project, the one fact of where it ran Home shows; machine and harness are on open. */
  project: ShapeProject;
  /** What it is doing now, or what came of it, in one plain sentence. */
  said: string;
  state: WorkState;
}

/** One file a finished task changed: its text before and after, as the task's diff holds it. */
export interface ShapeChange {
  after: string;
  before: string;
  path: string;
}

interface NeedBase {
  /**
   * What is going on in the work it asks from, in the agent's own words
   * (tsk-676 `context`): one or two plain sentences, written so he decides
   * without opening the conversation.
   */
  context: string;
  key: string;
  /**
   * What the agent went ahead with while it waits (core asks.ts
   * `meanwhile`), one plain sentence; none: its work stopped until he
   * answers. Needs you lists stopped work first.
   */
  meanwhile?: string;
  /** Its project, the one fact of where it runs Home shows; machine and harness are on open. */
  project: ShapeProject;
  /** Why it is asked now, in the agent's own words (tsk-676 `reason`): one plain sentence. */
  reason: string;
  /** The session it opens; a task's review opens its task. */
  sessionId: string | null;
  /** Its machine is away: it stands, and answering waits for the machine. */
  stale: boolean;
  /** How long it has waited, said short ("3m"). */
  wait: string;
  /** What it wants of him, in its own words: the card's headline (a permission's call, a question, what a review asks him to check, a design's choice). */
  want: string;
}

/**
 * What a look option shows (tsk-676 `shows`): a picture of the answer, as
 * the hub keeps it, with the words a screen reader says for it.
 */
interface ShapeShows {
  alt: string;
  src: string;
}

/**
 * One answer a question offers, as tsk-676 stores it (the decision card's
 * option fields, core decisions.ts `DecisionOption`): its label, why it is
 * on the list (`line`, never empty), what picking it leads to (`builds`),
 * what it costs where it costs something, whether the agent recommends
 * it, and for a look, its picture.
 */
export interface ShapeOption {
  builds?: string;
  cost?: string;
  label: string;
  line: string;
  recommended?: boolean;
  shows?: ShapeShows;
}

/** One question of an ask: its words, whether several answers go, and its options. */
interface ShapeAsk {
  multiSelect: boolean;
  options: ShapeOption[];
  question: string;
}

/**
 * A thing waiting on him, by what deciding it takes, each its own anatomy
 * on Home: a permission (a call to approve, its command shown); a question
 * (its options in words, or as pictures where it is about a look); a
 * preview (a design's directions, drawn side by side); a decision (a
 * decision page's card, its options in words); a review (a finished task,
 * its change shown).
 */
export type ShapeNeed =
  | (NeedBase & { kind: "permission"; request: PendingPermission })
  | (NeedBase & { kind: "question"; asks: ShapeAsk[] })
  | (NeedBase & { kind: "preview"; pick: ParkedPick })
  | (NeedBase & { kind: "decision"; card: ParkedCard })
  | (NeedBase & {
      kind: "review";
      /** The stages its Approve and Send back move it to. */
      review: { approveTo: string; backTo: string };
      /** What it changed: the files the diff shows, the first drawn. */
      changes: ShapeChange[];
    });

export interface ShapeFleet {
  /**
   * What needs him, in the hub's one order (tsk-676, his pick): work
   * stopped until he answers first, then work that went ahead, each
   * longest-waiting first.
   */
  needs: ShapeNeed[];
  /** The rest of the work, newest first: what is moving and what came back. */
  work: ShapeWork[];
}

/** How a thing waiting was settled from Home: a permission's answer, a question answered, a direction or option picked, a review moved on. */
export type ShapeVerdict = "approve" | "deny" | "answer" | "pick" | "send-back";

/** Whether a question asks about a look: every option of one of its asks shows a picture. */
const asksLook = (asks: ShapeAsk[]): boolean =>
  asks.some((ask) => ask.options.every((option) => option.shows));

/**
 * The room a thing waiting takes in Home's grid, by what it shows: two
 * columns for answers judged as pictures side by side (a preview's
 * directions, a look question's pictures), one for the rest, a review's
 * diff included, which opens full size.
 */
export function roomOf(need: ShapeNeed): 1 | 2 {
  return need.kind === "preview" ||
    (need.kind === "question" && asksLook(need.asks))
    ? 2
    : 1;
}

/** Where opening it goes: its conversation, or its task's project. */
export const hrefOf = (need: ShapeNeed): string =>
  need.sessionId ? `/session/${need.sessionId}` : projectHref(need.project);
