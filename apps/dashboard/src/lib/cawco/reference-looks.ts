/**
 * How each reference kind looks, one entry per kind and nowhere else: the
 * one place the chosen design of each kind's chip is applied (the artifact panel's surface brief, A
 * pin's, a card's and an artifact's chip). Nothing of a chip's behaviour
 * (what it names, its peek, its press) reads anything here, and nothing of
 * its look is written anywhere but here.
 *
 * Until that design is chosen, every kind below is today's shared inline
 * chip (ui/chip `inline`): its label, and its state after the label in the
 * muted ink; a task and a file wear their finder row's mark before it, as
 * their chip in the composer does. What finished work made (core
 * linked.ts) wears its kind's own mark: a commit, a pull or merge request,
 * an issue or ticket, a sent message, a release or deploy. The owner asked for a design that tells
 * the kinds apart; it replaces these entries.
 */
import type {
  ReferenceMark,
  SessionMarkState,
} from "@cawco/core/reference-faces";
import type { Component } from "svelte";
import {
  IconBolt,
  IconCalendar,
  IconDecisions,
  IconFileCode,
  IconLandCommit,
  IconLandPullRequest,
  IconRefresh,
  IconRocket,
  IconSend,
  IconTaskList,
  IconTicket,
} from "#lib/icons.js";
import { ARTIFACT_GLYPH } from "./artifact-glyph";
import type { ThingKind } from "./reference-things.svelte";

/** A kind's look on the shared inline chip. */
export interface ReferenceLook {
  /** Its mark before its label ({@link markLook}); null: no mark. */
  mark: ReferenceMark | null;
  /** The classes its state words take after its label. */
  state: string;
}

/** Today's shared look: the inline chip as it is, no mark, the state in the muted ink. */
const SHARED: ReferenceLook = { mark: null, state: "text-tx-2" };

/** The shared look with the mark its kind's finder row wears (find/find-rows.ts). */
const marked = (mark: ReferenceMark): ReferenceLook => ({
  ...SHARED,
  mark,
});

export const REFERENCE_LOOKS: Record<ThingKind, ReferenceLook> = {
  task: marked({ of: "task" }),
  todo: SHARED,
  plan: SHARED,
  step: SHARED,
  routine: SHARED,
  project: SHARED,
  machine: SHARED,
  workspace: SHARED,
  commit: marked({ of: "commit" }),
  file: marked({ of: "file" }),
  "change-request": marked({ of: "change-request" }),
  issue: marked({ of: "issue" }),
  message: marked({ of: "message" }),
  release: marked({ of: "release" }),
};

/** A mark as ReferenceFace draws it: its glyph, tinted by `tone`, or a session's harness's live mark. */
/** A mark drawn as a glyph, tinted by `tone`. */
export interface GlyphLook {
  agent?: undefined;
  glyph: Component<{ class?: string }>;
  tone?: string;
}

/** A mark as ReferenceFace draws it: a glyph, or a session's harness's live mark. */
export type MarkLook =
  | GlyphLook
  | {
      /** Its harness (null: the neutral mark) and what its mark plays. */
      agent: { agent: string | null; state: SessionMarkState };
      glyph?: undefined;
      tone?: undefined;
    };

/**
 * Each mark a reference's chip wears before its words (core
 * reference-faces.ts `ReferenceMark`): a session's harness's live mark, an
 * artifact's kind's glyph (an artifact's chip, a pin's), a decision page's
 * glyph (a card's), the change glyph in the change ring's ink, a task's, a
 * commit's, a file's and a routine's finder row mark, and an event's. The dashboard's chips
 * and a page of another origin draw each by this one map.
 */
export function markLook(
  mark: Exclude<ReferenceMark, { of: "session" }>
): GlyphLook;
export function markLook(mark: ReferenceMark): MarkLook;
export function markLook(mark: ReferenceMark): MarkLook {
  switch (mark.of) {
    case "session":
      return { agent: { agent: mark.agent, state: mark.state } };
    case "artifact":
      return { glyph: ARTIFACT_GLYPH[mark.kind] };
    case "decision":
      return { glyph: IconDecisions };
    case "change":
      return { glyph: IconRefresh, tone: "text-label-green" };
    case "task":
      return { glyph: IconTaskList };
    case "commit":
      return { glyph: IconLandCommit };
    case "file":
      return { glyph: IconFileCode };
    case "routine":
      return { glyph: IconCalendar };
    case "event":
      return { glyph: IconBolt };
    case "change-request":
      return { glyph: IconLandPullRequest };
    case "issue":
      return { glyph: IconTicket };
    case "message":
      return { glyph: IconSend };
    case "release":
      return { glyph: IconRocket };
    default:
      return mark satisfies never;
  }
}
