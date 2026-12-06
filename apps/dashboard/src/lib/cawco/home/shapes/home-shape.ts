/**
 * What every shape of Home is fed while it is being shaped (tsk-652): the
 * fleet as Home reads it, in the words a glance needs. Each shape takes it
 * as props, so its states file feeds it any situation; the build reads the
 * same facts off the stores (home-state, the board, the asks).
 *
 * The unit is the work, never the session or the machine (his pin,
 * 2026-12-06: "the whole point of this app is to make work the central
 * element and machines, sessions, harnesse, are just details"): what was
 * asked, what came of it, what it needs from him. Two facts have no store
 * yet and the build derives them: a work's `said`, its one plain sentence
 * (the ask's summary, the failure's reason, the tool it is in, its last
 * reply's line), and its `outcome` (files changed, checks, what it made).
 */

import type { ParkedCard } from "@cawco/core/parked";
import { questionsOf } from "@cawco/core/question";
import type { PendingPermission } from "../../stores/sessions.svelte";

/**
 * Where a piece of work stands once nothing waits on him: moving (an agent
 * at it now), held (its machine went away), done (it came back with an
 * outcome). Work that failed waits on him, so it is a need (`failed`).
 */
export type WorkState = "moving" | "held" | "done";

/** A piece of work, the unit Home shows: what was asked, and what came of it. */
export interface ShapeWork {
  /** Since it last moved or since it came back, said short ("3m"). */
  age: string;
  /** What was asked: the work's own name. */
  asked: string;
  /** Its project, the one fact of where it ran Home shows; machine and harness are on open. */
  detail: string;
  id: string;
  /** What came of it, as facts the outcome carries ("2 files changed"); none while moving. */
  outcome: string[];
  /** What it is doing now, or what came of it, in one plain sentence. */
  said: string;
  state: WorkState;
}

/** What a thing waiting on you is: an ask to approve, a question, a page to pick on, a task to review, work that failed. */
type ShapeNeedKind = "permission" | "question" | "pick" | "review" | "failed";

export interface ShapeNeed {
  /** A decision page's card, as the composer's parked card (ParkedPrompt) answers it. */
  card: ParkedCard | null;
  /** Its project, the one fact of where it runs Home shows; machine and harness are on open. */
  detail: string;
  key: string;
  kind: ShapeNeedKind;
  /** A permission or a question, as the composer's card (Prompt) answers it. */
  request: PendingPermission | null;
  /** A task in review: the stages its Approve and Send back move it to. */
  review: { approveTo: string; backTo: string } | null;
  /** The session it opens; a task's review opens its task. */
  sessionId: string | null;
  /** Its machine is away: it stands, and answering waits for the machine. */
  stale: boolean;
  /** What was asked: the work's own name (its session's or its task's). */
  title: string;
  /** How long it has waited, said short ("3m"). */
  wait: string;
  /** What it wants, in the words it is asked. */
  want: string;
}

export interface ShapeFleet {
  /** What needs him, longest-waiting first. */
  needs: ShapeNeed[];
  /** The rest of the work, newest first: what is moving and what came back. */
  work: ShapeWork[];
}

/** How a thing waiting was settled from Home: a permission's answer, a question answered, a card picked, a review moved on. */
export type ShapeVerdict =
  "approve" | "deny" | "answer" | "pick" | "send-back" | "retry";

/**
 * The room a thing waiting takes in Home's grid, by what deciding it needs:
 * one cell for a yes or no (a permission) or a question of two answers; two
 * for a question of several answers or more than two options, a decision
 * page's card, and a review, which shows its result above its buttons.
 */
export function roomOf(need: ShapeNeed): 1 | 2 {
  if (need.kind === "pick" || need.kind === "review") {
    return 2;
  }
  if (need.kind === "question" && need.request) {
    const asked = questionsOf(need.request.toolName, need.request.input) ?? [];
    return asked.some((one) => one.multiSelect || one.options.length > 2)
      ? 2
      : 1;
  }
  return 1;
}

/**
 * The things waiting that fit the first view, in their order: as many as
 * `cells` grid cells hold (each takes `roomOf`), and always the first.
 * The rest stay one press away, inside their category.
 */
export function fitting(needs: ShapeNeed[], cells: number): ShapeNeed[] {
  const shown: ShapeNeed[] = [];
  let used = 0;
  for (const need of needs) {
    const room = roomOf(need);
    if (shown.length > 0 && used + room > cells) {
      break;
    }
    shown.push(need);
    used += room;
  }
  return shown;
}
