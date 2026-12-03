/**
 * What every shape of Home is fed while it is being shaped (tsk-652): the
 * fleet as Home reads it, in the words a glance needs. Each shape takes it
 * as props, so its states file feeds it any situation; the build reads the
 * same facts off the stores (home-state, the board, the asks).
 *
 * One fact here has no store yet: a session's `doing`, the one plain
 * sentence of what it is doing now or waiting for. Today a row says only its
 * name and age, and the sentence lives on its hover card (SessionCard's
 * tail). The build derives it there: the ask's summary while it waits on
 * you, the failure's reason, the tool it is in, or its last reply's line.
 */

import type { PendingPermission } from "../../stores/sessions.svelte";

/** Where a session stands, as its one mark says it on Home. */
export type ShapeState =
  | "needs"
  | "working"
  | "thinking"
  | "failed"
  | "yours"
  | "idle"
  | "away";

export interface ShapeSession {
  /** Since it last moved, said short ("3m"). */
  age: string;
  /** What it is doing now, or what it is waiting for, in one plain sentence. */
  doing: string;
  id: string;
  machine: string;
  /** Where it runs (its cwd), for its mark's hue. */
  place: string;
  project: string;
  state: ShapeState;
  title: string;
}

/** What a thing waiting on you is: an ask to approve, a question, a page to pick on, a task to review. */
export type ShapeNeedKind = "permission" | "question" | "pick" | "review";

export interface ShapeNeed {
  key: string;
  kind: ShapeNeedKind;
  machine: string;
  project: string;
  /** The permission as its card answers it; only a permission has one. */
  request: PendingPermission | null;
  /** The session it opens; a task's review opens its task. */
  sessionId: string | null;
  /** Its machine is away: it stands, and answering waits for the machine. */
  stale: boolean;
  /** Who asks: the session's or the task's name. */
  title: string;
  /** How long it has waited, said short ("3m"). */
  wait: string;
  /** What it wants, in the words it is asked. */
  want: string;
}

export interface ShapeMachine {
  id: string;
  name: string;
  online: boolean;
  os: string;
  /** Since it went away, said short; empty while online. */
  since: string;
}

export interface ShapeFleet {
  machines: ShapeMachine[];
  /** Longest-waiting first. */
  needs: ShapeNeed[];
  /** Newest first by when each last moved; what needs you is among them too. */
  sessions: ShapeSession[];
}

/** An answer to a permission from Home. */
export type ShapeVerdict = "approve" | "deny";
